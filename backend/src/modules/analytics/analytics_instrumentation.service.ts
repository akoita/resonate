import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import { createHash } from "crypto";
import {
  type AnalyticsEventInput,
  type AnalyticsGeoDimension,
  resolveAnalyticsEnvironment,
} from "./analytics_event";
import { AccountStandingService } from "../accounts/account_standing.service";
import { AnalyticsCatalogMetadataService } from "./analytics_catalog_metadata.service";
import { AnalyticsIngestService } from "./analytics_ingest.service";
import {
  AgentLearningService,
  buildAgentSignalMetadata,
  signalDedupKey,
  type AgentSignalAction,
  type AgentSignalTelemetryDescriptor,
} from "../agents/agent_learning.service";
import { isLocalFileClientId } from "../library/local_file_id";
import { runUnscoped } from "../../db/catalog_scope";

type LocalHourBucket = "night" | "morning" | "afternoon" | "evening";
type WeekdayKind = "weekday" | "weekend";
type PlaybackRepeatMode = "none" | "one" | "all";

export type PlaybackLifecycleAction = "started" | "heartbeat" | "skipped" | "played_through";

// #2097: the share of a track that counts as played through; mirrors the web
// PLAYED_THROUGH_RATIO and the Sonic Radar journal's resonance threshold.
const PLAYED_THROUGH_MIN_RATIO = 0.9;

interface PlaybackCatalogAnalyticsInput {
  trackId: string;
  artistId?: string;
  releaseId?: string;
  sessionId?: string;
  source?: string;
  initiator?: "listener" | "external_agent" | "ai_dj";
  agentOriginated?: boolean;
  agentSessionId?: string;
  playbackCommandId?: string;
  /** #1455 WS-8: Home rail the play was attributed to (label only). */
  railId?: string;
  /** #1455 WS-8: ranker variant the listener was assigned (label only). */
  rankerVariant?: string;
  /** #2005: experiment the variant belongs to (label only). */
  experimentKey?: string;
  /** #2005: discovery surface for plays outside a Home rail; only "dj". */
  surface?: "dj";
  actorId?: string;
  actorUserId?: string;
  geo?: AnalyticsGeoDimension;
  // #1772: set by the authenticated telemetry routes when the person has an
  // explicit, granted consent decision. Server-side callers leave it unset.
  consentBasis?: string;
  localHourBucket?: LocalHourBucket;
  weekdayKind?: WeekdayKind;
  playlistId?: string;
}

export interface PlaybackCompletedAnalyticsInput extends PlaybackCatalogAnalyticsInput {
  completionRatio: number;
  durationMs?: number;
  playbackInstanceId?: string;
  repeatMode?: PlaybackRepeatMode;
}

export interface PlaybackLifecycleAnalyticsInput extends PlaybackCatalogAnalyticsInput {
  action: PlaybackLifecycleAction;
  playbackInstanceId?: string;
  positionMs?: number;
  durationMs?: number;
  heartbeatIntervalMs?: number;
  queueIndex?: number;
  queueLength?: number;
  repeatMode?: PlaybackRepeatMode;
  shuffle?: boolean;
  /** Why a `skipped` happened (enum-like token such as "next_clicked"). */
  reason?: string;
}

export interface ProductAnalyticsInput {
  eventName: string;
  producer?: string;
  actorId?: string;
  actorUserId?: string;
  sessionId?: string;
  traceId?: string;
  subjectType?: string;
  subjectId?: string;
  source?: string;
  payload?: Record<string, unknown>;
  sourceRefs?: Record<string, string>;
  geo?: AnalyticsGeoDimension;
  // #1772: see PlaybackCatalogAnalyticsInput.consentBasis.
  consentBasis?: string;
}

export interface LibrarySavedAnalyticsInput {
  userCohortId: string;
  trackId: string;
  releaseId?: string;
  source?: string;
}

export interface RightsRouteDecidedAnalyticsInput {
  releaseId: string;
  artistId: string;
  route: string;
  evidenceTypes?: string[];
  decisionReason?: string;
}

export interface AgentRecommendationSelectedAnalyticsInput {
  agentId: string;
  sessionId?: string;
  trackId: string;
  strategy: string;
  candidateCount: number;
}

export interface GenerationCreatedAnalyticsInput {
  generationId: string;
  userId: string;
  trackId?: string;
  artistId?: string;
  model?: string;
  promptPolicy?: string;
  consentBasis?: string;
}

