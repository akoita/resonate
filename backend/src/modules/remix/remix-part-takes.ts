import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PromptModerationService } from "../moderation/prompt-moderation.service";
import { Queue } from "bullmq";
import { randomInt, randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { EventBus } from "../shared/event_bus";
import { RemixEligibilityService } from "./remix-eligibility.service";
import { RemixGenerationProviderError, type RemixGenerationProvider } from "./remix-generation.provider";
import { StorageProvider } from "../storage/storage_provider";
import { estimateGenerationCostUsd } from "../generation/generation-cost-model";
import { GenerationCreditsService, InsufficientCreditsException } from "../credits/generation-credits.service";
import { LEDGER_REASON } from "../credits/metered-actions";
import { deriveSectionGrid, parseGridOverride } from "./remix-arrangement";
import {
  buildPartPrompt,
  deriveSongKey,
  isPitchedPartRole,
  normalizePartGenerateRequest,
  PART_CLIP_SECONDS,
  PART_MAX_LENGTH_SECONDS,
  PART_TAKE_GROUNDING,
  PART_TAKES_PER_PROJECT_MAX,
  partLengthSeconds,
  PARTS_NEED_TEMPO_ERROR,
  quotePartTakesCents,
  referencedTakeIds,
  REMIX_PART_PROMPT_VERSION,
  REMIX_PART_TAKE_JOB,
  toPartTakeResponse,
  type PartRole,
  type PartTakeErrorCode,
} from "./remix-parts";
import { conformPartClip, type PartConformTarget } from "./remix-part-conform";
import { isRemixGenerationEnabled } from "../../config/product_surfaces";
import {
  PartTakeFailure,
  type RemixGenerationJobData,
  type RemixPartTakeAudio,
  type RemixPartTakeJobData,
  partTakeErrorCode,
} from "./remix-project.types";
import { leadSourceStems, loadProject } from "./remix-project-access";
import {
  type RemixLimits,
  enforceRateLimit,
  checkProjectEligibility,
  loadOwnedProject,
  publishDenialEvents,
  recordGenerationCost,
} from "./remix-project-checks";

/** Takes of a single new part: asking for them, making them, refunds and audio. */
export class RemixPartTakes {
  private readonly logger = new Logger("RemixProjectService");

  constructor(
    private readonly generationProvider: RemixGenerationProvider,
    private readonly eligibilityService: RemixEligibilityService,
    private readonly eventBus: EventBus,
    private readonly rateLimits: Map<string, number[]>,
    private readonly limits: RemixLimits,
    private readonly credits: GenerationCreditsService,
    private readonly generationQueue: Queue<
      RemixGenerationJobData | RemixPartTakeJobData
    >,
    private readonly storageProvider: StorageProvider,
    private readonly promptModeration?: PromptModerationService,
  ) {}

  // --- AI parts (#1901) -------------------------------------------------------

  /**
   * Starts a batch of AI part takes (#1901). ADR-BM-6 line (2): each take is
   * one 30 s model generation charged at the canonical per-30 s price, so the
   * quote is takes × price. Every check that can refuse the request — input,
   * ownership, draft state, provider capability, tempo grid, clip length,
   * style moderation, eligibility, rate limit (the batch counts as `takes`
   * generations) and the balance (402) — runs BEFORE any take row exists.
   * Each take is debited once, in the worker, and refunded on any failure.
   */
  async generatePartTakes(userId: string, projectId: string, input: unknown) {
    const normalized = normalizePartGenerateRequest(input);
    if ("error" in normalized) {
      throw new BadRequestException({
        code: "invalid_input",
        message: normalized.error,
      });
    }
    const request = normalized.value;
    const project = await loadOwnedProject(userId, projectId);
    if (project.status !== "draft") {
      throw new ConflictException({
        code: project.status === "published" ? "project_published" : "project_not_draft",
        message: "Only draft remix projects can generate AI parts.",
      });
    }
    if (!isRemixGenerationEnabled()) {
      throw new RemixGenerationProviderError(
        "provider_disabled",
        "AI remix generation is not enabled on this environment yet.",
        false,
      );
    }
    if (typeof this.generationProvider.createPartClip !== "function") {
      throw new BadRequestException({
        code: "parts_unsupported",
        message: "The configured AI provider cannot generate parts.",
      });
    }
    const grid = deriveSectionGrid(
      leadSourceStems(project).map((stem) => ({ audioFeatures: stem.stem.audioFeatures })),
      parseGridOverride(project.gridOverride),
    );
    if (!grid || grid.kind !== "bars" || !grid.bpm || grid.bpm <= 0) {
      throw new ConflictException({
        code: "no_tempo_grid",
        message: PARTS_NEED_TEMPO_ERROR,
      });
    }
    if (partLengthSeconds(grid.bpm, request.bars) > PART_MAX_LENGTH_SECONDS) {
      throw new BadRequestException({
        code: "part_too_long",
        message: `${request.bars} bars at this song's tempo do not fit in one generated clip. Pick fewer bars.`,
      });
    }
    // Style words are a prompt fragment: screened like a draft prompt (#1343)
    // before any work.
    if (request.style) {
      const moderation = (
        this.promptModeration ?? new PromptModerationService()
      ).screen(request.style);
      if (!moderation.allowed) {
        throw new UnprocessableEntityException({
          message: moderation.message,
          code: "prompt_rejected",
          category: moderation.category,
        });
      }
    }
    // Generation is rights-relevant: the creation-time decision is not trusted.
    const stemIds = project.stems.map((stem) => stem.stemId);
    const eligibility = await checkProjectEligibility(this.eligibilityService,
      userId,
      project,
      stemIds,
    );
    if (!eligibility.allowed) {
      publishDenialEvents(this.eventBus,
        { userId, sourceTrackId: project.sourceTrackId, stemIds },
        eligibility,
      );
      throw new ForbiddenException({
        message: "AI parts are not allowed for this source",
        eligibility,
      });
    }

    enforceRateLimit(
      this.rateLimits,
      "generate",
      userId,
      this.limits.maxGenerationsPerHour,
      request.takes,
      true,
    );
    const perTakeCents = this.credits.costForDurationCents(PART_CLIP_SECONDS);
    const quoteCents = quotePartTakesCents(request.takes, perTakeCents);
    // The Artist Pro allowance counts toward what can be spent (#2408).
    const { spendableCents } = await this.credits.getBalance(userId);
    if (spendableCents < quoteCents) {
      throw new InsufficientCreditsException(userId, quoteCents, spendableCents);
    }
    enforceRateLimit(this.rateLimits, "generate", userId, this.limits.maxGenerationsPerHour, request.takes);

    await this.sweepStalePartTakes(project.id);

    const batchId = randomUUID();
    const { created, evicted } = await prisma.$transaction(async (tx) => {
      // Serializes with PATCH parts, take deletion and other batches.
      await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" = ${project.id} FOR UPDATE`;
      const fresh = await tx.remixProject.findUnique({
        where: { id: project.id },
        select: { status: true, parts: true },
      });
      if (!fresh || fresh.status !== "draft") {
        throw new ConflictException({
          code: "project_not_draft",
          message: "Only draft remix projects can generate AI parts.",
        });
      }
      const existing = await tx.remixPartTake.findMany({
        where: { projectId: project.id },
        select: { id: true, status: true, storageUri: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const overflow =
        existing.length + request.takes - PART_TAKES_PER_PROJECT_MAX;
      let evictedRows: Array<{ id: string; storageUri: string | null }> = [];
      if (overflow > 0) {
        // Oldest settled takes that no part names (valid or not) go first.
        const referenced = referencedTakeIds(fresh.parts);
        const candidates = existing.filter(
          (take) =>
            (take.status === "completed" || take.status === "failed") &&
            !referenced.has(take.id),
        );
        if (candidates.length < overflow) {
          throw new ConflictException({
            code: "take_limit_reached",
            message:
              "This project already holds the maximum number of AI part takes. Delete unused takes or wait for running ones to finish.",
          });
        }
        evictedRows = candidates.slice(0, overflow);
        await tx.remixPartTake.deleteMany({
          where: {
            projectId: project.id,
            id: { in: evictedRows.map((take) => take.id) },
          },
        });
      }
      const createdAt = Date.now();
      const rows = [];
      for (let index = 0; index < request.takes; index += 1) {
        rows.push(
          await tx.remixPartTake.create({
            data: {
              projectId: project.id,
              userId,
              batchId,
              role: request.role,
              bars: request.bars,
              style: request.style,
              // Stored so a take can be reproduced (same prompt + seed).
              seed: randomInt(0, 2_147_483_647),
              status: "pending",
              promptVersion: REMIX_PART_PROMPT_VERSION,
              grounding: PART_TAKE_GROUNDING,
              costCents: perTakeCents,
              // Distinct timestamps keep the batch's order stable.
              createdAt: new Date(createdAt + index),
            },
          }),
        );
      }
      return { created: rows, evicted: evictedRows };
    });

    for (const take of evicted) {
      await this.deletePartTakeAudio(project.id, take.id, take.storageUri);
    }

    const unqueued: string[] = [];
    for (const take of created) {
      try {
        await this.generationQueue.add(
          REMIX_PART_TAKE_JOB,
          { kind: "part_take", takeId: take.id, userId, projectId: project.id },
          {
            jobId: `rmxpart_${take.id}`,
            attempts: 1,
            removeOnComplete: true,
            removeOnFail: false,
          },
        );
      } catch {
        unqueued.push(take.id);
      }
    }
    if (unqueued.length > 0) {
      // Nothing was debited yet (the worker debits), so nothing to refund.
      await prisma.remixPartTake.updateMany({
        where: { id: { in: unqueued }, status: "pending" },
        data: { status: "failed", errorCode: "queue_unavailable" },
      });
      if (unqueued.length === created.length) {
        throw new RemixGenerationProviderError(
          "provider_unavailable",
          "The AI part jobs could not be queued. Please try again later.",
          true,
        );
      }
    }

    const takes = await prisma.remixPartTake.findMany({
      where: { batchId, projectId: project.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return {
      batchId,
      quoteCents,
      perTakeCents,
      takes: takes.map(toPartTakeResponse),
    };
  }

  /**
   * Worker half of one take (#1901): claim (row lock; a stale `processing`
   * claim may be reclaimed), re-verify the project and eligibility, debit
   * exactly once (the ledger is checked by take id first), generate, conform,
   * store. Every failure after the debit refunds it (idempotent per take id)
   * and records a safe error code; internal detail is logged only.
   */
  async processPartTakeJob(data: RemixPartTakeJobData) {
    const claim = await this.claimPartTake(data);
    if (!claim) return { skipped: true, reason: "not_claimable" };
    const { take, startedAt } = claim;
    const claimedWhere = { id: take.id, status: "processing", startedAt };
    const markFailed = async (code: PartTakeErrorCode) => {
      await prisma.remixPartTake.updateMany({
        where: claimedWhere,
        data: { status: "failed", errorCode: code },
      });
    };
    const processingStartedAtMs = Date.now();

    const project = await loadProject(data.projectId);
    if (!project || project.creatorUserId !== data.userId) {
      await markFailed("invalid_input");
      return { failed: true, errorCode: "invalid_input" };
    }
    if (project.status !== "draft") {
      await markFailed("project_not_draft");
      return { failed: true, errorCode: "project_not_draft" };
    }
    try {
      const eligibility = await checkProjectEligibility(this.eligibilityService,
        data.userId,
        project,
        project.stems.map((stem) => stem.stemId),
      );
      if (!eligibility.allowed) {
        await markFailed("not_eligible");
        return { failed: true, errorCode: "not_eligible" };
      }
    } catch (error) {
      this.logger.warn(
        `Part take ${take.id}: eligibility re-check failed (${
          error instanceof Error ? error.name : "unknown"
        })`,
      );
      await markFailed("not_eligible");
      return { failed: true, errorCode: "not_eligible" };
    }

    // Debit exactly once per take: a reclaimed (stale) claim finds the first
    // run's ledger row and does not charge again.
    let chargedCents = 0;
    if (take.costCents > 0) {
      const existingDebit = await prisma.generationCreditTransaction.findFirst({
        where: { userId: data.userId, jobId: take.id, type: "debit" },
        select: { amountCents: true },
      });
      if (existingDebit) {
        chargedCents = existingDebit.amountCents;
      } else {
        try {
          await this.credits.debit(
            data.userId,
            take.costCents,
            LEDGER_REASON.remixPart,
            take.id,
            "remix_draft",
          );
          chargedCents = take.costCents;
        } catch (error) {
          if (error instanceof InsufficientCreditsException) {
            await markFailed("insufficient_credits");
            return { failed: true, errorCode: "insufficient_credits" };
          }
          // The debit's own transaction rolls back on error; refund anyway if
          // a ledger row exists (a lost commit acknowledgement).
          await this.refundPartTakeIfCharged(data.userId, take.id);
          await markFailed("internal_error");
          throw error;
        }
      }
    }

    let providerCalled = false;
    let clipModel: string | null = null;
    let estimatedCostUsd = 0;
    try {
      const grid = deriveSectionGrid(
        leadSourceStems(project).map((stem) => ({ audioFeatures: stem.stem.audioFeatures })),
        parseGridOverride(project.gridOverride),
      );
      if (!grid || grid.kind !== "bars" || !grid.bpm || grid.bpm <= 0) {
        throw new PartTakeFailure("no_tempo_grid", "no bar grid at process time");
      }
      const createPartClip = this.generationProvider.createPartClip;
      if (typeof createPartClip !== "function") {
        throw new PartTakeFailure("parts_unsupported", "provider has no clip capability");
      }
      const role = take.role as PartRole;
      const songKey = deriveSongKey(
        project.stems.map((stem) => ({ audioFeatures: stem.stem.audioFeatures })),
      );
      const prompt = buildPartPrompt({
        role,
        style: take.style,
        bpm: grid.bpm,
        key: songKey,
      });
      providerCalled = true;
      const clip = await createPartClip.call(this.generationProvider, {
        prompt: prompt.prompt,
        negativePrompt: prompt.negativePrompt,
        seed: take.seed,
      });
      clipModel = clip.model;
      estimatedCostUsd = clip.estimatedCostUsd;

      const target: PartConformTarget = {
        bpm: grid.bpm,
        bars: take.bars,
        pitched: isPitchedPartRole(role),
        key: songKey,
      };
      let conformed;
      try {
        conformed = await conformPartClip(clip.audio, target, {
          logError: (message) =>
            this.logger.error(`Part take ${take.id}: ${message}`),
        });
      } catch (error) {
        this.logger.error(
          `Part take ${take.id}: conform failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw new PartTakeFailure("conform_failed", "conform failed");
      }

      let storageUri: string;
      try {
        const stored = await this.storageProvider.upload(
          conformed.flac,
          // Flat, id-only name scoped to the project (no user text).
          `remix-part-${project.id}-${take.id}.flac`,
          "audio/flac",
        );
        storageUri = stored.uri;
      } catch (error) {
        this.logger.error(
          `Part take ${take.id}: storage write failed (${
            error instanceof Error ? error.name : "unknown"
          })`,
        );
        throw new PartTakeFailure("storage_failed", "storage write failed");
      }

      const completed = await prisma.remixPartTake.updateMany({
        where: claimedWhere,
        data: {
          status: "completed",
          storageUri,
          mimeType: "audio/flac",
          durationSec: conformed.durationSec,
          conform: conformed.record as unknown as Prisma.JsonObject,
          provider: clip.provider,
          model: clip.model,
          errorCode: null,
          completedAt: new Date(),
        },
      });
      if (completed.count === 0) {
        // Superseded: swept as stale or its project is gone. The take is not
        // delivered, so it is not charged; drop the stored audio.
        await this.refundPartTakeIfCharged(data.userId, take.id);
        await this.deletePartTakeAudio(project.id, take.id, storageUri);
        return { skipped: true, reason: "superseded" };
      }
      await recordGenerationCost(this.eventBus, this.logger, {
        jobId: take.id,
        userId: data.userId,
        path: clip.model,
        durationSeconds: PART_CLIP_SECONDS,
        wallClockMs: Date.now() - processingStartedAtMs,
        estimatedCostUsd: clip.estimatedCostUsd,
        sellPriceCents: chargedCents,
      });
      return { takeId: take.id, status: "completed" };
    } catch (error) {
      const code = partTakeErrorCode(error);
      // Internal detail stays in server logs; the take stores the code only.
      this.logger.warn(
        `Part take ${take.id} failed (${code})${
          error instanceof PartTakeFailure
            ? ""
            : `: ${error instanceof Error ? error.message : String(error)}`
        }`,
      );
      await this.refundPartTakeIfCharged(data.userId, take.id);
      await markFailed(code);
      if (providerCalled) {
        await recordGenerationCost(this.eventBus, this.logger, {
          jobId: take.id,
          userId: data.userId,
          path: clipModel ?? "remix-stub",
          durationSeconds: PART_CLIP_SECONDS,
          wallClockMs: Date.now() - processingStartedAtMs,
          estimatedCostUsd:
            estimatedCostUsd ||
            estimateGenerationCostUsd(clipModel ?? "remix-stub", PART_CLIP_SECONDS),
          sellPriceCents: chargedCents,
        });
      }
      return { failed: true, errorCode: code };
    }
  }

  hasStalePartTakes(
    takes: Array<{ status: string; createdAt: Date; startedAt: Date | null }>,
  ): boolean {
    const cutoff = Date.now() - this.limits.generationStaleAfterMs;
    return takes.some(
      (take) =>
        (take.status === "pending" && take.createdAt.getTime() <= cutoff) ||
        (take.status === "processing" &&
          (!take.startedAt || take.startedAt.getTime() <= cutoff)),
    );
  }

  /**
   * Row-locked claim: pending → processing, or a `processing` claim older
   * than the stale window (its worker died) is reclaimed. Anything else is
   * not claimable (already settled, deleted, or another owner's).
   */
  private async claimPartTake(data: RemixPartTakeJobData) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RemixPartTake" WHERE "id" = ${data.takeId} FOR UPDATE`;
      const take = await tx.remixPartTake.findUnique({ where: { id: data.takeId } });
      if (
        !take ||
        take.userId !== data.userId ||
        take.projectId !== data.projectId
      ) {
        return null;
      }
      const staleClaim =
        take.status === "processing" &&
        (!take.startedAt ||
          Date.now() - take.startedAt.getTime() >= this.limits.generationStaleAfterMs);
      if (take.status !== "pending" && !staleClaim) return null;
      const startedAt = new Date();
      await tx.remixPartTake.update({
        where: { id: take.id },
        data: { status: "processing", startedAt, errorCode: null },
      });
      return { take, startedAt };
    });
  }

  /**
   * Stale reclaim for takes (#1901), the draft rule applied per take: a
   * pending take older than the stale window (its job was lost) or a
   * processing take whose claim is older (its worker died) fails as `stale`
   * and is refunded if it was charged. Conditional on the exact state read,
   * so a live worker's own settle wins any race.
   */
  async sweepStalePartTakes(projectId: string): Promise<void> {
    const cutoff = new Date(Date.now() - this.limits.generationStaleAfterMs);
    const stale = await prisma.remixPartTake.findMany({
      where: {
        projectId,
        OR: [
          { status: "pending", createdAt: { lte: cutoff } },
          { status: "processing", startedAt: { lte: cutoff } },
          { status: "processing", startedAt: null },
        ],
      },
      select: { id: true, userId: true, status: true, startedAt: true },
    });
    for (const take of stale) {
      const marked = await prisma.remixPartTake.updateMany({
        where: { id: take.id, status: take.status, startedAt: take.startedAt },
        data: { status: "failed", errorCode: "stale" },
      });
      if (marked.count === 1) {
        await this.refundPartTakeIfCharged(take.userId, take.id);
      }
    }
  }

  /**
   * Refunds a take's debit, if the ledger holds one: the amount is the
   * ledger's, and GenerationCreditsService.refund is idempotent per take id,
   * so every failure path may call this. A refund error is logged loudly and
   * never masks the take's own failure.
   */
  private async refundPartTakeIfCharged(userId: string, takeId: string) {
    try {
      const debit = await prisma.generationCreditTransaction.findFirst({
        where: { userId, jobId: takeId, type: "debit" },
        select: { amountCents: true },
      });
      if (!debit || debit.amountCents <= 0) return;
      await this.credits.refund(
        userId,
        debit.amountCents,
        "remix_part_failed_refund",
        takeId,
      );
    } catch (error) {
      this.logger.error(
        `Part take refund failed (take=${takeId}, error=${
          error instanceof Error ? error.name : "unknown"
        }); reconcile the credit ledger for this take.`,
      );
    }
  }

  async deletePartTakeAudio(
    projectId: string,
    takeId: string,
    storageUri: string | null,
  ): Promise<void> {
    if (!storageUri) return;
    try {
      await this.storageProvider.delete(storageUri);
    } catch (error) {
      // Ids only: the URI and the provider error body stay out of logs.
      this.logger.warn(
        `Part take audio delete failed (project=${projectId}, take=${takeId}, error=${
          error instanceof Error ? error.name : "unknown"
        })`,
      );
    }
  }

  /** Streams a COMPLETED take's conformed FLAC (#1901). Owner-only. */
  async getPartTakeAudio(
    userId: string,
    projectId: string,
    takeId: string,
  ): Promise<RemixPartTakeAudio> {
    await loadOwnedProject(userId, projectId);
    const take = await prisma.remixPartTake.findFirst({
      where: { id: takeId, projectId },
      select: { status: true, storageUri: true, mimeType: true },
    });
    if (!take || take.status !== "completed" || !take.storageUri) {
      throw new NotFoundException({
        code: "take_not_found",
        message: "This AI part take has no audio.",
      });
    }
    const data = await this.storageProvider.download(take.storageUri);
    if (!data) {
      throw new NotFoundException({
        code: "take_not_found",
        message: "This AI part take has no audio.",
      });
    }
    return { data, mimeType: take.mimeType ?? "audio/flac" };
  }
}
