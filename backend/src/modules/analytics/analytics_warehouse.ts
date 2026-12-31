import { Injectable } from "@nestjs/common";
import {
  type AnalyticsEventEnvelope,
  AnalyticsEventValidationError,
  parseAnalyticsEventEnvelope,
} from "./analytics_event";
import { AnalyticsIngestService } from "./analytics_ingest.service";

export const SUPPORTED_EVENT_FAMILIES = new Set([
  "identity",
  "catalog",
  "ingestion",
  "stems",
  "ipnft",
  "onboarding",
  "session",
  "playback",
  "player",
  "playlist",
  "search",
  "artist",
  "shows",
  "library",
  "community",
  "commerce",
  "license",
  "payment",
  "contract",
  "wallet",
  "rights",
  "release_rights",
  "agent",
  "recommendation",
  "curator",
  "remix",
  "marketplace",
  "generation",
  "notification",
  "realtime",
  "x402",
  "experiment",
  "system",
  "punchline",
]);

export interface AnalyticsWarehouseConfig {
  projectId: string;
  datasetPrefix: string;
  tables: {
    eventsRaw: string;
    eventsClean: string;
    analyticsFacts: string;
    analyticsViews: string;
    analyticsQuarantine: string;
  };
}

export interface EventsRawRow {
  eventId: string;
  eventName: string;
  eventVersion: number;
  occurredAt: string;
  receivedAt: string;
  producer: string;
  environment: string;
  privacyTier: string;
  payload: Record<string, unknown>;
  sourceRefs?: Record<string, string>;
  envelope: AnalyticsEventEnvelope;
}

export interface EventsCleanRow {
  eventId: string;
  eventName: string;
  eventFamily: string;
  eventAction: string;
  eventVersion: number;
  occurredAt: string;
  occurredDate: string;
  producer: string;
  environment: string;
  privacyTier: string;
  subjectType?: string;
  subjectId?: string;
  actorId?: string;
  sessionId?: string;
  artistId?: string;
  managerArtistId?: string;
  creditedArtistId?: string;
  creditedArtistName?: string;
  trackId?: string;
  releaseId?: string;
  canonicalAmountUsd?: number;
  source?: string;
  geoCountryCode?: string;
  geoRegionCode?: string;
  geoCitySlug?: string;
  geoSource?: string;
  geoPrecision?: string;
  payload: Record<string, unknown>;
}

export interface AnalyticsFactRow {
  factId: string;
  factType: string;
  eventId: string;
  occurredAt: string;
  occurredDate: string;
  artistId?: string;
  managerArtistId?: string;
  creditedArtistId?: string;
  creditedArtistName?: string;
  trackId?: string;
  releaseId?: string;
  subjectType?: string;
  subjectId?: string;
  canonicalAmountUsd?: number;
  count: number;
  dimensions: Record<string, unknown>;
}

export interface AnalyticsViewRow {
  viewName: string;
  grain: "day_event_artist_track";
  date: string;
  eventName: string;
  artistId: string;
  trackId: string;
  eventCount: number;
  playCount: number;
  payoutUsd: number;
}

export interface AnalyticsQuarantineRow {
  eventId?: string;
  eventName?: string;
  reason: string;
  receivedAt: string;
  raw: unknown;
}

export interface AnalyticsWarehouseExport {
  generatedAt: string;
  config: AnalyticsWarehouseConfig;
  eventsRaw: EventsRawRow[];
  eventsClean: EventsCleanRow[];
  analyticsFacts: AnalyticsFactRow[];
  analyticsViews: AnalyticsViewRow[];
  analyticsQuarantine: AnalyticsQuarantineRow[];
}

@Injectable()
export class AnalyticsWarehouseExportService {
  constructor(private readonly ingestService: AnalyticsIngestService) {}

  async exportLayers() {
    return buildAnalyticsWarehouseExport(await this.ingestService.listEvents());
  }
}

