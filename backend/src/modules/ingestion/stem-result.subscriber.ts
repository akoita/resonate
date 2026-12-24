import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from "@nestjs/common";
import { PubSub, Subscription, Message } from "@google-cloud/pubsub";
import { EventBus } from "../shared/event_bus";
import { StorageProvider } from "../storage/storage_provider";
import { EncryptionService } from "../encryption/encryption.service";
import { ArtistService } from "../artist/artist.service";
import { prisma } from "../../db/prisma";
import { shouldRunBackgroundLoop } from "../../config/runtime_mode";
import type {
  StemAnalysisResultMessage,
  StemResultMessage,
} from "./stem-pubsub.publisher";
import { StemFeatureBackfillService } from "./stem-feature-backfill.service";
import {
  sanitizeStemAudioFeatures,
  withCamelot,
  type StoredStemAudioFeatures,
} from "./stem-audio-features";
import { resolveContainedPath } from "../storage/path_containment";
import { StorageUriPolicyError } from "../storage/storage_uri_policy";
import { isPubSubPermissionDenied, resolvePubSubRuntimeConfig } from "./pubsub-runtime";
import { separatedStemMedia } from "../shared/stem-media";
import { separationModelFrom } from "../shared/stem-source";
import { CatalogService } from "../catalog/catalog.service";

const TOPIC_RESULTS = "stem-results";
const SUBSCRIPTION_RESULTS = "stem-results-backend";
const ACTIVE_PROCESSING_STAGES = new Set(["separating", "encrypting", "storing"]);

