import {
  BadRequestException,
  ConflictException,
  ForbiddenException, Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional
} from "@nestjs/common";
import { PromptModerationService } from "../moderation/prompt-moderation.service";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { EventBus } from "../shared/event_bus";
import { RemixEligibilityService, type RemixEligibilityResult } from "./remix-eligibility.service";
import {
  normalizeAiTargetInput, REMIX_GENERATION_PROVIDER, type RemixGenerationProvider, type RemixAiTarget
} from "./remix-generation.provider";
import { StorageProvider } from "../storage/storage_provider";
import { GenerationCreditsService } from "../credits/generation-credits.service";
import { REMIX_STEM_MIX_RENDERER, type StemMixRenderer } from "./remix-stem-mix.renderer";
import { REMIX_LAYERED_RENDERER, type LayeredRemixRenderer } from "./remix-layered-renderer";
import {
  normalizeRemixCuesInput, parseRemixCues,
  RemixCuesValidationError,
  type RemixCues
} from "./remix-cues";
import { PUBLIC_RELEASE_ROUTES } from "../catalog/catalog-public.constants";
import { publicTrackAudioFeatures } from "../catalog/track-audio-features";
import {
  normalizeRemixAutomationInput,
  parseRemixAutomation,
  RemixAutomationValidationError, type RemixAutomation
} from "./remix-automation";
import {
  mashupChanged, measuredTempo, normalizeRemixMashupInput,
  parseRemixMashup,
  RemixMashupValidationError,
  type RemixMashup
} from "./remix-mashup";
import {
  deriveSectionGrid,
  normalizeGridOverrideInput,
  parseGridOverride,
  type RemixGridOverride, validateStemArrangementInput
} from "./remix-arrangement";
import {
  isValidRemixStemGainDb,
  REMIX_STEM_GAIN_DB_MAX,
  REMIX_STEM_GAIN_DB_MIN,
} from "./remix-gain";
import {
  normalizeRemixFxInput,
  readStoredRemixFx, remixFxProFieldsSet, type RemixFxRecipe
} from "./remix-fx";
import { RemixEntitlementsService } from "./remix-entitlements";
import {
  exceedsTimelineCap,
  normalizeRemixStructureInput, resolveStoredRemixStructure,
  timelineCapError, structureBlockCount,
  structureTimeline, type RemixStructure
} from "./remix-structure";
import {
  normalizeRemixBeatInput, type RemixBeat
} from "./remix-beat";
import {
  normalizeRemixPartsInput, referencedTakeIds, type RemixParts
} from "./remix-parts";
import {
  REMIX_GENERATION_QUEUE,
  REMIX_PROJECT_MODES,
  REMIX_PROJECT_STATUSES, type RemixGenerationJobData,
  type RemixMashupCandidate, type RemixPartTakeJobData,
  type RemixProjectMode,
  type RemixProjectStatus,
  type RemixProjectStemUpdate,
  type RemixProjectWithStems,
  type RemixSellEligibility
} from "./remix-project.types";
import {
  MASHUP_CANDIDATE_LIMIT,
  MASHUP_CANDIDATE_SCAN,
  PROJECT_INCLUDE,
  RATE_LIMIT_WINDOW_MS,
  isFullMixStemType,
  leadSourceStems,
  loadProject
} from "./remix-project-access";
import {
  draftOutputUriFromMetadata, normalizeMetadataObject, previousDraftsFromMetadata,
  remixGenerationStatusFromMetadata
} from "./remix-draft-metadata";
import { toRemixProjectResponse } from "./remix-project-response";
import {
  readRemixLimits,
  projectEntitlements,
  enforceRateLimit,
  checkProjectEligibility,
  loadOwnedProject,
  publishDenialEvents
} from "./remix-project-checks";
import {
  resolveMasterStemId,
  resolveEligibleSiblingStemIds,
  resolveAvailableStems
} from "./remix-project-stems";
import { RemixPartTakes } from "./remix-part-takes";
import { RemixDraftGeneration } from "./remix-draft-generation";
import { RemixDraftOutput } from "./remix-draft-output";

@Injectable()
export class RemixProjectService {
  private readonly rateLimits = new Map<string, number[]>();
  private readonly limits = readRemixLimits();
  private readonly logger = new Logger(RemixProjectService.name);

  private readonly partTakes: RemixPartTakes;

  private readonly draftGeneration: RemixDraftGeneration;

  private readonly draftOutput: RemixDraftOutput;

  constructor(
    private readonly eventBus: EventBus,
    private readonly eligibilityService: RemixEligibilityService,
    @Inject(REMIX_GENERATION_PROVIDER)
    private readonly generationProvider: RemixGenerationProvider,
    @Inject(REMIX_STEM_MIX_RENDERER)
    private readonly stemMixRenderer: StemMixRenderer,
    private readonly storageProvider: StorageProvider,
    @InjectQueue(REMIX_GENERATION_QUEUE)
    private readonly generationQueue: Queue<
      RemixGenerationJobData | RemixPartTakeJobData
    >,
    private readonly credits: GenerationCreditsService,
    @Inject(REMIX_LAYERED_RENDERER)
    private readonly layeredRenderer?: LayeredRemixRenderer,
    @Optional()
    private readonly promptModeration?: PromptModerationService,
    // Entitlement seam (#1903): optional so positional test constructions
    // keep working; the default policy allows everyone.
    @Optional()
    private readonly entitlements: RemixEntitlementsService = new RemixEntitlementsService(),
  ) {
    this.partTakes = new RemixPartTakes(
      this.generationProvider,
      this.eligibilityService,
      this.eventBus,
      this.rateLimits,
      this.limits,
      this.credits,
      this.generationQueue,
      this.storageProvider,
      this.promptModeration,
    );
    this.draftGeneration = new RemixDraftGeneration(
      this.rateLimits,
      this.limits,
      this.entitlements,
      this.eventBus,
      this.eligibilityService,
      this.generationQueue,
      this.credits,
      this.stemMixRenderer,
      this.generationProvider,
      this.promptModeration,
      this.layeredRenderer,
    );
    this.draftOutput = new RemixDraftOutput(
      this.eligibilityService,
      this.eventBus,
      this.storageProvider,
      this.entitlements,
    );
  }

