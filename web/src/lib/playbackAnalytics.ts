import { getAssistantPlayAttribution } from "./assistantPlayAttribution";
import type { LocalTrack } from "./localLibrary";
import { catalogTrackIdOf } from "./trackIdentity";
import { getDiscoveryAttribution } from "./discoveryAttribution";
import type { QueueSource } from "./listeningSession";
import type { PlaybackLocalHourBucket, PlaybackWeekdayKind } from "./api";

export const PLAYBACK_COMPLETED_SECONDS = 30;
export const PLAYBACK_HEARTBEAT_SECONDS = 30;
export const SHORT_TRACK_COMPLETION_RATIO = 0.8;
/** Share of the track that counts as "played through" (#2097); the 30 s play above stays a separate milestone. */
export const PLAYED_THROUGH_RATIO = 0.9;
const SESSION_STORAGE_KEY = "resonate.playback.sessionId";
export type PlaybackLifecycleAction = "started" | "heartbeat" | "skipped" | "played_through";

export type PlaybackLocalContext = {
  localHourBucket: PlaybackLocalHourBucket;
  weekdayKind: PlaybackWeekdayKind;
};

export type PlaybackCompletedPayload = {
  trackId: string;
  artistId?: string;
  releaseId?: string;
  sessionId: string;
  /** Active DJ session provenance; listener playback stays listener-originated. */
  agentSessionId?: string;
  playbackInstanceId?: string;
  source: string;
  completionRatio: number;
  durationMs?: number;
  playlistId?: string;
  repeatMode?: "none" | "one" | "all";
  localHourBucket: PlaybackLocalHourBucket;
  weekdayKind: PlaybackWeekdayKind;
  /** #1455: Home rail and ranker variant the track was opened from. */
  railId?: string;
  rankerVariant?: string;
  /** #2005: "dj" when the track came from an AI DJ pick. */
  surface?: "dj";
  experimentKey?: string;
  /** #2812: set when an outside assistant started this play. */
  initiator?: "external_agent";
  agentOriginated?: boolean;
  playbackCommandId?: string;
};

export type PlaybackLifecyclePayload = {
  action: PlaybackLifecycleAction;
  trackId: string;
  artistId?: string;
  releaseId?: string;
  sessionId: string;
  /** Active DJ session provenance; listener playback stays listener-originated. */
  agentSessionId?: string;
  playbackInstanceId: string;
  source: string;
  positionMs?: number;
  durationMs?: number;
  heartbeatIntervalMs?: number;
  queueIndex?: number;
  queueLength?: number;
  repeatMode?: "none" | "one" | "all";
  shuffle?: boolean;
  playlistId?: string;
  localHourBucket: PlaybackLocalHourBucket;
  weekdayKind: PlaybackWeekdayKind;
  /** #1449: why the skip happened (e.g. "next_clicked"). */
  reason?: string;
  /** #1455: Home rail and ranker variant the track was opened from. */
  railId?: string;
  rankerVariant?: string;
  /** #2005: "dj" when the track came from an AI DJ pick. */
  surface?: "dj";
  experimentKey?: string;
  /** #2812: set when an outside assistant started this play. */
  initiator?: "external_agent";
  agentOriginated?: boolean;
  playbackCommandId?: string;
};

export function getPlaybackAnalyticsSessionId() {
  if (typeof window === "undefined") {
    return "playback_ssr";
  }

  const generated = createPlaybackAnalyticsId("playback");

  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing) {
      return existing;
    }
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, generated);
  } catch {
    return generated;
  }

  return generated;
}

export function createPlaybackAnalyticsInstanceId() {
  return createPlaybackAnalyticsId("playback_instance");
}

export function getPlaybackLocalContext(now: Date = new Date()): PlaybackLocalContext {
  const hour = now.getHours();
  return {
    localHourBucket:
      hour <= 5 ? "night" : hour <= 11 ? "morning" : hour <= 17 ? "afternoon" : "evening",
    weekdayKind: now.getDay() === 0 || now.getDay() === 6 ? "weekend" : "weekday",
  };
}

export function getPlaybackPlaylistId(track: LocalTrack | null, queueSource: QueueSource) {
  return track && queueSource?.trackIds.includes(track.id) ? queueSource.playlistId : undefined;
}

