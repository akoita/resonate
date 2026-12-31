import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { PubSub, Topic } from "@google-cloud/pubsub";
import { GoogleAuth } from "google-auth-library";
import { isPubSubPermissionDenied, resolvePubSubRuntimeConfig } from "./pubsub-runtime";

/**
 * Message published to the `stem-separate` topic.
 * The worker pulls this, runs Demucs, and publishes results.
 */
export interface StemSeparateMessage {
  jobId: string;
  releaseId: string;
  artistId: string;
  trackId: string;
  /** Identifies a same-track replacement attempt; omitted for legacy ingestion. */
  audioRevision?: string;
  trackTitle?: string;
  trackPosition?: number;
  originalStemUri: string;
  mimeType: string;
  /** Backend URL for progress HTTP callbacks during processing */
  callbackUrl?: string;
  /** Original stem metadata for re-assembly after separation */
  originalStemMeta?: {
    id?: string;
    uri?: string;
    durationSeconds?: number;
    mimeType?: string;
    storageProvider?: string;
  };
}

/**
 * Message published to the `stem-results` topic by the worker.
 * The backend subscribes and runs encryption + persistence.
 */
export interface StemResultMessage {
  jobId: string;
  releaseId: string;
  artistId: string;
  trackId: string;
  /** Passed through from the separation job when replacing an existing track. */
  audioRevision?: string;
  trackTitle?: string;
  trackPosition?: number;
  status: "completed" | "quarantined" | "failed";
  /** GCS URIs for each separated stem type */
  stems?: Record<string, string>;
  /** Model that separated the stems; older workers omit it. */
  separationModel?: string;
  /**
   * Measured musical features per stem type (#1184). Optional for rollout
   * compatibility: old workers omit it, and a per-stem extraction failure
   * sends null for that stem.
   */
  stemFeatures?: Record<string, unknown | null>;
  error?: string;
  reason?: string;
  /** Passed through from the original job */
  originalStemMeta?: {
    id?: string;
    uri?: string;
    durationSeconds?: number;
    mimeType?: string;
    storageProvider?: string;
  };
}

/**
 * Analysis-only message published to the same `stem-separate` topic (#2013).
 * The worker measures audio features for each stem and publishes a
 * {@link StemAnalysisResultMessage}; it never runs separation for these.
 */
export interface StemAnalyzeMessage {
  kind: "analyze";
  /** `analyze_<epochMs>_<8 hex>`; the `analyze_` prefix routes the result. */
  jobId: string;
  /** 1-50 stems per message. */
  stems: Array<{
    stemId: string;
    /** Worker-fetchable, as for separation's `originalStemUri`. */
    uri: string;
    mimeType: string;
  }>;
}

/**
 * Analysis result published to the `stem-results` topic by the worker (#2013).
 * Per-stem failures carry `features: null` plus a short `error`; a
 * whole-message failure has `status: "failed"` and no `results`.
 */
export interface StemAnalysisResultMessage {
  kind: "analysis";
  jobId: string;
  status: "completed" | "failed";
  results?: Array<{
    stemId: string;
    features: unknown | null;
    error?: string;
  }>;
  error?: string;
}

const TOPIC_SEPARATE = "stem-separate";
const TOPIC_RESULTS = "stem-results";
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

@Injectable()
export class StemPubSubPublisher implements OnModuleInit {
  private readonly logger = new Logger(StemPubSubPublisher.name);
  private pubsub!: PubSub;
  private separateTopic!: Topic;
  private resultsTopic!: Topic;

  async onModuleInit() {
    const runtime = await resolvePubSubRuntimeConfig();
    if (!runtime.enabled) {
      this.logger.warn(`Pub/Sub publisher disabled. ${runtime.reason || "No runtime config available."}`);
      return;
    }

    const projectId = runtime.projectId;
    this.pubsub = projectId ? new PubSub({ projectId }) : new PubSub();
    this.logger.log(
      `PubSub initialized with project: ${projectId || "ADC default"}, emulator: ${process.env.PUBSUB_EMULATOR_HOST || 'NOT SET'}`,
    );
    this.separateTopic = this.pubsub.topic(TOPIC_SEPARATE);
    this.resultsTopic = this.pubsub.topic(TOPIC_RESULTS);

    // Ensure topics exist (idempotent)
    try {
      const [sepExists] = await this.separateTopic.exists();
      if (!sepExists) {
        await this.pubsub.createTopic(TOPIC_SEPARATE);
        this.logger.log(`Created Pub/Sub topic: ${TOPIC_SEPARATE}`);
      }

      const [resExists] = await this.resultsTopic.exists();
      if (!resExists) {
        await this.pubsub.createTopic(TOPIC_RESULTS);
        this.logger.log(`Created Pub/Sub topic: ${TOPIC_RESULTS}`);
      }

      // Ensure the worker subscription exists on the separate topic
      const workerSubName = 'stem-separate-worker';
      const workerSub = this.pubsub.subscription(workerSubName);
      const [workerSubExists] = await workerSub.exists();
      if (!workerSubExists) {
        await this.separateTopic.createSubscription(workerSubName, {
          ackDeadlineSeconds: 600,  // 10min — stem separation is slow
        });
        this.logger.log(`Created Pub/Sub subscription: ${workerSubName}`);
      }
    } catch (err) {
      if (isPubSubPermissionDenied(err)) {
        this.logger.log("Pub/Sub topics are managed outside the app (no permission to look them up); using them as they are");
      } else {
        // In emulator mode or if topics already exist, this is expected
        this.logger.warn(`Pub/Sub topic init (may be expected in emulator): ${err}`);
      }
    }

    this.logger.log("StemPubSubPublisher initialized");
  }

