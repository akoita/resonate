import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PromptModerationService } from "../moderation/prompt-moderation.service";
import { Queue } from "bullmq";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { EventBus } from "../shared/event_bus";
import { RemixEligibilityService } from "./remix-eligibility.service";
import {
  buildRemixGenerationInput,
  REMIX_GENERATION_DEFAULT_DURATION_SECONDS,
  RemixGenerationProviderError,
  type RemixGenerationConstraints,
  type RemixGenerationProvider,
  type StemRenderAuthorization,
  stemTransformFromAiTarget,
  validateStemTransform,
  type RemixStemTransform,
} from "./remix-generation.provider";
import { estimateGenerationCostUsd } from "../generation/generation-cost-model";
import { GenerationCreditsService, InsufficientCreditsException } from "../credits/generation-credits.service";
import { LEDGER_REASON } from "../credits/metered-actions";
import type { StemMixRenderer } from "./remix-stem-mix.renderer";
import type { LayeredRemixRenderer } from "./remix-layered-renderer";
import { draftGridFor, timelineDownbeats } from "./remix-cues";
import { recordRemixRenderWatermark } from "./remix-watermark-record";
import { parseRemixAutomation, timedStemAutomation } from "./remix-automation";
import { mashupConformPlan, REMIX_MASHUP_DSP_VERSION, parseRemixMashup } from "./remix-mashup";
import {
  activeIntervalsForArrangement,
  deriveSectionGrid,
  parseGridOverride,
  parseStemArrangement,
} from "./remix-arrangement";
import { readStoredRemixFx, remixFxSpeed, type RemixRenderFx } from "./remix-fx";
import { RemixEntitlementsService } from "./remix-entitlements";
import {
  gateIntervalsForBlocks,
  resolveStoredRemixStructure,
  structureBlockCount,
  structureTimeline,
  type RemixRenderStructure,
  type RemixStructure,
} from "./remix-structure";
import { readStoredRemixBeat, type RemixRenderBeat } from "./remix-beat";
import { readStoredRemixParts, type RemixRenderPart, type RemixRenderParts } from "./remix-parts";
import type {
  RemixGenerationJobData,
  RemixPartTakeJobData,
  RemixProjectWithStems,
} from "./remix-project.types";
import { leadSourceStems, loadProject } from "./remix-project-access";
import {
  REMIX_PREVIOUS_DRAFTS_MAX,
  archiveEntryFromProject,
  draftGroundingFromMetadata,
  groundingAiGenerated,
  groundingWithAiParts,
  normalizeMetadataObject,
  normalizeRemixGenerationError,
  previousDraftsFromMetadata,
  remixGenerationStatusFromMetadata,
  renderIncludesAiParts,
  selectRemixDraftGrounding,
  stemTransformLabel,
} from "./remix-draft-metadata";
import { toRemixProjectResponse } from "./remix-project-response";
import {
  type RemixLimits,
  projectEntitlements,
  enforceRateLimit,
  checkProjectEligibility,
  loadOwnedProject,
  publishDenialEvents,
  recordGenerationCost,
} from "./remix-project-checks";

/** Making a remix draft: the request, the job that renders it, and its failures. */
export class RemixDraftGeneration {
  private readonly logger = new Logger("RemixProjectService");

  constructor(
    private readonly rateLimits: Map<string, number[]>,
    private readonly limits: RemixLimits,
    private readonly entitlements: RemixEntitlementsService,
    private readonly eventBus: EventBus,
    private readonly eligibilityService: RemixEligibilityService,
    private readonly generationQueue: Queue<
      RemixGenerationJobData | RemixPartTakeJobData
    >,
    private readonly credits: GenerationCreditsService,
    private readonly stemMixRenderer: StemMixRenderer,
    private readonly generationProvider: RemixGenerationProvider,
    private readonly promptModeration?: PromptModerationService,
    private readonly layeredRenderer?: LayeredRemixRenderer,
  ) {}