function createPlaybackAnalyticsId(prefix: string) {
  const crypto = typeof window !== "undefined" ? window.crypto : globalThis.crypto;
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // getRandomValues also works in browser contexts without randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const randomId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${randomId}`;
}

export function shouldReportPlaybackCompleted(input: {
  track: LocalTrack | null;
  currentTimeSeconds: number;
  durationSeconds?: number | null;
  alreadyReported: boolean;
}) {
  if (input.alreadyReported || !input.track) {
    return false;
  }
  if (!getPlaybackAnalyticsTrackId(input.track)) {
    return false;
  }

  const currentTimeSeconds = Math.max(0, input.currentTimeSeconds);
  const durationSeconds =
    typeof input.durationSeconds === "number" && Number.isFinite(input.durationSeconds) && input.durationSeconds > 0
      ? input.durationSeconds
      : undefined;

  if (!durationSeconds) {
    return currentTimeSeconds >= PLAYBACK_COMPLETED_SECONDS;
  }

  const thresholdSeconds =
    durationSeconds < PLAYBACK_COMPLETED_SECONDS
      ? durationSeconds * SHORT_TRACK_COMPLETION_RATIO
      : PLAYBACK_COMPLETED_SECONDS;
  return currentTimeSeconds >= thresholdSeconds;
}

/**
 * #2097: a separate milestone from the 30 s counted play. It fires once per
 * playback instance when the listener reaches PLAYED_THROUGH_RATIO of a track
 * with a known duration, and upgrades the agent signal's completion ratio.
 */
export function shouldReportPlayedThrough(input: {
  track: LocalTrack | null;
  currentTimeSeconds: number;
  durationSeconds?: number | null;
  alreadyReported: boolean;
}) {
  if (input.alreadyReported || !input.track) {
    return false;
  }
  if (!getPlaybackAnalyticsTrackId(input.track)) {
    return false;
  }
  const durationSeconds = input.durationSeconds;
  if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return false;
  }
  if (!Number.isFinite(input.currentTimeSeconds)) {
    return false;
  }
  return Math.max(0, input.currentTimeSeconds) / durationSeconds >= PLAYED_THROUGH_RATIO;
}

export function buildPlaybackCompletedPayload(input: {
  track: LocalTrack;
  currentTimeSeconds: number;
  durationSeconds?: number | null;
  sessionId: string;
  playbackInstanceId?: string;
  repeatMode?: "none" | "one" | "all";
  playlistId?: string;
  agentSessionId?: string;
  now?: Date;
}): PlaybackCompletedPayload | null {
  const trackId = getPlaybackAnalyticsTrackId(input.track);
  const artistId = input.track.artistId?.trim() || undefined;
  const releaseId = input.track.releaseId?.trim() || undefined;
  if (!trackId) {
    return null;
  }

  const durationSeconds =
    typeof input.durationSeconds === "number" && Number.isFinite(input.durationSeconds) && input.durationSeconds > 0
      ? input.durationSeconds
      : input.track.duration ?? undefined;
  const boundedCurrentTime = Math.max(0, input.currentTimeSeconds);
  const completionRatio = durationSeconds
    ? Math.min(1, boundedCurrentTime / durationSeconds)
    : boundedCurrentTime >= PLAYBACK_COMPLETED_SECONDS
      ? 1
      : 0;

  return {
    trackId,
    ...(artistId ? { artistId } : {}),
    ...(releaseId ? { releaseId } : {}),
    sessionId: input.sessionId,
    ...(input.playbackInstanceId ? { playbackInstanceId: input.playbackInstanceId } : {}),
    source: playbackSourceOf(input.track),
    completionRatio,
    durationMs: durationSeconds ? Math.round(durationSeconds * 1000) : undefined,
    ...(input.playlistId ? { playlistId: input.playlistId } : {}),
    ...(input.repeatMode ? { repeatMode: input.repeatMode } : {}),
    ...getPlaybackLocalContext(input.now),
    ...getDiscoveryAttribution(trackId),
    ...(input.agentSessionId ? { agentSessionId: input.agentSessionId } : {}),
    // #2812: plays an outside assistant started carry the agent markers.
    ...getAssistantPlayAttribution(trackId),
  };
}