  /**
   * Peek at the per-user remix *generation* rate-limit window WITHOUT recording
   * a hit (#1422). Reads the same `generate:${userId}` sliding-window state
   * `enforceRateLimit` uses, pruning expired timestamps locally only — it never
   * writes back, so it is side-effect free and safe for the Usage & Billing
   * aggregation. Mirrors the catalog getter shape (remaining/limit/windowMs +
   * `resetsAt` as a Date). Uses the generation limit (10 /
   * REMIX_GENERATION_RATE_LIMIT), not the project-create limit.
   */
  getGenerationRateLimitStatus(userId: string): {
    remaining: number;
    limit: number;
    windowMs: number;
    resetsAt: Date | null;
  } {
    const now = Date.now();
    const activeTimestamps = (this.rateLimits.get(`generate:${userId}`) ?? [])
      .filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    const resetsAt =
      activeTimestamps.length > 0
        ? new Date(Math.min(...activeTimestamps) + RATE_LIMIT_WINDOW_MS)
        : null;

    return {
      remaining: Math.max(0, this.limits.maxGenerationsPerHour - activeTimestamps.length),
      limit: this.limits.maxGenerationsPerHour,
      windowMs: RATE_LIMIT_WINDOW_MS,
      resetsAt,
    };
  }

  async createProject(input: {
    userId: string;
    sourceTrackId: string;
    stemIds: string[];
    title: string;
    mode?: string;
    prompt?: string | null;
  }) {
    enforceRateLimit(this.rateLimits, "create", input.userId, this.limits.maxProjectsPerHour);

    const title = input.title?.trim();
    if (!title) {
      throw new BadRequestException("title is required");
    }
    if (!input.sourceTrackId) {
      throw new BadRequestException("sourceTrackId is required");
    }
    if (!Array.isArray(input.stemIds) || input.stemIds.length === 0) {
      throw new BadRequestException("stemIds must contain at least one stem");
    }
    const mode = input.mode ?? "stem_mix";
    if (!REMIX_PROJECT_MODES.includes(mode as RemixProjectMode)) {
      throw new BadRequestException(
        `mode must be one of: ${REMIX_PROJECT_MODES.join(", ")}`,
      );
    }

    // Eligibility is evaluated at creation time only; private drafts stay
    // editable if the source state later changes. Any future publish/export
    // endpoint must re-run checkEligibility before releasing work.
    const eligibility = await this.eligibilityService.checkEligibility({
      userId: input.userId,
      trackId: input.sourceTrackId,
      stemIds: input.stemIds,
    });
    if (!eligibility.allowed) {
      publishDenialEvents(this.eventBus, input, eligibility);
      throw new ForbiddenException({
        message: "Remix project creation is not allowed for this source",
        eligibility,
      });
    }

    const stemIds = Array.from(new Set(input.stemIds));
    // Full-session hydration (#1312): a stem-scoped entry (stem page, library
    // chip) used to create a one-channel session even when the source track had
    // more individually eligible stems. Auto-add every eligible sibling, muted,
    // so the studio opens as a full desk. Each hydrated stem satisfies the
    // strict per-stem rule (licensed + not minted non-remixable), so the
    // generation/publish re-checks over the full project still pass.
    const hydratedStemIds = await resolveEligibleSiblingStemIds(this.eligibilityService,
      input.userId,
      input.sourceTrackId,
      stemIds,
    );

    // Explicit selections from the release-page "Remix" entry point send
    // every licensed stem, which can include a full-mix stem (original/master)
    // alongside separated stems (vocals, drums, ...). The full mix already
    // sums the separated layers, so playing both doubles the audio in
    // previews and renders. When the explicit selection mixes a full-mix
    // stem with at least one separated stem, store the full-mix stem muted
    // — kept in the project as an A/B reference, same as hydration's own
    // exclusion, but not auto-played. A selection made only of full-mix
    // stems (a track whose only stem is the original) still plays unmuted.
    const explicitStemTypes = stemIds.length
      ? await prisma.stem.findMany({
          where: { id: { in: stemIds } },
          select: { id: true, type: true },
        })
      : [];
    const explicitTypeById = new Map(
      explicitStemTypes.map((stem) => [stem.id, stem.type]),
    );
    const hasSeparatedStem = stemIds.some(
      (stemId) => !isFullMixStemType(explicitTypeById.get(stemId)),
    );

    const project = await prisma.remixProject.create({
      data: {
        creatorUserId: input.userId,
        sourceTrackId: input.sourceTrackId,
        title,
        mode,
        prompt: input.prompt ?? null,
        policyVersion: eligibility.policyVersion,
        stems: {
          create: [
            ...stemIds.map((stemId) =>
              hasSeparatedStem && isFullMixStemType(explicitTypeById.get(stemId))
                ? { stemId, muted: true }
                : { stemId },
            ),
            ...hydratedStemIds.map((stemId) => ({ stemId, muted: true })),
          ],
        },
      },
      include: PROJECT_INCLUDE,
    });

    // Artist attribution (#1121): the signal belongs to the artist whose
    // track is being remixed. Without artistId in the payload the warehouse
    // aggregates the fact under "unknown" and the source artist's action
    // cockpit never sees it.
    const sourceArtistId = project.sourceTrack?.release?.artistId ?? null;

    this.eventBus.publish({
      eventName: "remix.project_created",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      remixProjectId: project.id,
      creatorId: input.userId,
      sourceTrackId: input.sourceTrackId,
      ...(sourceArtistId ? { artistId: sourceArtistId } : {}),
      stemIds,
      mode,
      // Distinguishes artist-owner remixes from licensed-buyer remixes
      // (#1174) so demand signals don't count artists remixing themselves.
      creatorOwner: eligibility.creatorOwner,
      policyVersion: eligibility.policyVersion,
    });

    return toRemixProjectResponse(
      project,
      eligibility,
      await projectEntitlements(this.entitlements, input.userId),
    );
  }