  /**
   * Enqueues an AI remix draft through BullMQ. Eligibility is re-checked here:
   * generation is a rights-relevant action, so the creation-time decision is
   * not trusted (source state may have changed). The provider call itself runs
   * in the worker so the HTTP response is not held open by Lyria/storage.
   */
  async generateDraft(
    userId: string,
    projectId: string,
    options: {
      constraints?: RemixGenerationConstraints;
      retry?: boolean;
      force?: boolean;
      /** Targeted per-stem operation (#1316); variation mode only. */
      stemTransform?: RemixStemTransform;
      /** #2550: also render pre-master stems (stem_mix, Pro). */
      renderStems?: boolean;
    } = {},
  ) {
    enforceRateLimit(this.rateLimits, "generate", userId, this.limits.maxGenerationsPerHour);

    const project = await loadOwnedProject(userId, projectId);
    const renderStems = options.renderStems === true;
    if (renderStems) {
      if (project.mode !== "stem_mix") {
        throw new BadRequestException({
          code: "stems_need_stem_mix",
          message:
            "Stems can only be rendered for a Mix stems draft: AI drafts have no separate layers.",
        });
      }
      const decision = await this.entitlements.pro(userId);
      if (!decision.allowed) {
        throw new ForbiddenException({
          code: "pro_required",
          message:
            "Rendering stems is a Pro tool, which this account can't use right now.",
          fields: ["renderStems"],
          policyVersion: decision.policyVersion,
        });
      }
    }
    const stemIds = project.stems.map((stem) => stem.stemId);
    const retryRequested = options.retry === true || options.force === true;
    const currentStatus = remixGenerationStatusFromMetadata(
      project.generationMetadata,
    );

    if (project.status !== "draft") {
      throw new BadRequestException(
        project.status === "published"
          ? "This remix project was published and can no longer generate drafts."
          : "Only draft projects can generate remix drafts",
      );
    }
    if (
      project.generationJobId &&
      !retryRequested &&
      (currentStatus === "pending" ||
        currentStatus === "processing" ||
        currentStatus === "completed" ||
        currentStatus === "failed" ||
        currentStatus === null)
    ) {
      throw new BadRequestException(
        `A generation job (${project.generationJobId}) is already recorded for this project. Use retry=true to replace a completed or failed generation.`,
      );
    }
    if (
      retryRequested &&
      (currentStatus === "pending" || currentStatus === "processing") &&
      !this.generationJobIsStale(project.generationMetadata)
    ) {
      throw new ConflictException(
        `Generation job ${project.generationJobId} is still active for this project.`,
      );
    }
    if (
      (project.mode === "variation" || project.mode === "extension") &&
      !project.prompt?.trim()
    ) {
      throw new BadRequestException(
        `A prompt is required for ${project.mode} mode`,
      );
    }

    // Prompt-safety moderation (#1343). The self-hosted generation path has no
    // vendor safety filter, so we screen the prompt here — before any queue or
    // credit debit — and reject unambiguous PUP violations. Runs on prompted
    // modes only (stem_mix carries no prompt → screen() is a no-op).
    const moderation = (
      this.promptModeration ?? new PromptModerationService()
    ).screen(project.prompt);
    if (!moderation.allowed) {
      this.eventBus.publish({
        eventName: "remix.policy_rejected",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        creatorId: userId,
        sourceTrackId: project.sourceTrackId,
        stemIds,
        reasonCodes: [moderation.reasonCode],
        policyVersion: project.policyVersion,
      });
      throw new UnprocessableEntityException({
        message: moderation.message,
        code: "prompt_rejected",
        category: moderation.category,
      });
    }

    // Saved AI target fallback (#1882): with no explicit request transform, a
    // variation project generates against the target the studio persisted.
    // An explicit stemTransform always wins; the derived one goes through the
    // same validation and labelling below.
    let requestedTransform = options.stemTransform;
    if (!requestedTransform) {
      const fromSaved = stemTransformFromAiTarget(
        project.aiTarget,
        project.mode,
      );
      if (fromSaved.error) {
        throw new BadRequestException(fromSaved.error);
      }
      requestedTransform = fromSaved.transform;
    }

    // Per-stem transform (#1316): validated against the live project before
    // any provider work, then labelled with the catalog stem type so prompt
    // framing and metadata speak the user's language ("drums", not an id).
    const transformProblem = validateStemTransform(requestedTransform, {
      mode: project.mode,
      stems: project.stems.map((stem) => ({
        stemId: stem.stemId,
        muted: stem.muted,
      })),
    });
    if (transformProblem) {
      throw new BadRequestException(transformProblem);
    }
    const stemTransform: RemixStemTransform | undefined = requestedTransform
      ? {
          kind: requestedTransform.kind,
          ...(requestedTransform.stemId
            ? { stemId: requestedTransform.stemId }
            : {}),
          ...(requestedTransform.kind === "replace_stem"
            ? {
                stemLabel: stemTransformLabel(
                  project.stems.find(
                    (stem) => stem.stemId === requestedTransform?.stemId,
                  ),
                ),
              }
            : {}),
        }
      : undefined;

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
        message: "Remix generation is not allowed for this source",
        eligibility,
      });
    }

    const generationInput = buildRemixGenerationInput(
      {
        id: project.id,
        creatorUserId: project.creatorUserId,
        sourceTrackId: project.sourceTrackId,
        mode: project.mode,
        prompt: project.prompt,
        licenseType: project.licenseType,
        licenseId: project.licenseId,
        policyVersion: project.policyVersion,
        source: {
          rightsRoute:
            project.sourceTrack.rightsRoute ??
            project.sourceTrack.release.rightsRoute ??
            null,
          contentStatus: project.sourceTrack.contentStatus,
        },
        // Per-stem features (#1184) feed prompt conditioning; muted
        // stems are excluded from hint derivation like from renders.
        stems: project.stems.map((stem) => ({
          stemId: stem.stemId,
          muted: stem.muted,
          audioFeatures: stem.stem.audioFeatures ?? undefined,
        })),
      },
      options.constraints,
      stemTransform,
    );
    const jobId = `rmxgen_${project.id}_${randomUUID()}`;
    const requestedAt = new Date().toISOString();
    // Honest grounding provenance (#1181/#1182): stem_audio = rendered from
    // licensed stems; audio_conditioned = model conditions on mixed stem audio;
    // feature_conditioned = prompt generation guided by measured tempo/key;
    // prompt_only = nothing from the source audio shaped the output.
    const grounding = selectRemixDraftGrounding({
      mode: generationInput.mode,
      sourceFeatureHints: generationInput.sourceFeatureHints,
      providerKind: process.env.REMIX_GENERATION_PROVIDER_KIND,
    });
    const aiGenerated = groundingAiGenerated(grounding);
    // Draft versions (#1320): a regeneration must not orphan the previous
    // completed output. claimGenerationJob archives it (capped) so the studio
    // can A/B versions, computing the list from the row re-read under its
    // lock (#1910). Archived outputs persist (and stay streamable) until the
    // owner deletes the version (deleteDraftVersion, #1910) — regeneration
    // never deletes stored audio, and an entry that falls off the cap is only
    // unlisted.
    const baseMetadata = {
      status: "pending",
      mode: generationInput.mode,
      grounding,
      aiGenerated,
      ...(generationInput.sourceFeatureHints
        ? { sourceFeatureHints: generationInput.sourceFeatureHints }
        : {}),
      stemIds: generationInput.stemIds,
      ...(generationInput.stemTransform
        ? { stemTransform: generationInput.stemTransform }
        : {}),
      constraints: generationInput.constraints as object,
      ...(renderStems ? { renderStems: true } : {}),
      estimatedCostUsd: null,
      policyVersion: eligibility.policyVersion,
      voiceLikenessAllowed: false,
      output: {
        outputUri: null,
        mimeType: null,
        synthIdPresent: null,
        seed: null,
        sampleRate: null,
      },
      requestedAt,
    };

    // The persisted pending metadata (with retryOfJobId/previousDrafts from
    // the locked row) — the failure path below must write this, never a copy
    // built from the pre-eligibility read.
    const pendingMetadata = await this.claimGenerationJob({
      projectId: project.id,
      jobId,
      retryRequested,
      metadata: baseMetadata,
    });

    try {
      await this.generationQueue.add(
        "generate-remix-draft",
        {
          jobId,
          userId,
          projectId: project.id,
          generationInput,
          ...(renderStems ? { renderStems: true } : {}),
        },
        {
          jobId,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch {
      const normalized = new RemixGenerationProviderError(
        "provider_unavailable",
        "The remix generation job could not be queued. Please try again later.",
        true,
      );
      await this.recordGenerationFailure({
        project,
        userId,
        jobId,
        metadata: pendingMetadata,
        error: normalized,
      });
      throw normalized;
    }
    const updated = (await loadProject(project.id))!;

    this.eventBus.publish({
      eventName: "remix.generation_started",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      remixProjectId: project.id,
      creatorId: userId,
      sourceTrackId: project.sourceTrackId,
      provider: "remix-queue",
      generationJobId: jobId,
      mode: generationInput.mode,
      grounding,
      aiGenerated,
      policyVersion: eligibility.policyVersion,
    });

    return toRemixProjectResponse(
      updated,
      undefined,
      await projectEntitlements(this.entitlements, userId),
    );
  }

  async processGenerationJob(data: RemixGenerationJobData) {
    const project = await loadOwnedProject(data.userId, data.projectId);
    if (project.generationJobId !== data.jobId) {
      return {
        skipped: true,
        reason: "stale_job",
        generationJobId: project.generationJobId,
      };
    }

    const currentMetadata = normalizeMetadataObject(project.generationMetadata);
    if (currentMetadata.status === "completed") {
      return { skipped: true, reason: "already_completed" };
    }

    // #1421 realized-cost telemetry: the processing wall-clock window starts
    // here (mirroring the processingStartedAt written below) and ends when the
    // job settles, so the record captures backend time spent on the render.
    const processingStartedAtMs = Date.now();

    // jobId-scoped writes: after a stale reclaim, a superseded worker run
    // must never overwrite the replacement job's metadata.
    const claimed = await prisma.remixProject.updateMany({
      where: { id: project.id, generationJobId: data.jobId },
      data: {
        generationMetadata: {
          ...currentMetadata,
          status: "processing",
          processingStartedAt: new Date().toISOString(),
        } as Prisma.JsonObject,
      },
    });
    if (claimed.count === 0) {
      return { skipped: true, reason: "stale_job" };
    }

    // #1421: the AI render's requested duration, used for cost telemetry on both
    // the success and failure paths. stem_mix carries no explicit duration and
    // is not AI-generated, so the default 30s block is used only as a nominal
    // wall-clock reference (sellPriceCents stays 0 for it — nothing is debited).
    const recordDurationSeconds =
      data.generationInput.constraints?.durationSeconds ??
      REMIX_GENERATION_DEFAULT_DURATION_SECONDS;
    // #1421: only record telemetry once the provider render was actually
    // entered, so a pre-render credit block never emits a cost record.
    let providerCallStarted = false;

    // #1334: credits charged for this job's AI render, refunded on failure.
    let debitedCents = 0;
    try {
      // Section grid (#1314): derived deterministically from measured features
      // at process time, exactly like the studio derives it, so the persisted
      // per-stem masks gate the render at the same boundaries the user saw.
      const sectionGrid = deriveSectionGrid(
        leadSourceStems(project).map((stem) => ({
          audioFeatures: stem.stem.audioFeatures,
        })),
        parseGridOverride(project.gridOverride),
      );
      // Structure blocks (#1899), read live and tolerantly: a malformed row, a
      // section outside the current grid, or a timeline over the safety cap
      // fails open to the original order — never an oversized render.
      // With a structure, masks are block-indexed and gate timeline spans.
      const resolvedStructure = resolveStoredRemixStructure(
        project.structure,
        sectionGrid,
      );
      if (resolvedStructure.overCap) {
        this.logger.warn(
          `Remix project ${project.id}: stored structure exceeds the timeline cap; rendering the original order`,
        );
      }
      const projectStructure = resolvedStructure.structure;
      const renderStructure: RemixRenderStructure | undefined =
        sectionGrid && projectStructure
          ? {
              structure: projectStructure,
              segments: structureTimeline(
                sectionGrid,
                projectStructure.blocks,
              ),
            }
          : undefined;
      // Automation lanes (#2541), resolved on the timeline's downbeats in
      // timeline time (the mixer divides by speed). A bar the timeline no
      // longer has drops its point.
      const projectAutomation = parseRemixAutomation(
        project.automation,
        project.stems.map((stem) => stem.stemId),
      );
      const automationDownbeats =
        projectAutomation && sectionGrid?.kind === "bars"
          ? timelineDownbeats(
              sectionGrid,
              renderStructure?.segments ??
                structureTimeline(sectionGrid, null),
            )
          : [];
      // Mashups (#2559): B's stems are conformed to A's bars when the
      // project has a recipe; without one (or without a bar grid on A) B
      // plays as it is, and the render records why.
      const projectMashup = project.secondarySourceTrackId
        ? parseRemixMashup(project.mashup)
        : null;
      const mashupPlan = projectMashup
        ? mashupConformPlan({
            leadGrid: sectionGrid,
            secondaryStems: project.stems
              .filter(
                (stem) => stem.stem.trackId === project.secondarySourceTrackId,
              )
              .map((stem) => ({ audioFeatures: stem.stem.audioFeatures })),
            mashup: projectMashup,
          })
        : null;
      const mashupConform =
        mashupPlan && "conform" in mashupPlan ? mashupPlan.conform : null;
      if (mashupPlan && "skipped" in mashupPlan) {
        this.logger.warn(
          `Remix project ${project.id}: second source not conformed (${mashupPlan.skipped})`,
        );
      }
      const liveStemArrangement = project.stems.map((stem) => {
        const mask = sectionGrid
          ? renderStructure
            ? gateIntervalsForBlocks(
                renderStructure.segments,
                parseStemArrangement(stem.arrangement)?.sections,
              )
            : activeIntervalsForArrangement(
                sectionGrid,
                parseStemArrangement(stem.arrangement),
              )
          : null;
        const automation = timedStemAutomation(
          projectAutomation,
          stem.stemId,
          automationDownbeats,
        );
        return {
          stemId: stem.stemId,
          gainDb: stem.gainDb,
          muted: stem.muted,
          ...(mask !== null ? { activeIntervals: mask } : {}),
          ...(automation ? { automation } : {}),
          ...(mashupConform &&
          stem.stem.trackId === project.secondarySourceTrackId
            ? { conform: mashupConform }
            : {}),
        };
      });
      // Shared effects recipe (#1897), read live at process time like the
      // arrangement. Echo timing uses the grid tempo only for bar grids.
      // Effects are deterministic DSP: grounding is unchanged.
      const projectEffects = readStoredRemixFx(project.effects);
      const renderFx: RemixRenderFx | undefined = projectEffects
        ? {
            effects: projectEffects,
            bpm: sectionGrid?.kind === "bars" ? sectionGrid.bpm : null,
          }
        : undefined;
      // Beat maker (#1902), read live and tolerantly against the resolved
      // timeline: a stale per-block list fails open to on-everywhere. A beat
      // needs a bar grid with a tempo; without one it is skipped (logged).
      // A synthesized beat is neither AI nor source audio: grounding is
      // unchanged.
      const projectBeat = sectionGrid
        ? readStoredRemixBeat(
            project.beat,
            structureBlockCount(sectionGrid, projectStructure),
          )
        : null;
      // A muted beat is skipped entirely: no input, no addedParts.
      const renderBeat: RemixRenderBeat | undefined =
        projectBeat &&
        !projectBeat.muted &&
        sectionGrid?.kind === "bars" &&
        sectionGrid.bpm &&
        sectionGrid.bpm > 0
          ? {
              beat: projectBeat,
              grid: sectionGrid,
              segments:
                renderStructure?.segments ??
                structureTimeline(sectionGrid, null),
            }
          : undefined;
      if (projectBeat && !projectBeat.muted && !renderBeat) {
        this.logger.warn(
          `Remix project ${project.id}: stored beat has no bar grid to play on; rendering without it`,
        );
      }
      // AI parts (#1901), read live and tolerantly like the beat: audible
      // parts with a completed take of THIS project (and role) are mixed;
      // the others are recorded with a reason, never an error. Rendering
      // them is free — the takes were already paid for.
      const renderParts = await this.resolveRenderParts(
        project,
        sectionGrid,
        projectStructure,
        renderStructure,
      );
      // Per-stem transform (#1316): replace_stem conditions and renders on the
      // BED — every stem except the target — so the generated layer takes the
      // target's place instead of doubling it. add_layer keeps the full bed.
      const transform = data.generationInput.stemTransform;
      const bedStemArrangement =
        transform?.kind === "replace_stem" && transform.stemId
          ? liveStemArrangement.filter(
              (stem) => stem.stemId !== transform.stemId,
            )
          : liveStemArrangement;
      const activeStemIds = bedStemArrangement
        .filter((stem) => !stem.muted)
        .map((stem) => stem.stemId);

      // #1214: re-verify ownership + current eligibility in the worker before
      // any render path can load or decrypt source audio. The request-time
      // check is not sufficient — consent, quarantine, licensing, content
      // status, and project state can change while a job is queued.
      const encryptedActiveStemCount = await prisma.stem.count({
        where: { id: { in: activeStemIds }, isEncrypted: true },
      });
      const renderEligibility = await checkProjectEligibility(this.eligibilityService,
        data.userId,
        project,
        project.stems.map((stem) => stem.stemId),
      );
      if (!renderEligibility.allowed) {
        if (encryptedActiveStemCount > 0) {
          this.eventBus.publish({
            eventName: "remix.encrypted_render_denied",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            remixProjectId: project.id,
            creatorId: data.userId,
            sourceTrackId: project.sourceTrackId,
            generationJobId: data.jobId,
            purpose: "remix-render-authorized",
            encryptedStemCount: encryptedActiveStemCount,
            reason: "ineligible",
          });
        }
        throw new RemixGenerationProviderError(
          "invalid_input",
          "This remix can no longer be generated because the source's remix permissions changed.",
          false,
        );
      }

      // Render grant built here (never from the queue payload): only stems the
      // worker just re-confirmed as eligible may be decrypted by the mixer.
      const renderAuthorization: StemRenderAuthorization = {
        userId: data.userId,
        remixProjectId: project.id,
        authorizedStemIds: new Set(activeStemIds),
      };
      if (encryptedActiveStemCount > 0) {
        this.eventBus.publish({
          eventName: "remix.encrypted_render_authorized",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          remixProjectId: project.id,
          creatorId: data.userId,
          sourceTrackId: project.sourceTrackId,
          generationJobId: data.jobId,
          purpose: "remix-render-authorized",
          encryptedStemCount: encryptedActiveStemCount,
        });
      }

      // #2550: stems are lossless copies of the arranged layers, so they are
      // only written for an account that can download them right now: Pro
      // plus the export right (a commercial license on the source stems).
      // Otherwise the draft renders without them and says why.
      let stemsSkipped: "pro_required" | "export_not_allowed" | null = null;
      let renderStemsInput: { stemLabels: Record<string, string> } | null =
        null;
      if (data.renderStems && data.generationInput.mode === "stem_mix") {
        if (!renderEligibility.allowedActions.includes("export")) {
          stemsSkipped = "export_not_allowed";
        } else if (!(await this.entitlements.pro(data.userId)).allowed) {
          stemsSkipped = "pro_required";
        } else {
          renderStemsInput = {
            stemLabels: Object.fromEntries(
              project.stems.map((stem) => {
                const label =
                  stem.stem.title?.trim() || stem.stem.type?.trim() || "Stem";
                // Mashups (#2559): B's stems say which track they are from.
                const fromSecondary =
                  project.secondarySourceTrackId &&
                  stem.stem.trackId === project.secondarySourceTrackId;
                const trackTitle = project.secondarySourceTrack?.title?.trim();
                return [
                  stem.stemId,
                  fromSecondary && trackTitle ? `${trackTitle} ${label}` : label,
                ];
              }),
            ),
          };
        }
      }

      // #1334 generation-credit meter: AI (prompted) draft rendering is a
      // metered generation, so it debits the user's prepaid balance before the
      // provider call. stem_mix is pure DSP (no generation), so it is free and
      // never charged. An insufficient balance throws here and the job fails
      // before any generation work. The debit is refunded in the catch below if
      // the render throws, so a failed draft is never charged.
      const isAiGeneration = data.generationInput.mode !== "stem_mix";
      if (isAiGeneration) {
        const durationSeconds =
          data.generationInput.constraints?.durationSeconds ??
          REMIX_GENERATION_DEFAULT_DURATION_SECONDS;
        const costCents = this.credits.costForDurationCents(durationSeconds);
        // debit throws (and leaves debitedCents at 0) on insufficient balance,
        // so the catch below never refunds a charge that never happened.
        await this.credits.debit(
          data.userId,
          costCents,
          LEDGER_REASON.remixDraft,
          data.jobId,
          "remix_draft",
        );
        debitedCents = costCents;
      }

      // Mode routing: stem_mix renders arranged stems with pure DSP (#1189);
      // prompted modes ask the configured provider for generated audio. Lyria
      // output is treated as one additive layer (#1209), then mixed back over
      // the live arranged stems so the final draft keeps source fidelity.
      providerCallStarted = true;
      const providerJob =
        data.generationInput.mode === "stem_mix"
          ? await this.stemMixRenderer.render({
              remixProjectId: project.id,
              stems: bedStemArrangement,
              authorization: renderAuthorization,
              ...(renderFx ? { fx: renderFx } : {}),
              ...(renderStructure ? { structure: renderStructure } : {}),
              ...(renderBeat ? { beat: renderBeat } : {}),
              ...(renderParts ? { parts: renderParts } : {}),
              ...(renderStemsInput ? { renderStems: renderStemsInput } : {}),
            })
          : await this.maybeRenderStemPlusAiLayer({
              projectId: project.id,
              generationInput: data.generationInput,
              stems: bedStemArrangement,
              authorization: renderAuthorization,
              ...(renderFx ? { fx: renderFx } : {}),
              ...(renderStructure ? { structure: renderStructure } : {}),
              ...(renderBeat ? { beat: renderBeat } : {}),
              ...(renderParts ? { parts: renderParts } : {}),
            });
      // #2573: the admin-only token row for a watermarked draft. A failure is
      // logged, never thrown: the render has succeeded and ships either way.
      if (providerJob.watermark) {
        await recordRemixRenderWatermark({
          watermark: providerJob.watermark,
          remixProjectId: project.id,
          generationJobId: data.jobId,
          renderJobId: providerJob.jobId,
          userId: data.userId,
          sourceTrackId: project.sourceTrackId,
          secondarySourceTrackId: project.secondarySourceTrackId ?? null,
          stemIds: activeStemIds,
          eligibility: renderEligibility.stems,
          policyVersion: renderEligibility.policyVersion,
        }).catch((error: unknown) => {
          this.logger.warn(
            `Remix project ${project.id}: watermark token row not recorded for job ${data.jobId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
      }
      const completedAt = new Date().toISOString();
      // #1901: a render that mixed at least one AI part is AI-assisted — a
      // stem_audio draft becomes stem_plus_ai with aiGenerated true.
      const aiPartsRendered = renderIncludesAiParts({
        renderMetadata: providerJob.renderMetadata,
        conditioningParts: providerJob.conditioningParts,
      });
      const completedGrounding = groundingWithAiParts(
        draftGroundingFromMetadata(currentMetadata) ??
          selectRemixDraftGrounding({
            mode: data.generationInput.mode,
            sourceFeatureHints: data.generationInput.sourceFeatureHints,
            providerKind: process.env.REMIX_GENERATION_PROVIDER_KIND,
          }),
        aiPartsRendered,
      );
      // #2540: the draft's bar grid in draft seconds, for the DJ extended
      // export (stem_mix renders only: their timeline is exactly the
      // arrangement's, at the recipe's speed).
      const draftGrid =
        data.generationInput.mode === "stem_mix" &&
        sectionGrid?.kind === "bars"
          ? draftGridFor(
              sectionGrid,
              renderStructure?.segments ??
                structureTimeline(sectionGrid, null),
              remixFxSpeed(projectEffects),
            )
          : null;
      const completedMetadata = {
        ...currentMetadata,
        draftGrid,
        ...(aiPartsRendered
          ? {
              grounding: completedGrounding,
              aiGenerated: groundingAiGenerated(completedGrounding),
            }
          : {}),
        status: "completed",
        providerJobId: providerJob.jobId,
        estimatedCostUsd: providerJob.estimatedCostUsd ?? null,
        output: providerJob.outputMetadata,
        ...(providerJob.generatedLayers
          ? { generatedLayers: providerJob.generatedLayers }
          : {}),
        ...(providerJob.sourceArrangement
          ? { sourceArrangement: providerJob.sourceArrangement }
          : {}),
        ...(providerJob.renderMetadata
          ? {
              renderMetadata: {
                ...providerJob.renderMetadata,
                // Mashups (#2559): the recipe and how B was placed, or why
                // it was not.
                ...(mashupPlan && projectMashup
                  ? {
                      mashup: projectMashup,
                      mashupDspVersion: REMIX_MASHUP_DSP_VERSION,
                      ...("conform" in mashupPlan
                        ? { mashupConform: mashupPlan.conform }
                        : { mashupSkipped: mashupPlan.skipped }),
                    }
                  : {}),
              },
            }
          : {}),
        ...(providerJob.conditioningEffects
          ? { conditioningEffects: providerJob.conditioningEffects }
          : {}),
        ...(providerJob.conditioningStructure
          ? { conditioningStructure: providerJob.conditioningStructure }
          : {}),
        ...(providerJob.conditioningBeat
          ? { conditioningBeat: providerJob.conditioningBeat }
          : {}),
        ...(providerJob.conditioningParts
          ? { conditioningParts: providerJob.conditioningParts }
          : {}),
        // #2550: the stored pre-master stems, or why they were left out.
        ...(providerJob.renderedStems
          ? { stems: providerJob.renderedStems }
          : {}),
        ...(stemsSkipped ? { stemsSkipped } : {}),
        completedAt,
        failedAt: null,
        errorCode: null,
        errorMessage: null,
      };
      const persisted = await prisma.remixProject.updateMany({
        where: { id: project.id, generationJobId: data.jobId },
        data: {
          generationProvider: providerJob.provider,
          generationMetadata: completedMetadata as Prisma.JsonObject,
        },
      });
      if (persisted.count === 0) {
        // Superseded mid-flight by a stale-window retry; the provider call
        // succeeded but its result belongs to a job the project no longer
        // tracks. Drop it without publishing a completion event.
        return { skipped: true, reason: "stale_job" };
      }
      this.eventBus.publish({
        eventName: "remix.generation_completed",
        eventVersion: 1,
        occurredAt: completedAt,
        remixProjectId: project.id,
        creatorId: data.userId,
        sourceTrackId: project.sourceTrackId,
        provider: providerJob.provider,
        generationJobId: data.jobId,
        mode: data.generationInput.mode,
        grounding: completedGrounding,
        aiGenerated: groundingAiGenerated(completedGrounding),
        policyVersion:
          typeof currentMetadata.policyVersion === "string"
            ? currentMetadata.policyVersion
            : project.policyVersion,
      });

      // #1421: realized-cost telemetry for the completed render. The estimated
      // cost is the provider's own estimate (present for AI renders, absent for
      // pure-DSP stem_mix); sellPriceCents is what was debited (0 for stem_mix).
      await recordGenerationCost(this.eventBus, this.logger, {
        jobId: data.jobId,
        userId: data.userId,
        path: providerJob.provider,
        durationSeconds: recordDurationSeconds,
        wallClockMs: Date.now() - processingStartedAtMs,
        // 0 when the provider reports no cost estimate (pure-DSP stem_mix is
        // free) rather than fabricating a rate.
        estimatedCostUsd: providerJob.estimatedCostUsd ?? 0,
        sellPriceCents: debitedCents,
      });

      return { remixProjectId: project.id, generationJobId: data.jobId };
    } catch (error) {
      // #1334: a credit block is not a generation failure — nothing was charged
      // (debitedCents is still 0) and no render was attempted. Surface the 402
      // verbatim so the meter's intent stays legible instead of being masked as
      // a normalized provider error.
      if (error instanceof InsufficientCreditsException) {
        throw error;
      }
      const normalized = normalizeRemixGenerationError(error);
      // Refund the metered credits when a debited AI draft fails so the user is
      // not charged for a draft they never got. Idempotent per jobId, so it is
      // safe even if a retry ran the debit again. Best-effort — a refund failure
      // never masks the original error.
      if (debitedCents > 0) {
        await this.credits
          .refund(data.userId, debitedCents, "remix_draft_failed_refund", data.jobId)
          .catch(() => undefined);
      }
      await this.recordGenerationFailure({
        project,
        userId: data.userId,
        jobId: data.jobId,
        metadata: currentMetadata,
        error: normalized,
      });

      // #1421: record realized cost for a failure that happened after the
      // provider render was entered — a failed AI render (e.g. a self-hosted GPU
      // cold start) still incurs cost worth reconciling. The provider is unknown
      // on failure, so the baseline remix path key is used (defaults to the same
      // rate). stem_mix is pure DSP with no generation cost, so 0. Best-effort
      // and isolated: never masks the original error.
      if (providerCallStarted) {
        await recordGenerationCost(this.eventBus, this.logger, {
          jobId: data.jobId,
          userId: data.userId,
          path: "remix-stub",
          durationSeconds: recordDurationSeconds,
          wallClockMs: Date.now() - processingStartedAtMs,
          estimatedCostUsd:
            data.generationInput.mode === "stem_mix"
              ? 0
              : estimateGenerationCostUsd("remix-stub", recordDurationSeconds),
          sellPriceCents: debitedCents,
        });
      }

      throw normalized;
    }
  }

  /**
   * Claims the project for a new generation job and persists its pending
   * metadata. Runs under a row lock and derives `retryOfJobId` and the
   * archived `previousDrafts` (#1320) from the row re-read under that lock,
   * not from the caller's earlier read: a version deleted meanwhile
   * (deleteDraftVersion, #1910) must stay deleted. Returns the metadata
   * actually written.
   */
  private async claimGenerationJob(input: {
    projectId: string;
    jobId: string;
    retryRequested: boolean;
    metadata: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" = ${input.projectId} FOR UPDATE`;
      const fresh = await tx.remixProject.findUnique({
        where: { id: input.projectId },
        select: {
          generationJobId: true,
          generationProvider: true,
          generationMetadata: true,
        },
      });
      const archiveEntry =
        input.retryRequested && fresh ? archiveEntryFromProject(fresh) : null;
      const previousDrafts = [
        ...(archiveEntry ? [archiveEntry] : []),
        ...previousDraftsFromMetadata(fresh?.generationMetadata),
      ].slice(0, REMIX_PREVIOUS_DRAFTS_MAX);
      const metadata: Record<string, unknown> = {
        ...input.metadata,
        retryOfJobId: input.retryRequested
          ? (fresh?.generationJobId ?? null)
          : null,
        ...(previousDrafts.length > 0 ? { previousDrafts } : {}),
      };
      const metadataJson = JSON.stringify(metadata);

      const updated = input.retryRequested
        ? await tx.$executeRaw`
            UPDATE "RemixProject"
            SET
              "generationProvider" = 'remix-queue',
              "generationJobId" = ${input.jobId},
              "generationMetadata" = ${metadataJson}::jsonb,
              "updatedAt" = NOW()
            WHERE "id" = ${input.projectId}
              AND (
                "generationJobId" IS NULL
                OR COALESCE("generationMetadata"->>'status', 'completed') IN ('completed', 'failed')
                OR COALESCE(
                     ("generationMetadata"->>'processingStartedAt')::timestamptz,
                     ("generationMetadata"->>'requestedAt')::timestamptz,
                     '-infinity'::timestamptz
                   ) <= NOW() - make_interval(secs => ${this.limits.generationStaleAfterMs / 1000})
              )
          `
        : await tx.$executeRaw`
            UPDATE "RemixProject"
            SET
              "generationProvider" = 'remix-queue',
              "generationJobId" = ${input.jobId},
              "generationMetadata" = ${metadataJson}::jsonb,
              "updatedAt" = NOW()
            WHERE "id" = ${input.projectId}
              AND "generationJobId" IS NULL
          `;

      if (updated === 0) {
        throw new ConflictException(
          "A generation job is already active or recorded for this project; reload the project.",
        );
      }
      return metadata;
    });
  }

  /**
   * Render-time AI parts (#1901), read tolerantly from the owned project's
   * stored `remix-parts/v1` against the resolved timeline (a stale per-block
   * list fails open to on-everywhere, like the beat). Muted parts are left
   * out silently; a part whose take is not a take of THIS project with the
   * same role is skipped as `take_missing`, one that is not completed (or
   * has no stored audio) as `take_not_ready`. Parts need a bar grid with a
   * tempo; without one they are skipped (logged). Undefined when there is
   * nothing to render or record.
   */
  private async resolveRenderParts(
    project: RemixProjectWithStems,
    sectionGrid: ReturnType<typeof deriveSectionGrid>,
    projectStructure: RemixStructure | null,
    renderStructure: RemixRenderStructure | undefined,
  ): Promise<RemixRenderParts | undefined> {
    if (!project.parts) return undefined;
    const stored = readStoredRemixParts(
      project.parts,
      sectionGrid ? structureBlockCount(sectionGrid, projectStructure) : null,
    );
    const unmuted = stored?.parts.filter((part) => !part.muted) ?? [];
    if (unmuted.length === 0) return undefined;
    if (
      !sectionGrid ||
      sectionGrid.kind !== "bars" ||
      !sectionGrid.bpm ||
      !(sectionGrid.bpm > 0)
    ) {
      this.logger.warn(
        `Remix project ${project.id}: stored AI parts have no bar grid to play on; rendering without them`,
      );
      return undefined;
    }
    // Owner-only: takes are looked up within this (owned) project only.
    const takes = await prisma.remixPartTake.findMany({
      where: {
        projectId: project.id,
        id: { in: unmuted.map((part) => part.takeId) },
      },
      select: {
        id: true,
        role: true,
        bars: true,
        status: true,
        storageUri: true,
        provider: true,
        model: true,
        promptVersion: true,
        conform: true,
      },
    });
    const takeById = new Map(takes.map((take) => [take.id, take]));
    const parts: RemixRenderPart[] = [];
    const skipped: RemixRenderParts["skipped"] = [];
    for (const part of unmuted) {
      const take = takeById.get(part.takeId);
      if (!take || take.role !== part.role) {
        skipped.push({
          partId: part.id,
          takeId: part.takeId,
          reason: "take_missing",
        });
        continue;
      }
      if (take.status !== "completed" || !take.storageUri) {
        skipped.push({
          partId: part.id,
          takeId: part.takeId,
          reason: "take_not_ready",
        });
        continue;
      }
      const conform = normalizeMetadataObject(take.conform);
      parts.push({
        partId: part.id,
        role: part.role,
        takeId: take.id,
        gainDb: part.gainDb ?? 0,
        blocks: part.blocks ?? null,
        bars: take.bars,
        storageUri: take.storageUri,
        provider: take.provider,
        model: take.model,
        promptVersion: take.promptVersion,
        conformVersion:
          typeof conform.conformVersion === "string"
            ? conform.conformVersion
            : null,
      });
    }
    return {
      parts,
      skipped,
      grid: sectionGrid,
      segments:
        renderStructure?.segments ?? structureTimeline(sectionGrid, null),
    };
  }

  private async maybeRenderStemPlusAiLayer(input: {
    projectId: string;
    generationInput: RemixGenerationJobData["generationInput"];
    stems: Array<{ stemId: string; gainDb: number | null; muted: boolean }>;
    authorization: StemRenderAuthorization;
    /** Project effects recipe + grid tempo (#1897); absent = no effects. */
    fx?: RemixRenderFx;
    /** Structure blocks + timeline (#1899); absent = the original order. */
    structure?: RemixRenderStructure;
    /** Beat maker recipe + bar grid + timeline (#1902); absent = no beat. */
    beat?: RemixRenderBeat;
    /** AI parts + bar grid + timeline (#1901); absent = no parts. */
    parts?: RemixRenderParts;
  }) {
    const layerJob = await this.generationProvider.createRemixDraft(
      {
        ...input.generationInput,
        // Live arrangement at process time, mirroring stem_mix, so
        // audio-conditioned generation (#1182 slice 4) conditions on the
        // current mix and #1209 layered rendering keeps source stems current.
        stemArrangement: input.stems,
        ...(input.fx ? { renderFx: input.fx } : {}),
        ...(input.structure ? { renderStructure: input.structure } : {}),
        ...(input.beat ? { renderBeat: input.beat } : {}),
        ...(input.parts ? { renderParts: input.parts } : {}),
      },
      input.authorization,
    );

    if (process.env.REMIX_GENERATION_PROVIDER_KIND !== "lyria") {
      return layerJob;
    }
    if (!this.layeredRenderer) {
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        "Layered remix rendering is not available in this environment.",
        true,
      );
    }
    return this.layeredRenderer.render({
      remixProjectId: input.projectId,
      stems: input.stems,
      authorization: input.authorization,
      ...(input.fx ? { fx: input.fx } : {}),
      ...(input.structure ? { structure: input.structure } : {}),
      ...(input.beat ? { beat: input.beat } : {}),
      ...(input.parts ? { parts: input.parts } : {}),
      layer: {
        provider: layerJob.provider,
        jobId: layerJob.jobId,
        prompt: input.generationInput.prompt ?? null,
        constraints: input.generationInput.constraints as Record<string, unknown>,
        output: layerJob.outputMetadata,
        estimatedCostUsd: layerJob.estimatedCostUsd,
      },
    });
  }

  private generationJobIsStale(metadata: unknown): boolean {
    const meta = normalizeMetadataObject(metadata);
    const startedRaw =
      typeof meta.processingStartedAt === "string"
        ? meta.processingStartedAt
        : typeof meta.requestedAt === "string"
          ? meta.requestedAt
          : null;
    if (!startedRaw) return true;
    const startedAt = Date.parse(startedRaw);
    if (Number.isNaN(startedAt)) return true;
    return Date.now() - startedAt >= this.limits.generationStaleAfterMs;
  }

  private async recordGenerationFailure(input: {
    project: RemixProjectWithStems;
    userId: string;
    jobId: string;
    metadata: Record<string, unknown>;
    error: RemixGenerationProviderError;
  }) {
    const failedAt = new Date().toISOString();
    const persisted = await prisma.remixProject.updateMany({
      where: { id: input.project.id, generationJobId: input.jobId },
      data: {
        generationMetadata: {
          ...input.metadata,
          status: "failed",
          failedAt,
          errorCode: input.error.code,
          errorMessage: input.error.message,
          retryable: input.error.retryable,
        } as Prisma.JsonObject,
      },
    });
    if (persisted.count === 0) {
      // Superseded by a stale-window retry — the failure belongs to a job
      // the project no longer tracks.
      return;
    }
    const grounding =
      draftGroundingFromMetadata(input.metadata) ?? "prompt_only";
    this.eventBus.publish({
      eventName: "remix.generation_failed",
      eventVersion: 1,
      occurredAt: failedAt,
      remixProjectId: input.project.id,
      creatorId: input.userId,
      sourceTrackId: input.project.sourceTrackId,
      generationJobId: input.jobId,
      errorCode: input.error.code,
      grounding,
      aiGenerated: groundingAiGenerated(grounding),
      policyVersion:
        typeof input.metadata.policyVersion === "string"
          ? input.metadata.policyVersion
          : input.project.policyVersion,
    });
  }
}