interface ResolvedProductArtist {
  artistId?: string;
  creditedArtistId?: string;
  creditedArtistName?: string;
}

// #1743: product events are impression-rate, so attribution is cached. The TTL
// is short enough that a re-credited track corrects itself within minutes, and
// the map is bounded so a long-lived process cannot grow without limit.
const PRODUCT_ARTIST_CACHE_TTL_MS = 5 * 60 * 1000;
const PRODUCT_ARTIST_CACHE_MAX_ENTRIES = 2000;
const LOOP_INTENT_EVENTS = new Set(["player.segment_loop_enabled", "player.repeat_count_set"]);

/** What a playback write answers when the actor's account is restricted (#2167); nothing was recorded. */
export const NOT_COUNTED: { status: string; eventId: string; ingested: number; reason: string } = {
  status: "skipped",
  eventId: "",
  ingested: 0,
  reason: "account_restricted",
};

/** Playback `source` the web player sends for a device-local file (#2507). */
export const LOCAL_FILE_PLAYBACK_SOURCE = "web_player_local";

/** What a playback write answers for a device-local file (#2507); nothing was recorded. */
export const LOCAL_FILE_NOT_COUNTED: typeof NOT_COUNTED = { ...NOT_COUNTED, reason: "local_file" };

@Injectable()
export class AnalyticsInstrumentationService {
  constructor(
    private readonly ingestService: AnalyticsIngestService,
    private readonly catalogMetadataService?: AnalyticsCatalogMetadataService,
    @Optional()
    private readonly agentLearningService?: AgentLearningService,
    @Optional()
    private readonly accountStanding?: AccountStandingService,
  ) {}

  /**
   * #2167: a suspended or closed account may keep listening, but nothing it
   * plays counts. This is the one place playback becomes a fact, a popularity
   * input or an agent/taste signal, so a restricted actor is dropped here,
   * before any of those writes, and playback itself is untouched.
   */
  private async playbackNotCounted(input: { actorUserId?: string; source?: string }): Promise<typeof NOT_COUNTED | null> {
    // #2507: a listener's own device file is not a catalog play. It never
    // counts toward a track, an artist, popularity or taste, whatever id the
    // client attached to it.
    if (input.source === LOCAL_FILE_PLAYBACK_SOURCE) return LOCAL_FILE_NOT_COUNTED;
    return (await this.accountStanding?.isRestricted(input.actorUserId)) === true ? NOT_COUNTED : null;
  }

  private readonly productArtistCache = new Map<string, { value: ResolvedProductArtist; expiresAt: number }>();

