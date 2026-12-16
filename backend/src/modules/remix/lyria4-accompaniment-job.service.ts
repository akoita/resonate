import { execFile } from "child_process";
import { InjectQueue } from "@nestjs/bullmq";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Queue } from "bullmq";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "crypto";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { promisify } from "util";
import { prisma } from "../../db/prisma";
import { GenerationCreditsService } from "../credits/generation-credits.service";
import { LEDGER_REASON } from "../credits/metered-actions";
import { resolveCreditedArtistName } from "../shared/artist_attribution";
import { StorageProvider } from "../storage/storage_provider";
import {
  LYRIA4_ACCOMPANIMENT_TRANSPORT,
  validateLyria4ReturnedAudio,
  type Lyria4AccompanimentTransport,
  type Lyria4AccompanimentTransportResponse,
} from "./lyria4-accompaniment.adapter";
import {
  buildReferenceFixturePcmWav,
  compositeIsolatedAccompaniment,
  computeLevelMatchGainDb,
  parsePcm16Wav,
  verifyUnchangedSamplesOutsideEditFades,
  type SamplePreservationReport,
} from "./lyria4-sample-preservation";
import {
  LYRIA4_AUDIO_REFERENCE_MAX_BYTES,
  LYRIA4_AUDIO_REFERENCE_MAX_SECONDS,
  LYRIA4_PILOT_OPERATION,
  LYRIA4_PILOT_PROVIDER,
  type Lyria4PilotEligibilityDecision,
  type Lyria4PilotGrantSnapshot,
} from "./lyria4-pilot-eligibility.policy";
import { Lyria4PilotEligibilityService } from "./lyria4-pilot-eligibility.service";
import { REMIX_GENERATION_QUEUE } from "./remix-project.service";
import { AI_GENERATED_AUDIO_TAGS } from "./remix-watermark";

const execFileAsync = promisify(execFile);

export const LYRIA4_ACCOMPANIMENT_JOB = "lyria4-accompaniment" as const;

/**
 * Shared fail-closed gate (#2980/#2981): blocks publishing, exporting, or
 * requesting sharing approval while a project holds a kept Lyria 4 pilot take.
 */
export async function assertNoKeptLyria4PilotTake(
  projectId: string,
  actionDescription = "published or exported",
): Promise<void> {
  const findFirst = (
    prisma as unknown as {
      lyriaPilotAccompanimentJob?: {
        findFirst?: (args: unknown) => Promise<{ id: string } | null>;
      };
    }
  ).lyriaPilotAccompanimentJob?.findFirst;
  if (!findFirst) return;
  const keptTake = await findFirst({
    where: { remixProjectId: projectId, decisionState: "kept" },
    select: { id: true },
  });
  if (keptTake) {
    throw new ForbiddenException({
      code: "lyria4_pilot_private_only",
      message: `Projects with a kept Lyria 4 private pilot take stay private and cannot be ${actionDescription}.`,
    });
  }
}

export const LYRIA4_QUOTE_TTL_MS = 15 * 60 * 1000;

export type Lyria4AccompanimentJobData = {
  jobId: string;
  remixProjectId: string;
  ownerUserId: string;
  /** Kept in job payload for dispatch only; never persisted or logged. */
  prompt?: string;
};

export type CreateLyria4QuoteInput = {
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
  inputBytes?: number;
};

export type Lyria4QuoteResponse = {
  quoteId: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  grantSnapshot: Lyria4PilotGrantSnapshot;
  expiresAt: string;
  quoteSignature: string;
};

export type EnqueueLyria4JobInput = {
  quoteId: string;
  quoteSignature: string;
  expiresAt: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  userApprovedQuote: boolean;
  idempotencyKey: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
};

export type Lyria4AccompanimentJobView = {
  id: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quoteId: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  status: string;
  attemptCount: number;
  creditStatus: string;
  creditDebitedCents: number;
  creditRefundedCents: number;
  audioAvailable: boolean;
  outputMimeType: string | null;
  outputBytes: number | null;
  outputSha256: string | null;
  outputDurationSeconds: number | null;
  outputIsolationStatus: string | null;
  quarantineReason: string | null;
  lineageEvidence: Prisma.JsonValue | null;
  markingEvidence: Prisma.JsonValue | null;
  failureCode: string | null;
  failureMessage: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  reconciledAt: string | null;
  decisionState: string;
  decidedAt: string | null;
  canMixOverSource: boolean;
  privatePilotOnly: true;
  createdAt: string;
  updatedAt: string;
};

export type Lyria4PreservationVerification = {
  jobId: string;
  sourceOrigin: "stored_stem" | "simulated_fixture";
  levelMatchGainDb: number;
  fadeSeconds: number;
  report: SamplePreservationReport;
};

const TERMINAL_JOB_STATUSES = new Set([
  "completed",
  "cancelled",
  "rejected",
  "revoked",
  "failed",
  "quarantined",
]);

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function extensionForMimeType(mimeType: string): string {
  switch (mimeType) {
    case "audio/mpeg":
      return "mp3";
    case "audio/flac":
      return "flac";
    default:
      return "wav";
  }
}

@Injectable()
export class Lyria4AccompanimentJobService {
  private readonly logger = new Logger(Lyria4AccompanimentJobService.name);

  constructor(
    private readonly eligibilityService: Lyria4PilotEligibilityService,
    private readonly creditsService: GenerationCreditsService,
    private readonly storageProvider: StorageProvider,
    @Inject(LYRIA4_ACCOMPANIMENT_TRANSPORT)
    private readonly transport: Lyria4AccompanimentTransport,
    @InjectQueue(REMIX_GENERATION_QUEUE)
    private readonly generationQueue: Queue<Lyria4AccompanimentJobData>,
  ) {}

  private quoteSigningSecret(): string {
    return (
      process.env.LYRIA_4_QUOTE_SIGNING_SECRET ||
      process.env.JWT_SECRET ||
      "lyria4-pilot-dev-quote-key"
    );
  }

