import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { EventBus } from "../shared/event_bus";
import { RemixEligibilityService, type RemixEligibilityResult } from "./remix-eligibility.service";
import { inferColdStart } from "../generation/generation-cost-model";
import {
  DEFAULT_REMIX_GENERATION_RATE_LIMIT,
  METERED_ACTIONS,
  resolveRateLimit,
} from "../credits/metered-actions";
import { RemixEntitlementsService, type RemixProjectEntitlements } from "./remix-entitlements";
import { RATE_LIMIT_WINDOW_MS, loadProject, rateLimitFromEnv } from "./remix-project-access";
import { currentDraftVersionKey } from "./remix-draft-metadata";

// Checks every remix project action shares: owner, rights, limits and plan.

/** Read once, when the service starts, like the other env settings. */
export function readRemixLimits() {
  return {
    // Pre-public-launch abuse limits (#1144), mirroring the catalog
    // generation pattern: per-user sliding window, env-configurable.
    // Generation is stricter than drafting since it will carry real
    // provider cost once backlog D2 ships.
    maxProjectsPerHour: rateLimitFromEnv("REMIX_PROJECT_RATE_LIMIT", 20),
    maxGenerationsPerHour:
      resolveRateLimit(
        "remix_draft",
        process.env[METERED_ACTIONS.remix_draft.rateLimit?.envKey ?? ""],
      )?.limit ?? DEFAULT_REMIX_GENERATION_RATE_LIMIT,
    // A pending/processing job whose worker died (deploy, OOM, lost Redis
    // job) has no in-band path back to a terminal state — the in-process
    // worker is the only writer. After this window an explicit retry may
    // reclaim the project instead of hitting the active-job conflict.
    generationStaleAfterMs: rateLimitFromEnv("REMIX_GENERATION_STALE_AFTER_MS", 15 * 60 * 1000),
  };
}

export type RemixLimits = ReturnType<typeof readRemixLimits>;

/** The project DTO's entitlements for `userId` (#1903). */
export function projectEntitlements(
  entitlements: RemixEntitlementsService,
  userId: string,
): Promise<RemixProjectEntitlements> {
  return entitlements.forProject(userId);
}

/**
 * Per-user sliding-window limit. 429 (not the catalog's 400) so agent
 * and frontend callers can distinguish throttling from invalid input.
 */
export function enforceRateLimit(
  rateLimits: Map<string, number[]>,
  action: "create" | "generate",
  userId: string,
  maxPerHour: number,
  /** Generations this request counts as (an AI part batch = its takes). */
  count = 1,
  /** Check without recording a hit. */
  dryRun = false,
): void {
  const key = `${action}:${userId}`;
  const now = Date.now();
  const timestamps = (rateLimits.get(key) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
  );
  if (timestamps.length + count > maxPerHour) {
    throw new HttpException(
      `Rate limit exceeded: maximum ${maxPerHour} remix ${
        action === "create" ? "project creations" : "generation requests"
      } per hour. Try again later.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (dryRun) return;
  for (let i = 0; i < count; i += 1) timestamps.push(now);
  rateLimits.set(key, timestamps);
}

/**
 * #1421: best-effort realized-cost telemetry for a settled remix generation.
 * Writes a GenerationCostRecord and emits generation.cost_recorded. Fully
 * isolated from the generation outcome — every failure is logged and swallowed
 * so a telemetry error can never fail or refund a generation.
 */
export async function recordGenerationCost(
  eventBus: EventBus,
  logger: Logger,
  input: {
    jobId: string;
    userId: string;
    path: string;
    durationSeconds: number;
    wallClockMs: number;
    estimatedCostUsd: number;
    sellPriceCents: number;
  },
): Promise<void> {
  try {
    const wallClockMs = Math.max(0, Math.round(input.wallClockMs));
    const durationSeconds = Math.max(0, Math.round(input.durationSeconds));
    const coldStart = inferColdStart(input.path, wallClockMs);
    await prisma.generationCostRecord.create({
      data: {
        jobId: input.jobId,
        userId: input.userId,
        path: input.path,
        durationSeconds,
        wallClockMs,
        estimatedCostUsd: input.estimatedCostUsd,
        sellPriceCents: input.sellPriceCents,
        coldStart,
      },
    });
    eventBus.publish({
      eventName: "generation.cost_recorded",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      jobId: input.jobId,
      userId: input.userId,
      path: input.path,
      durationSeconds,
      wallClockMs,
      estimatedCostUsd: input.estimatedCostUsd,
      sellPriceCents: input.sellPriceCents,
      coldStart,
    });
  } catch (error: any) {
    logger.warn(
      `Failed to record remix generation cost telemetry for job ${input.jobId}: ${error?.message ?? error}`,
    );
  }
}

/**
 * Eligibility of a project's stems (#2558): per source when the project
 * has a second source, else the single-source check exactly as before.
 * Historical stems are allowed (the project already holds them).
 */
export function checkProjectEligibility(
  eligibilityService: RemixEligibilityService,
  userId: string,
  project: {
    id?: string;
    sourceTrackId: string;
    secondarySourceTrackId?: string | null;
    generationJobId?: string | null;
    generationMetadata?: unknown;
  },
  stemIds: string[],
): Promise<RemixEligibilityResult> {
  // #2682: an artist's approval covers the current completed draft only.
  const approval = project.id
    ? {
        remixProjectId: project.id,
        versionKey: currentDraftVersionKey(project),
      }
    : undefined;
  if (!project.secondarySourceTrackId) {
    return eligibilityService.checkEligibility({
      userId,
      trackId: project.sourceTrackId,
      stemIds,
      allowHistoricalStemIds: true,
      approval,
    });
  }
  return eligibilityService.checkSourcesEligibility({
    userId,
    sourceTrackId: project.sourceTrackId,
    secondarySourceTrackId: project.secondarySourceTrackId,
    stemIds,
    allowHistoricalStemIds: true,
    approval,
  });
}

export async function loadOwnedProject(userId: string, projectId: string) {
  const project = await loadProject(projectId);
  if (!project) {
    throw new NotFoundException(`Remix project ${projectId} not found`);
  }
  if (project.creatorUserId !== userId) {
    throw new ForbiddenException(
      "You do not have access to this remix project",
    );
  }
  return project;
}

export function publishDenialEvents(
  eventBus: EventBus,
  input: { userId: string; sourceTrackId: string; stemIds: string[] },
  eligibility: RemixEligibilityResult,
) {
  const occurredAt = new Date().toISOString();
  if (eligibility.requiredLicense) {
    eventBus.publish({
      eventName: "remix.license_required",
      eventVersion: 1,
      occurredAt,
      creatorId: input.userId,
      sourceTrackId: input.sourceTrackId,
      stemIds: input.stemIds,
      requiredLicense: eligibility.requiredLicense,
      policyVersion: eligibility.policyVersion,
    });
    return;
  }
  eventBus.publish({
    eventName: "remix.policy_rejected",
    eventVersion: 1,
    occurredAt,
    creatorId: input.userId,
    sourceTrackId: input.sourceTrackId,
    stemIds: input.stemIds,
    reasonCodes: eligibility.reasons.map((reason) => reason.code),
    policyVersion: eligibility.policyVersion,
  });
}
