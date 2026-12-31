import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { basename, dirname, join, resolve } from "path";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "fs";
import { readFile, readdir } from "fs/promises";
import { Queue } from "bullmq";
import { InjectQueue } from "@nestjs/bullmq";
import { Agent } from "undici";
import { EventBus } from "../shared/event_bus";
import { resolveContainedPath } from "../storage/path_containment";
import { getIngestionMultipartTempRoot } from "./ingestion-multipart.config";
import { StorageProvider } from "../storage/storage_provider";
import { EncryptionService } from "../encryption/encryption.service";
import { ArtistService } from "../artist/artist.service";
import { CatalogService } from "../catalog/catalog.service";
import { prisma } from "../../db/prisma";
import { hasReleaseManagementAccess } from "../management/management-access";
import {
  AiDisclosureValidationError,
  normalizeAiDisclosureInput,
  normalizeAiDisclosureSource,
  type AiDisclosureSource,
} from "../catalog/ai-disclosure.policy";
import { separatedStemMedia } from "../shared/stem-media";
import { DEFAULT_SEPARATION_MODEL, separationModelFrom } from "../shared/stem-source";
import { validateArtworkUpload } from "../shared/artwork-validation";
import { readIngestionUploadBuffer } from "./ingestion-upload-buffer";
import { assertWithinUploadLimits } from "../trust/upload_limits";
import { assertParticipationAccepted } from "../participation/participation.service";
import { parseCompositionOrThrow } from "../composition/composition.service";

type UploadStatus = "queued" | "processing" | "complete" | "failed";
const ACTIVE_PROCESSING_STAGES = new Set(["separating", "encrypting", "storing"]);
const SOURCE_STEM_TYPES = new Set(["original", "master"]);

function cleanMetadataString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeCreditString(value: unknown) {
  return typeof value === "string"
    ? value
      .trim()
      .toLowerCase()
      .replace(/^[\s._-]*\d+[\s._-]+/, "")
      .replace(/[\s._-]+/g, " ")
    : "";
}

function isTitleEchoArtist(candidate: unknown, title: unknown) {
  const normalizedCandidate = normalizeCreditString(candidate);
  const normalizedTitle = normalizeCreditString(title);
  return !!normalizedCandidate && !!normalizedTitle && normalizedCandidate === normalizedTitle;
}

function resolveTrackArtist(trackMeta: any, primaryArtist?: string, extractedArtist?: string, trackTitle?: string) {
  const trackArtist = cleanMetadataString(trackMeta?.artist);
  if (trackArtist && !isTitleEchoArtist(trackArtist, trackMeta?.title || trackTitle)) {
    return trackArtist;
  }
  return cleanMetadataString(primaryArtist) || cleanMetadataString(extractedArtist);
}

interface UploadRecord {
  trackId: string;
  artistId: string;
  fileUris: string[];
  status: UploadStatus;
  metadata?: {
    releaseType?: string;
    releaseTitle?: string;
    primaryArtist?: string;
    featuredArtists?: string[];
    genre?: string;
    moods?: string[];
    isrc?: string;
    label?: string;
    releaseDate?: string;
    explicit?: boolean;
  };
  stems?: { id: string; uri: string; type: string }[];
}

interface StemAudioProps {
  stem: {
    uri: string;
    type: string;
    isEncrypted?: boolean;
    encryptionMetadata?: string | null;
  };
  masterAudio: HTMLAudioElement | null;
  isPlaying: boolean;
  volume: number;
  mixerVolume: number;
  onMount: (type: string, el: HTMLAudioElement) => void;
  onUnmount: (type: string) => void;
}

@Injectable()
export class IngestionService {
  private uploads = new Map<string, UploadRecord>();
  private readonly CONCURRENCY = 1;
  private readonly useSyncProcessing: boolean;

  constructor(
    private readonly eventBus: EventBus,
    private readonly storageProvider: StorageProvider,
    private readonly encryptionService: EncryptionService,
    private readonly artistService: ArtistService,
    private readonly catalogService: CatalogService,
    @InjectQueue("stems") private readonly stemsQueue: Queue,
  ) {
    // In test mode, process synchronously instead of through BullMQ queue
    this.useSyncProcessing = process.env.NODE_ENV === "test" || process.env.USE_SYNC_PROCESSING === "true";
  }