  /**
   * Mashups (#2560): tracks the owner can pair with this draft as the second
   * source. Public, ready tracks other than source A, matched on track,
   * release or artist name, each checked track-default for this user; only
   * tracks the user may remix (a private draft) are returned. Carries the
   * measured tempo and key so the studio can suggest the tempo ratio and the
   * key shift before B is attached.
   */
  async listMashupCandidates(
    userId: string,
    projectId: string,
    query?: string,
  ): Promise<{ items: RemixMashupCandidate[] }> {
    const project = await loadOwnedProject(userId, projectId);
    if (project.status !== "draft") {
      throw new ConflictException("Only a draft can take a second track");
    }
    const q = (query ?? "").trim().slice(0, 100);
    const tracks = await prisma.track.findMany({
      where: {
        id: { not: project.sourceTrackId },
        contentStatus: "clean",
        OR: [{ rightsRoute: null }, { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } }],
        stems: { some: { isCurrent: true } },
        release: {
          status: { in: ["ready", "published"] },
          OR: [
            { rightsRoute: null },
            { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } },
          ],
        },
        ...(q
          ? {
              AND: [
                {
                  OR: [
                    { title: { contains: q, mode: "insensitive" as const } },
                    { artist: { contains: q, mode: "insensitive" as const } },
                    {
                      release: {
                        title: { contains: q, mode: "insensitive" as const },
                      },
                    },
                    {
                      release: {
                        primaryArtist: {
                          contains: q,
                          mode: "insensitive" as const,
                        },
                      },
                    },
                  ],
                },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        title: true,
        artist: true,
        release: {
          select: { id: true, title: true, primaryArtist: true },
        },
        stems: {
          where: { isCurrent: true },
          select: { type: true, audioFeatures: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: MASHUP_CANDIDATE_SCAN,
    });
    const items: RemixMashupCandidate[] = [];
    for (const track of tracks) {
      if (items.length >= MASHUP_CANDIDATE_LIMIT) break;
      const eligibility = await this.eligibilityService.checkEligibility({
        userId,
        trackId: track.id,
      });
      if (!eligibility.allowed) continue;
      const features = publicTrackAudioFeatures(track.stems);
      items.push({
        trackId: track.id,
        trackTitle: track.title,
        artistName: track.artist ?? track.release.primaryArtist ?? null,
        releaseId: track.release.id,
        releaseTitle: track.release.title,
        tempoBpm: features?.tempoBpm ?? measuredTempo(track.stems).bpm,
        key: features?.key
          ? { tonic: features.key.tonic, mode: features.key.mode }
          : null,
        allowedActions: eligibility.allowedActions,
        current: track.id === project.secondarySourceTrackId,
      });
    }
    return { items };
  }

  async getProject(userId: string, projectId: string) {
    let project = await loadOwnedProject(userId, projectId);
    // AI part takes (#1901): settle takes whose job or worker was lost, so a
    // charged take never stays "processing" (and charged) forever.
    if (this.partTakes.hasStalePartTakes(project.partTakes)) {
      await this.partTakes.sweepStalePartTakes(project.id);
      project = (await loadProject(project.id)) ?? project;
    }
    const response = {
      ...toRemixProjectResponse(
        project,
        undefined,
        await projectEntitlements(this.entitlements, userId),
      ),
      // Sell-rights bridge (#1413): additive/backward-compatible — lets the
      // studio show/hide a "List this remix for sale" CTA without a second
      // round-trip.
      commerce: await this.computeSellEligibility(userId, project),
    };
    // Sibling availability (#1312): draft studios render an "Also on this
    // track" panel from this — licensed siblings are one click from active,
    // unlicensed ones route to the remix-tier purchase. Published projects are
    // locked, so the panel (and the extra eligibility work) is skipped.
    if (project.status !== "draft") {
      return response;
    }
    return {
      ...response,
      availableStems: await resolveAvailableStems(this.eligibilityService, userId, project),
    };
  }

  /**
   * Standalone sell-eligibility read (#1413). Ownership-enforced the same
   * way `getProject` is (via `loadOwnedProject`); the studio can poll this
   * without re-fetching the whole project payload.
   */
  async getSellEligibility(
    userId: string,
    projectId: string,
  ): Promise<RemixSellEligibility> {
    const project = await loadOwnedProject(userId, projectId);
    return this.computeSellEligibility(userId, project);
  }

  /**
   * Shared sell-eligibility computation (#1413) for `getProject`'s `commerce`
   * block and `getSellEligibility`. Mirrors the mint-authorization gate
   * exactly: unpublished projects are never sellable; published projects are
   * sellable only when the eligibility engine grants `export` (a commercial
   * license on every source stem, or source-artist ownership) over the
   * project's source stems.
   */
  private async computeSellEligibility(
    userId: string,
    project: RemixProjectWithStems,
  ): Promise<RemixSellEligibility> {
    if (project.status !== "published" || !project.publishedReleaseId) {
      return {
        sellable: false,
        reasonCode: "not_published",
        reason: "Publish this remix before listing it for sale.",
        publishedReleaseId: null,
        masterStemId: null,
      };
    }

    const publishedReleaseId = project.publishedReleaseId;
    const [masterStemId, eligibility] = await Promise.all([
      resolveMasterStemId(publishedReleaseId),
      checkProjectEligibility(this.eligibilityService,
        userId,
        project,
        project.stems.map((stem) => stem.stemId),
      ),
    ]);

    if (!eligibility.allowedActions.includes("export")) {
      return {
        sellable: false,
        reasonCode: "commercial_license_required",
        reason:
          "Listing this remix for sale requires a commercial license on every source stem (or owning the source artist).",
        publishedReleaseId,
        masterStemId,
      };
    }

    return {
      sellable: true,
      reasonCode: null,
      reason: null,
      publishedReleaseId,
      masterStemId,
    };
  }

  async listProjects(userId: string) {
    const projects = await prisma.remixProject.findMany({
      where: { creatorUserId: userId },
      include: PROJECT_INCLUDE,
      orderBy: { createdAt: "desc" },
    });
    const entitlements = await projectEntitlements(this.entitlements, userId);
    return projects.map((project) =>
      toRemixProjectResponse(project, undefined, entitlements),
    );
  }

  async updateProject(
    userId: string,
    projectId: string,
    patch: {
      title?: string;
      prompt?: string | null;
      status?: string;
      mode?: string;
      stems?: RemixProjectStemUpdate[];
      /**
       * Stems to add to the session (#1312) — e.g. a sibling stem whose remix
       * license was bought after the project was created, or healing an older
       * one-channel project. Every added stem is re-checked against the strict
       * eligibility rule before it joins the project.
       */
      addStemIds?: string[];
      /**
       * Variation AI target (#1882): undefined leaves it unchanged, null
       * clears it, `{ kind: "whole" }` normalizes to null.
       */
      aiTarget?: { kind: string; stemId?: string | null } | null;
      /**
       * Shared effects recipe remix-fx/v4 (#1897, #1898, #1903; v1–v3
       * accepted): undefined leaves it unchanged, null clears it, an
       * all-default recipe normalizes to null. Setting a Pro field (EQ, pan, punch)
       * needs the `remix.pro` entitlement (403 `pro_required`).
       */
      effects?: unknown;
      /**
       * Structure blocks remix-structure/v1 (#1899): undefined leaves it
       * unchanged, null clears it, the identity order without fades
       * normalizes to null. Stem masks in the same PATCH are validated
       * against the resulting block count.
       */
      structure?: unknown;
      /**
       * Beat maker remix-beat/v1 (#1902): undefined leaves it unchanged, null
       * clears it. Needs a bar grid; `blocks` is measured against the block
       * count after this PATCH. Structure edits never rewrite stored blocks
       * (stale lengths fail open to on-everywhere); clients send remapped
       * blocks alongside structure edits.
       */
      beat?: unknown;
      /**
       * AI part lanes remix-parts/v1 (#1901): undefined leaves them
       * unchanged, null (or an empty list) clears them. At most 4 parts; each
       * takeId must be a COMPLETED take of this project with the same role
       * (checked under the project row lock); `blocks` follows the beat.
       */
      parts?: unknown;
      /**
       * Grid correction remix-grid-override/v1 (#2539): undefined leaves it
       * unchanged, null returns to the measured grid. Setting one needs the
       * `remix.pro` entitlement. Other fields in the same PATCH are
       * validated against the corrected grid.
       */
      gridOverride?: unknown;
      /**
       * Cue and loop points remix-cues/v1 (#2540): undefined leaves them
       * unchanged, null clears them. Setting them needs `remix.pro`.
       */
      cues?: unknown;
      /**
       * Automation lanes remix-automation/v1 (#2541): undefined leaves them
       * unchanged, null clears them. Setting them needs `remix.pro`.
       */
      automation?: unknown;
      /**
       * Mashups (#2558): the second source track B. undefined leaves it
       * unchanged; null removes B with its stems and recipe. Setting or
       * changing it needs `remix.pro` and the right to remix B; changing it
       * removes the old B's stems.
       */
      secondarySourceTrackId?: string | null;
      /**
       * Mashups remix-mashup/v1 (#2558): how B is conformed to A. undefined
       * leaves it unchanged, null clears it. Needs a second source; setting
       * it needs `remix.pro`.
       */
      mashup?: unknown;
    },
  ) {
    const project = await loadOwnedProject(userId, projectId);

    // Published projects stay readable but are locked (#1196): the draft is
    // now public catalog audio, so edits would silently desync the release.
    if (project.status === "published") {
      throw new ConflictException({
        code: "project_published",
        message:
          "This remix project was published and can no longer be edited.",
        ...(project.publishedReleaseId
          ? { releaseId: project.publishedReleaseId }
          : {}),
      });
    }

    if (patch.status !== undefined) {
      if (!REMIX_PROJECT_STATUSES.includes(patch.status as RemixProjectStatus)) {
        throw new BadRequestException(
          `status must be one of: ${REMIX_PROJECT_STATUSES.join(", ")}`,
        );
      }
    }
    if (patch.mode !== undefined) {
      if (!REMIX_PROJECT_MODES.includes(patch.mode as RemixProjectMode)) {
        throw new BadRequestException(
          `mode must be one of: ${REMIX_PROJECT_MODES.join(", ")}`,
        );
      }
    }
    if (patch.title !== undefined && !patch.title.trim()) {
      throw new BadRequestException("title cannot be empty");
    }

    const projectStemIds = new Set(project.stems.map((stem) => stem.stemId));

    let aiTarget: RemixAiTarget | null | undefined;
    if (patch.aiTarget !== undefined) {
      const normalized = normalizeAiTargetInput(patch.aiTarget, projectStemIds);
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      aiTarget = normalized.value;
    }

    let effects: RemixFxRecipe | null | undefined;
    if (patch.effects !== undefined) {
      const normalized = normalizeRemixFxInput(patch.effects, projectStemIds);
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      effects = normalized.value;
      // Pro fields (#1903): setting a new or changed EQ/pan value needs the
      // `remix.pro` entitlement. Keeping or removing saved values never
      // does, so a saved Pro recipe keeps rendering whatever the policy.
      const proFields = remixFxProFieldsSet(
        effects,
        readStoredRemixFx(project.effects),
      );
      if (proFields.length > 0) {
        const decision = await this.entitlements.pro(userId);
        if (!decision.allowed) {
          throw new ForbiddenException({
            code: "pro_required",
            message:
              "Per-stem EQ and pan are Pro tools, which this account can't use right now.",
            fields: proFields,
            policyVersion: decision.policyVersion,
          });
        }
      }
    }

    // Grid correction (#2539): a Pro tool. Clearing it never needs Pro, so
    // a saved correction can always be reset.
    let gridOverride: RemixGridOverride | null | undefined;
    if (patch.gridOverride !== undefined) {
      const normalized = normalizeGridOverrideInput(patch.gridOverride);
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      gridOverride = normalized.value;
      const stored = parseGridOverride(project.gridOverride);
      const changed =
        gridOverride !== null &&
        (!stored ||
          stored.tempoBpm !== gridOverride.tempoBpm ||
          stored.firstBeatSec !== gridOverride.firstBeatSec);
      if (changed) {
        const decision = await this.entitlements.pro(userId);
        if (!decision.allowed) {
          throw new ForbiddenException({
            code: "pro_required",
            message:
              "Grid correction is a Pro tool, which this account can't use right now.",
            fields: ["gridOverride"],
            policyVersion: decision.policyVersion,
          });
        }
      }
    }
    // Cue and loop points (#2540): a Pro tool; clearing them never needs Pro.
    // Bars are checked against the grid when they are used (loop, export),
    // because a later arrangement change can move them anyway.
    let cues: RemixCues | null | undefined;
    if (patch.cues !== undefined) {
      try {
        cues = normalizeRemixCuesInput(patch.cues);
      } catch (error) {
        if (error instanceof RemixCuesValidationError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
      const changed =
        cues !== null &&
        JSON.stringify(cues) !== JSON.stringify(parseRemixCues(project.cues));
      if (changed) {
        const decision = await this.entitlements.pro(userId);
        if (!decision.allowed) {
          throw new ForbiddenException({
            code: "pro_required",
            message:
              "Cue and loop points are a Pro tool, which this account can't use right now.",
            fields: ["cues"],
            policyVersion: decision.policyVersion,
          });
        }
      }
    }

    // Automation lanes (#2541): a Pro tool; clearing them never needs Pro.
    // Points on bars the timeline no longer has are kept and skipped when
    // played (a stale lane fails open), like the cues.
    let automation: RemixAutomation | null | undefined;
    if (patch.automation !== undefined) {
      try {
        automation = normalizeRemixAutomationInput(
          patch.automation,
          project.stems.map((stem) => stem.stemId),
        );
      } catch (error) {
        if (error instanceof RemixAutomationValidationError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
      const changed =
        automation !== null &&
        JSON.stringify(automation) !==
          JSON.stringify(
            parseRemixAutomation(
              project.automation,
              project.stems.map((stem) => stem.stemId),
            ),
          );
      if (changed) {
        const decision = await this.entitlements.pro(userId);
        if (!decision.allowed) {
          throw new ForbiddenException({
            code: "pro_required",
            message:
              "Automation lanes are a Pro tool, which this account can't use right now.",
            fields: ["automation"],
            policyVersion: decision.policyVersion,
          });
        }
      }
    }

    // Mashups (#2558): a Pro tool. Removing B or clearing its recipe never
    // needs Pro, so a saved mashup can always be taken apart.
    const requireMashupPro = async () => {
      const decision = await this.entitlements.pro(userId);
      if (!decision.allowed) {
        throw new ForbiddenException({
          code: "pro_required",
          message:
            "Mashups are a Pro tool, which this account can't use right now.",
          fields: ["mashup"],
          policyVersion: decision.policyVersion,
        });
      }
    };
    const storedSecondary = project.secondarySourceTrackId ?? null;
    let secondarySourceTrackId: string | null | undefined;
    if (patch.secondarySourceTrackId !== undefined) {
      const next = patch.secondarySourceTrackId;
      if (next !== null && (typeof next !== "string" || !next.trim())) {
        throw new BadRequestException(
          "secondarySourceTrackId must be a track id or null",
        );
      }
      if (next === project.sourceTrackId) {
        throw new BadRequestException(
          "The second track must be a different track from the first.",
        );
      }
      secondarySourceTrackId = next;
      if (next !== null && next !== storedSecondary) {
        await requireMashupPro();
        // Attaching B is rights-relevant: B's own gates apply (route,
        // content status, artist consent, at least one licensed stem).
        const sourceEligibility = await this.eligibilityService.checkEligibility(
          { userId, trackId: next },
        );
        if (!sourceEligibility.allowed) {
          throw new ForbiddenException({
            message: "This track can't be used as the second source",
            eligibility: {
              ...sourceEligibility,
              reasons: sourceEligibility.reasons.map((reason) => ({
                ...reason,
                sourceTrackId: next,
                sourceRole: "secondary" as const,
              })),
            },
          });
        }
      }
    }
    const secondaryAfterPatch =
      secondarySourceTrackId !== undefined
        ? secondarySourceTrackId
        : storedSecondary;
    const secondaryChanged =
      secondarySourceTrackId !== undefined &&
      secondarySourceTrackId !== storedSecondary;
    // The old B's stems leave the project with it.
    const removedStemIds =
      secondaryChanged && storedSecondary
        ? project.stems
            .filter((stem) => stem.stem.trackId === storedSecondary)
            .map((stem) => stem.stemId)
        : [];

    let mashup: RemixMashup | null | undefined;
    if (patch.mashup !== undefined) {
      try {
        mashup = normalizeRemixMashupInput(patch.mashup);
      } catch (error) {
        if (error instanceof RemixMashupValidationError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
      if (mashup !== null && !secondaryAfterPatch) {
        throw new BadRequestException(
          "mashup needs a second source track (secondarySourceTrackId)",
        );
      }
      const stored = secondaryChanged ? null : parseRemixMashup(project.mashup);
      if (mashupChanged(mashup, stored)) {
        await requireMashupPro();
      }
    } else if (secondaryChanged && project.mashup !== null) {
      // B's recipe belongs to B: a new or removed B starts unconformed.
      mashup = null;
    }

    const gridOverrideAfterPatch =
      gridOverride !== undefined
        ? gridOverride
        : parseGridOverride(project.gridOverride);

    const stemUpdates = patch.stems ?? [];
    const invalidGain = stemUpdates.find(
      (stem) =>
        stem.gainDb !== undefined &&
        stem.gainDb !== null &&
        !isValidRemixStemGainDb(stem.gainDb),
    );
    if (invalidGain) {
      throw new BadRequestException(
        `gainDb must be null or a finite number between ${REMIX_STEM_GAIN_DB_MIN} and ${REMIX_STEM_GAIN_DB_MAX}`,
      );
    }
    const unknownStemIds = stemUpdates
      .map((stem) => stem.stemId)
      .filter((stemId) => !projectStemIds.has(stemId));
    if (unknownStemIds.length > 0) {
      throw new BadRequestException(
        `Stems are not part of this project: ${unknownStemIds.join(", ")}`,
      );
    }

    const hasArrangementUpdates = stemUpdates.some(
      (stem) => stem.arrangement !== undefined,
    );
    const sectionGrid =
      hasArrangementUpdates ||
      patch.structure !== undefined ||
      patch.beat !== undefined ||
      patch.parts !== undefined
        ? deriveSectionGrid(
            leadSourceStems(project).map((stem) => ({
              audioFeatures: stem.stem.audioFeatures,
            })),
            gridOverrideAfterPatch,
          )
        : null;

    // Structure blocks (#1899) index the project's section grid.
    let structure: RemixStructure | null | undefined;
    if (patch.structure !== undefined) {
      const normalized = normalizeRemixStructureInput(
        patch.structure,
        sectionGrid?.sections.length ?? 0,
      );
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      // Safety cap: at most min(2 × source, 900 s) of timeline.
      if (
        normalized.value &&
        sectionGrid &&
        exceedsTimelineCap(
          sectionGrid,
          structureTimeline(sectionGrid, normalized.value.blocks),
        )
      ) {
        throw new BadRequestException(timelineCapError(sectionGrid));
      }
      structure = normalized.value;
    }

    // Block count AFTER this PATCH (#1899): the new structure, else the
    // stored one, else the grid's sections. Undefined without a grid.
    const blockCountAfterPatch = (): number | undefined => {
      if (!sectionGrid) return undefined;
      const effectiveStructure =
        structure !== undefined
          ? structure
          : resolveStoredRemixStructure(project.structure, sectionGrid)
              .structure;
      return structureBlockCount(sectionGrid, effectiveStructure);
    };

    // Beat maker (#1902): needs a bar grid; its per-block on/off list is
    // measured against the block count after this PATCH.
    let beat: RemixBeat | null | undefined;
    if (patch.beat !== undefined) {
      const normalized = normalizeRemixBeatInput(
        patch.beat,
        blockCountAfterPatch() ?? 0,
        sectionGrid,
      );
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      beat = normalized.value;
    }

    // AI parts (#1901): shape here (the beat's block rules); the takes are
    // checked inside the transaction, under the project row lock.
    let parts: RemixParts | null | undefined;
    if (patch.parts !== undefined) {
      const normalized = normalizeRemixPartsInput(
        patch.parts,
        blockCountAfterPatch() ?? 0,
        sectionGrid,
      );
      if ("error" in normalized) {
        throw new BadRequestException(normalized.error);
      }
      parts = normalized.value;
    }

    // Section-grid arrangement masks (#1314) must match the grid the studio
    // derived for this source; a null payload restores the always-on default.
    // Masks are block-indexed (#1899): submitted masks are measured against
    // the block count AFTER this PATCH (the new structure, else the stored
    // one). Stored masks left stale by a structure change are not rejected;
    // they fail open to always-on at render time.
    if (hasArrangementUpdates) {
      const blockCount = blockCountAfterPatch();
      for (const stem of stemUpdates) {
        if (stem.arrangement === undefined) continue;
        const problem = validateStemArrangementInput(
          stem.arrangement,
          sectionGrid,
          blockCount,
        );
        if (problem) {
          throw new BadRequestException(`Stem ${stem.stemId}: ${problem}`);
        }
      }
    }

    const addStemIds = Array.from(new Set(patch.addStemIds ?? []));
    if (addStemIds.some((stemId) => typeof stemId !== "string" || !stemId)) {
      throw new BadRequestException("addStemIds must be non-empty stem ids");
    }
    const alreadyInProject = addStemIds.filter((stemId) =>
      projectStemIds.has(stemId),
    );
    if (alreadyInProject.length > 0) {
      throw new BadRequestException(
        `Stems are already part of this project: ${alreadyInProject.join(", ")}`,
      );
    }
    if (addStemIds.length > 0) {
      // Adding a stem is a rights-relevant action: the strict explicit-selection
      // rule applies (every added stem licensed + not minted non-remixable), so
      // the generation/publish re-checks over the grown project still pass.
      // With a second source (#2558), each stem is checked against its own
      // source, and stems of any other track are refused.
      const addEligibility = secondaryAfterPatch
        ? await this.eligibilityService.checkSourcesEligibility({
            userId,
            sourceTrackId: project.sourceTrackId,
            secondarySourceTrackId: secondaryAfterPatch,
            stemIds: addStemIds,
          })
        : await this.eligibilityService.checkEligibility({
            userId,
            trackId: project.sourceTrackId,
            stemIds: addStemIds,
          });
      if (!addEligibility.allowed) {
        throw new ForbiddenException({
          message: "Adding these stems to the remix project is not allowed",
          eligibility: addEligibility,
        });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parts) {
        // Serializes with take deletion and batch eviction (#1901): a take
        // referenced here cannot disappear before this write commits.
        await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" = ${project.id} FOR UPDATE`;
        const takeIds = Array.from(new Set(parts.parts.map((part) => part.takeId)));
        const takes = await tx.remixPartTake.findMany({
          where: { id: { in: takeIds }, projectId: project.id },
          select: { id: true, role: true, status: true },
        });
        const takeById = new Map(takes.map((take) => [take.id, take]));
        parts.parts.forEach((part, index) => {
          const take = takeById.get(part.takeId);
          if (!take) {
            throw new BadRequestException(
              `parts[${index}].takeId is not a take of this project`,
            );
          }
          if (take.status !== "completed") {
            throw new BadRequestException(
              `parts[${index}].takeId is not a completed take`,
            );
          }
          if (take.role !== part.role) {
            throw new BadRequestException(
              `parts[${index}].takeId is a ${take.role} take, not ${part.role}`,
            );
          }
        });
      }
      if (removedStemIds.length > 0) {
        await tx.remixProjectStem.deleteMany({
          where: { remixProjectId: project.id, stemId: { in: removedStemIds } },
        });
      }
      if (addStemIds.length > 0) {
        // Added on explicit user intent, so they arrive unmuted (unlike
        // creation hydration, which parks auto-added siblings muted).
        await tx.remixProjectStem.createMany({
          data: addStemIds.map((stemId) => ({
            remixProjectId: project.id,
            stemId,
          })),
        });
      }
      for (const stem of stemUpdates) {
        await tx.remixProjectStem.updateMany({
          where: { remixProjectId: project.id, stemId: stem.stemId },
          data: {
            ...(stem.role !== undefined ? { role: stem.role } : {}),
            ...(stem.gainDb !== undefined ? { gainDb: stem.gainDb } : {}),
            ...(stem.muted !== undefined ? { muted: stem.muted } : {}),
            ...(stem.arrangement !== undefined
              ? {
                  // null restores the always-on default (#1314); Prisma Json?
                  // columns need the DbNull sentinel, not JS null.
                  arrangement:
                    stem.arrangement === null
                      ? Prisma.DbNull
                      : (stem.arrangement as Prisma.JsonObject),
                }
              : {}),
          },
        });
      }
      return tx.remixProject.update({
        where: { id: project.id },
        data: {
          ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
          ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
          ...(aiTarget !== undefined
            ? {
                // Json? columns clear via the DbNull sentinel, not JS null.
                aiTarget:
                  aiTarget === null
                    ? Prisma.DbNull
                    : (aiTarget as Prisma.JsonObject),
              }
            : {}),
          ...(effects !== undefined
            ? {
                effects:
                  effects === null
                    ? Prisma.DbNull
                    : (effects as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(structure !== undefined
            ? {
                structure:
                  structure === null
                    ? Prisma.DbNull
                    : (structure as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(beat !== undefined
            ? {
                beat:
                  beat === null
                    ? Prisma.DbNull
                    : (beat as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(parts !== undefined
            ? {
                parts:
                  parts === null
                    ? Prisma.DbNull
                    : (parts as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(gridOverride !== undefined
            ? {
                gridOverride:
                  gridOverride === null
                    ? Prisma.DbNull
                    : (gridOverride as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(cues !== undefined
            ? {
                cues:
                  cues === null
                    ? Prisma.DbNull
                    : (cues as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(automation !== undefined
            ? {
                automation:
                  automation === null
                    ? Prisma.DbNull
                    : (automation as unknown as Prisma.JsonObject),
              }
            : {}),
          ...(secondarySourceTrackId !== undefined
            ? { secondarySourceTrackId }
            : {}),
          ...(mashup !== undefined
            ? {
                mashup:
                  mashup === null
                    ? Prisma.DbNull
                    : (mashup as unknown as Prisma.JsonObject),
              }
            : {}),
        },
        include: PROJECT_INCLUDE,
      });
    });

    return toRemixProjectResponse(
      updated,
      undefined,
      await projectEntitlements(this.entitlements, userId),
    );
  }

  /**
   * Enqueues an AI remix draft through BullMQ. Eligibility is re-checked here:
   * generation is a rights-relevant action, so the creation-time decision is
   * not trusted (source state may have changed). The provider call itself runs
   * in the worker so the HTTP response is not held open by Lyria/storage.
   */
  generateDraft(...args: Parameters<RemixDraftGeneration["generateDraft"]>) {
    return this.draftGeneration.generateDraft(...args);
  }

  processGenerationJob(...args: Parameters<RemixDraftGeneration["processGenerationJob"]>) {
    return this.draftGeneration.processGenerationJob(...args);
  }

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
  generatePartTakes(...args: Parameters<RemixPartTakes["generatePartTakes"]>) {
    return this.partTakes.generatePartTakes(...args);
  }

  /**
   * Worker half of one take (#1901): claim (row lock; a stale `processing`
   * claim may be reclaimed), re-verify the project and eligibility, debit
   * exactly once (the ledger is checked by take id first), generate, conform,
   * store. Every failure after the debit refunds it (idempotent per take id)
   * and records a safe error code; internal detail is logged only.
   */
  processPartTakeJob(...args: Parameters<RemixPartTakes["processPartTakeJob"]>) {
    return this.partTakes.processPartTakeJob(...args);
  }

  /** Streams a COMPLETED take's conformed FLAC (#1901). Owner-only. */
  getPartTakeAudio(...args: Parameters<RemixPartTakes["getPartTakeAudio"]>) {
    return this.partTakes.getPartTakeAudio(...args);
  }

  /**
   * Deletes a take and its audio (#1901). Owner-only; published projects are
   * locked (409); a take a part still names answers 409 `take_in_use`, a
   * pending/processing one 409 `take_processing` (after the stale sweep).
   * The row goes first under the project lock; the audio delete is
   * best-effort.
   */
  async deletePartTake(userId: string, projectId: string, takeId: string) {
    const project = await loadOwnedProject(userId, projectId);
    if (project.status === "published") {
      throw new ConflictException({
        code: "project_published",
        message: "This remix project was published and can no longer be edited.",
      });
    }
    await this.partTakes.sweepStalePartTakes(projectId);
    const removed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" = ${projectId} FOR UPDATE`;
      const fresh = await tx.remixProject.findUnique({
        where: { id: projectId },
        select: { parts: true },
      });
      const take = await tx.remixPartTake.findFirst({
        where: { id: takeId, projectId },
        select: { id: true, status: true, storageUri: true },
      });
      if (!take) {
        throw new NotFoundException({
          code: "take_not_found",
          message: "This AI part take does not exist.",
        });
      }
      if (take.status === "pending" || take.status === "processing") {
        throw new ConflictException({
          code: "take_processing",
          message: "This AI part take is still being generated.",
        });
      }
      if (referencedTakeIds(fresh?.parts).has(take.id)) {
        throw new ConflictException({
          code: "take_in_use",
          message: "This AI part take is used by a part. Remove the part first.",
        });
      }
      await tx.remixPartTake.delete({ where: { id: take.id } });
      return take;
    });
    await this.partTakes.deletePartTakeAudio(projectId, removed.id, removed.storageUri);
    return this.getProject(userId, projectId);
  }

  /**
   * Publishes a completed draft as a catalog remix release (#1196, E2).
   * Eligibility is re-checked here — the creation-time decision is explicitly
   * not trusted (consent flips and quarantines must block publication) — and
   * publish_resonate is enforced on top of `allowed`, since the policy
   * distinguishes the two. The release is created behind a conditional
   * status claim so a double publish can never create two releases.
   */
  publishProject(...args: Parameters<RemixDraftOutput["publishProject"]>) {
    return this.draftOutput.publishProject(...args);
  }

  /**
   * Exports a completed draft's final render as a downloadable file (#1323).
   * Owner-only. Eligibility is re-checked server-side — the creation-time
   * decision is explicitly not trusted (consent flips, quarantines, and
   * license expiry must block export) — and `export` is enforced on top of
   * `allowed`, exactly as publish enforces `publish_resonate`. Export requires
   * a COMMERCIAL license on the source stems (the tier that grants
   * off-platform/monetized use). Only a completed draft can be exported, and
   * the render bytes are read through the shared draft-audio path.
   */
  exportDraft(...args: Parameters<RemixDraftOutput["exportDraft"]>) {
    return this.draftOutput.exportDraft(...args);
  }

  getDraftAudio(...args: Parameters<RemixDraftOutput["getDraftAudio"]>) {
    return this.draftOutput.getDraftAudio(...args);
  }

  /**
   * Deletes an ARCHIVED draft version (#1910): removes its `previousDrafts`
   * entry, then best-effort deletes its stored audio. Owner-only (403/404 via
   * loadOwnedProject); published projects stay locked (409). The CURRENT
   * draft is not deletable here (404) — the owner regenerates instead.
   *
   * Order matters: the metadata removal commits first under a row lock, so
   * concurrent deletes serialize and exactly one caller removes the entry and
   * reaches the storage delete. A storage failure is logged and never
   * re-adds the entry. The object is only deleted when nothing else points
   * at it: no remaining archived entry, not the current draft output, and
   * never the published release audio (publish copies the draft into a
   * separate catalog-owned object; asserted defensively below).
   */
  async deleteDraftVersion(userId: string, projectId: string, jobId: string) {
    // Ownership first (403 / 404), outside the lock.
    await loadOwnedProject(userId, projectId);

    const removal = await prisma.$transaction(async (tx) => {
      // Row lock: serializes with concurrent deletes, PATCH autosaves,
      // generation claims and the publish status flip.
      await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" = ${projectId} FOR UPDATE`;
      const fresh = await tx.remixProject.findUnique({
        where: { id: projectId },
      });
      if (!fresh) {
        throw new NotFoundException(`Remix project ${projectId} not found`);
      }
      if (fresh.creatorUserId !== userId) {
        throw new ForbiddenException(
          "You do not have access to this remix project",
        );
      }
      if (fresh.status === "published") {
        throw new ConflictException({
          code: "project_published",
          message:
            "This remix project was published and its draft versions can no longer be deleted.",
          ...(fresh.publishedReleaseId
            ? { releaseId: fresh.publishedReleaseId }
            : {}),
        });
      }
      if (jobId === fresh.generationJobId) {
        throw new NotFoundException({
          code: "draft_version_not_found",
          message:
            "The current draft cannot be deleted; regenerate to replace it.",
        });
      }
      const archived = previousDraftsFromMetadata(fresh.generationMetadata);
      const target = archived.find((entry) => entry.jobId === jobId);
      if (!target) {
        throw new NotFoundException({
          code: "draft_version_not_found",
          message: "This draft version does not exist.",
        });
      }

      // An in-flight generation rewrites generationMetadata from a snapshot
      // taken before this delete, which would resurrect the entry after its
      // audio is gone. Deleting waits until the generation settles.
      const generationStatus = remixGenerationStatusFromMetadata(
        fresh.generationMetadata,
      );
      if (generationStatus === "pending" || generationStatus === "processing") {
        throw new ConflictException({
          code: "generation_in_progress",
          message:
            "A draft is being generated. Wait for it to finish before deleting a previous version.",
        });
      }

      const metadata = normalizeMetadataObject(fresh.generationMetadata);
      // Drop every entry with this jobId, preserving any malformed entries
      // the reader filters out (they are not ours to rewrite).
      const rawList = Array.isArray(metadata.previousDrafts)
        ? (metadata.previousDrafts as unknown[])
        : [];
      const nextList = rawList.filter(
        (entry) =>
          !(
            entry &&
            typeof entry === "object" &&
            (entry as { jobId?: unknown }).jobId === jobId
          ),
      );
      const nextMetadata: Record<string, unknown> = { ...metadata };
      if (nextList.length > 0) nextMetadata.previousDrafts = nextList;
      else delete nextMetadata.previousDrafts;

      await tx.remixProject.update({
        where: { id: projectId },
        data: { generationMetadata: nextMetadata as Prisma.JsonObject },
      });

      const targetUri = target.output.outputUri;
      const stillReferenced =
        previousDraftsFromMetadata(nextMetadata).some(
          (entry) => entry.output.outputUri === targetUri,
        ) || draftOutputUriFromMetadata(nextMetadata) === targetUri;
      // Defensive: publish writes a catalog copy, so a draft URI should never
      // be the published release audio — but never delete it if it were.
      const isPublishedAudio = fresh.publishedReleaseId
        ? (await tx.stem.count({
            where: {
              uri: targetUri,
              track: { releaseId: fresh.publishedReleaseId },
            },
          })) > 0
        : false;

      return {
        uri: targetUri,
        deleteObject: !stillReferenced && !isPublishedAudio,
        // #2550: a version's stems are its own objects (job-scoped names).
        stemUris: (target.stemUris ?? []).filter(
          (uri) => typeof uri === "string",
        ),
      };
    });

    for (const uri of removal.stemUris) {
      await this.storageProvider.delete(uri).catch((error: unknown) => {
        this.logger.warn(
          `Draft version stem delete failed (project=${projectId}, job=${jobId}, error=${
            error instanceof Error ? error.name : "unknown"
          }).`,
        );
      });
    }

    if (removal.deleteObject) {
      try {
        await this.storageProvider.delete(removal.uri);
      } catch (error) {
        // Ids only: the URI and provider error body stay out of logs.
        this.logger.warn(
          `Draft version audio delete failed (project=${projectId}, job=${jobId}, error=${
            error instanceof Error ? error.name : "unknown"
          }); the version was already removed.`,
        );
      }
    }

    this.eventBus.publish({
      eventName: "remix.draft_version_deleted",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      remixProjectId: projectId,
      creatorId: userId,
      generationJobId: jobId,
    });

    return this.getProject(userId, projectId);
  }

  /**
   * #2682: eligibility of the caller's own project as the studio shows it:
   * its saved stems and sources, and its current draft version, so an
   * artist's approval of that version is taken into account.
   */
  async getProjectEligibility(
    userId: string,
    projectId: string,
  ): Promise<RemixEligibilityResult> {
    const project = await loadOwnedProject(userId, projectId);
    return checkProjectEligibility(this.eligibilityService,
      userId,
      project,
      project.stems.map((stem) => stem.stemId),
    );
  }
}
