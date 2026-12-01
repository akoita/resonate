import type { AnalyticsFactRow } from "./analytics_warehouse";

/**
 * AI DJ session quality (#2753): three numbers that say whether a change makes sessions better
 * for listeners, with a weekly trend.
 *
 * - Time to first track: `agent.first_track_played` (`msToFirstTrack`, recorded by the panel
 *   from Start to the first DJ track queued); the median is reported, not the mean, so one slow
 *   start does not move it.
 * - Early skips: DJ tracks (`agentSessionId` on the play) skipped in their first 30 seconds,
 *   as a share of DJ tracks started.
 * - "Not this" taps: `agent.up_next_action` with `action: "not_this"`.
 *
 * Counts and durations only: no listener text, track or actor appears in the result.
 */
export const EARLY_SKIP_MS = 30_000;

const FIRST_TRACK = "agent.first_track_played";
const UP_NEXT_ACTION = "agent.up_next_action";
const SESSION_STARTED = "agent.session_started";
const PLAYBACK_START = "playback.started";
const PLAYBACK_SKIP = "playback.skipped";

export type SessionQualityWeek = {
  /** Monday of the ISO week, YYYY-MM-DD (UTC). */
  weekStart: string;
  sessionsStarted: number;
  firstTrackSamples: number;
  medianMsToFirstTrack: number | null;
  djTracksStarted: number;
  earlySkips: number;
  earlySkipRate: number | null;
  notThisTaps: number;
  notThisPerSession: number | null;
};

export type SessionQualityReport = {
  summary: Omit<SessionQualityWeek, "weekStart">;
  weekly: SessionQualityWeek[];
};

type Bucket = {
  sessionsStarted: number;
  firstTrackMs: number[];
  djTracksStarted: number;
  earlySkips: number;
  notThisTaps: number;
};

function text(fact: AnalyticsFactRow, key: string): string | undefined {
  const value = fact.dimensions[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function num(fact: AnalyticsFactRow, key: string): number | undefined {
  const value = fact.dimensions[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** Monday (UTC) of the week holding `date` (YYYY-MM-DD), or null for an unreadable date. */
export function weekStartOf(date: string): string | null {
  const day = new Date(`${date.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime())) return null;
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - sinceMonday);
  return day.toISOString().slice(0, 10);
}

function emptyBucket(): Bucket {
  return { sessionsStarted: 0, firstTrackMs: [], djTracksStarted: 0, earlySkips: 0, notThisTaps: 0 };
}

function finalize(bucket: Bucket): Omit<SessionQualityWeek, "weekStart"> {
  return {
    sessionsStarted: bucket.sessionsStarted,
    firstTrackSamples: bucket.firstTrackMs.length,
    medianMsToFirstTrack: median(bucket.firstTrackMs),
    djTracksStarted: bucket.djTracksStarted,
    earlySkips: bucket.earlySkips,
    earlySkipRate: bucket.djTracksStarted > 0 ? bucket.earlySkips / bucket.djTracksStarted : null,
    notThisTaps: bucket.notThisTaps,
    notThisPerSession: bucket.sessionsStarted > 0 ? bucket.notThisTaps / bucket.sessionsStarted : null,
  };
}

export function buildSessionQualityReport(facts: readonly AnalyticsFactRow[]): SessionQualityReport {
  const total = emptyBucket();
  const weeks = new Map<string, Bucket>();
  const seen = new Set<string>();

  for (const fact of facts) {
    // Streaming duplicates share an event id; count each event once.
    if (fact.eventId) {
      if (seen.has(fact.eventId)) continue;
      seen.add(fact.eventId);
    }
    const eventName = text(fact, "eventName");
    const week = weekStartOf(fact.occurredDate || fact.occurredAt);
    if (!eventName || !week) continue;
    const count = fact.count || 1;
    const apply = (update: (bucket: Bucket) => void) => {
      update(total);
      const bucket = weeks.get(week) ?? emptyBucket();
      update(bucket);
      weeks.set(week, bucket);
    };

    if (eventName === SESSION_STARTED) {
      apply((bucket) => { bucket.sessionsStarted += count; });
    } else if (eventName === FIRST_TRACK) {
      const ms = num(fact, "msToFirstTrack");
      if (ms !== undefined && ms >= 0) apply((bucket) => { bucket.firstTrackMs.push(ms); });
    } else if (eventName === UP_NEXT_ACTION) {
      if (text(fact, "action") === "not_this") apply((bucket) => { bucket.notThisTaps += count; });
    } else if (eventName === PLAYBACK_START && text(fact, "agentSessionId")) {
      apply((bucket) => { bucket.djTracksStarted += count; });
    } else if (eventName === PLAYBACK_SKIP && text(fact, "agentSessionId")) {
      const position = num(fact, "positionMs");
      if (position !== undefined && position >= 0 && position < EARLY_SKIP_MS) {
        apply((bucket) => { bucket.earlySkips += count; });
      }
    }
  }

  return {
    summary: finalize(total),
    weekly: [...weeks.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([weekStart, bucket]) => ({ weekStart, ...finalize(bucket) })),
  };
}