export function buildPlaybackLifecyclePayload(input: {
  action: PlaybackLifecycleAction;
  track: LocalTrack;
  sessionId: string;
  playbackInstanceId: string;
  currentTimeSeconds?: number | null;
  durationSeconds?: number | null;
  heartbeatIntervalSeconds?: number;
  reason?: string;
  queueIndex?: number;
  queueLength?: number;
  repeatMode?: "none" | "one" | "all";
  shuffle?: boolean;
  playlistId?: string;
  agentSessionId?: string;
  now?: Date;
}): PlaybackLifecyclePayload | null {
  const trackId = getPlaybackAnalyticsTrackId(input.track);
  const artistId = input.track.artistId?.trim() || undefined;
  const releaseId = input.track.releaseId?.trim() || undefined;
  if (!trackId) {
    return null;
  }

  const durationSeconds =
    typeof input.durationSeconds === "number" && Number.isFinite(input.durationSeconds) && input.durationSeconds > 0
      ? input.durationSeconds
      : input.track.duration ?? undefined;
  const currentTimeSeconds =
    typeof input.currentTimeSeconds === "number" && Number.isFinite(input.currentTimeSeconds)
      ? Math.max(0, input.currentTimeSeconds)
      : undefined;

  return {
    action: input.action,
    trackId,
    ...(artistId ? { artistId } : {}),
    ...(releaseId ? { releaseId } : {}),
    sessionId: input.sessionId,
    playbackInstanceId: input.playbackInstanceId,
    source: playbackSourceOf(input.track),
    positionMs: currentTimeSeconds !== undefined ? Math.round(currentTimeSeconds * 1000) : undefined,
    durationMs: durationSeconds ? Math.round(durationSeconds * 1000) : undefined,
    ...(input.reason ? { reason: input.reason } : {}),
    heartbeatIntervalMs: input.heartbeatIntervalSeconds
      ? Math.round(input.heartbeatIntervalSeconds * 1000)
      : undefined,
    queueIndex: input.queueIndex,
    queueLength: input.queueLength,
    repeatMode: input.repeatMode,
    shuffle: input.shuffle,
    ...(input.playlistId ? { playlistId: input.playlistId } : {}),
    ...getPlaybackLocalContext(input.now),
    ...getDiscoveryAttribution(trackId),
    ...(input.agentSessionId ? { agentSessionId: input.agentSessionId } : {}),
    // #2812: plays an outside assistant started carry the agent markers.
    ...getAssistantPlayAttribution(trackId),
  };
}

/**
 * The track fields a player control event (loop, repeat count) carries. A
 * device file's id never leaves the device (#2507): the control is still
 * counted, without naming the track, so it cannot become a taste signal.
 */
export function getPlayerControlSubject(track: LocalTrack | null | undefined): {
  subjectType?: "track";
  subjectId?: string;
  payload: { trackId?: string; artistId?: string; releaseId?: string };
} {
  const trackId = track ? getPlaybackAnalyticsTrackId(track) : undefined;
  if (!track || !trackId) return { payload: {} };
  return {
    subjectType: "track",
    subjectId: trackId,
    payload: { trackId, artistId: track.artistId ?? undefined, releaseId: track.releaseId ?? undefined },
  };
}

/**
 * The `source` a playback event carries. The server drops `web_player_local`
 * events, so only a track known to be Resonate's is reported as a catalog
 * play: a listener's own file never is, with or without an online copy.
 */
export function playbackSourceOf(track: Pick<LocalTrack, "source">): "web_player" | "web_player_local" {
  return track.source === "remote" ? "web_player" : "web_player_local";
}

/** A device-local file never becomes a catalog play (#2507). */
function getPlaybackAnalyticsTrackId(track: LocalTrack) {
  return catalogTrackIdOf(track) ?? undefined;
}

/** Select session provenance only when this actual playback belongs to the active set. */
export function getPlaybackDjSessionId(
  trackId: string,
  set: { sessionId: string; trackIds: string[] } | null,
): string | undefined {
  return set?.trackIds.includes(trackId) ? set.sessionId : undefined;
}