export function analyticsWarehouseConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AnalyticsWarehouseConfig {
  const datasetPrefix = env.ANALYTICS_WAREHOUSE_DATASET_PREFIX || "analytics_local";
  return {
    projectId: env.ANALYTICS_WAREHOUSE_PROJECT_ID || env.GCP_PROJECT_ID || "local",
    datasetPrefix,
    tables: {
      eventsRaw: `${datasetPrefix}.events_raw`,
      eventsClean: `${datasetPrefix}.events_clean`,
      analyticsFacts: `${datasetPrefix}.analytics_facts`,
      analyticsViews: `${datasetPrefix}.analytics_views`,
      analyticsQuarantine: `${datasetPrefix}.analytics_quarantine`,
    },
  };
}

export function buildAnalyticsWarehouseExport(
  records: unknown[],
  options?: {
    generatedAt?: Date;
    config?: AnalyticsWarehouseConfig;
    supportedEventVersions?: number[];
  },
): AnalyticsWarehouseExport {
  const generatedAt = (options?.generatedAt ?? new Date()).toISOString();
  const config = options?.config ?? analyticsWarehouseConfigFromEnv();
  const supportedEventVersions = new Set(options?.supportedEventVersions ?? [1]);
  const eventsRaw: EventsRawRow[] = [];
  const eventsClean: EventsCleanRow[] = [];
  const analyticsFacts: AnalyticsFactRow[] = [];
  const viewMap = new Map<string, AnalyticsViewRow>();
  const analyticsQuarantine: AnalyticsQuarantineRow[] = [];

  const seenEventIds = new Set<string>();
  for (const record of records) {
    const event = parseForExport(record, generatedAt, analyticsQuarantine);
    if (!event) {
      continue;
    }

    if (seenEventIds.has(event.eventId)) continue;
    seenEventIds.add(event.eventId);
    eventsRaw.push(toRawRow(event));

    if (!supportedEventVersions.has(event.eventVersion)) {
      analyticsQuarantine.push({
        eventId: event.eventId,
        eventName: event.eventName,
        reason: `unsupported event version: ${event.eventVersion}`,
        receivedAt: generatedAt,
        raw: event,
      });
      continue;
    }

    const eventFamily = event.eventName.split(".")[0];
    if (!SUPPORTED_EVENT_FAMILIES.has(eventFamily)) {
      analyticsQuarantine.push({
        eventId: event.eventId,
        eventName: event.eventName,
        reason: `unsupported event family: ${eventFamily}`,
        receivedAt: generatedAt,
        raw: event,
      });
      continue;
    }

    const clean = toCleanRow(event);
    eventsClean.push(clean);
    analyticsFacts.push(toFactRow(clean));
    mergeViewRow(viewMap, clean);
  }

  return {
    generatedAt,
    config,
    eventsRaw,
    eventsClean,
    analyticsFacts,
    analyticsViews: [...viewMap.values()],
    analyticsQuarantine,
  };
}

function parseForExport(
  record: unknown,
  receivedAt: string,
  quarantine: AnalyticsQuarantineRow[],
): AnalyticsEventEnvelope | null {
  try {
    return parseAnalyticsEventEnvelope(record);
  } catch (error) {
    const reason =
      error instanceof AnalyticsEventValidationError
        ? error.issues.join("; ")
        : error instanceof Error
          ? error.message
          : "unknown analytics export parse failure";

    quarantine.push({
      eventId: objectField(record, "eventId"),
      eventName: objectField(record, "eventName"),
      reason,
      receivedAt,
      raw: record,
    });
    return null;
  }
}

function toRawRow(event: AnalyticsEventEnvelope): EventsRawRow {
  return {
    eventId: event.eventId,
    eventName: event.eventName,
    eventVersion: event.eventVersion,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt,
    producer: event.producer,
    environment: event.environment,
    privacyTier: event.privacyTier,
    payload: event.payload,
    sourceRefs: event.sourceRefs,
    envelope: event,
  };
}