  async recordPlaybackCompleted(input: PlaybackCompletedAnalyticsInput) {
    const notCounted = await this.playbackNotCounted(input);
    if (notCounted) return notCounted;
    const catalog = await this.resolvePlaybackCatalog(input);

    const result = await this.emit({
      eventName: "playback.completed",
      producer: "playback-service",
      privacyTier: "pseudonymous",
      ...(input.consentBasis ? { consentBasis: input.consentBasis } : {}),
      subjectType: "track",
      subjectId: input.trackId,
      actorId: input.actorId,
      sessionId: input.sessionId,
      geo: input.geo,
      payload: {
        trackId: input.trackId,
        artistId: catalog.artistId,
        managerArtistId: catalog.managerArtistId,
        managerArtistName: catalog.managerArtistName,
        creditedArtistId: catalog.creditedArtistId,
        creditedArtistName: catalog.creditedArtistName,
        creditedArtistIds: catalog.creditedArtistIds,
        creditedArtistNames: catalog.creditedArtistNames,
        releaseId: catalog.releaseId,
        completionRatio: input.completionRatio,
        durationMs: input.durationMs,
        source: input.source,
        initiator: input.initiator ?? "listener",
        agentOriginated: input.agentOriginated ?? false,
        agentSessionId: input.agentSessionId,
        playbackCommandId: input.playbackCommandId,
        ...(input.railId ? { railId: input.railId } : {}),
        ...(input.rankerVariant ? { rankerVariant: input.rankerVariant } : {}),
        ...(input.experimentKey ? { experimentKey: input.experimentKey } : {}),
        ...(input.surface ? { surface: input.surface } : {}),
        ...(input.localHourBucket ? { localHourBucket: input.localHourBucket } : {}),
        ...(input.weekdayKind ? { weekdayKind: input.weekdayKind } : {}),
        ...(input.playbackInstanceId ? { playbackInstanceId: input.playbackInstanceId } : {}),
        ...(input.playlistId ? { playlistId: input.playlistId } : {}),
        ...(input.repeatMode ? { repeatMode: input.repeatMode } : {}),
      },
      sourceRefs: {
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.agentSessionId ? { agentSessionId: input.agentSessionId } : {}),
        ...(input.playbackCommandId ? { playbackCommandId: input.playbackCommandId } : {}),
        ...(input.playbackInstanceId ? { playbackInstanceId: input.playbackInstanceId } : {}),
        trackId: input.trackId,
        ...(input.playlistId ? { playlistId: input.playlistId } : {}),
        ...(catalog.releaseId ? { releaseId: catalog.releaseId } : {}),
      },
    });
    if (!input.agentOriginated) {
      await this.recordAgentOutcome({
        userId: input.actorUserId,
        sessionId: input.sessionId,
        trackId: input.trackId,
        action: "complete",
        metadata: buildAgentSignalMetadata({
          source: input.source ?? "web_player",
          initiator: input.initiator ?? "listener",
          agentOriginated: false,
          agentSessionId: input.agentSessionId,
          playbackCommandId: input.playbackCommandId,
          playbackInstanceId: input.playbackInstanceId,
          playlistId: input.playlistId,
          localHourBucket: input.localHourBucket,
          weekdayKind: input.weekdayKind,
          repeatMode: input.repeatMode,
          outcome: {
            type: "playback_completed",
            completionRatio: input.completionRatio,
            durationMs: input.durationMs,
            agentOriginated: false,
          },
        }),
        telemetry: {
          playbackSessionId: input.sessionId,
          ...(input.playbackInstanceId
            ? { dedupKey: signalDedupKey("playback", input.trackId, "complete", input.playbackInstanceId) }
            : {}),
        },
      });
    }
    return result;
  }

  async recordPlaybackLifecycle(input: PlaybackLifecycleAnalyticsInput) {
    const notCounted = await this.playbackNotCounted(input);
    if (notCounted) return notCounted;
    const catalog = await this.resolvePlaybackCatalog(input);

    const result = await this.emit({
      eventName: `playback.${input.action}`,
      producer: "playback-service",
      privacyTier: "pseudonymous",
      ...(input.consentBasis ? { consentBasis: input.consentBasis } : {}),
      subjectType: "track",
      subjectId: input.trackId,
      actorId: input.actorId,
      sessionId: input.sessionId,
      geo: input.geo,
      payload: {
        action: input.action,
        trackId: input.trackId,
        artistId: catalog.artistId,
        managerArtistId: catalog.managerArtistId,
        managerArtistName: catalog.managerArtistName,
        creditedArtistId: catalog.creditedArtistId,
        creditedArtistName: catalog.creditedArtistName,
        creditedArtistIds: catalog.creditedArtistIds,
        creditedArtistNames: catalog.creditedArtistNames,
        releaseId: catalog.releaseId,
        playbackInstanceId: input.playbackInstanceId,
        positionMs: input.positionMs,
        durationMs: input.durationMs,
        heartbeatIntervalMs: input.heartbeatIntervalMs,
        source: input.source,
        initiator: input.initiator ?? "listener",
        agentOriginated: input.agentOriginated ?? false,
        agentSessionId: input.agentSessionId,
        playbackCommandId: input.playbackCommandId,
        queueIndex: input.queueIndex,
        queueLength: input.queueLength,
        repeatMode: input.repeatMode,
        shuffle: input.shuffle,
        ...(input.reason ? { reason: input.reason } : {}),
        ...(input.railId ? { railId: input.railId } : {}),
        ...(input.rankerVariant ? { rankerVariant: input.rankerVariant } : {}),
        ...(input.experimentKey ? { experimentKey: input.experimentKey } : {}),
        ...(input.surface ? { surface: input.surface } : {}),
        ...(input.localHourBucket ? { localHourBucket: input.localHourBucket } : {}),
        ...(input.weekdayKind ? { weekdayKind: input.weekdayKind } : {}),
        ...(input.playlistId ? { playlistId: input.playlistId } : {}),
      },
      sourceRefs: {
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.agentSessionId ? { agentSessionId: input.agentSessionId } : {}),
        ...(input.playbackCommandId ? { playbackCommandId: input.playbackCommandId } : {}),
        ...(input.playbackInstanceId ? { playbackInstanceId: input.playbackInstanceId } : {}),
        ...(input.playlistId ? { playlistId: input.playlistId } : {}),
        action: input.action,
        trackId: input.trackId,
        ...(catalog.releaseId ? { releaseId: catalog.releaseId } : {}),
        ...(input.positionMs !== undefined ? { positionMs: String(input.positionMs) } : {}),
      },
    });

    // #1449 WS-2: auto-mirror playback lifecycle into AgentSignal so plays and
    // deliberate skips reach the learning loop without a client POSTing agent
    // signals. Agent-originated playback is excluded — the agent runtime
    // records its own signals, and mirroring here would double-count.
    // Consent (`shouldTrainAgentPlayback`) is enforced inside recordSignal.
    if (!input.agentOriginated && input.action === "played_through") {
      await this.recordPlayedThroughOutcome(input);
    }
    if (!input.agentOriginated) {
      const mirrorAction =
        input.action === "started"
          ? ("accept" as const)
          : input.action === "skipped"
            ? ("skip" as const)
            : null;
      if (mirrorAction) {
        await this.recordAgentOutcome({
          userId: input.actorUserId,
          sessionId: input.sessionId,
          trackId: input.trackId,
          action: mirrorAction,
          metadata: buildAgentSignalMetadata({
            source: input.source ?? "web_player",
            initiator: input.initiator ?? "listener",
            agentOriginated: false,
            agentSessionId: input.agentSessionId,
            playbackCommandId: input.playbackCommandId,
            playbackInstanceId: input.playbackInstanceId,
            playlistId: input.playlistId,
            localHourBucket: input.localHourBucket,
            weekdayKind: input.weekdayKind,
            repeatMode: input.repeatMode,
            outcome: {
              type: `playback_${input.action}`,
              positionMs: input.positionMs,
              durationMs: input.durationMs,
            },
          }),
          telemetry: {
            playbackSessionId: input.sessionId,
            ...(input.playbackInstanceId
              ? { dedupKey: signalDedupKey("playback", input.trackId, input.action, input.playbackInstanceId) }
              : {}),
          },
        });
      }
    }
    return result;
  }

  async recordProductEvent(rawInput: ProductAnalyticsInput) {
    const input = withoutLocalFileTrack(rawInput);
    // A client must not be able to record a play through the generic product route either.
    if (input.eventName.startsWith("playback.")) {
      const notCounted = await this.playbackNotCounted({
        actorUserId: input.actorUserId,
        source: payloadString(input.payload, "source") ?? input.source,
      });
      if (notCounted) return notCounted;
    }
    // A retry has a new server timestamp, but remains the same client action.
    // Scope the key to the authenticated actor so callers cannot suppress each other's events.
    const playerAction = input.eventName === "player.action_impression" || input.eventName === "player.action_selected";
    const clientEventId = input.sourceRefs?.clientEventId;
    const eventId = playerAction && input.actorId && clientEventId
      ? `evt_${createHash("sha256").update(JSON.stringify([
        "player-action:v1", input.eventName, input.producer ?? "web-app", input.actorId,
        input.sessionId, input.subjectType, input.subjectId, clientEventId,
      ])).digest("hex").slice(0, 32)}`
      : undefined;
    const artist = await this.resolveProductArtist(input);
    const result = await this.emit({
      ...(eventId ? { eventId } : {}),
      eventName: input.eventName,
      producer: input.producer ?? "web-app",
      privacyTier: "pseudonymous",
      ...(input.consentBasis ? { consentBasis: input.consentBasis } : {}),
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      actorId: input.actorId,
      sessionId: input.sessionId,
      traceId: input.traceId,
      geo: input.geo,
      payload: {
        ...(input.payload ?? {}),
        source: input.source ?? "web_app",
        // Server-resolved attribution wins over anything the client sent; when
        // nothing resolves the payload keeps whatever it already carried.
        ...(artist.artistId ? { artistId: artist.artistId } : {}),
        ...(artist.creditedArtistId && !payloadString(input.payload, "creditedArtistId")
          ? { creditedArtistId: artist.creditedArtistId }
          : {}),
        ...(artist.creditedArtistName && !payloadString(input.payload, "creditedArtistName")
          ? { creditedArtistName: artist.creditedArtistName }
          : {}),
      },
      sourceRefs: {
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.subjectId ? { subjectId: input.subjectId } : {}),
        ...(input.sourceRefs ?? {}),
      },
    });
    await this.recordProductAgentOutcome(input);
    return result;
  }

  /**
   * #1743: client-emitted product events must not assert who gets credited, so
   * the artist is resolved here from identifiers the payload already carries
   * (`trackId`, `dropId`). The resolved value flows into the stored envelope and
   * the published message, and from there into `analytics_facts.artistId`.
   */
  private async resolveProductArtist(input: ProductAnalyticsInput): Promise<ResolvedProductArtist> {
    // `recommendation.served` stays unattributed on purpose: it is a rail-level
    // impression carrying up to seven trackIds, so a single artistId would be
    // wrong, and one fact per track would multiply impression volume for no
    // dashboard gain. `recommendation.clicked` carries a single trackId and is
    // attributed by the normal path below.
    if (input.eventName === "recommendation.served") {
      return {};
    }

    const trackId = productTrackId(input);
    // Some player events legitimately send an artistId today. Leave it alone
    // when there is no track to verify it against, rather than regressing it.
    if (!trackId && payloadString(input.payload, "artistId")) {
      return {};
    }

    const dropId = payloadString(input.payload, "dropId");
    if (!trackId && !dropId) {
      return {};
    }

    const cacheKey = trackId ? `track:${trackId}` : `drop:${dropId}`;
    const cached = this.readProductArtistCache(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      // #2836: the cache is shared by every viewer, so attribution never
      // depends on what the current caller may see.
      const resolved = await runUnscoped(() =>
        trackId ? this.lookupTrackArtist(trackId) : this.lookupDropArtist(dropId as string),
      );
      // Misses are cached too: an unknown identifier stays unknown, and
      // re-querying it on every impression is the cost we are avoiding.
      this.writeProductArtistCache(cacheKey, resolved);
      return resolved;
    } catch (error) {
      // Analytics must never fail or slow the caller's request. Failures stay
      // uncached so a transient database blip does not pin "unknown" for the TTL.
      console.warn(
        `[Analytics] artist attribution skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {};
    }
  }

  private async lookupTrackArtist(trackId: string): Promise<ResolvedProductArtist> {
    const metadata = await this.catalogMetadataService?.findTracks([trackId]);
    const track = metadata?.get(trackId);
    if (!track) {
      return {};
    }
    return {
      artistId: track.artistId?.trim() || undefined,
      creditedArtistId: track.creditedArtistId?.trim() || undefined,
      creditedArtistName: track.creditedArtistName?.trim() || undefined,
    };
  }

  private async lookupDropArtist(dropId: string): Promise<ResolvedProductArtist> {
    const artists = await this.catalogMetadataService?.findPunchlineDropArtists([dropId]);
    const artistId = artists?.get(dropId)?.trim();
    return artistId ? { artistId } : {};
  }

  private readProductArtistCache(key: string) {
    const entry = this.productArtistCache.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= Date.now()) {
      this.productArtistCache.delete(key);
      return undefined;
    }
    return entry.value;
  }

  private writeProductArtistCache(key: string, value: ResolvedProductArtist) {
    if (this.productArtistCache.size >= PRODUCT_ARTIST_CACHE_MAX_ENTRIES) {
      const oldest = this.productArtistCache.keys().next();
      if (!oldest.done) {
        this.productArtistCache.delete(oldest.value);
      }
    }
    this.productArtistCache.set(key, { value, expiresAt: Date.now() + PRODUCT_ARTIST_CACHE_TTL_MS });
  }

  private async recordProductAgentOutcome(input: ProductAnalyticsInput) {
    const payload = input.payload ?? {};
    const trackId = productTrackId(input);
    if (!trackId) {
      return;
    }

    const actionByEvent: Partial<Record<string, AgentSignalAction>> = {
      "library.saved": "save",
      "library.removed": "unsave",
      "playlist.track_added": "add_to_playlist",
    };
    const action = actionByEvent[input.eventName];
    const loopIntent = LOOP_INTENT_EVENTS.has(input.eventName);
    if (!action && !loopIntent) {
      // `playlist.played` stays an analytics event only. The playback.started
      // lifecycle mirror already records the playlist start once.
      return;
    }
    // Loop intent is meaningful only within a browser playback session and is
    // capped once per track/session even if both loop controls fire.
    if (loopIntent && !input.sessionId) {
      return;
    }

    const playbackInstanceId = payloadString(payload, "playbackInstanceId");
    const playlistId = payloadString(payload, "playlistId");
    const clientEventId = input.sourceRefs?.clientEventId;
    const dedupKey = loopIntent
      ? signalDedupKey("loop", trackId, input.sessionId as string)
      : (action === "save" || action === "unsave") && clientEventId
        ? signalDedupKey("product", input.eventName, trackId, clientEventId)
        : undefined;

    await this.recordAgentOutcome({
      userId: input.actorUserId,
      sessionId: input.sessionId,
      trackId,
      action: loopIntent ? "loop" : action as AgentSignalAction,
      metadata: buildAgentSignalMetadata({
        source: input.source ?? payload.source ?? "web_app",
        localHourBucket: payload.localHourBucket,
        weekdayKind: payload.weekdayKind,
        playbackInstanceId,
        playlistId,
        repeatMode: payload.repeatMode,
        outcome: {
          type: input.eventName,
          source: input.source ?? payload.source,
        },
      }),
      telemetry: {
        playbackSessionId: input.sessionId,
        ...(dedupKey ? { dedupKey } : {}),
      },
    });
  }

  /**
   * #2097: upgrade the 30 s counted play's AgentSignal to the real completion
   * ratio. Best effort, like recordAgentOutcome; `playback.completed` itself
   * keeps its 30 s meaning.
   */
  private async recordPlayedThroughOutcome(input: PlaybackLifecycleAnalyticsInput) {
    const { positionMs, durationMs } = input;
    if (
      !this.agentLearningService ||
      !input.actorUserId ||
      !input.playbackInstanceId ||
      positionMs === undefined ||
      durationMs === undefined ||
      !Number.isFinite(positionMs) ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return;
    }
    const completionRatio = Math.min(1, Math.max(0, positionMs / durationMs));
    if (completionRatio < PLAYED_THROUGH_MIN_RATIO) {
      return;
    }
    try {
      await this.agentLearningService.recordPlayedThrough({
        userId: input.actorUserId,
        trackId: input.trackId,
        playbackInstanceId: input.playbackInstanceId,
        completionRatio,
        durationMs,
        playbackSessionId: input.sessionId,
        metadata: buildAgentSignalMetadata({
          source: input.source ?? "web_player",
          initiator: input.initiator ?? "listener",
          agentOriginated: false,
          agentSessionId: input.agentSessionId,
          playbackCommandId: input.playbackCommandId,
          playbackInstanceId: input.playbackInstanceId,
          playlistId: input.playlistId,
          localHourBucket: input.localHourBucket,
          weekdayKind: input.weekdayKind,
          repeatMode: input.repeatMode,
          outcome: {
            type: "playback_completed",
            completionRatio,
            durationMs,
            playedThrough: true,
            agentOriginated: false,
          },
        }),
      });
    } catch (error) {
      console.warn(
        `[Analytics] AgentSignal played-through upgrade skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async recordAgentOutcome(input: {
    userId?: string;
    sessionId?: string;
    trackId: string;
    action: AgentSignalAction;
    metadata: ReturnType<typeof buildAgentSignalMetadata>;
    telemetry: AgentSignalTelemetryDescriptor;
  }) {
    if (!this.agentLearningService || !input.userId) {
      return;
    }
    try {
      await this.agentLearningService.recordSignal({
        userId: input.userId,
        sessionId: undefined,
        trackId: input.trackId,
        action: input.action,
        metadata: input.metadata,
        telemetry: input.telemetry,
      });
    } catch (error) {
      console.warn(
        `[Analytics] AgentSignal outcome mirror skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async resolvePlaybackCatalog(input: PlaybackCatalogAnalyticsInput) {
    const inputArtistId = input.artistId?.trim();
    const inputReleaseId = input.releaseId?.trim();
    const shouldResolveCatalog = !inputArtistId || !inputReleaseId;
    const metadata = shouldResolveCatalog
      ? await this.catalogMetadataService?.findTracks([input.trackId])
      : undefined;
    const catalogTrack = metadata?.get(input.trackId);
    const artistId = inputArtistId || catalogTrack?.artistId?.trim();
    if (!artistId) {
      throw new BadRequestException("artistId is required or trackId must reference a catalog track");
    }

    return {
      artistId,
      releaseId: catalogTrack?.releaseId?.trim() || inputReleaseId || undefined,
      managerArtistId: catalogTrack?.managerArtistId?.trim() || artistId,
      managerArtistName: catalogTrack?.managerArtistName ?? undefined,
      creditedArtistId: catalogTrack?.creditedArtistId?.trim() || undefined,
      creditedArtistName: catalogTrack?.creditedArtistName ?? undefined,
      creditedArtistIds: catalogTrack?.creditedArtistIds ?? [],
      creditedArtistNames: catalogTrack?.creditedArtistNames ?? [],
    };
  }

  async recordLibrarySaved(input: LibrarySavedAnalyticsInput) {
    return this.emit({
      eventName: "library.saved",
      producer: "library-service",
      privacyTier: "pseudonymous",
      subjectType: "track",
      subjectId: input.trackId,
      actorId: input.userCohortId,
      payload: {
        userCohortId: input.userCohortId,
        trackId: input.trackId,
        releaseId: input.releaseId,
        source: input.source,
      },
      sourceRefs: { userCohortId: input.userCohortId, trackId: input.trackId },
    });
  }

  async recordRightsRouteDecided(input: RightsRouteDecidedAnalyticsInput) {
    return this.emit({
      eventName: "rights.route_decided",
      producer: "rights-service",
      privacyTier: "pseudonymous",
      subjectType: "release",
      subjectId: input.releaseId,
      payload: {
        releaseId: input.releaseId,
        artistId: input.artistId,
        route: input.route,
        evidenceTypes: input.evidenceTypes ?? [],
        decisionReason: input.decisionReason,
      },
      sourceRefs: { releaseId: input.releaseId },
    });
  }

  async recordAgentRecommendationSelected(input: AgentRecommendationSelectedAnalyticsInput) {
    return this.emit({
      eventName: "agent.recommendation_selected",
      producer: "agent-runtime",
      privacyTier: "pseudonymous",
      subjectType: "track",
      subjectId: input.trackId,
      actorId: input.agentId,
      sessionId: input.sessionId,
      payload: {
        agentId: input.agentId,
        sessionId: input.sessionId,
        trackId: input.trackId,
        strategy: input.strategy,
        candidateCount: input.candidateCount,
      },
      sourceRefs: input.sessionId
        ? { agentId: input.agentId, sessionId: input.sessionId, trackId: input.trackId }
        : undefined,
    });
  }

  async recordGenerationCreated(input: GenerationCreatedAnalyticsInput) {
    return this.emit({
      eventName: "generation.created",
      producer: "generation-service",
      privacyTier: "personal",
      consentBasis: input.consentBasis ?? "platform_analytics:v1",
      subjectType: "generation",
      subjectId: input.generationId,
      actorId: input.userId,
      payload: {
        generationId: input.generationId,
        userId: input.userId,
        trackId: input.trackId,
        artistId: input.artistId,
        model: input.model,
        promptPolicy: input.promptPolicy,
      },
      sourceRefs: { generationId: input.generationId },
    });
  }

  private emit(input: AnalyticsEventInput) {
    return this.ingestService.ingest({
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      environment: resolveAnalyticsEnvironment(),
      ...input,
    });
  }
}

function payloadString(payload: Record<string, unknown> | undefined, key: string) {
  const value = payload?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * #2507: a listener's own device file never becomes a track in analytics. A
 * product event that names one (a loop or repeat on a local file, a file added
 * to a playlist) is still recorded, but without the track, so it cannot reach
 * artist attribution or an agent/taste signal whatever the client sent.
 */
export function withoutLocalFileTrack(input: ProductAnalyticsInput): ProductAnalyticsInput {
  const localSubject = input.subjectType === "track" && isLocalFileClientId(input.subjectId);
  const localPayloadTrack = isLocalFileClientId(input.payload?.trackId);
  if (!localSubject && !localPayloadTrack) return input;
  const { trackId: _localTrackId, ...payload } = input.payload ?? {};
  return {
    ...input,
    ...(localSubject ? { subjectType: undefined, subjectId: undefined } : {}),
    payload: localPayloadTrack ? payload : input.payload,
  };
}

function productTrackId(input: ProductAnalyticsInput) {
  if (input.subjectType === "track" && input.subjectId) {
    return input.subjectId;
  }
  const payloadTrackId = input.payload?.trackId;
  return typeof payloadTrackId === "string" && payloadTrackId.trim()
    ? payloadTrackId.trim()
    : undefined;
}