  private signQuote(payload: Omit<Lyria4QuoteResponse, "quoteSignature">): string {
    const canonical = JSON.stringify({
      quoteId: payload.quoteId,
      remixProjectId: payload.remixProjectId,
      sourceTrackId: payload.sourceTrackId,
      sourceVersion: payload.sourceVersion,
      inputHash: payload.inputHash,
      startBar: payload.startBar,
      bars: payload.bars,
      startSeconds: payload.startSeconds,
      durationSeconds: payload.durationSeconds,
      accompanimentRole: payload.accompanimentRole,
      promptHash: payload.promptHash,
      provider: payload.provider,
      operation: payload.operation,
      transportMode: payload.transportMode,
      quotedCostCents: payload.quotedCostCents,
      policyVersion: payload.policyVersion,
      grantId: payload.grantId,
      expiresAt: payload.expiresAt,
    });
    return createHmac("sha256", this.quoteSigningSecret())
      .update(canonical)
      .digest("hex");
  }

  private verifyQuoteSignature(
    payload: Omit<Lyria4QuoteResponse, "quoteSignature">,
    providedSignature: string,
  ): boolean {
    const expected = this.signQuote(payload);
    const actualBuf = Buffer.from(providedSignature, "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (actualBuf.length !== expectedBuf.length) return false;
    return timingSafeEqual(actualBuf, expectedBuf);
  }

  /** Single storage upload point registered in GENERATED_AUDIO_OUTPUT_PATHS. */
  private async storePilotAudio(
    buffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<string> {
    const stored = await this.storageProvider.upload(buffer, filename, mimeType);
    return stored.uri;
  }

  private async loadOwnedProject(userId: string, remixProjectId: string) {
    const project = await prisma.remixProject.findUnique({
      where: { id: remixProjectId },
      select: {
        id: true,
        creatorUserId: true,
        sourceTrackId: true,
        stems: {
          select: { stemId: true },
        },
        sourceTrack: {
          select: {
            id: true,
            title: true,
            artist: true,
            activeAudioRevision: true,
            aiDisclosureLevel: true,
            release: {
              select: {
                id: true,
                title: true,
                primaryArtist: true,
                artist: {
                  select: {
                    id: true,
                    displayName: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!project) {
      throw new NotFoundException(`Remix project ${remixProjectId} not found`);
    }
    if (project.creatorUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the project owner may access private Lyria 4 pilot jobs.",
      });
    }
    return project;
  }

  private validateCommonRangeAndPrompt(input: {
    inputHash: string;
    startBar: number;
    bars: number;
    startSeconds: number;
    durationSeconds: number;
    accompanimentRole: string;
    prompt: string;
  }) {
    if (!/^[a-f0-9]{64}$/i.test(input.inputHash?.trim() ?? "")) {
      throw new BadRequestException("inputHash must be a 64-character SHA-256 hex digest");
    }
    if (!Number.isInteger(input.startBar) || input.startBar < 1) {
      throw new BadRequestException("startBar must be an integer >= 1");
    }
    if (!Number.isInteger(input.bars) || input.bars < 1 || input.bars > 16) {
      throw new BadRequestException("bars must be an integer between 1 and 16");
    }
    if (!Number.isFinite(input.startSeconds) || input.startSeconds < 0) {
      throw new BadRequestException("startSeconds must be >= 0");
    }
    if (
      !Number.isFinite(input.durationSeconds) ||
      input.durationSeconds <= 0 ||
      input.durationSeconds > LYRIA4_AUDIO_REFERENCE_MAX_SECONDS
    ) {
      throw new BadRequestException(
        `durationSeconds must be > 0 and <= ${LYRIA4_AUDIO_REFERENCE_MAX_SECONDS}`,
      );
    }
    if (!input.accompanimentRole?.trim() || input.accompanimentRole.trim().length > 64) {
      throw new BadRequestException("accompanimentRole is required");
    }
    const prompt = input.prompt?.trim() ?? "";
    if (!prompt || prompt.length > 500) {
      throw new BadRequestException("prompt must be between 1 and 500 characters");
    }
  }

  private toJobView(job: {
    id: string;
    remixProjectId: string;
    sourceTrackId: string;
    sourceVersion: string;
    inputHash: string;
    startBar: number;
    bars: number;
    startSeconds: number;
    durationSeconds: number;
    accompanimentRole: string;
    promptHash: string;
    provider: string;
    operation: string;
    transportMode: string;
    quoteId: string;
    quotedCostCents: number;
    policyVersion: string;
    grantId: string;
    status: string;
    attemptCount: number;
    creditStatus: string;
    creditDebitedCents: number;
    creditRefundedCents: number;
    outputUri: string | null;
    outputMimeType: string | null;
    outputBytes: number | null;
    outputSha256: string | null;
    outputDurationSeconds: number | null;
    outputIsolationStatus: string | null;
    quarantineReason: string | null;
    lineageEvidence: Prisma.JsonValue | null;
    markingEvidence: Prisma.JsonValue | null;
    failureCode: string | null;
    failureMessage: string | null;
    cancelledAt: Date | null;
    completedAt: Date | null;
    reconciledAt: Date | null;
    decisionState: string;
    decidedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }): Lyria4AccompanimentJobView {
    return {
      id: job.id,
      remixProjectId: job.remixProjectId,
      sourceTrackId: job.sourceTrackId,
      sourceVersion: job.sourceVersion,
      inputHash: job.inputHash,
      startBar: job.startBar,
      bars: job.bars,
      startSeconds: job.startSeconds,
      durationSeconds: job.durationSeconds,
      accompanimentRole: job.accompanimentRole,
      promptHash: job.promptHash,
      provider: job.provider,
      operation: job.operation,
      transportMode: job.transportMode,
      quoteId: job.quoteId,
      quotedCostCents: job.quotedCostCents,
      policyVersion: job.policyVersion,
      grantId: job.grantId,
      status: job.status,
      attemptCount: job.attemptCount,
      creditStatus: job.creditStatus,
      creditDebitedCents: job.creditDebitedCents,
      creditRefundedCents: job.creditRefundedCents,
      audioAvailable: job.status === "completed" && !!job.outputUri,
      outputMimeType: job.outputMimeType,
      outputBytes: job.outputBytes,
      outputSha256: job.outputSha256,
      outputDurationSeconds: job.outputDurationSeconds,
      outputIsolationStatus: job.outputIsolationStatus,
      quarantineReason: job.quarantineReason,
      lineageEvidence: job.lineageEvidence,
      markingEvidence: job.markingEvidence,
      failureCode: job.failureCode,
      failureMessage: job.failureMessage,
      cancelledAt: job.cancelledAt ? job.cancelledAt.toISOString() : null,
      completedAt: job.completedAt ? job.completedAt.toISOString() : null,
      reconciledAt: job.reconciledAt ? job.reconciledAt.toISOString() : null,
      decisionState: job.decisionState ?? "undecided",
      decidedAt: job.decidedAt ? job.decidedAt.toISOString() : null,
      canMixOverSource:
        job.status === "completed" &&
        !!job.outputUri &&
        job.outputIsolationStatus === "isolated_part",
      privatePilotOnly: true,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };
  }

  async createQuote(
    userId: string,
    remixProjectId: string,
    input: CreateLyria4QuoteInput,
  ): Promise<Lyria4QuoteResponse> {
    this.validateCommonRangeAndPrompt(input);
    const project = await this.loadOwnedProject(userId, remixProjectId);
    const stemIds = input.stemIds?.length
      ? input.stemIds
      : project.stems.map((s) => s.stemId);

    const decision = await this.eligibilityService.assertEnqueue({
      userId,
      trackId: project.sourceTrackId,
      sourceVersion: project.sourceTrack.activeAudioRevision,
      stemIds,
      provider: LYRIA4_PILOT_PROVIDER,
      operation: LYRIA4_PILOT_OPERATION,
      transportMode: this.transport.mode,
      selectionDurationSeconds: input.durationSeconds,
      inputBytes: input.inputBytes,
    });

    if (!decision.grantSnapshot) {
      throw new ForbiddenException({
        code: "grant_missing",
        message: "Approved Lyria 4 pilot grant snapshot is missing.",
      });
    }

    const quotedCostCents = this.creditsService.costForDurationCents(
      input.durationSeconds,
    );
    const promptHash = sha256Hex(input.prompt.trim());
    const unsignedQuote: Omit<Lyria4QuoteResponse, "quoteSignature"> = {
      quoteId: `l4q_${randomUUID()}`,
      remixProjectId: project.id,
      sourceTrackId: project.sourceTrackId,
      sourceVersion: decision.grantSnapshot.sourceVersion,
      inputHash: input.inputHash.trim().toLowerCase(),
      startBar: input.startBar,
      bars: input.bars,
      startSeconds: input.startSeconds,
      durationSeconds: input.durationSeconds,
      accompanimentRole: input.accompanimentRole.trim(),
      promptHash,
      provider: LYRIA4_PILOT_PROVIDER,
      operation: LYRIA4_PILOT_OPERATION,
      transportMode: this.transport.mode,
      quotedCostCents,
      policyVersion: decision.policyVersion,
      grantId: decision.grantSnapshot.grantId,
      grantSnapshot: decision.grantSnapshot,
      expiresAt: new Date(Date.now() + LYRIA4_QUOTE_TTL_MS).toISOString(),
    };

    return {
      ...unsignedQuote,
      quoteSignature: this.signQuote(unsignedQuote),
    };
  }

  async enqueueJob(
    userId: string,
    remixProjectId: string,
    input: EnqueueLyria4JobInput,
  ): Promise<Lyria4AccompanimentJobView> {
    this.validateCommonRangeAndPrompt(input);
    if (input.userApprovedQuote !== true) {
      throw new BadRequestException({
        code: "quote_approval_required",
        message: "Explicit user approval of the quoted cost is required before starting a job.",
      });
    }
    if (!input.idempotencyKey?.trim()) {
      throw new BadRequestException("idempotencyKey is required");
    }

    const project = await this.loadOwnedProject(userId, remixProjectId);
    const idempotencyKey = input.idempotencyKey.trim();

    const existingByIdempotency =
      await prisma.lyriaPilotAccompanimentJob.findUnique({
        where: { idempotencyKey },
      });
    if (existingByIdempotency) {
      if (existingByIdempotency.ownerUserId !== userId) {
        throw new ForbiddenException({
          code: "project_owner_required",
          message: "Only the job owner may access this job.",
        });
      }
      if (existingByIdempotency.status === "uncertain_timeout") {
        throw new ConflictException({
          code: "reconciliation_required",
          jobId: existingByIdempotency.id,
          message:
            "Reconcile the timed-out attempt before retrying so duplicate charges are avoided.",
        });
      }
      return this.toJobView(existingByIdempotency);
    }

    const existingByQuote = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { quoteId: input.quoteId },
    });
    if (existingByQuote) {
      if (existingByQuote.ownerUserId !== userId) {
        throw new ForbiddenException({
          code: "project_owner_required",
          message: "Only the job owner may access this job.",
        });
      }
      if (existingByQuote.status === "uncertain_timeout") {
        throw new ConflictException({
          code: "reconciliation_required",
          jobId: existingByQuote.id,
          message:
            "Reconcile the timed-out attempt before retrying so duplicate charges are avoided.",
        });
      }
      return this.toJobView(existingByQuote);
    }

    const stemIds = input.stemIds?.length
      ? input.stemIds
      : project.stems.map((s) => s.stemId);
    const decision = await this.eligibilityService.assertEnqueue({
      userId,
      trackId: project.sourceTrackId,
      sourceVersion: project.sourceTrack.activeAudioRevision,
      stemIds,
      provider: LYRIA4_PILOT_PROVIDER,
      operation: LYRIA4_PILOT_OPERATION,
      transportMode: this.transport.mode,
      selectionDurationSeconds: input.durationSeconds,
    });
    if (!decision.grantSnapshot) {
      throw new ForbiddenException({
        code: "grant_missing",
        message: "Approved Lyria 4 pilot grant snapshot is missing.",
      });
    }

    const promptHash = sha256Hex(input.prompt.trim());
    const unsignedPayload: Omit<Lyria4QuoteResponse, "quoteSignature"> = {
      quoteId: input.quoteId,
      remixProjectId: project.id,
      sourceTrackId: project.sourceTrackId,
      sourceVersion: decision.grantSnapshot.sourceVersion,
      inputHash: input.inputHash.trim().toLowerCase(),
      startBar: input.startBar,
      bars: input.bars,
      startSeconds: input.startSeconds,
      durationSeconds: input.durationSeconds,
      accompanimentRole: input.accompanimentRole.trim(),
      promptHash,
      provider: LYRIA4_PILOT_PROVIDER,
      operation: LYRIA4_PILOT_OPERATION,
      transportMode: this.transport.mode,
      quotedCostCents: input.quotedCostCents,
      policyVersion: input.policyVersion,
      grantId: input.grantId,
      grantSnapshot: decision.grantSnapshot,
      expiresAt: input.expiresAt,
    };

    if (!this.verifyQuoteSignature(unsignedPayload, input.quoteSignature)) {
      throw new BadRequestException({
        code: "invalid_quote_binding",
        message: "Quote signature does not match the requested job parameters.",
      });
    }

    const expiresAtMs = Date.parse(input.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs < Date.now()) {
      throw new BadRequestException({
        code: "quote_expired",
        message: "Quote has expired. Request a fresh quote before generating.",
      });
    }

    const expectedCostCents = this.creditsService.costForDurationCents(
      input.durationSeconds,
    );
    if (
      input.quotedCostCents !== expectedCostCents ||
      input.policyVersion !== decision.policyVersion ||
      input.grantId !== decision.grantSnapshot.grantId
    ) {
      throw new BadRequestException({
        code: "quote_policy_mismatch",
        message: "Quote cost or policy snapshot no longer matches current terms.",
      });
    }

    const jobId = randomUUID();
    await this.creditsService.debit(
      userId,
      input.quotedCostCents,
      LEDGER_REASON.remixPart,
      jobId,
      "remix_draft",
    );

    const policySnapshot: Prisma.InputJsonValue = {
      policyVersion: decision.policyVersion,
      transportMode: decision.transportMode,
      externalTransferAllowed: decision.externalTransferAllowed,
      grantSnapshot: decision.grantSnapshot,
      stemIds,
    };

    const initialLineage: Prisma.InputJsonValue = {
      schemaVersion: "lyria4-pilot-lineage/v1",
      privatePilotOnly: true,
      sourceTrackId: project.sourceTrackId,
      sourceVersion: decision.grantSnapshot.sourceVersion,
      sourceReleaseId: project.sourceTrack.release?.id ?? null,
      sourceArtistId: project.sourceTrack.release?.artist?.id ?? null,
      sourceArtistDisplayName: resolveCreditedArtistName({
        trackArtist: project.sourceTrack.artist,
        primaryArtist: project.sourceTrack.release?.primaryArtist,
        accountDisplayName: project.sourceTrack.release?.artist?.displayName,
      }),
      sourceAiDisclosureLevel: project.sourceTrack.aiDisclosureLevel,
      inputHash: unsignedPayload.inputHash,
      startBar: input.startBar,
      bars: input.bars,
      startSeconds: input.startSeconds,
      durationSeconds: input.durationSeconds,
      accompanimentRole: unsignedPayload.accompanimentRole,
      promptHash,
      provider: LYRIA4_PILOT_PROVIDER,
      operation: LYRIA4_PILOT_OPERATION,
      grantId: decision.grantSnapshot.grantId,
      policyVersion: decision.policyVersion,
    };

    let created;
    try {
      created = await prisma.lyriaPilotAccompanimentJob.create({
        data: {
          id: jobId,
          remixProjectId: project.id,
          ownerUserId: userId,
          sourceTrackId: project.sourceTrackId,
          sourceVersion: decision.grantSnapshot.sourceVersion,
          inputHash: unsignedPayload.inputHash,
          startBar: input.startBar,
          bars: input.bars,
          startSeconds: input.startSeconds,
          durationSeconds: input.durationSeconds,
          accompanimentRole: unsignedPayload.accompanimentRole,
          promptHash,
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          transportMode: this.transport.mode,
          idempotencyKey,
          quoteId: input.quoteId,
          quotedCostCents: input.quotedCostCents,
          quoteApprovedAt: new Date(),
          policyVersion: decision.policyVersion,
          grantId: decision.grantSnapshot.grantId,
          policySnapshot,
          status: "queued",
          creditStatus: "debited",
          creditDebitedCents: input.quotedCostCents,
          lineageEvidence: initialLineage,
        },
      });
    } catch (error) {
      await this.creditsService.refund(
        userId,
        input.quotedCostCents,
        LEDGER_REASON.remixPart,
        jobId,
      );
      throw error;
    }

    try {
      await this.generationQueue.add(
        LYRIA4_ACCOMPANIMENT_JOB,
        {
          jobId: created.id,
          remixProjectId: project.id,
          ownerUserId: userId,
          prompt: input.prompt.trim(),
        },
        {
          jobId: created.id,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to enqueue Lyria 4 job ${created.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await this.refundJobCredits(created.id);
      const failed = await prisma.lyriaPilotAccompanimentJob.update({
        where: { id: created.id },
        data: {
          status: "failed",
          failureCode: "enqueue_failed",
          failureMessage: "Failed to enqueue accompaniment job; credits refunded.",
        },
      });
      return this.toJobView(failed);
    }

    return this.toJobView(created);
  }

  private async refundJobCredits(jobId: string): Promise<void> {
    const job = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        ownerUserId: true,
        creditStatus: true,
        creditDebitedCents: true,
      },
    });
    if (
      !job ||
      job.creditStatus !== "debited" ||
      job.creditDebitedCents <= 0
    ) {
      return;
    }

    await this.creditsService.refund(
      job.ownerUserId,
      job.creditDebitedCents,
      LEDGER_REASON.remixPart,
      job.id,
    );

    await prisma.lyriaPilotAccompanimentJob.updateMany({
      where: { id: job.id, creditStatus: "debited" },
      data: {
        creditStatus: "refunded",
        creditRefundedCents: job.creditDebitedCents,
      },
    });
  }

  private extractStemIdsFromSnapshot(snapshot: Prisma.JsonValue): string[] {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      return [];
    }
    const raw = (snapshot as { stemIds?: unknown }).stemIds;
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is string => typeof item === "string");
  }

  async processAccompanimentJob(
    data: Lyria4AccompanimentJobData,
  ): Promise<Lyria4AccompanimentJobView | null> {
    const job = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: data.jobId },
    });
    if (!job) {
      return null;
    }
    if (TERMINAL_JOB_STATUSES.has(job.status) || job.status === "uncertain_timeout") {
      return this.toJobView(job);
    }

    const stemIds = this.extractStemIdsFromSnapshot(job.policySnapshot);
    const dispatchDecision = await this.eligibilityService.checkDispatch({
      userId: job.ownerUserId,
      trackId: job.sourceTrackId,
      sourceVersion: job.sourceVersion,
      stemIds,
      provider: job.provider,
      operation: job.operation,
      transportMode: this.transport.mode,
      selectionDurationSeconds: job.durationSeconds,
    });

    if (!dispatchDecision.allowed) {
      const code = dispatchDecision.reasons[0]?.code ?? "dispatch_denied";
      const isRevoked =
        code === "consent_revoked" || code === "artist_ai_declined";
      await this.refundJobCredits(job.id);
      const updated = await prisma.lyriaPilotAccompanimentJob.update({
        where: { id: job.id },
        data: {
          status: isRevoked ? "revoked" : "failed",
          failureCode: code,
          failureMessage:
            dispatchDecision.reasons[0]?.message.slice(0, 256) ??
            "Permission denied before dispatch.",
        },
      });
      return this.toJobView(updated);
    }

    const providerRequestId = job.providerRequestId ?? `l4r_${randomUUID()}`;
    const claimed = await prisma.lyriaPilotAccompanimentJob.updateMany({
      where: { id: job.id, status: "queued" },
      data: {
        status: "dispatching",
        providerRequestId,
        attemptCount: { increment: 1 },
      },
    });
    if (claimed.count === 0) {
      const latest = await prisma.lyriaPilotAccompanimentJob.findUnique({
        where: { id: job.id },
      });
      return latest ? this.toJobView(latest) : null;
    }

    let referenceAudio: Buffer | undefined;
    let referenceAudioMimeType: string | undefined;
    if (this.transport.mode === "external") {
      const minimized = await this.loadMinimizedReferenceClip({
        sourceTrackId: job.sourceTrackId,
        stemIds,
        startSeconds: job.startSeconds,
        durationSeconds: job.durationSeconds,
      });
      if (!minimized) {
        await this.refundJobCredits(job.id);
        const failed = await prisma.lyriaPilotAccompanimentJob.update({
          where: { id: job.id },
          data: {
            status: "failed",
            failureCode: "reference_audio_unavailable",
            failureMessage:
              "Approved instrumental reference audio window could not be prepared within bounds; credits refunded.",
          },
        });
        return this.toJobView(failed);
      }
      referenceAudio = minimized.buffer;
      referenceAudioMimeType = minimized.mimeType;
    }

    let response: Lyria4AccompanimentTransportResponse;
    try {
      response = await this.transport.submitAccompaniment({
        jobId: job.id,
        providerRequestId,
        inputHash: job.inputHash,
        startBar: job.startBar,
        bars: job.bars,
        startSeconds: job.startSeconds,
        durationSeconds: job.durationSeconds,
        accompanimentRole: job.accompanimentRole,
        promptHash: job.promptHash,
        prompt: data.prompt,
        referenceAudio,
        referenceAudioMimeType,
      });
    } catch (error) {
      this.logger.warn(
        `Lyria 4 job ${job.id} hit ambiguous transport exception: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      response = {
        status: "timeout_uncertain",
        providerRequestId,
        errorCode: "transport_timeout_uncertain",
        retryable: true,
      };
    }

    if (response.status === "timeout_uncertain") {
      const uncertain = await prisma.lyriaPilotAccompanimentJob.update({
        where: { id: job.id },
        data: {
          status: "uncertain_timeout",
          failureCode: response.errorCode ?? "timeout_uncertain",
          failureMessage:
            "Provider request timed out with an uncertain outcome; reconcile before retrying.",
        },
      });
      return this.toJobView(uncertain);
    }

    if (response.status === "rejected" || response.status === "failed") {
      await this.refundJobCredits(job.id);
      const updated = await prisma.lyriaPilotAccompanimentJob.update({
        where: { id: job.id },
        data: {
          status: response.status === "rejected" ? "rejected" : "failed",
          failureCode:
            response.rejectionCode ??
            response.errorCode ??
            "provider_failed",
          failureMessage: (
            response.rejectionMessage ??
            "Provider could not render this accompaniment; credits refunded."
          ).slice(0, 256),
        },
      });
      return this.toJobView(updated);
    }

    return this.settleCompletedResponse(job.id, response, stemIds);
  }

  private async loadMinimizedReferenceClip(params: {
    sourceTrackId: string;
    stemIds: string[];
    startSeconds: number;
    durationSeconds: number;
  }): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const stemRows = await prisma.stem.findMany({
      where: {
        trackId: params.sourceTrackId,
        isCurrent: true,
        type: { not: "vocals" },
        ...(params.stemIds.length > 0 ? { id: { in: params.stemIds } } : {}),
      },
      orderBy: { id: "asc" },
      select: { id: true, uri: true, mimeType: true, data: true },
    });

    for (const stem of stemRows) {
      let rawBuffer: Buffer | null = null;
      if (stem.data) {
        rawBuffer = Buffer.isBuffer(stem.data) ? stem.data : Buffer.from(stem.data);
      } else if (stem.uri && !stem.uri.startsWith("mock://")) {
        rawBuffer = await this.storageProvider.download(stem.uri).catch(() => null);
      }
      if (!rawBuffer || rawBuffer.length === 0) {
        continue;
      }

      const rawMime = (stem.mimeType ?? "").toLowerCase();
      if (rawMime.includes("wav") && params.startSeconds === 0) {
        try {
          const parsed = parsePcm16Wav(rawBuffer);
          const wavDuration = parsed.frameCount / parsed.sampleRate;
          if (
            wavDuration <= params.durationSeconds + 0.5 &&
            rawBuffer.length <= LYRIA4_AUDIO_REFERENCE_MAX_BYTES
          ) {
            return { buffer: rawBuffer, mimeType: "audio/wav" };
          }
        } catch {
          // Fall through to ffmpeg slicing below for non-standard WAV containers.
        }
      }

      const sliced = await this.sliceReferenceAudioWindow(
        rawBuffer,
        rawMime,
        params.startSeconds,
        params.durationSeconds,
      );
      if (sliced && sliced.length > 0 && sliced.length <= LYRIA4_AUDIO_REFERENCE_MAX_BYTES) {
        return { buffer: sliced, mimeType: "audio/wav" };
      }
    }

    return null;
  }

  private async sliceReferenceAudioWindow(
    rawBuffer: Buffer,
    mimeType: string,
    startSeconds: number,
    durationSeconds: number,
  ): Promise<Buffer | null> {
    const ext = mimeType.includes("wav")
      ? "wav"
      : mimeType.includes("flac")
        ? "flac"
        : "mp3";
    const workDir = await mkdtemp(join(tmpdir(), "lyria4-ref-"));
    try {
      const inputPath = join(workDir, `input.${ext}`);
      const outputPath = join(workDir, "slice.wav");
      await writeFile(inputPath, rawBuffer);
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-ss",
          String(Math.max(0, startSeconds)),
          "-t",
          String(durationSeconds),
          "-i",
          inputPath,
          "-ac",
          "2",
          "-ar",
          "44100",
          "-f",
          "wav",
          outputPath,
        ],
        { timeout: 30_000 },
      );
      return await readFile(outputPath);
    } catch (error) {
      this.logger.warn(
        `Failed to slice instrumental reference window via ffmpeg: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async quarantineOutput(params: {
    job: {
      id: string;
      remixProjectId: string;
      sourceTrackId: string;
      ownerUserId: string;
      lineageEvidence: Prisma.JsonValue | null;
    };
    reason: string;
    message: string;
    response: Lyria4AccompanimentTransportResponse;
  }): Promise<Lyria4AccompanimentJobView> {
    await this.refundJobCredits(params.job.id);

    const quarantineUri =
      params.response.audio && params.response.audio.length > 0
        ? `quarantine://lyria4/${params.job.remixProjectId}/${params.job.id}`
        : null;

    const existingLineage =
      params.job.lineageEvidence &&
      typeof params.job.lineageEvidence === "object" &&
      !Array.isArray(params.job.lineageEvidence)
        ? (params.job.lineageEvidence as Record<string, unknown>)
        : {};

    const updated = await prisma.lyriaPilotAccompanimentJob.update({
      where: { id: params.job.id },
      data: {
        status: "quarantined",
        outputUri: null,
        quarantineUri,
        quarantineReason: params.reason.slice(0, 128),
        failureCode: params.reason.slice(0, 64),
        failureMessage: params.message.slice(0, 256),
        lineageEvidence: {
          ...existingLineage,
          quarantined: true,
          quarantineReason: params.reason,
        },
      },
    });
    return this.toJobView(updated);
  }

  private async settleCompletedResponse(
    jobId: string,
    response: Lyria4AccompanimentTransportResponse,
    stemIds: string[],
  ): Promise<Lyria4AccompanimentJobView> {
    const job = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: jobId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }

    if (job.status === "cancelled") {
      return this.quarantineOutput({
        job,
        reason: "late_result_after_cancellation",
        message: "Provider output arrived after cancellation and was quarantined.",
        response,
      });
    }

    const completionDecision: Lyria4PilotEligibilityDecision =
      await this.eligibilityService.checkCompletion({
        userId: job.ownerUserId,
        trackId: job.sourceTrackId,
        sourceVersion: job.sourceVersion,
        stemIds,
        provider: job.provider,
        operation: job.operation,
        transportMode: this.transport.mode,
        selectionDurationSeconds: job.durationSeconds,
      });

    if (!completionDecision.allowed) {
      const code =
        completionDecision.reasons[0]?.code ?? "permission_revoked_before_completion";
      return this.quarantineOutput({
        job,
        reason: code,
        message:
          "Eligibility was revoked or invalidated before accepting output; result quarantined and credits refunded.",
        response,
      });
    }

    const validation = validateLyria4ReturnedAudio({
      audio: response.audio,
      mimeType: response.mimeType,
      reportedDurationSeconds: response.durationSeconds,
      requestedDurationSeconds: job.durationSeconds,
      inputHash: job.inputHash,
    });

    if (!validation.valid) {
      return this.quarantineOutput({
        job,
        reason: validation.reason,
        message: `Returned audio failed validation (${validation.reason}) and was quarantined.`,
        response,
      });
    }

    const ext = extensionForMimeType(validation.mimeType);
    const filename = `lyria4-pilot-${job.remixProjectId}-${job.id}.${ext}`;
    const outputUri = await this.storePilotAudio(
      response.audio!,
      filename,
      validation.mimeType,
    );

    const existingLineage =
      job.lineageEvidence &&
      typeof job.lineageEvidence === "object" &&
      !Array.isArray(job.lineageEvidence)
        ? (job.lineageEvidence as Record<string, unknown>)
        : {};

    const isolationStatus = response.isolationStatus ?? "full_stereo";

    const lineageEvidence: Prisma.InputJsonValue = {
      ...existingLineage,
      modelVersion: response.modelVersion ?? job.provider,
      providerRequestId: response.providerRequestId,
      outputSha256: validation.sha256,
      outputBytes: validation.bytes,
      outputMimeType: validation.mimeType,
      outputDurationSeconds: validation.durationSeconds,
      isolationStatus,
    };

    const markingEvidence: Prisma.InputJsonValue = {
      schemaVersion: "lyria4-pilot-marking/v1",
      marking: "provider_mark",
      providerMark: {
        synthIdPresent: Boolean(response.synthIdPresent),
        provider: job.provider,
        modelVersion: response.modelVersion ?? job.provider,
      },
      fileTags: AI_GENERATED_AUDIO_TAGS,
    };

    const completed = await prisma.lyriaPilotAccompanimentJob.update({
      where: { id: job.id },
      data: {
        status: "completed",
        outputUri,
        outputMimeType: validation.mimeType,
        outputBytes: validation.bytes,
        outputSha256: validation.sha256,
        outputDurationSeconds: validation.durationSeconds,
        outputIsolationStatus: isolationStatus,
        lineageEvidence,
        markingEvidence,
        failureCode: null,
        failureMessage: null,
        completedAt: new Date(),
      },
    });
    return this.toJobView(completed);
  }

  async cancelJob(
    userId: string,
    remixProjectId: string,
    jobId: string,
  ): Promise<Lyria4AccompanimentJobView> {
    await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may cancel this job.",
      });
    }
    if (job.status === "cancelled") {
      return this.toJobView(job);
    }
    if (job.status === "uncertain_timeout") {
      throw new ConflictException({
        code: "reconciliation_required",
        jobId: job.id,
        message:
          "Cannot cancel while provider outcome is uncertain; reconcile the job first.",
      });
    }
    if (TERMINAL_JOB_STATUSES.has(job.status)) {
      throw new ConflictException({
        code: "job_already_terminal",
        message: `Cannot cancel job in terminal status "${job.status}".`,
      });
    }

    if (job.providerRequestId && this.transport.cancelRequest) {
      try {
        await this.transport.cancelRequest(job.providerRequestId);
      } catch (error) {
        this.logger.warn(
          `Best-effort cancelRequest failed for ${job.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    await this.refundJobCredits(job.id);

    const cancelled = await prisma.lyriaPilotAccompanimentJob.update({
      where: { id: job.id },
      data: {
        status: "cancelled",
        cancelledAt: new Date(),
        failureCode: "cancelled_by_user",
        failureMessage: "Job cancelled by owner; unused credits refunded.",
      },
    });
    return this.toJobView(cancelled);
  }

  async reconcileJob(
    userId: string,
    remixProjectId: string,
    jobId: string,
  ): Promise<Lyria4AccompanimentJobView> {
    await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may reconcile this job.",
      });
    }
    if (job.status !== "uncertain_timeout") {
      return this.toJobView(job);
    }

    const requestId = job.providerRequestId ?? job.id;
    const outcome = await this.transport.reconcileRequest(requestId);
    if (outcome.status === "pending") {
      return this.toJobView(job);
    }

    if (outcome.status === "completed" && outcome.response) {
      await prisma.lyriaPilotAccompanimentJob.update({
        where: { id: job.id },
        data: { reconciledAt: new Date() },
      });
      const stemIds = this.extractStemIdsFromSnapshot(job.policySnapshot);
      return this.settleCompletedResponse(job.id, outcome.response, stemIds);
    }

    await this.refundJobCredits(job.id);
    const updated = await prisma.lyriaPilotAccompanimentJob.update({
      where: { id: job.id },
      data: {
        status: outcome.status === "rejected" ? "rejected" : "failed",
        reconciledAt: new Date(),
        failureCode: outcome.errorCode ?? `reconcile_${outcome.status}`,
        failureMessage:
          "Timed-out provider request did not succeed after reconciliation; credits refunded.",
      },
    });
    return this.toJobView(updated);
  }

  async getJob(
    userId: string,
    remixProjectId: string,
    jobId: string,
  ): Promise<Lyria4AccompanimentJobView> {
    await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may view this job.",
      });
    }
    return this.toJobView(job);
  }

  async getJobAudio(
    userId: string,
    remixProjectId: string,
    jobId: string,
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may audition private Lyria 4 pilot drafts.",
      });
    }
    if (job.status !== "completed" || !job.outputUri) {
      throw new NotFoundException({
        code: "pilot_draft_unavailable",
        message: `Accompaniment audio is unavailable for job in status "${job.status}".`,
      });
    }

    const stemIds = this.extractStemIdsFromSnapshot(job.policySnapshot);
    await this.eligibilityService.assertAudition({
      userId,
      trackId: job.sourceTrackId,
      sourceVersion: job.sourceVersion,
      stemIds,
      provider: job.provider,
      operation: job.operation,
      transportMode: this.transport.mode,
      selectionDurationSeconds: job.durationSeconds,
    });

    const buffer = await this.storageProvider.download(job.outputUri);
    if (!buffer) {
      throw new NotFoundException({
        code: "pilot_draft_missing",
        message: "Stored private accompaniment draft could not be loaded.",
      });
    }
    return {
      buffer,
      mimeType: job.outputMimeType ?? "audio/wav",
    };
  }

  /**
   * Lists private Lyria 4 pilot jobs for a project owned by `userId`.
   * Reopening a project restores saved takes and decisions without charging.
   */
  async listJobs(
    userId: string,
    remixProjectId: string,
  ): Promise<Lyria4AccompanimentJobView[]> {
    await this.loadOwnedProject(userId, remixProjectId);
    const jobs = await prisma.lyriaPilotAccompanimentJob.findMany({
      where: { remixProjectId, ownerUserId: userId },
      orderBy: { createdAt: "desc" },
    });
    return jobs.map((job) => this.toJobView(job));
  }

  /**
   * Records whether the owner keeps, discards, or clears ("undecided" / undo)
   * a completed private pilot take without incurring a new generation charge.
   * Only isolated, aligned parts (`outputIsolationStatus === "isolated_part"`)
   * may be kept/mixed over the untouched performance.
   */
  async setJobDecision(
    userId: string,
    remixProjectId: string,
    jobId: string,
    input: { decision: "undecided" | "kept" | "discarded" },
  ): Promise<Lyria4AccompanimentJobView> {
    await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may update this take decision.",
      });
    }

    if (input.decision === "kept") {
      if (job.status !== "completed" || !job.outputUri) {
        throw new ConflictException({
          code: "job_not_completed",
          message: `Only a completed take can be kept in the project (status: ${job.status}).`,
        });
      }
      if (job.outputIsolationStatus !== "isolated_part") {
        throw new ConflictException({
          code: "isolated_part_required",
          message:
            "Only an isolated, aligned accompaniment part can be kept and mixed into the project. Full stereo or leaky candidates may only be auditioned separately.",
        });
      }

      const stemIds = this.extractStemIdsFromSnapshot(job.policySnapshot);
      await this.eligibilityService.assertAudition({
        userId,
        trackId: job.sourceTrackId,
        sourceVersion: job.sourceVersion,
        stemIds,
        provider: job.provider,
        operation: job.operation,
        transportMode: this.transport.mode,
        selectionDurationSeconds: job.durationSeconds,
      });
    }

    const updated = await prisma.lyriaPilotAccompanimentJob.update({
      where: { id: job.id },
      data: {
        decisionState: input.decision,
        decidedAt: input.decision === "undecided" ? null : new Date(),
      },
    });
    return this.toJobView(updated);
  }

  /**
   * Verifies before mastering that compositing an isolated accompaniment over
   * the source edit window preserves every sample strictly outside the edit
   * fades, and computes a loudness-matched A/B gain trim.
   */
  async verifyPreservationBeforeMaster(
    userId: string,
    remixProjectId: string,
    jobId: string,
    options?: { fadeSeconds?: number },
  ): Promise<Lyria4PreservationVerification> {
    const project = await this.loadOwnedProject(userId, remixProjectId);
    const job = await prisma.lyriaPilotAccompanimentJob.findFirst({
      where: { id: jobId, remixProjectId },
    });
    if (!job) {
      throw new NotFoundException(`Lyria 4 job ${jobId} not found`);
    }
    if (job.ownerUserId !== userId) {
      throw new ForbiddenException({
        code: "project_owner_required",
        message: "Only the job owner may verify this take.",
      });
    }
    if (job.status !== "completed" || !job.outputUri) {
      throw new ConflictException({
        code: "job_not_completed",
        message: `Cannot verify preservation for job in status "${job.status}".`,
      });
    }
    if (job.outputIsolationStatus !== "isolated_part") {
      throw new ConflictException({
        code: "isolated_part_required",
        message:
          "Only isolated accompaniment parts can be verified for source mixing.",
      });
    }

    const stemIds = this.extractStemIdsFromSnapshot(job.policySnapshot);
    await this.eligibilityService.assertAudition({
      userId,
      trackId: job.sourceTrackId,
      sourceVersion: job.sourceVersion,
      stemIds,
      provider: job.provider,
      operation: job.operation,
      transportMode: this.transport.mode,
      selectionDurationSeconds: job.durationSeconds,
    });

    const candidateBuffer = await this.storageProvider.download(job.outputUri);
    if (!candidateBuffer) {
      throw new NotFoundException({
        code: "pilot_draft_missing",
        message: "Stored private accompaniment draft could not be loaded.",
      });
    }

    const candidateWav = parsePcm16Wav(candidateBuffer);
    const totalDurationSeconds = Math.max(
      job.startSeconds + job.durationSeconds + 2,
      candidateWav.frameCount / candidateWav.sampleRate + job.startSeconds + 2,
    );

    let sourceOrigin: "stored_stem" | "simulated_fixture" = "simulated_fixture";
    let sourceBuffer: Buffer | null = null;
    const stemRows = await prisma.stem.findMany({
      where: { id: { in: stemIds.length ? stemIds : project.stems.map((s) => s.stemId) } },
      select: { uri: true, mimeType: true },
    });
    for (const stem of stemRows) {
      if (!stem.uri || stem.uri.startsWith("mock://")) continue;
      if (stem.mimeType && !stem.mimeType.includes("wav")) continue;
      const downloaded = await this.storageProvider.download(stem.uri).catch(() => null);
      if (downloaded) {
        try {
          const parsed = parsePcm16Wav(downloaded);
          if (parsed.sampleRate === candidateWav.sampleRate) {
            sourceBuffer = downloaded;
            sourceOrigin = "stored_stem";
            break;
          }
        } catch {
          // Ignore non-PCM stem files and fall back to deterministic fixture.
        }
      }
    }

    if (!sourceBuffer) {
      sourceBuffer = buildReferenceFixturePcmWav(
        totalDurationSeconds,
        job.inputHash,
        candidateWav.sampleRate,
        candidateWav.channels,
      );
    }

    const fadeSeconds =
      typeof options?.fadeSeconds === "number" && Number.isFinite(options.fadeSeconds)
        ? Math.max(0, Math.min(0.5, options.fadeSeconds))
        : 0.02;

    const sourceWav = parsePcm16Wav(sourceBuffer);
    const startFrame = Math.max(
      0,
      Math.round(job.startSeconds * sourceWav.sampleRate),
    );
    const endFrame = Math.min(
      sourceWav.frameCount,
      Math.round((job.startSeconds + job.durationSeconds) * sourceWav.sampleRate),
    );
    const levelMatchGainDb = computeLevelMatchGainDb(
      sourceWav.samples,
      candidateWav.samples,
      { startFrame, endFrame, channels: sourceWav.channels },
    );
    const compositeBuffer = compositeIsolatedAccompaniment(
      sourceBuffer,
      candidateBuffer,
      {
        startSeconds: job.startSeconds,
        durationSeconds: job.durationSeconds,
        fadeSeconds,
      },
    );
    const report = verifyUnchangedSamplesOutsideEditFades(
      sourceBuffer,
      compositeBuffer,
      {
        startSeconds: job.startSeconds,
        durationSeconds: job.durationSeconds,
        fadeSeconds,
      },
    );

    if (!report.intact) {
      throw new ConflictException({
        code: "source_samples_altered",
        message:
          "Compositing changed source samples outside the edit fades; mastering blocked.",
        report,
      });
    }

    return {
      jobId: job.id,
      sourceOrigin,
      levelMatchGainDb,
      fadeSeconds,
      report,
    };
  }
}