function toCleanRow(event: AnalyticsEventEnvelope): EventsCleanRow {
  const [eventFamily, ...actionParts] = event.eventName.split(".");
  return {
    eventId: event.eventId,
    eventName: event.eventName,
    eventFamily,
    eventAction: actionParts.join("."),
    eventVersion: event.eventVersion,
    occurredAt: event.occurredAt,
    occurredDate: event.occurredAt.slice(0, 10),
    producer: event.producer,
    environment: event.environment,
    privacyTier: event.privacyTier,
    subjectType: event.subjectType,
    subjectId: event.subjectId,
    actorId: event.actorId,
    sessionId: event.sessionId ?? stringPayload(event.payload, "sessionId"),
    artistId: stringPayload(event.payload, "artistId"),
    managerArtistId: stringPayload(event.payload, "managerArtistId"),
    creditedArtistId: stringPayload(event.payload, "creditedArtistId"),
    creditedArtistName: stringPayload(event.payload, "creditedArtistName"),
    trackId: stringPayload(event.payload, "trackId"),
    releaseId: stringPayload(event.payload, "releaseId"),
    canonicalAmountUsd: numberPayload(event.payload, "canonicalAmountUsd") ?? numberPayload(event.payload, "amountUsd"),
    source: stringPayload(event.payload, "source"),
    geoCountryCode: event.geo?.countryCode,
    geoRegionCode: event.geo?.regionCode,
    geoCitySlug: event.geo?.citySlug,
    geoSource: event.geo?.source,
    geoPrecision: event.geo?.precision,
    payload: event.payload,
  };
}