  /** Start a new audio revision while the existing revision remains playable. */
  async replaceTrackAudio(
    releaseId: string,
    trackId: string,
    userId: string | undefined,
    file: Express.Multer.File,
  ) {
    if (!userId) throw new UnauthorizedException();
    if (!(await hasReleaseManagementAccess(userId, releaseId, "track_audio"))) {
      throw new ForbiddenException("You do not have access to replace this release's audio");
    }

    const extension = file.originalname.split(".").pop()?.toLowerCase();
    const audioMimeTypes: Record<string, string> = {
      mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac",
      aiff: "audio/aiff", aif: "audio/aiff", m4a: "audio/mp4",
      aac: "audio/aac", ogg: "audio/ogg",
    };
    const mimeType = extension ? audioMimeTypes[extension] : undefined;
    if (!mimeType) {
      throw new BadRequestException("Upload an MP3, WAV, FLAC, AIFF, M4A, AAC, or OGG audio file");
    }
    const audioRevision = randomUUID();
    const stemId = this.generateId("stem");
    const fileBuffer = await this.readUploadBuffer(file);
    if (fileBuffer.length === 0) throw new BadRequestException("The audio file is empty");

    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: { id: true, artistId: true, status: true },
    });
    if (!release) throw new NotFoundException("Release not found");
    if (release.status !== "ready") {
      throw new ConflictException("Audio can be replaced only before publication, when the release is ready");
    }
    const track = await prisma.track.findUnique({
      where: { id: trackId, releaseId },
      select: { id: true, title: true, position: true },
    });
    if (!track) throw new NotFoundException("Track not found in this release");

    const storage = await this.storageProvider.upload(
      fileBuffer,
      `original_${stemId}_${audioRevision}.${extension}`,
      mimeType,
    );
    const replacementTrack = {
      id: trackId,
      title: track.title,
      position: track.position,
      audioRevision,
      stems: [{
        id: stemId,
        type: "original",
        uri: storage.uri,
        mimeType,
        storageProvider: storage.provider,
      }],
    };

    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${releaseId} FOR UPDATE`;
        const current = await tx.release.findUnique({ where: { id: releaseId }, select: { status: true } });
        if (current?.status !== "ready") {
          throw new ConflictException("This release is no longer available for audio replacement");
        }
        if (!(await hasReleaseManagementAccess(userId, releaseId, "track_audio", tx))) {
          throw new ForbiddenException("You do not have access to replace this release's audio");
        }
        const currentTrack = await tx.track.findUnique({
          where: { id: trackId, releaseId },
          select: { pendingAudioRevision: true },
        });
        if (!currentTrack) throw new NotFoundException("Track not found in this release");
        if (currentTrack.pendingAudioRevision) {
          throw new ConflictException("An audio replacement is already processing for this track");
        }
        const mintedStem = await tx.stem.findFirst({
          where: { trackId, isCurrent: true, nftMint: { isNot: null } },
          select: { id: true },
        });
        if (mintedStem) {
          throw new ConflictException("Audio cannot be replaced after a stem has been minted");
        }
        await tx.track.update({
          where: { id: trackId, releaseId },
          data: {
            pendingAudioRevision: audioRevision,
            audioReplacementStatus: "processing",
            audioReplacementError: null,
            pendingAudioFingerprint: null,
            pendingAudioFingerprintHash: null,
            pendingAudioFingerprintDuration: null,
          },
        });
        await tx.stem.create({
          data: {
            id: stemId,
            trackId,
            type: "original",
            uri: storage.uri,
            storageProvider: storage.provider,
            mimeType,
            audioRevision,
            isCurrent: false,
          },
        });
        // Queue before committing the pending revision. A crash can leave an
        // orphan job, which the revision guard discards, but cannot leave a
        // committed pending attempt with no job to process it.
        if (!this.useSyncProcessing) {
          // The delay exceeds the transaction timeout, so the worker cannot
          // publish a result before the pending revision commits or rolls back.
          await this.stemsQueue.add("process-stems", {
            releaseId,
            artistId: release.artistId,
            tracks: [replacementTrack],
          }, { jobId: `replace_${audioRevision}`, delay: 15_000 });
        }
      }, { timeout: 10_000 });
    } catch (error) {
      await this.storageProvider.delete(storage.uri).catch(() => undefined);
      throw error;
    }

    try {
      if (this.useSyncProcessing) {
        const activation = await this.catalogService.activateAudioReplacement({
          eventName: "stems.processed",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          releaseId,
          artistId: release.artistId,
          audioRevision,
          modelVersion: "test-mock-v1",
          tracks: [{
            ...replacementTrack,
            stems: [
              ...replacementTrack.stems,
              {
                id: this.generateId("stem"),
                type: "vocals",
                uri: storage.uri,
                mimeType,
                storageProvider: storage.provider,
              },
            ],
          }],
        });
        if (!activation.applied) {
          throw new ConflictException(activation.reason || "This audio replacement is no longer active");
        }
      }
    } catch (error) {
      await prisma.track.updateMany({
        where: { id: trackId, pendingAudioRevision: audioRevision },
        data: {
          pendingAudioRevision: null,
          audioReplacementStatus: "failed",
          audioReplacementError: "Could not queue audio processing. Try again.",
          pendingAudioFingerprint: null,
          pendingAudioFingerprintHash: null,
          pendingAudioFingerprintDuration: null,
        },
      });
      throw error;
    }
    return { releaseId, trackId, audioRevision, status: this.useSyncProcessing ? "complete" : "processing" };
  }

  async handleFileUpload(input: {
    artistId?: string;
    userId?: string;
    files: Express.Multer.File[];
    artwork?: Express.Multer.File;
    metadata?: any;
    catalogTrackId?: string;
    sourceType?: string;
  }) {
    // The authenticated user's artist profile is the upload owner. Metadata
    // artist names are credits only; clients must not pick another profile id.
    let artistId = input.artistId;
    let artistDisplayName: string | undefined;
    if (input.userId) {
      const artist = await this.artistService.getProfile(input.userId);
      if (!artist) {
        throw new Error("Could not resolve artist for upload");
      }
      if (artistId && artistId !== artist.id) {
        throw new ForbiddenException("Uploads must use the authenticated user's artist profile");
      }
      artistId = artist.id;
      artistDisplayName = artist.displayName;
    }
    if (!artistId) {
      throw new Error("Could not resolve artist for upload");
    }
    const resolvedArtistId: string = artistId;
    // #2666: no upload before the artist accepts the current participation
    // agreement.
    await assertParticipationAccepted(resolvedArtistId);
    // #2659: accounts that are not yet verified have release and track
    // limits; refuse before anything is stored.
    await assertWithinUploadLimits(resolvedArtistId, Math.max(1, input.files.length));
    if (artistDisplayName && !input.metadata?.primaryArtist?.trim?.()) {
      input.metadata = {
        ...input.metadata,
        primaryArtist: artistDisplayName,
      };
    }

    let sourceTrackDisclosure: {
      level: "NONE" | "PARTLY" | "ALL";
      facets: string[];
      source: AiDisclosureSource;
    } | null = null;

    // If catalogTrackId is provided, fetch the audio from catalog and preserve
    // its persisted disclosure. Reusing catalog audio is not itself evidence
    // that the audio was generated by Resonate.
    if (input.catalogTrackId && input.files.length === 0) {
      const sourceTrack = await prisma.track.findUnique({
        where: { id: input.catalogTrackId },
        select: {
          aiDisclosureLevel: true,
          aiContributionFacets: true,
          aiDisclosureSource: true,
          release: { select: { artistId: true } },
        },
      });
      // Only the caller's own catalog audio can be reused.
      if (!sourceTrack || sourceTrack.release.artistId !== resolvedArtistId) {
        throw new ForbiddenException("Uploads can only reuse audio from your own catalog tracks");
      }
      if (sourceTrack && sourceTrack.aiDisclosureLevel !== "UNDECLARED") {
        sourceTrackDisclosure = {
          level: sourceTrack.aiDisclosureLevel,
          facets: sourceTrack.aiContributionFacets,
          source: normalizeAiDisclosureSource(sourceTrack.aiDisclosureSource),
        };
      }
      const trackStream = await this.catalogService.getTrackStream(input.catalogTrackId, {
        includeRestricted: true,
      });
      if (!trackStream) {
        throw new Error(`Track ${input.catalogTrackId} audio not found in catalog`);
      }
      // Create a synthetic Multer-like file from the catalog data
      const syntheticFile: Express.Multer.File = {
        buffer: trackStream.data,
        originalname: `${input.catalogTrackId}.wav`,
        mimetype: trackStream.mimeType || "audio/wav",
        fieldname: "files",
        encoding: "7bit",
        size: trackStream.data.length,
        stream: null as any,
        destination: "",
        filename: "",
        path: "",
      };
      input.files = [syntheticFile];
    }

    let disclosures: Array<{
      level: "NONE" | "PARTLY" | "ALL";
      facets: string[];
      source: AiDisclosureSource;
    }>;
    try {
      disclosures = input.files.map((_, index) => {
        if (sourceTrackDisclosure) {
          return sourceTrackDisclosure;
        }
        const normalized = normalizeAiDisclosureInput(
          input.metadata?.tracks?.[index]?.aiDisclosure,
        );
        return {
          level: normalized.level as "NONE" | "PARTLY" | "ALL",
          facets: normalized.facets,
          source: "artist" as const,
        };
      });
    } catch (error) {
      if (error instanceof AiDisclosureValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    // #2669: optional composition details per track, checked before any
    // audio is stored so a bad work code or share total fails the upload early.
    const compositions = input.files.map((_, index) =>
      parseCompositionOrThrow(input.metadata?.tracks?.[index]?.composition),
    );

    const mm = await import("music-metadata");
    const releaseId = this.generateId("rel");

    // Prepare artwork
    let artworkUrl: string | undefined;
    let artworkData: Buffer | undefined;
    let artworkMimeType: string | undefined;

    if (input.artwork) {
      const validatedArtwork = validateArtworkUpload(input.artwork, { field: "Artwork" });
      artworkData = input.artwork.buffer;
      artworkMimeType = validatedArtwork.mimeType;
      artworkUrl = `/catalog/releases/${releaseId}/artwork`;
    }

    const tracks: any[] = [];
    let extractedReleaseLabel: string | undefined;
    let extractedReleaseDate: string | undefined;

    for (const [index, file] of input.files.entries()) {
      const trackId = this.generateId("trk");
      const stemId = this.generateId("stem");
      const trackMeta = input.metadata?.tracks?.[index];

      // Extraction metadata from buffer
      let durationSeconds: number | undefined;
      let extractedTitle: string | undefined;
      let extractedArtist: string | undefined;
      const fileBuffer = await this.readUploadBuffer(file);

      try {
        const metadata = file.path
          ? await mm.parseFile(file.path)
          : await mm.parseBuffer(fileBuffer, { mimeType: file.mimetype });
        durationSeconds = metadata.format.duration;
        extractedTitle = metadata.common.title;
        extractedArtist = metadata.common.artist;

        // Try to get release-level info from first track if not provided
        if (index === 0) {
          extractedReleaseLabel = metadata.common.label?.[0];
          extractedReleaseDate = metadata.common.date ? new Date(metadata.common.date).toISOString() : undefined;
        }
      } catch {
        console.warn("[Ingestion] Failed to parse metadata for uploaded track");
      }

      // Intelligent filename parsing fallback
      if (!extractedTitle) {
        const fileName = file.originalname.split('.')[0];
        extractedTitle = fileName;
        if (fileName.includes(" - ")) {
          const parts = fileName.split(" - ");
          extractedArtist = parts[0].trim();
          extractedTitle = parts[1].trim();
        }
      }

      // Upload original stem to storage provider immediately
      let storageResult;
      try {
        storageResult = await this.storageProvider.upload(
          fileBuffer,
          `original_${stemId}.${file.originalname.split('.').pop() || 'mp3'}`,
          file.mimetype
        );
      } catch (err) {
        console.error(`[Ingestion] Failed to upload original stem ${stemId} to storage:`, err);
      }

      const publicUri = storageResult?.uri || `/catalog/stems/${stemId}/blob`;

      tracks.push({
        id: trackId,
        title: trackMeta?.title || extractedTitle,
        artist: resolveTrackArtist(trackMeta, input.metadata?.primaryArtist, extractedArtist, extractedTitle),
        position: index + 1,
        explicit: trackMeta?.explicit ?? false,
        isrc: trackMeta?.isrc,
        composition: compositions[index] ?? undefined,
        aiDisclosure: {
          ...disclosures[index],
        },
        stems: [{
          id: stemId,
          uri: publicUri,
          storageProvider: storageResult?.provider || 'local',
          // The uploaded file is the track's mix whatever it is called: a song
          // named "Bass Culture.flac" is not a bass part, and its official
          // parts are checked against it.
          type: "ORIGINAL",
          // HTTP multipart uploads are path-backed in production. Keep the
          // current file available for synchronous test processing, but do not
          // retain an album of buffers in the production request object.
          data: file.path && !this.useSyncProcessing ? undefined : fileBuffer,
          mimeType: file.mimetype,
          durationSeconds: durationSeconds,
        }]
      });
    }

    // Merge metadata
    const finalMetadata = {
      ...input.metadata,
      label: input.metadata?.label || extractedReleaseLabel,
      releaseDate: input.metadata?.releaseDate || extractedReleaseDate,
      tracks: tracks.map((t: any) => ({
        ...t,
        stems: t.stems.map((s: any) => ({
          ...s,
          data: undefined, // Don't log buffers
          buffer: undefined, // Type compatibility
        }))
      }))
    };

    // 1. Emit Uploaded
    this.eventBus.publish({
      eventName: "stems.uploaded",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId,
      artistId: resolvedArtistId,
      checksum: "completed",
      sourceType: input.sourceType || "direct_upload",
      artworkData,
      artworkMimeType,
      metadata: finalMetadata,
    });

    console.log(`[Ingestion] Emitted stems.uploaded for ${releaseId}. Buffers nuked in metadata for logging safety.`);

    // 2. Process stems
    if (this.useSyncProcessing) {
      // In test mode, emit mock stems.processed immediately (skip actual Demucs processing)
      console.log(`[Ingestion] Test mode: emitting mock stems.processed for ${releaseId}`);
      const mockProcessedTracks = tracks.map((track: any) => ({
        id: track.id,
        title: track.title,
        artist: track.artist,
        position: track.position,
        stems: track.stems.map((stem: any) => ({
          ...stem,
          data: stem.data, // Keep the original data for tests
          uri: `mock://stems/${stem.id}`,
          storageProvider: "local",
          isEncrypted: false,
        })),
      }));
      this.eventBus.publish({
        eventName: "stems.processed",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        releaseId,
        artistId: resolvedArtistId,
        modelVersion: "test-mock-v1",
        tracks: mockProcessedTracks as any,
      });
      return { releaseId, status: "processing" };
    }

    // Production: queue for async processing via BullMQ
    // CRITICAL: Strip Buffer data from job payload to avoid JSON serialization failures
    // (BullMQ can't serialize payloads > ~512MB, and albums with many tracks blow this limit)
    // The processor will fetch audio data from the storage URIs instead.
    const serializableTracks = tracks.map((track: any) => ({
      ...track,
      stems: track.stems.map((stem: any) => ({
        ...stem,
        data: undefined, // Remove Buffer - it's already uploaded to storage
      })),
    }));

    await this.waitForCatalogRecords(
      releaseId,
      tracks.map((track: any) => track.id),
    );
    await this.stemsQueue.add("process-stems", { releaseId, artistId: resolvedArtistId, tracks: serializableTracks });

    // Persist the release-level processing status before the HTTP response so the frontend
    // sees an active release immediately after upload. Tracks stay pending until the async
    // Pub/Sub handoff succeeds in StemsProcessor.
    try {
      const MAX_RETRIES = 10;
      const RETRY_DELAY = 300;
      let releaseFound = false;

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const existing = await prisma.release.findUnique({
          where: { id: releaseId },
          select: { id: true },
        });
        if (existing) {
          await prisma.release.update({
            where: { id: releaseId },
            data: { status: "processing" },
          });
          releaseFound = true;
          break;
        }
        console.warn(`[Ingestion] Release ${releaseId} not in DB yet (attempt ${attempt}/${MAX_RETRIES}), waiting ${RETRY_DELAY}ms...`);
        await new Promise((r) => setTimeout(r, RETRY_DELAY));
      }

      if (!releaseFound) {
        console.warn(`[Ingestion] Release ${releaseId} never appeared after ${MAX_RETRIES} attempts — status not updated`);
      }
      if (releaseFound) {
        console.log(`[Ingestion] Updated release ${releaseId} to 'processing'; tracks remain pending until worker handoff succeeds`);
      }
    } catch (err: any) {
      console.warn(`[Ingestion] Failed to update processing status: ${err?.message}`);
    }

    return { releaseId, status: "processing" };
  }

  async handleProgress(releaseId: string, trackId: string, progress: number, audioRevision?: string) {
    const replacement = !!audioRevision;
    const heartbeatUpdate = await prisma.track.updateMany({
      where: {
        id: trackId,
        releaseId,
        ...(replacement
          ? { pendingAudioRevision: audioRevision, audioReplacementStatus: { in: [...ACTIVE_PROCESSING_STAGES, "processing"] }, release: { status: "ready" } }
          : { processingStatus: { in: [...ACTIVE_PROCESSING_STAGES] }, release: { status: "processing" } }),
      },
      data: { lastProgressAt: new Date() },
    }).catch((err) => {
      console.warn(`[Ingestion] Failed to update progress heartbeat for ${trackId}: ${err}`);
      return { count: 0 };
    });

    if (!heartbeatUpdate || heartbeatUpdate.count === 0) {
      console.warn(
        `[Ingestion] Ignoring progress heartbeat for inactive or mismatched track ${trackId} on release ${releaseId}`,
      );
      return { ok: false, ignored: true };
    }

    this.eventBus.publish({
      eventName: "stems.progress" as any,
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId,
      trackId,
      audioRevision,
      progress,
    });
    console.log(`[Ingestion] Progress for ${trackId}: ${progress}%`);
    return { ok: true };
  }

  async processStemsJob(input: { releaseId: string; artistId: string; tracks: any[] }) {
    console.log(`[Ingestion] Starting real stem processing for release ${input.releaseId}`);

    // Guard: check if release is already ready (stems already processed)
    const currentRelease = await this.catalogService.getRelease(input.releaseId, {
      includeRestricted: true,
    });
    const isReplacement = input.tracks.some((track) => !!track.audioRevision);
    if (currentRelease && currentRelease.status === 'ready' && !isReplacement) {
      console.log(`[Ingestion] Release ${input.releaseId} is already ready, skipping stem processing`);
      return;
    }

    // Fetch artist profile to get the wallet address for encryption
    const artistProfile = await this.artistService.findById(input.artistId);
    const encryptionAddress = artistProfile?.payoutAddress || input.artistId; // Fallback to ID if address not found (though unlikely for valid artists)

    const processedTracks = [];
    let separationModel: string = DEFAULT_SEPARATION_MODEL;
    const MAX_RETRIES = 3;

    // Process tracks one by one for worker stability
    for (const track of input.tracks) {
      // Yield event loop to allow heartbeats (important for large files)
      await new Promise(resolve => setImmediate(resolve));

      // Guard: skip tracks that already have processed stems (more than just the original)
      const existingTrack = currentRelease?.tracks?.find((t: any) => t.id === track.id);
      if (track.audioRevision) {
        const pending = await prisma.track.findUnique({
          where: { id: track.id, releaseId: input.releaseId },
          select: { pendingAudioRevision: true, release: { select: { status: true } } },
        });
        if (!pending || pending.pendingAudioRevision !== track.audioRevision || pending.release.status !== "ready") {
          console.warn(`[Ingestion] Ignoring stale audio revision for track ${track.id}`);
          continue;
        }
      } else if (existingTrack?.stems && existingTrack.stems.length > 1) {
        console.log(`[Ingestion] Track ${track.id} already has ${existingTrack.stems.length} stems, skipping`);
        continue;
      }

      let attempt = 0;
      let lastError = null;

      // Emit 'separating' stage when starting to process this track
      await this.emitTrackStage(input.releaseId, track.id, 'separating', undefined, track.audioRevision);

      while (attempt < MAX_RETRIES) {
        try {
          const originalStem = track.stems[0];
          if (!originalStem) break;

          // Get audio data - either from job payload or fetch from storage URI
          let audioBuffer: Buffer;
          if (originalStem.data) {
            // Crucial: BullMQ (JSON) converts Buffers to {type: 'Buffer', data: []}
            // We must convert it back to a real Buffer or Prisma will blow the stack
            if (!(originalStem.data instanceof Buffer)) {
              audioBuffer = Buffer.from(originalStem.data);
            } else {
              audioBuffer = originalStem.data;
            }
          } else if (originalStem.uri) {
            // Data stripped from job payload - fetch from storage URI
            console.log(`[Ingestion] Fetching audio from storage for track ${track.id}: ${originalStem.uri}`);
            const fetchedData = await this.storageProvider.download(originalStem.uri);
            if (!fetchedData) {
              throw new Error(`Failed to fetch audio from storage: ${originalStem.uri}`);
            }
            audioBuffer = fetchedData;
          } else {
            console.warn(`[Ingestion] Track ${track.id} has no data or URI, skipping`);
            break;
          }

          const formData = new FormData();
          // Convert Buffer to Uint8Array for Blob compatibility (TS strictness)
          const blob = new Blob([new Uint8Array(audioBuffer)], { type: originalStem.mimeType });
          formData.append("file", blob, `track_${track.id}.wav`);

          console.log(`[Ingestion] Sending track ${track.id} to Demucs worker...`);
          // Use custom undici Agent to override the default headersTimeout (300s).
          // Without this, long-running Demucs separations hit UND_ERR_HEADERS_TIMEOUT
          // before the 10-minute AbortSignal fires.
          const demucsAgent = new Agent({
            headersTimeout: 600_000,  // 10 minutes — matches AbortSignal
            bodyTimeout: 0,           // unlimited — response body can be large
          });
          const demucsBaseUrl = process.env.DEMUCS_WORKER_URL || 'http://localhost:8000';
          // Pass callback_url so the worker POSTs progress updates to /ingestion/progress/{releaseId}/{trackId}
          const callbackUrl = process.env.BACKEND_URL || 'http://host.docker.internal:3000';
          const separateUrl = `${demucsBaseUrl}/separate/${input.releaseId}/${track.id}?callback_url=${encodeURIComponent(callbackUrl)}`
            + (track.audioRevision ? `&audioRevision=${encodeURIComponent(track.audioRevision)}` : "");
          const response = await fetch(separateUrl, {
            method: "POST",
            body: formData,
            signal: AbortSignal.timeout(600_000), // 10 minutes
            // @ts-ignore — Node fetch accepts dispatcher but TS doesn't know about it
            dispatcher: demucsAgent,
          });

          if (!response.ok) {
            throw new Error(`Demucs worker returned ${response.status}`);
          }

          const result = await response.json() as { stems: Record<string, string>; separationModel?: string; audioRevision?: string };
          if (track.audioRevision && result.audioRevision !== track.audioRevision) {
            throw new Error("Demucs returned an audio revision that does not match this replacement");
          }
          separationModel = separationModelFrom(result.separationModel);
          const stems = [];

          // 1. Process and upload the Original Stem first
          // If already uploaded (production), reuse URI. Otherwise (mock) it might be different.
          let finalOriginalUri = originalStem.uri;
          let finalOriginalProvider = originalStem.storageProvider || 'local';

          if (originalStem.data && (!originalStem.uri || originalStem.uri.includes('localhost:3000'))) {
            // Re-upload only if we have the buffer (sync/test mode) AND the URI is a local placeholder
            const originalStorage = await this.storageProvider.upload(
              originalStem.data,
              `original_${track.id}_${track.audioRevision || "initial"}.mp3`,
              originalStem.mimeType,
            );
            finalOriginalUri = originalStorage.uri;
            finalOriginalProvider = originalStorage.provider;
          }
          // Otherwise, keep the existing URI — the original was already uploaded during handleFileUpload

          stems.push({
            ...originalStem,
            uri: finalOriginalUri,
            storageProvider: finalOriginalProvider,
            isEncrypted: false, // Original is usually public for discovery
          });

          // Emit 'encrypting' stage before processing AI-generated stems
          await this.emitTrackStage(input.releaseId, track.id, 'encrypting', undefined, track.audioRevision);

          // 2. Process, Encrypt, and Upload the AI-generated Stems
          for (const [type, relativePath] of Object.entries(result.stems)) {
            // Worker-reported path — containment (sweep from #1189 review).
            const absolutePath = resolveContainedPath(
              join(process.cwd(), "uploads", "stems"),
              relativePath,
            );
            if (absolutePath && existsSync(absolutePath)) {
              let data: Buffer = readFileSync(absolutePath);
              const stemId = this.generateId("stem");

              let isEncrypted = false;
              let encryptionMetadata: string | null = null;

              // Encrypt stems - skipped if ENCRYPTION_ENABLED=false or provider returns null
              try {
                const encryptionContext = {
                  contentId: stemId,
                  ownerAddress: encryptionAddress,
                  allowedAddresses: [], // Future: Add NFT holders, collaborators, etc.
                };

                const encrypted = await this.encryptionService.encrypt(data, encryptionContext);
                if (encrypted) {
                  data = Buffer.from(encrypted.encryptedData);
                  encryptionMetadata = encrypted.metadata;
                  isEncrypted = true;
                  console.log(`[Ingestion] Encrypted stem ${stemId} with provider: ${encrypted.provider}`);
                }
                // If encrypted is null, encryption is disabled - data stays plaintext
              } catch (encErr) {
                console.warn(`[Ingestion] Encryption failed for ${type}, falling back to plaintext:`, encErr);
              }

              const media = separatedStemMedia(relativePath);
              const storage = await this.storageProvider.upload(data, `${stemId}.${media.extension}`, media.mimeType);

              stems.push({
                id: stemId,
                uri: storage.uri,
                type: type,
                // NOTE: Removed 'data' buffer from event - already uploaded to storage at 'uri'
                // Passing Buffer in events causes Prisma formatting stack overflow on large files
                mimeType: media.mimeType,
                durationSeconds: originalStem.durationSeconds,
                isEncrypted,
                encryptionMetadata,
                storageProvider: storage.provider,
              });
            }
          }

          processedTracks.push({
            id: track.id,
            title: track.title,
            artist: track.artist,
            position: track.position,
            stems: stems,
          });

          // Emit 'complete' stage for this track
          if (!track.audioRevision) {
            await this.emitTrackStage(input.releaseId, track.id, 'complete');
          }

          break; // Success
        } catch (err) {
          console.error(`[Ingestion] Attempt ${attempt + 1}/${MAX_RETRIES} failed for track ${track.id}:`, err);
          attempt++;
          lastError = err;
          if (attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, 2000 * attempt));
          }
        }
      }
    }

    if (processedTracks.length > 0) {
      // Final yield before publishing large event
      await new Promise(resolve => setImmediate(resolve));

      const processedEvent = {
        eventName: "stems.processed",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        releaseId: input.releaseId,
        artistId: input.artistId,
        audioRevision: input.tracks[0]?.audioRevision,
        modelVersion: separationModel,
        tracks: processedTracks as any,
      } as const;
      if (isReplacement) {
        await this.catalogService.activateAudioReplacement(processedEvent);
      } else {
        this.eventBus.publish(processedEvent);
      }
    } else {
      const errorMsg = `Failed to process any tracks for release ${input.releaseId}`;
      console.error(`[Ingestion] ${errorMsg}`);

      if (isReplacement) {
        const track = input.tracks[0];
        await this.failAudioReplacement(input.releaseId, track.id, track.audioRevision, errorMsg);
      } else {
        this.markReleaseFailed(input.releaseId, input.artistId, errorMsg);
      }

      throw new Error(errorMsg);
    }
  }

  async enqueueUpload(input: {
    artistId: string;
    userId?: string;
    fileUris: string[];
    metadata?: any;
  }) {
    // As in handleFileUpload: the caller's own artist profile owns the upload.
    if (input.userId) {
      const artist = await this.artistService.getProfile(input.userId);
      if (!artist) {
        throw new ForbiddenException("An artist profile is required to upload");
      }
      if (input.artistId && input.artistId !== artist.id) {
        throw new ForbiddenException("Uploads must use the authenticated user's artist profile");
      }
      input = { ...input, artistId: artist.id };
    }
    if (!input.artistId) {
      throw new BadRequestException("artistId is required");
    }
    if (!Array.isArray(input.fileUris) || !input.fileUris.every((uri) => typeof uri === "string")) {
      throw new BadRequestException("fileUris must be an array of strings");
    }
    const trackId = this.generateId("trk");
    const record: UploadRecord = {
      trackId,
      artistId: input.artistId,
      fileUris: input.fileUris,
      status: "queued",
      metadata: input.metadata,
    };
    this.uploads.set(trackId, record);
    this.eventBus.publish({
      eventName: "stems.uploaded",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId: trackId,
      artistId: input.artistId,
      checksum: "pending",
      metadata: {
        ...input.metadata,
        tracks: [{
          title: input.metadata?.releaseTitle || "Unknown Track",
          artist: input.metadata?.primaryArtist,
          position: 1,
          stems: input.fileUris.map(uri => ({
            id: this.generateId("stem"),
            uri,
            type: "ORIGINAL",
            durationSeconds: 241
          }))
        }]
      },
    });
    void this.processUpload(trackId);
    return { trackId, status: record.status };
  }

  getStatus(trackId: string) {
    const record = this.uploads.get(trackId);
    if (!record) {
      return { trackId, status: "failed" as UploadStatus, error: "Not found" };
    }
    return { trackId, status: record.status, stems: record.stems ?? [] };
  }

  private async processUpload(trackId: string) {
    const record = this.uploads.get(trackId);
    if (!record) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
    record.status = "processing";
    const stems = record.fileUris.map((uri) => ({
      id: this.generateId("stem"),
      uri: uri.startsWith("http") ? uri : "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
      type: this.inferStemType(uri),
      durationSeconds: 241,
    }));
    record.stems = stems;
    this.eventBus.publish({
      eventName: "stems.processed",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId: record.trackId,
      artistId: record.artistId,
      modelVersion: "mock-v1",
      tracks: [{
        id: record.trackId,
        title: record.metadata?.releaseTitle || "Unknown Track",
        artist: record.metadata?.primaryArtist,
        position: 1,
        stems: stems.map(s => ({ ...s, mimeType: "audio/mpeg" }))
      }]
    });
    record.status = "complete";
  }

  /**
   * Public accessor for the storage provider upload.
   * Used by StemsProcessor to upload originals before publishing Pub/Sub jobs.
   */
  async uploadToStorage(data: Buffer, filename: string, mimeType: string) {
    return this.storageProvider.upload(data, filename, mimeType);
  }

  private async readUploadBuffer(file: Express.Multer.File): Promise<Buffer> {
    return readIngestionUploadBuffer(file);
  }

  private generateId(prefix: string) {
    return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  }

  private async waitForCatalogRecords(releaseId: string, trackIds: string[]) {
    const MAX_RETRIES = 10;
    const RETRY_DELAY = 300;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const release = await prisma.release.findUnique({
        where: { id: releaseId },
        select: {
          id: true,
          tracks: {
            select: {
              id: true,
              stems: { select: { id: true } },
            },
          },
        },
      });

      const hasAllTracks = trackIds.every((trackId) =>
        release?.tracks.some((track) => track.id === trackId),
      );
      const hasOriginalStems = trackIds.every((trackId) => {
        const track = release?.tracks.find((candidate) => candidate.id === trackId);
        return (track?.stems.length ?? 0) > 0;
      });

      if (release && hasAllTracks && hasOriginalStems) {
        return;
      }

      console.warn(
        `[Ingestion] Release ${releaseId} catalog rows not ready yet ` +
        `(attempt ${attempt}/${MAX_RETRIES}), waiting ${RETRY_DELAY}ms...`,
      );
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    }

    console.warn(
      `[Ingestion] Release ${releaseId} catalog rows were not fully ready before queueing stems job`,
    );
  }

  private async emitTrackStage(
    releaseId: string,
    trackId: string,
    stage: 'pending' | 'separating' | 'encrypting' | 'storing' | 'complete' | 'failed',
    error?: string | null,
    audioRevision?: string,
  ) {
    // Persist the status to database so it's available on page load
    // Retry logic to handle race condition where Track record may not exist yet
    const MAX_RETRIES = 5;
    const RETRY_DELAY = 500;
    const now = new Date();

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        if (audioRevision) {
          const result = await prisma.track.updateMany({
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
          if (result.count === 0) {
            console.warn(`[Ingestion] Ignoring stale ${stage} update for audio revision ${audioRevision}`);
          }
          return;
        }
        const result = await prisma.track.updateMany({
          where: { id: trackId },
          data: {
            processingStatus: stage,
            processingError: stage === "failed" ? (error || "Processing failed") : null,
            processingStartedAt: stage === "separating" ? now : undefined,
            lastProgressAt: ACTIVE_PROCESSING_STAGES.has(stage) ? now : undefined,
          }
        });

        if (result.count === 0) {
          console.warn(`[Ingestion] Ignoring late ${stage} update for missing track ${trackId}`);
          return;
        }
        break; // Success
      } catch (err: any) {
        // P2025 = Record not found (Prisma error code)
        if (err?.code === 'P2025' && attempt < MAX_RETRIES) {
          console.warn(`[Ingestion] Track ${trackId} not found yet (attempt ${attempt}/${MAX_RETRIES}), retrying in ${RETRY_DELAY}ms...`);
          await new Promise(r => setTimeout(r, RETRY_DELAY));
        } else {
          console.error(`[Ingestion] Failed to update track ${trackId} status to ${stage}:`, err);
          break;
        }
      }
    }

    // Emit WebSocket event for real-time updates
    this.eventBus.publish({
      eventName: "catalog.track_status",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId,
      trackId,
      status: stage,
      ...(stage === "failed" && error ? { error } : {}),
    } as any);
    console.log(`[Ingestion] Track ${trackId} stage: ${stage}`);
  }

  async failAudioReplacement(releaseId: string, trackId: string, audioRevision: string, error: string) {
    console.error(`[Ingestion] Audio replacement failed for ${trackId}: ${error}`);
    await prisma.track.updateMany({
      where: { id: trackId, releaseId, pendingAudioRevision: audioRevision },
      data: {
        pendingAudioRevision: null,
        audioReplacementStatus: "failed",
        audioReplacementError: "Audio processing failed. The existing audio remains available.",
        pendingAudioFingerprint: null,
        pendingAudioFingerprintHash: null,
        pendingAudioFingerprintDuration: null,
      },
    });
  }

  async retryRelease(releaseId: string, requesterUserId: string) {
    console.log(`[Ingestion] Retrying release ${releaseId}`);

    // 1. Fetch release details from Catalog
    const release = await this.catalogService.getRelease(releaseId, {
      includeRestricted: true,
    });
    if (!release) {
      throw new Error(`Release ${releaseId} not found`);
    }
    if (!requesterUserId || !(await hasReleaseManagementAccess(requesterUserId, releaseId, "catalog_owner"))) {
      throw new UnauthorizedException("Not authorized to retry this release");
    }

    const hasSeparatedStems = release.tracks.some((track) =>
      track.stems.some((stem: any) => !SOURCE_STEM_TYPES.has(String(stem.type || "").toLowerCase())),
    );

    if ((release.status === 'ready' || release.status === 'published') && hasSeparatedStems) {
      console.log(`[Ingestion] Release ${releaseId} already has separated stems, skipping retry`);
      return { success: true, message: 'Release already has separated stems', releaseId };
    }

    // 2. Re-emit Uploaded event to reset status to processing
    // We map the tracks back to the format expected by the event
    const tracksWithData = await Promise.all(release.tracks.map(async (t) => {
      const originalStem = t.stems.find((s: any) =>
        SOURCE_STEM_TYPES.has(String(s.type || "").toLowerCase()),
      );
      if (!originalStem) return null;

      const dbStem = await this.catalogService.getStemBlob(originalStem.id, {
        includeRestricted: true,
      });
      let buffer: Buffer;

      if (dbStem && dbStem.data) {
        buffer = dbStem.data;
      } else {
        console.error(`[Ingestion] Could not re-hydrate data for stem ${originalStem.id}`);
        return null;
      }

      return {
        ...t,
        stems: [{
          ...originalStem,
          data: buffer
        }]
      };
    }));

    const validTracks = tracksWithData.filter((t): t is any => t !== null);

    if (validTracks.length === 0) {
      throw new Error(`Could not re-hydrate any tracks for release ${releaseId}`);
    }

    // 3. Re-emit Uploaded event to reset status to processing
    this.eventBus.publish({
      eventName: "stems.uploaded",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId: release.id,
      artistId: release.artistId,
      checksum: "retry",
      sourceType: release.type === "ai_generated" ? "ai_generated" : release.rightsSourceType || undefined,
      metadata: {
        title: (release as any).title || "Unknown",
        type: release.type,
        primaryArtist: release.primaryArtist ?? undefined,
        featuredArtists: release.featuredArtists ? String(release.featuredArtists).split(",").map((artist) => artist.trim()).filter(Boolean) : undefined,
        genre: release.genre ?? undefined,
        label: release.label ?? undefined,
        releaseDate: release.releaseDate ? new Date(release.releaseDate).toISOString() : undefined,
        explicit: release.explicit,
        tracks: validTracks.map(t => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          position: t.position,
          explicit: t.explicit,
          stems: t.stems.map((s: any) => ({
            id: s.id,
            uri: s.uri,
            type: s.type,
            storageProvider: s.storageProvider,
            durationSeconds: s.durationSeconds,
          }))
        }))
      }
    });

    // 4. Re-queue for processing
    await this.stemsQueue.add(
      "process-stems",
      {
        releaseId: release.id,
        artistId: release.artistId,
        tracks: validTracks,
      },
      {
        jobId: release.id,
        removeOnComplete: true,
        attempts: 1,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
      }
    );

    return { success: true, releaseId };
  }

  async cancelProcessing(releaseId: string, requesterUserId: string) {
    // Check before touching the queue or publishing a failure event. A JWT
    // alone does not authorize cancellation of another account's upload.
    if (!requesterUserId || !(await hasReleaseManagementAccess(requesterUserId, releaseId, "catalog_owner"))) {
      throw new UnauthorizedException("Not authorized to cancel this release");
    }
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: { artistId: true, status: true },
    });
    if (!release || release.status !== "processing") {
      throw new BadRequestException("Only a processing release can be cancelled");
    }
    console.log(`[Ingestion] Cancelling processing for release ${releaseId}`);

    // 1. Remove any waiting/delayed jobs for this release from the BullMQ queue
    const waitingJobs = await this.stemsQueue.getJobs(['waiting', 'delayed', 'active']);
    for (const job of waitingJobs) {
      if (job.data?.releaseId === releaseId) {
        try {
          await job.remove();
          console.log(`[Ingestion] Removed job ${job.id} for release ${releaseId}`);
        } catch (err) {
          // Job might be active and can't be removed — that's ok, we'll mark it failed
          console.warn(`[Ingestion] Could not remove job ${job.id}:`, err);
        }
      }
    }

    // 2. Emit stems.failed event so catalog service updates DB status
    this.markReleaseFailed(releaseId, release.artistId, "Processing cancelled by user");

    return { success: true, message: "Processing cancelled" };
  }

  markReleaseFailed(releaseId: string, artistId: string, error: string) {
    this.eventBus.publish({
      eventName: "stems.failed",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      releaseId,
      artistId,
      error,
    });
  }

  private inferStemType(uri: string) {
    const normalized = uri.toLowerCase();
    if (normalized.includes("drum")) return "drums";
    if (normalized.includes("vocal")) return "vocals";
    if (normalized.includes("bass")) return "bass";
    if (normalized.includes("piano")) return "piano";
    if (normalized.includes("guitar")) return "guitar";
    return "ORIGINAL";
  }
}