@Injectable()
export class StemResultSubscriber implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StemResultSubscriber.name);
  private pubsub!: PubSub;
  private subscription!: Subscription;
  private isShuttingDown = false;

  constructor(
    private readonly eventBus: EventBus,
    private readonly storageProvider: StorageProvider,
    private readonly encryptionService: EncryptionService,
    private readonly artistService: ArtistService,
    private readonly catalogService: CatalogService,
    private readonly stemFeatureBackfillService: StemFeatureBackfillService,
  ) {}

  async onModuleInit() {
    // Skip in sync mode
    if (process.env.STEM_PROCESSING_MODE === "sync") {
      this.logger.log("STEM_PROCESSING_MODE=sync — skipping Pub/Sub result subscriber");
      return;
    }

    if (!shouldRunBackgroundLoop("stemResultSubscriber", this.logger)) return;

    const runtime = await resolvePubSubRuntimeConfig();
    if (!runtime.enabled) {
      this.logger.warn(
        "Pub/Sub result subscriber disabled. " +
        `${runtime.reason || "No runtime config available."}`,
      );
      return;
    }

    const projectId = runtime.projectId;
    this.pubsub = projectId ? new PubSub({ projectId }) : new PubSub();
    this.logger.log(
      `StemResultSubscriber PubSub project: ${projectId || "ADC default"}, emulator: ${process.env.PUBSUB_EMULATOR_HOST || 'NOT SET'}`,
    );

    // Ensure subscription exists (idempotent)
    try {
      const topic = this.pubsub.topic(TOPIC_RESULTS);
      const [topicExists] = await topic.exists();
      if (!topicExists) {
        await this.pubsub.createTopic(TOPIC_RESULTS);
      }

      this.subscription = this.pubsub.subscription(SUBSCRIPTION_RESULTS);
      const [subExists] = await this.subscription.exists();
      if (!subExists) {
        [this.subscription] = await topic.createSubscription(SUBSCRIPTION_RESULTS, {
          ackDeadlineSeconds: 120,
        });
        this.logger.log(`Created Pub/Sub subscription: ${SUBSCRIPTION_RESULTS}`);
      }
    } catch (err) {
      if (isPubSubPermissionDenied(err)) {
        this.logger.log("Pub/Sub subscription is managed outside the app (no permission to look it up); using it as it is");
      } else {
        this.logger.warn(`Pub/Sub subscription init (may be expected in emulator): ${err}`);
      }
      this.subscription = this.pubsub.subscription(SUBSCRIPTION_RESULTS);
    }

    // Start listening
    this.subscription.on("message", (message: Message) => this.handleMessage(message));
    this.subscription.on("error", (err) => {
      if (!this.isShuttingDown) {
        this.logger.error(`Pub/Sub subscription error: ${err}`);
      }
    });

    this.logger.log("StemResultSubscriber listening on " + SUBSCRIPTION_RESULTS);
  }

  async onModuleDestroy() {
    this.isShuttingDown = true;
    if (this.subscription) {
      this.subscription.removeAllListeners();
      await this.subscription.close();
    }
  }

  private async handleMessage(message: Message) {
    let result: StemResultMessage;
    try {
      result = JSON.parse(message.data.toString());
    } catch (err) {
      this.logger.error(`Failed to parse Pub/Sub message: ${err}`);
      message.ack(); // Don't retry malformed messages
      return;
    }

    this.logger.log(
      `Received result for job ${result.jobId}: status=${result.status}`
    );

    try {
      // Analysis-only results (#2013) never reach the separation paths. A
      // worker that predates the `kind` field reports a failed analysis as a
      // separation-shaped failure, recognised by the `analyze_` job id.
      const analysis = result as unknown as { kind?: unknown; jobId?: unknown };
      if (
        analysis.kind === "analysis" ||
        (typeof analysis.jobId === "string" &&
          analysis.jobId.startsWith("analyze_"))
      ) {
        if (analysis.kind !== "analysis") {
          this.logger.warn(
            `Ignoring legacy result for analysis job ${result.jobId}: status=${result.status} error=${result.error ?? "n/a"}`,
          );
        } else {
          await this.stemFeatureBackfillService.applyAnalysisResults(
            result as unknown as StemAnalysisResultMessage,
          );
        }
        message.ack();
        return;
      }

      if (result.audioRevision) {
        const replacementResultState = await prisma.$transaction(async (tx) => {
          // Match the release-before-track lock order used by activation and
          // replacement failure handling so publication cannot race this gate.
          const lockedRelease = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Release" WHERE "id" = ${result.releaseId} FOR UPDATE
          `;
          if (lockedRelease.length === 0) return "stale" as const;

          const lockedTrack = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Track" WHERE "id" = ${result.trackId} AND "releaseId" = ${result.releaseId} FOR UPDATE
          `;
          if (lockedTrack.length === 0) return "stale" as const;

          const [release, track] = await Promise.all([
            tx.release.findUnique({
              where: { id: result.releaseId },
              select: { status: true },
            }),
            tx.track.findUnique({
              where: { id: result.trackId },
              select: { pendingAudioRevision: true },
            }),
          ]);
          if (!release || track?.pendingAudioRevision !== result.audioRevision) {
            return "stale" as const;
          }
          if (release.status !== "ready") {
            await tx.track.update({
              where: { id: result.trackId },
              data: {
                pendingAudioRevision: null,
                audioReplacementStatus: "failed",
                audioReplacementError: "The release is no longer ready for audio replacement.",
                pendingAudioFingerprint: null,
                pendingAudioFingerprintHash: null,
                pendingAudioFingerprintDuration: null,
              },
            });
            return "failed" as const;
          }
          return "continue" as const;
        });

        if (replacementResultState !== "continue") {
          this.logger.warn(
            replacementResultState === "failed"
              ? `Failed replacement result for track ${result.trackId}: release is no longer ready`
              : `Ignoring stale replacement result for track ${result.trackId}`,
          );
          message.ack();
          return;
        }
      }
      if (result.status === "completed" && result.stems) {
        await this.processCompletedSeparation(result);
      } else if (result.status === "failed" || result.status === "quarantined") {
        await this.processFailedSeparation(result);
      }
      message.ack();
    } catch (err: any) {
      this.logger.error(
        `Failed to process result for job ${result.jobId}: ${err?.message || err}`
      );
      // nack = Pub/Sub will retry with backoff
      message.nack();
    }
  }

  /**
   * Sanitize worker-reported features for one stem type and attach the Camelot
   * code. Malformed or missing features degrade to null with a warning and
   * never block ingestion (#1184, #1959).
   */
  private resolveAudioFeatures(
    result: StemResultMessage,
    type: string,
  ): StoredStemAudioFeatures | null {
    const rawFeatures = result.stemFeatures?.[type] ?? null;
    if (!rawFeatures) return null;
    const sanitized = sanitizeStemAudioFeatures(rawFeatures);
    if (!sanitized) {
      this.logger.warn(
        `Dropping malformed audio features for stem type ${type} (track ${result.trackId})`,
      );
      return null;
    }
    return withCamelot(sanitized);
  }

  /**
   * Process completed stem separation:
   * 1. Download each stem from GCS
   * 2. Encrypt
   * 3. Re-upload encrypted version
   * 4. Persist to Prisma
   * 5. Publish stems.processed event
   */
  private async processCompletedSeparation(result: StemResultMessage) {
    this.logger.log(`Processing completed separation for release ${result.releaseId}, track ${result.trackId}`);

    // Get encryption address from artist profile
    const artistProfile = await this.artistService.findById(result.artistId);
    const encryptionAddress = artistProfile?.payoutAddress || result.artistId;

    const stems: any[] = [];

    // Re-include the original stem metadata if passed through
    if (result.originalStemMeta) {
      stems.push({
        id: result.originalStemMeta.id,
        uri: result.originalStemMeta.uri,
        type: "original",
        mimeType: result.originalStemMeta.mimeType || "audio/mpeg",
        durationSeconds: result.originalStemMeta.durationSeconds,
        // Full-mix tempo/key/energy measured by the worker (#1959).
        audioFeatures: this.resolveAudioFeatures(result, "original"),
        isEncrypted: false,
        storageProvider: result.originalStemMeta.storageProvider || "gcs",
      });
    }

    // Emit 'encrypting' stage — visible in UI as "🟠 Encrypting..."
    await this.emitTrackStage(result.releaseId, result.trackId, "encrypting", undefined, result.audioRevision);

    let encryptedCount = 0;
    const totalStems = Object.keys(result.stems!).length;

    // Process each AI-generated stem
    for (const [type, stemUri] of Object.entries(result.stems!)) {
      try {
        // Worker-measured musical features (#1184): sanitized at the
        // boundary; malformed or missing features degrade to null and
        // never block stem persistence.
        const audioFeatures = this.resolveAudioFeatures(result, type);
        // Download stem data
        let data: Buffer | null = null;
        if (stemUri.startsWith("http://") || stemUri.startsWith("https://")) {
          data = await this.downloadWorkerStem(type, stemUri);
          if (!data) continue;
        } else if (stemUri.startsWith("gs://")) {
          // GCS storage provider download (production)
          data = await this.storageProvider.download(stemUri);
        } else {
          // Local relative path from worker (e.g., "rel_xxx/trk_xxx/vocals.mp3")
          // Worker writes to /outputs/ which maps to backend/uploads/stems/
          const { join } = await import("path");
          const { readFileSync, existsSync } = await import("fs");
          const uploadsDir = join(process.cwd(), "uploads", "stems");
          // stemUri arrives in the worker result message — containment
          // keeps a traversal-shaped path from reading outside uploads.
          const localPath = resolveContainedPath(uploadsDir, stemUri);
          if (localPath && existsSync(localPath)) {
            data = readFileSync(localPath);
            this.logger.log(`Read stem ${type} from local path: ${localPath} (${data.length} bytes)`);
          } else {
            this.logger.warn(`Stem file not found at ${localPath}, trying storage provider...`);
            data = await this.storageProvider.download(stemUri);
          }
        }

        if (!data) {
          this.logger.warn(`No data for stem ${type}, skipping`);
          continue;
        }

        const stemId = this.generateId("stem");
        let isEncrypted = false;
        let encryptionMetadata: string | null = null;

        // Encrypt
        try {
          const encrypted = await this.encryptionService.encrypt(data, {
            contentId: stemId,
            ownerAddress: encryptionAddress,
            allowedAddresses: [],
          });
          if (encrypted) {
            data = Buffer.from(encrypted.encryptedData);
            encryptionMetadata = encrypted.metadata;
            isEncrypted = true;
            this.logger.log(`Encrypted stem ${stemId} (${type})`);
          }
        } catch (encErr) {
          this.logger.warn(`Encryption failed for ${type}, using plaintext: ${encErr}`);
        }

        // Emit 'storing' stage on first stem upload — visible in UI as "🟢 Storing..."
        encryptedCount++;
        if (encryptedCount === 1) {
          await this.emitTrackStage(result.releaseId, result.trackId, "storing", undefined, result.audioRevision);
        }

        // Upload encrypted stem
        const media = separatedStemMedia(stemUri);
        const storage = await this.storageProvider.upload(data, `${stemId}.${media.extension}`, media.mimeType);

        stems.push({
          id: stemId,
          uri: storage.uri,
          type,
          mimeType: media.mimeType,
          durationSeconds: result.originalStemMeta?.durationSeconds,
          audioFeatures,
          isEncrypted,
          encryptionMetadata,
          storageProvider: storage.provider,
        });
      } catch (err) {
        this.logger.error(`Failed to process stem ${type}: ${err}`);
      }
    }

    // Emit 'complete' stage
    // A result that names stems but stores none is a failure, for a first
    // upload as for a replacement: publishing the track with the original
    // alone hides the fault until someone opens the stems.
    if (totalStems > 0 && !stems.some((stem) => stem.type !== "original")) {
      await this.processFailedSeparation({ ...result, status: "failed", error: "No separated stems could be stored" });
      return;
    }
    if (!result.audioRevision) {
      await this.emitTrackStage(result.releaseId, result.trackId, "complete");
    }

    // Publish stems.processed event
    // The stems carry URIs only: raw buffers in the event (or kept until here,
    // six per track) cause OOM.
    const processedEvent = {
      eventName: "stems.processed",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId: result.releaseId,
      artistId: result.artistId,
      audioRevision: result.audioRevision,
      modelVersion: separationModelFrom(result.separationModel),
      tracks: [
        {
          id: result.trackId,
          title: result.trackTitle || result.trackId,
          position: result.trackPosition || 0,
          stems,
        },
      ] as any,
    } as const;
    if (result.audioRevision) {
      await this.catalogService.activateAudioReplacement(processedEvent);
    } else {
      this.eventBus.publish(processedEvent);
    }

    this.logger.log(`Published stems.processed for release ${result.releaseId}`);
  }

  /**
   * Reads a stem the worker left at an absolute address. The storage provider
   * goes first: it signs the request with the backend's own credentials, which
   * a bucket without public read requires. An address the provider does not
   * own (another host or bucket) falls back to a plain fetch.
   */
  private async downloadWorkerStem(type: string, stemUri: string): Promise<Buffer | null> {
    try {
      const stored = await this.storageProvider.download(stemUri);
      if (stored) return stored;
      this.logger.warn(`Storage provider returned no data for stem ${type}, trying a plain fetch`);
    } catch (err) {
      if (!(err instanceof StorageUriPolicyError)) throw err;
    }
    const response = await fetch(stemUri, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) {
      this.logger.error(`Failed to download stem ${type}: HTTP ${response.status}`);
      return null;
    }
    return Buffer.from(new Uint8Array(await response.arrayBuffer()));
  }

  private async processFailedSeparation(result: StemResultMessage) {
    this.logger.error(
      `Separation failed for job ${result.jobId}: ${result.error}`
    );

    const failureReason = result.error || result.reason || "Unknown worker error";
    if (result.audioRevision) {
      await prisma.track.updateMany({
        where: { id: result.trackId, releaseId: result.releaseId, pendingAudioRevision: result.audioRevision },
        data: {
          pendingAudioRevision: null,
          audioReplacementStatus: "failed",
          audioReplacementError: "Audio processing failed. The existing audio remains available.",
          pendingAudioFingerprint: null,
          pendingAudioFingerprintHash: null,
          pendingAudioFingerprintDuration: null,
        },
      });
      return;
    }
    await this.emitTrackStage(result.releaseId, result.trackId, "failed", failureReason);

    const releaseExists = await prisma.release.findUnique({
      where: { id: result.releaseId },
      select: { id: true },
    });
    if (!releaseExists) {
      this.logger.warn(
        `Ignoring failed result for deleted release ${result.releaseId} (job ${result.jobId})`,
      );
      return;
    }

    this.eventBus.publish({
      eventName: "stems.failed",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId: result.releaseId,
      artistId: result.artistId,
      trackId: result.trackId,
      error: failureReason,
    });
  }

  private async emitTrackStage(
    releaseId: string,
    trackId: string,
    stage: "pending" | "separating" | "encrypting" | "storing" | "complete" | "failed",
    error?: string | null,
    audioRevision?: string,
  ) {
    const MAX_RETRIES = 5;
    const RETRY_DELAY = 500;
    const now = new Date();

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        if (audioRevision) {
          const update = await prisma.track.updateMany({
            where: {
              id: trackId,
              releaseId,
              pendingAudioRevision: audioRevision,
              release: { status: "ready" },
            },
            data: {
              audioReplacementStatus: stage,
              audioReplacementError: stage === "failed" ? (error || "Processing failed") : null,
              lastProgressAt: ACTIVE_PROCESSING_STAGES.has(stage) ? now : undefined,
            },
          });
          if (update.count === 0) this.logger.warn(`Ignoring stale audio revision ${audioRevision}`);
          return;
        }
        const result = await prisma.track.updateMany({
          where: { id: trackId },
          data: {
            processingStatus: stage,
            processingError: stage === "failed" ? (error || "Processing failed") : null,
            processingStartedAt: stage === "separating" ? now : undefined,
            lastProgressAt: ACTIVE_PROCESSING_STAGES.has(stage) ? now : undefined,
          },
        });

        if (result.count === 0) {
          this.logger.warn(
            `Ignoring late ${stage} update for missing track ${trackId} on release ${releaseId}`,
          );
          return;
        }

        // Broadcast stage change via EventBus → WebSocket
        this.eventBus.publish({
          eventName: "catalog.track_status",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          releaseId,
          trackId,
          status: stage,
          ...(stage === "failed" && error ? { error } : {}),
        } as any);

        break;
      } catch (err: any) {
        if (err?.code === "P2025" && attempt < MAX_RETRIES) {
          this.logger.warn(
            `Track ${trackId} not found (attempt ${attempt}/${MAX_RETRIES}), retrying in ${RETRY_DELAY}ms...`
          );
          await new Promise((r) => setTimeout(r, RETRY_DELAY));
        } else {
          this.logger.error(`Failed to update track ${trackId} status to ${stage}: ${err}`);
          break;
        }
      }
    }
  }


  private generateId(prefix: string) {
    return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  }
}