function toFactRow(clean: EventsCleanRow): AnalyticsFactRow {
  return {
    factId: `fact_${clean.eventId}`,
    factType: `${clean.eventFamily}_event`,
    eventId: clean.eventId,
    occurredAt: clean.occurredAt,
    occurredDate: clean.occurredDate,
    artistId: clean.artistId,
    managerArtistId: clean.managerArtistId,
    creditedArtistId: clean.creditedArtistId,
    creditedArtistName: clean.creditedArtistName,
    trackId: clean.trackId,
    releaseId: clean.releaseId,
    subjectType: clean.subjectType,
    subjectId: clean.subjectId,
    canonicalAmountUsd: clean.canonicalAmountUsd,
    count: 1,
    dimensions: {
      eventName: clean.eventName,
      producer: clean.producer,
      privacyTier: clean.privacyTier,
      actorId: clean.actorId,
      artistId: clean.artistId,
      managerArtistId: clean.managerArtistId,
      creditedArtistId: clean.creditedArtistId,
      creditedArtistName: clean.creditedArtistName,
      creditedArtistIds: arrayPayload(clean.payload, "creditedArtistIds"),
      creditedArtistNames: arrayPayload(clean.payload, "creditedArtistNames"),
      source: clean.source,
      sessionId: clean.sessionId,
      releaseId: clean.releaseId,
      geoCountryCode: clean.geoCountryCode,
      geoRegionCode: clean.geoRegionCode,
      geoCitySlug: clean.geoCitySlug,
      geoSource: clean.geoSource,
      geoPrecision: clean.geoPrecision,
      playlistId: stringPayload(clean.payload, "playlistId"),
      localHourBucket: stringPayload(clean.payload, "localHourBucket"),
      weekdayKind: stringPayload(clean.payload, "weekdayKind"),
      step: stringPayload(clean.payload, "step"),
      phase: stringPayload(clean.payload, "phase"),
      status: stringPayload(clean.payload, "status"),
      licenseType: stringPayload(clean.payload, "licenseType"),
      strategy: stringPayload(clean.payload, "strategy"),
      runtimeStatus: stringPayload(clean.payload, "runtimeStatus"),
      tasteSignalSource: stringPayload(clean.payload, "tasteSignalSource"),
      modelVersion: stringPayload(clean.payload, "modelVersion"),
      materializationVersion: stringPayload(clean.payload, "materializationVersion"),
      intent: stringPayload(clean.payload, "intent"),
      intentName: stringPayload(clean.payload, "intentName"),
      actionKey: stringPayload(clean.payload, "actionKey"),
      actionStatus: stringPayload(clean.payload, "actionStatus"),
      actionKeys: arrayPayload(clean.payload, "actionKeys"),
      actionStatuses: arrayPayload(clean.payload, "actionStatuses"),
      mood: stringPayload(clean.payload, "mood"),
      vibe: stringPayload(clean.payload, "vibe"),
      energy: stringPayload(clean.payload, "energy"),
      queueStyle: stringPayload(clean.payload, "queueStyle"),
      commercePosture: stringPayload(clean.payload, "commercePosture"),
      trackId: stringPayload(clean.payload, "trackId"),
      firstPick: booleanPayload(clean.payload, "firstPick"),
      // Artist-owner remix drafts (#1174): excluded from buyer-demand counts.
      creatorOwner: booleanPayload(clean.payload, "creatorOwner"),
      sessionDurationMs: numberPayload(clean.payload, "sessionDurationMs"),
      // #2753: AI DJ time to first track (agent.first_track_played).
      msToFirstTrack: numberPayload(clean.payload, "msToFirstTrack"),
      // #2776: steering and "Ask the DJ" outcomes. Labels and counts only; the
      // listener's sentence is never part of either event.
      steerStatus: stringPayload(clean.payload, "steerStatus"),
      routedBy: stringPayload(clean.payload, "routedBy"),
      routeOutcome: stringPayload(clean.payload, "routeOutcome"),
      answered: booleanPayload(clean.payload, "answered"),
      grounded: booleanPayload(clean.payload, "grounded"),
      score: numberPayload(clean.payload, "score"),
      playbackInstanceId: stringPayload(clean.payload, "playbackInstanceId"),
      action: stringPayload(clean.payload, "action"),
      positionMs: numberPayload(clean.payload, "positionMs"),
      durationMs: numberPayload(clean.payload, "durationMs"),
      heartbeatIntervalMs: numberPayload(clean.payload, "heartbeatIntervalMs"),
      completionRatio: numberPayload(clean.payload, "completionRatio"),
      queueIndex: numberPayload(clean.payload, "queueIndex"),
      queueLength: numberPayload(clean.payload, "queueLength"),
      repeatMode: stringPayload(clean.payload, "repeatMode"),
      shuffle: booleanPayload(clean.payload, "shuffle"),
      startMs: numberPayload(clean.payload, "startMs"),
      endMs: numberPayload(clean.payload, "endMs"),
      segmentDurationMs: numberPayload(clean.payload, "segmentDurationMs"),
      target: stringPayload(clean.payload, "target"),
      configured: numberPayload(clean.payload, "configured"),
      remaining: numberPayload(clean.payload, "remaining"),
      title: stringPayload(clean.payload, "title"),
      paymentToken: stringPayload(clean.payload, "paymentToken"),
      paymentAssetId: stringPayload(clean.payload, "paymentAssetId"),
      paymentAssetSymbol: stringPayload(clean.payload, "paymentAssetSymbol"),
      paymentAssetDecimals: numberPayload(clean.payload, "paymentAssetDecimals"),
      settlementAmount: stringPayload(clean.payload, "settlementAmount"),
      settlementAmountUnits: stringPayload(clean.payload, "settlementAmountUnits"),
      amount: stringPayload(clean.payload, "amount"),
      amountUnits: stringPayload(clean.payload, "amountUnits"),
      currency: stringPayload(clean.payload, "currency"),
      amountUsd: numberPayload(clean.payload, "amountUsd"),
      listingId: stringPayload(clean.payload, "listingId"),
      stemId: stringPayload(clean.payload, "stemId"),
      lifecycleStatus: stringPayload(clean.payload, "lifecycleStatus"),
      relistableCount: numberPayload(clean.payload, "relistableCount"),
      expiredCount: numberPayload(clean.payload, "expiredCount"),
      expiringSoonCount: numberPayload(clean.payload, "expiringSoonCount"),
      activeCount: numberPayload(clean.payload, "activeCount"),
      totalListings: numberPayload(clean.payload, "totalListings"),
      route: stringPayload(clean.payload, "route"),
      evidenceTypes: arrayPayload(clean.payload, "evidenceTypes"),
      decisionReason: stringPayload(clean.payload, "decisionReason"),
      campaignId: stringPayload(clean.payload, "campaignId"),
      campaignSlug: stringPayload(clean.payload, "campaignSlug"),
      campaignStatus: stringPayload(clean.payload, "campaignStatus"),
      city: stringPayload(clean.payload, "city"),
      country: stringPayload(clean.payload, "country"),
      roomId: stringPayload(clean.payload, "roomId"),
      roomType: stringPayload(clean.payload, "roomType"),
      messageType: stringPayload(clean.payload, "messageType"),
      roleType: stringPayload(clean.payload, "roleType"),
      benefitRuleId: stringPayload(clean.payload, "benefitRuleId"),
      benefitType: stringPayload(clean.payload, "benefitType"),
      remixId: stringPayload(clean.payload, "remixId"),
      sourceTrackId: stringPayload(clean.payload, "sourceTrackId"),
      stemIds: arrayPayload(clean.payload, "stemIds"),
      // #1455 WS-8: discovery measurement. Labels and counts only; no bucket.
      railId: stringPayload(clean.payload, "railId"),
      rankerVariant: stringPayload(clean.payload, "rankerVariant"),
      trackIds: arrayPayload(clean.payload, "trackIds"),
      agentSessionId: stringPayload(clean.payload, "agentSessionId"),
      sessionSource: stringPayload(clean.payload, "sessionSource"),
      orderingVariant: stringPayload(clean.payload, "orderingVariant"),
      explorationPick: booleanPayload(clean.payload, "explorationPick"),
      experimentKey: stringPayload(clean.payload, "experimentKey"),
      surface: stringPayload(clean.payload, "surface"),
      reason: stringPayload(clean.payload, "reason"),
      itemCount: numberPayload(clean.payload, "count"),
    },
  };
}