  private cloudRunJobConfig() {
    const projectId = process.env.DEMUCS_CLOUD_RUN_JOB_PROJECT || process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT;
    const region = process.env.DEMUCS_CLOUD_RUN_JOB_REGION;
    const jobName = process.env.DEMUCS_CLOUD_RUN_JOB_NAME;

    if (!projectId || !region || !jobName) {
      return null;
    }

    return { projectId, region, jobName };
  }

  private normalizeAuthHeaders(headers: unknown): Record<string, string> {
    const normalized: Record<string, string> = {};
    if (headers && typeof (headers as any).forEach === "function") {
      (headers as any).forEach((value: string, key: string) => {
        normalized[key] = value;
      });
      return normalized;
    }

    for (const [key, value] of Object.entries((headers ?? {}) as Record<string, unknown>)) {
      normalized[key] = String(value);
    }
    return normalized;
  }

  private async triggerCloudRunJob(jobId: string) {
    const config = this.cloudRunJobConfig();
    if (!config) {
      return;
    }

    const endpoint =
      `https://run.googleapis.com/v2/projects/${encodeURIComponent(config.projectId)}` +
      `/locations/${encodeURIComponent(config.region)}` +
      `/jobs/${encodeURIComponent(config.jobName)}:run`;

    const auth = new GoogleAuth({ scopes: [CLOUD_PLATFORM_SCOPE] });
    const client = await auth.getClient();
    const authHeaders = this.normalizeAuthHeaders(await client.getRequestHeaders(endpoint));
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        ...authHeaders,
        "content-type": "application/json",
      },
      body: "{}",
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Cloud Run Job ${config.jobName} execution failed for ${jobId}: HTTP ${response.status} ${body}`);
    }

    this.logger.log(`Triggered Demucs Cloud Run Job ${config.jobName} for ${jobId}`);
  }

  /**
   * Publish a stem separation job to the `stem-separate` topic.
   * Returns immediately — worker picks it up asynchronously.
   */
  async publishSeparationJob(message: StemSeparateMessage): Promise<string> {
    if (!this.separateTopic) {
      const error =
        "Stem separation worker path unavailable: Pub/Sub publisher is not initialized. " +
        "Set PUBSUB_EMULATOR_HOST for local dev, or provide Application Default Credentials " +
        "via an attached Cloud Run service account, GOOGLE_APPLICATION_CREDENTIALS, " +
        "or `gcloud auth application-default login`.";
      this.logger.error(error);
      throw new Error(error);
    }
    const data = Buffer.from(JSON.stringify(message));
    const messageId = await this.separateTopic.publishMessage({
      data,
      attributes: {
        jobId: message.jobId,
        releaseId: message.releaseId,
        trackId: message.trackId,
      },
    });
    this.logger.log(
      `Published separation job ${message.jobId} (messageId=${messageId}) for track ${message.trackId}`
    );
    await this.triggerCloudRunJob(message.jobId);
    return messageId;
  }

  /** Whether the Pub/Sub separate topic was initialized (job-mode transport). */
  isAvailable(): boolean {
    return !!this.separateTopic;
  }

  /**
   * Publish an analysis-only job (#2013) to the `stem-separate` topic and
   * trigger the Cloud Run Job, exactly like a separation job. Returns once the
   * message is published; results arrive on `stem-results`.
   */
  async publishAnalysisJob(message: StemAnalyzeMessage): Promise<string> {
    if (!this.separateTopic) {
      const error =
        "Stem analysis worker path unavailable: Pub/Sub publisher is not initialized. " +
        "Set PUBSUB_EMULATOR_HOST for local dev, or provide Application Default Credentials " +
        "via an attached Cloud Run service account, GOOGLE_APPLICATION_CREDENTIALS, " +
        "or `gcloud auth application-default login`.";
      this.logger.error(error);
      throw new Error(error);
    }
    const data = Buffer.from(JSON.stringify(message));
    const messageId = await this.separateTopic.publishMessage({
      data,
      attributes: {
        jobId: message.jobId,
        kind: "analyze",
      },
    });
    await this.triggerCloudRunJob(message.jobId);
    this.logger.log(
      `Published analysis job ${message.jobId} (messageId=${messageId}) for ${message.stems.length} stem(s)`,
    );
    return messageId;
  }
}
