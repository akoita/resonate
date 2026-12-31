import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { type AnalyticsEvent, Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { shouldPreserveForAudit } from "./analytics_audit_families";
import { pseudonymousAnalyticsActorId } from "./analytics_identity";
import { analyticsWarehouseConfigFromEnv } from "./analytics_warehouse";
import {
  ANALYTICS_EVENT_STORE,
  type AnalyticsEventStore,
  PrismaAnalyticsEventStore,
  analyticsWarehouseLockKey,
} from "./analytics_event_store";
import {
  ANALYTICS_WAREHOUSE_GOVERNANCE,
  type AnalyticsWarehouseGovernanceTarget,
  type WarehouseErasureResult,
  analyticsWarehouseGovernanceFromEnv,
} from "./analytics_warehouse_governance";
import { deleteExpiredShowPledgeDemandContexts } from "../scene_scout/show_pledge_demand";

type RetentionTier = "personal" | "sensitive" | "pseudonymous";

export interface AnalyticsRetentionPolicy {
  personalDays: number;
  sensitiveDays: number;
  pseudonymousDays: number;
}

export interface AnalyticsDeletionRequest {
  actorId?: string;
  subjectType?: string;
  subjectId?: string;
  reason: string;
}

export interface AnalyticsConsentWithdrawalRequest extends AnalyticsDeletionRequest {
  consentBasis: string;
  /**
   * #2119: only events the server received at or before this instant are
   * affected. A withdrawal covers what was captured under the grant it ends;
   * events captured after a later re-grant carry the same `consentBasis` but
   * belong to the new grant and must not be touched. `receivedAt` rather than
   * `occurredAt`: it is server time, so a client clock cannot move an event
   * in or out of the withdrawn window. Absent means no time bound.
   */
  receivedBefore?: Date;
}

/**
 * Lineage actions an erasure writes.
 *
 * Deletion and consent withdrawal name the whole batch with one action, so they
 * pass a string. Retention distinguishes the two dispositions — whether a row
 * was deleted or redacted is the first thing an audit reviewer asks — so it
 * passes a pair plus the `source` name that labels the batch's single
 * `warehouse_erasure` record.
 */
type DeletionLineageActions = string | { deleted: string; redacted: string; source: string };

/** Per-tier warehouse outcome of a retention run. */
export interface AnalyticsRetentionWarehouseOutcome extends WarehouseErasureResult {
  tier: RetentionTier;
}

const REDACTED_VALUE = "[redacted]";
const UNMET_DEMAND_RETENTION_BATCH_LIMIT = 1_000;

@Injectable()
export class AnalyticsGovernanceService {
  private readonly logger = new Logger(AnalyticsGovernanceService.name);

  constructor(
    @Optional()
    @Inject(ANALYTICS_WAREHOUSE_GOVERNANCE)
    private readonly warehouseGovernance: AnalyticsWarehouseGovernanceTarget = analyticsWarehouseGovernanceFromEnv(),
    @Optional()
    @Inject(ANALYTICS_EVENT_STORE)
    private readonly eventStore: AnalyticsEventStore = new PrismaAnalyticsEventStore(),
  ) {}

  getRetentionPolicy(env: NodeJS.ProcessEnv = process.env): AnalyticsRetentionPolicy {
    return {
      personalDays: parsePositiveInt(env.ANALYTICS_RETENTION_PERSONAL_DAYS, 395),
      sensitiveDays: parsePositiveInt(env.ANALYTICS_RETENTION_SENSITIVE_DAYS, 90),
      pseudonymousDays: parsePositiveInt(env.ANALYTICS_RETENTION_PSEUDONYMOUS_DAYS, 730),
    };
  }

  /**
   * Expire analytics events past their tier's retention window.
   *
   * Goes through `applyDeletionPolicy` like every other erasure, so the
   * warehouse copy — the long-lived one since the Sprint 21 cutover — is erased
   * with the Postgres copy instead of keeping the expired rows forever (#1789).
   */
  async runRetentionCleanup(options?: { now?: Date; policy?: AnalyticsRetentionPolicy }) {
    const now = options?.now ?? new Date();
    const policy = options?.policy ?? this.getRetentionPolicy();
    const warehouse: AnalyticsRetentionWarehouseOutcome[] = [];
    const result = {
      status: "ok",
      deleted: 0,
      redacted: 0,
      lineageRecords: 0,
      demandObservationsDeleted: 0,
      showPledgeDemandContextsDeleted: 0,
      policy,
      ranAt: now.toISOString(),
    };

    // Demand observations are user-linked categorical records with their own
    // 28-day expiry. They do not enter the analytics warehouse, so retention
    // deletes a bounded Postgres batch directly rather than calling the event
    // erasure pipeline.
    const expiredDemand = await prisma.demandObservation.findMany({
      where: { expiresAt: { lt: now } },
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
      take: UNMET_DEMAND_RETENTION_BATCH_LIMIT,
      select: { id: true },
    });
    if (expiredDemand.length > 0) {
      const deleted = await prisma.demandObservation.deleteMany({
        where: { id: { in: expiredDemand.map((row) => row.id) } },
      });
      result.demandObservationsDeleted = deleted.count;
    }
    result.showPledgeDemandContextsDeleted = await deleteExpiredShowPledgeDemandContexts(prisma, now);

    for (const tier of ["sensitive", "personal", "pseudonymous"] as RetentionTier[]) {
      const cutoff = new Date(now.getTime() - retentionDays(policy, tier) * 24 * 60 * 60 * 1000);
      const expired = await prisma.analyticsEvent.findMany({
        where: {
          privacyTier: tier,
          occurredAt: { lt: cutoff },
        },
      });

      // Nothing expired in this tier: no warehouse call, no warehouse_erasure record.
      if (expired.length === 0) continue;

      const tierResult = await this.applyDeletionPolicy(
        expired,
        { deleted: "retention_deleted", redacted: "retention_redacted", source: "retention" },
        `retention expired for ${tier} event`,
        { cutoff: cutoff.toISOString(), policy },
      );

      result.deleted += tierResult.deleted;
      result.redacted += tierResult.redacted;
      result.lineageRecords += tierResult.lineageRecords;
      warehouse.push({ tier, ...tierResult.warehouse });
    }

    // Postgres alone is no longer the whole job: a run that emptied Postgres but
    // could not reach the warehouse is not "ok".
    if (warehouse.some((outcome) => outcome.status === "failed")) {
      result.status = "warehouse_failed";
    }

    return { ...result, warehouse };
  }

  async propagateDeletion(input: AnalyticsDeletionRequest) {
    if (!input.actorId && !(input.subjectType && input.subjectId)) {
      throw new Error("propagateDeletion requires actorId or subjectType+subjectId");
    }

    const events = await prisma.analyticsEvent.findMany({
      where: {
        OR: [
          ...(input.actorId ? [{ actorId: input.actorId }] : []),
          ...(input.subjectType && input.subjectId
            ? [{ subjectType: input.subjectType, subjectId: input.subjectId }]
            : []),
        ],
      },
    });

    return this.applyDeletionPolicy(events, "deletion_propagated", input.reason, {
      actorId: input.actorId,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
    });
  }

  async withdrawConsent(input: AnalyticsConsentWithdrawalRequest) {
    const events = await prisma.analyticsEvent.findMany({
      where: {
        consentBasis: input.consentBasis,
        ...(input.receivedBefore ? { receivedAt: { lte: input.receivedBefore } } : {}),
        OR: [
          ...(input.actorId ? [{ actorId: input.actorId }] : []),
          ...(input.subjectType && input.subjectId
            ? [{ subjectType: input.subjectType, subjectId: input.subjectId }]
            : []),
        ],
      },
    });

    return this.applyDeletionPolicy(events, "consent_withdrawn", input.reason, {
      actorId: input.actorId,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      consentBasis: input.consentBasis,
      ...(input.receivedBefore ? { receivedBefore: input.receivedBefore.toISOString() } : {}),
    });
  }

  private async applyDeletionPolicy(
    events: Awaited<ReturnType<typeof prisma.analyticsEvent.findMany>>,
    action: DeletionLineageActions,
    reason: string,
    details: Record<string, unknown>,
  ) {
    const actions =
      typeof action === "string" ? { deleted: action, redacted: action, source: action } : action;
    const { deleteEventIds, redactEventIds } = partitionEventsForErasure(events);
    const redacting = new Set(redactEventIds);
    const affectedDates = [...new Set(events.map((event) => event.occurredAt.toISOString().slice(0, 10)))];
    const result = {
      status: "ok",
      matched: events.length,
      deleted: 0,
      redacted: 0,
      lineageRecords: 0,
      ranAt: new Date().toISOString(),
    };

    const apply = async () => {
      // Warehouse first. If BigQuery temporarily refuses DML (for example while
      // insertAll rows are still buffered), Postgres remains the durable source
      // of the event ids and a later scheduled attempt can retry safely.
      const warehouse = await this.eraseFromWarehouse({
        deleteEventIds,
        redactEventIds,
        redactedEnvelopes: events.filter((event) => redacting.has(event.eventId)).map(redactedEnvelopeFor),
        affectedDates,
        action: actions.source,
        reason,
        details,
      });

      if (warehouse.status === "failed") {
        return { ...result, warehouse };
      }

      for (const event of events) {
        if (redacting.has(event.eventId)) {
          await this.redactEvent(event, actions.redacted, reason, details);
          result.redacted += 1;
        } else {
          await this.deleteEvent(event, actions.deleted, reason, details);
          result.deleted += 1;
        }
        result.lineageRecords += 1;
      }
      return { ...result, warehouse };
    };

    const warehouse = this.warehouseGovernance.describe();
    if (warehouse.provider !== "bigquery") return apply();
    if (!this.eventStore.withExclusiveWarehouseLoad) {
      throw new Error("BigQuery governance requires an exclusive warehouse mutation lock");
    }
    const location = warehouse.location ?? analyticsWarehouseConfigFromEnv().projectId;
    const key = analyticsWarehouseLockKey(location, analyticsWarehouseConfigFromEnv().datasetPrefix);
    return this.eventStore.withExclusiveWarehouseLoad(key, apply);
  }

  private async eraseFromWarehouse(input: {
    deleteEventIds: string[];
    redactEventIds: string[];
    redactedEnvelopes: unknown[];
    affectedDates: string[];
    action: string;
    reason: string;
    details: Record<string, unknown>;
  }): Promise<WarehouseErasureResult> {
    const safeDetails = privacySafeGovernanceDetails(input.details);
    let outcome: WarehouseErasureResult;
    try {
      outcome = await this.warehouseGovernance.applyErasure({
        deleteEventIds: input.deleteEventIds,
        redactEventIds: input.redactEventIds,
        redactedEnvelopes: input.redactedEnvelopes,
        affectedDates: input.affectedDates,
        reason: input.reason,
      });
    } catch (error) {
      // Convert warehouse exceptions into a durable failed outcome. The caller
      // will leave Postgres untouched so a later attempt can use the same ids.
      const message = error instanceof Error ? error.message : String(error);
      outcome = {
        status: "failed",
        provider: describeWarehouseProvider(this.warehouseGovernance),
        deletedRows: 0,
        redactedRows: 0,
        statements: 0,
        error: message,
      };
      this.logger.error(`Analytics warehouse erasure failed for ${input.action}: ${message}`);
    }

    await prisma.analyticsGovernanceLog.create({
      data: {
        action: "warehouse_erasure",
        subjectType: optionalDetail(input.details, "subjectType"),
        // Batch summaries are deletion lineage too. Hash wallet-shaped values
        // here for the same reason as the per-event rows: an erasure must not
        // recreate the address in the record that proves it was removed.
        subjectId: pseudonymizeIfPersonal(optionalDetail(input.details, "subjectId")),
        actorId: pseudonymizeIfPersonal(optionalDetail(input.details, "actorId")),
        reason: input.reason,
        details: {
          ...safeDetails,
          sourceAction: input.action,
          events: { deleted: input.deleteEventIds.length, redacted: input.redactEventIds.length },
          affectedDates: input.affectedDates,
          warehouse: outcome,
        } as unknown as Prisma.InputJsonValue,
      },
    });

    return outcome;
  }

  private async deleteEvent(
    event: AnalyticsEvent,
    action: string,
    reason: string,
    details: Record<string, unknown>,
  ) {
    await prisma.$transaction([
      prisma.analyticsGovernanceLog.create({
        data: governanceLogData(event, action, reason, details),
      }),
      prisma.analyticsEvent.delete({ where: { eventId: event.eventId } }),
    ]);
  }

  private async redactEvent(
    event: AnalyticsEvent,
    action: string,
    reason: string,
    details: Record<string, unknown>,
  ) {
    const redactedEnvelope = redactedEnvelopeFor(event);
    const redactedPayload = redactedEnvelope.payload;

    await prisma.$transaction([
      prisma.analyticsGovernanceLog.create({
        data: governanceLogData(event, action, reason, details),
      }),
      prisma.analyticsEvent.update({
        where: { eventId: event.eventId },
        data: {
          subjectId: event.subjectId ? REDACTED_VALUE : event.subjectId,
          actorId: event.actorId ? REDACTED_VALUE : event.actorId,
          sessionId: event.sessionId ? REDACTED_VALUE : event.sessionId,
          traceId: event.traceId ? REDACTED_VALUE : event.traceId,
          payload: redactedPayload as Prisma.InputJsonValue,
          envelope: redactedEnvelope as Prisma.InputJsonValue,
        },
      }),
    ]);
  }
}

export interface AnalyticsErasurePartition {
  deleteEventIds: string[];
  redactEventIds: string[];
}

/**
 * Splits erased events the same way the Postgres write path does: audit-preserved
 * families are redacted, everything else is deleted. Exported so the warehouse
 * mirror and this rule can be tested without a database.
 */
export function partitionEventsForErasure(
  events: Array<{ eventId: string; eventName: string }>,
): AnalyticsErasurePartition {
  const deleteEventIds: string[] = [];
  const redactEventIds: string[] = [];
  for (const event of events) {
    if (shouldPreserveForAudit(event.eventName)) {
      redactEventIds.push(event.eventId);
    } else {
      deleteEventIds.push(event.eventId);
    }
  }
  return { deleteEventIds, redactEventIds };
}

function redactedEnvelopeFor(event: AnalyticsEvent) {
  const sourceRefs = event.sourceRefs && typeof event.sourceRefs === "object" ? event.sourceRefs : undefined;
  return {
    eventId: event.eventId,
    eventName: event.eventName,
    eventVersion: event.eventVersion,
    occurredAt: event.occurredAt.toISOString(),
    receivedAt: event.receivedAt.toISOString(),
    producer: event.producer,
    environment: event.environment,
    privacyTier: event.privacyTier,
    subjectType: event.subjectType ?? undefined,
    subjectId: event.subjectId ? REDACTED_VALUE : undefined,
    actorId: event.actorId ? REDACTED_VALUE : undefined,
    sessionId: event.sessionId ? REDACTED_VALUE : undefined,
    traceId: event.traceId ? REDACTED_VALUE : undefined,
    schemaUri: event.schemaUri ?? undefined,
    consentBasis: event.consentBasis ?? undefined,
    payload: redactPayload(event.payload),
    sourceRefs,
  };
}

function describeWarehouseProvider(target: AnalyticsWarehouseGovernanceTarget) {
  try {
    return target.describe().provider;
  } catch {
    return "unknown";
  }
}

function optionalDetail(details: Record<string, unknown>, key: string) {
  const value = details[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function retentionDays(policy: AnalyticsRetentionPolicy, tier: RetentionTier) {
  switch (tier) {
    case "personal":
      return policy.personalDays;
    case "sensitive":
      return policy.sensitiveDays;
    case "pseudonymous":
      return policy.pseudonymousDays;
  }
}



/** An EVM address, in any casing. */
const ADDRESS_SHAPED = /^0x[0-9a-fA-F]{40}$/;

/**
 * Keep a wallet address out of the log that exists to prove we removed it.
 *
 * `AnalyticsEvent.actorId` and `subjectId` are not always the pseudonymous
 * `user_<hash>` form: `analytics_domain_event_bridge.service.ts` declares
 * `actorIdKeys: ["userId"]` / `subjectIdKeys: ["userId"]` for around twenty
 * event types and passes the value through unhashed, and for a wallet or
 * passkey account `User.id` *is* the person's address. Copying that verbatim
 * into the lineage row left the address sitting in the database after an
 * erasure that reported success — a fresh copy of exactly what was deleted
 * (#1771 slice 3).
 *
 * Only address-shaped values are hashed. A `subjectId` naming a release, a
 * track or a campaign is not personal data and passes through, because a
 * lineage row nobody can read is not much of an audit trail. Hashing is stable,
 * so two erasures of the same person still correlate.
 *
 * Rows written before this existed still hold raw addresses and want a
 * backfill; nothing here rewrites history.
 */
function pseudonymizeIfPersonal(value: string | null): string | null {
  if (!value || !ADDRESS_SHAPED.test(value)) return value;
  return pseudonymousAnalyticsActorId(value) ?? null;
}

function governanceLogData(
  event: AnalyticsEvent,
  action: string,
  reason: string,
  details: Record<string, unknown>,
) {
  return {
    action,
    eventId: event.eventId,
    eventName: event.eventName,
    subjectType: event.subjectType,
    subjectId: pseudonymizeIfPersonal(event.subjectId),
    actorId: pseudonymizeIfPersonal(event.actorId),
    privacyTier: event.privacyTier,
    reason,
    details: privacySafeGovernanceDetails(details) as Prisma.InputJsonValue,
  };
}

/** Hash personal identifiers wherever deletion request metadata is persisted. */
function privacySafeGovernanceDetails(details: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(details).map(([key, value]) => [
      key,
      (key === "actorId" || key === "subjectId") && typeof value === "string"
        ? pseudonymizeIfPersonal(value)
        : value,
    ]),
  );
}

function redactPayload(value: Prisma.JsonValue): unknown {
  if (Array.isArray(value)) {
    return value.map(redactPayload);
  }
  if (!value || typeof value !== "object") {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, Prisma.JsonValue>).map(([key, item]) => {
      if (isSensitiveAnalyticsField(key)) {
        return [key, REDACTED_VALUE];
      }
      return [key, redactPayload(item)];
    }),
  ) as Prisma.InputJsonObject;
}

function isSensitiveAnalyticsField(key: string) {
  return /(user|actor|email|wallet|session|trace|ip|device|cohort)/i.test(key);
}

function parsePositiveInt(raw: string | undefined, fallback: number) {
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