/** Rebuild additive daily totals from durable unique facts, including later windows. */
export function analyticsViewsFromFacts(facts: AnalyticsFactRow[]): AnalyticsViewRow[] {
  const rows = new Map<string, AnalyticsViewRow>();
  const seen = new Set<string>();
  for (const fact of facts) {
    if (seen.has(fact.factId)) continue;
    seen.add(fact.factId);
    const eventName = String(fact.dimensions.eventName);
    const artistId = fact.artistId ?? "unknown";
    const trackId = fact.trackId ?? "unknown";
    const key = JSON.stringify([fact.occurredDate, eventName, artistId, trackId]);
    const row = rows.get(key) ?? { viewName: "daily_event_artist_track", grain: "day_event_artist_track",
      date: fact.occurredDate, eventName, artistId, trackId, eventCount: 0, playCount: 0, payoutUsd: 0 };
    row.eventCount += fact.count;
    if (eventName === "license.granted" || eventName === "playback.completed") row.playCount += fact.count;
    if (eventName === "payment.settled" || eventName === "commerce.settled") row.payoutUsd += fact.canonicalAmountUsd ?? 0;
    rows.set(key, row);
  }
  return [...rows.values()];
}

function mergeViewRow(viewMap: Map<string, AnalyticsViewRow>, clean: EventsCleanRow) {
  const artistId = clean.artistId ?? "unknown";
  const trackId = clean.trackId ?? "unknown";
  const key = `${clean.occurredDate}|${clean.eventName}|${artistId}|${trackId}`;
  const row =
    viewMap.get(key) ??
    {
      viewName: "daily_event_artist_track",
      grain: "day_event_artist_track" as const,
      date: clean.occurredDate,
      eventName: clean.eventName,
      artistId,
      trackId,
      eventCount: 0,
      playCount: 0,
      payoutUsd: 0,
    };

  row.eventCount += 1;
  if (clean.eventName === "license.granted" || clean.eventName === "playback.completed") {
    row.playCount += 1;
  }
  if (clean.eventName === "payment.settled" || clean.eventName === "commerce.settled") {
    row.payoutUsd += clean.canonicalAmountUsd ?? 0;
  }
  viewMap.set(key, row);
}

function stringPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" ? value : undefined;
}

function numberPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function booleanPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "boolean" ? value : undefined;
}

function arrayPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return Array.isArray(value) ? value : undefined;
}

function objectField(record: unknown, key: string) {
  if (!record || typeof record !== "object") {
    return undefined;
  }
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}
