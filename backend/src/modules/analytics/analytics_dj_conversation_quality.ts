import { ASK_DJ_INTENTS, ASK_DJ_ROUTE_OUTCOMES, type AskDjIntent, type AskDjRouteOutcome } from "../agents/ask_dj";
import type { AnalyticsFactRow } from "./analytics_warehouse";

/**
 * Talking to the AI DJ (#2776): does steering help, and how is "Ask the DJ" used?
 *
 * - Steer success: a steer that changed Up next (`agent.up_next_action`, `action: "steer"`,
 *   `steerStatus: "ok"`, the session in `subjectId`) succeeds when one of the next three DJ
 *   tracks started in that session, before a later steer, an Undo or a "More like this"
 *   replaces the picks, is played in full
 *   (`playback.played_through`, the #2097 milestone) or saved (`library.saved`) during that
 *   play, that is before the session's next start. The rate counts only steers followed by
 *   at least one DJ track, so a steer at the end of a session does not count as a miss.
 * - Ask the DJ (`agent.ask_dj`): sentences by routed intent and by route outcome, the share of
 *   model attempts that fell back to the rules, and how often a budget was spent.
 * - Grounding: the share of answers whose every line cites a source or states no fact
 *   (`grounded`); it should be 100%.
 *
 * Counts only: no listener text, track or actor appears in the result.
 */
export const STEER_LOOKAHEAD_PICKS = 3;

const UP_NEXT_ACTION = "agent.up_next_action";
const ASK_DJ = "agent.ask_dj";
const PLAYBACK_START = "playback.started";
const PLAYBACK_PLAYED_THROUGH = "playback.played_through";
const LIBRARY_SAVED = "library.saved";

type Intent = AskDjIntent;
type RouteOutcome = AskDjRouteOutcome;

export type DjConversationQualityReport = {
  steer: {
    /** Steers that changed Up next. */
    applied: number;
    /** Steers the DJ could not read, or for which nothing in the catalog fitted. */
    notUnderstood: number;
    nothingFits: number;
    undone: number;
    /** Applied steers followed by at least one DJ track in that session. */
    withPlays: number;
    /** Of those, steers followed by a full play or a save within the next three picks. */
    succeeded: number;
    successRate: number | null;
  };
  askDj: {
    sentences: number;
    byIntent: Record<Intent, number>;
    byRouteOutcome: Record<RouteOutcome, number>;
    /** Model calls: routed by the model, or fell back to the rules (cached routes and spent budgets excluded). */
    modelAttempts: number;
    fallbackShare: number | null;
    limitHits: number;
    answers: number;
    groundedAnswers: number;
    groundedRate: number | null;
  };
};

function text(fact: AnalyticsFactRow, key: string): string | undefined {
  const value = fact.dimensions[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function trackOf(fact: AnalyticsFactRow): string | undefined {
  return fact.trackId || text(fact, "trackId");
}

function timeOf(fact: AnalyticsFactRow): number {
  const at = Date.parse(fact.occurredAt);
  return Number.isNaN(at) ? 0 : at;
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

function zeros<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

type SessionTimeline = {
  steers: { at: number; count: number }[];
  /** Undo and "More like this": they swap the upcoming picks, closing a steer's window. */
  swaps: number[];
  starts: { at: number; trackId: string }[];
  /** Full plays and saves: when, and which track. */
  outcomes: { at: number; trackId: string }[];
};

export function buildDjConversationQualityReport(facts: readonly AnalyticsFactRow[]): DjConversationQualityReport {
  const steer = { applied: 0, notUnderstood: 0, nothingFits: 0, undone: 0, withPlays: 0, succeeded: 0 };
  const ask = {
    sentences: 0,
    byIntent: zeros(ASK_DJ_INTENTS),
    byRouteOutcome: zeros(ASK_DJ_ROUTE_OUTCOMES),
    answers: 0,
    groundedAnswers: 0,
  };
  const sessions = new Map<string, SessionTimeline>();
  const timeline = (sessionId: string) => {
    const existing = sessions.get(sessionId);
    if (existing) return existing;
    const created: SessionTimeline = { steers: [], swaps: [], starts: [], outcomes: [] };
    sessions.set(sessionId, created);
    return created;
  };
  const seen = new Set<string>();

  for (const fact of facts) {
    // Streaming duplicates share an event id; count each event once.
    if (fact.eventId) {
      if (seen.has(fact.eventId)) continue;
      seen.add(fact.eventId);
    }
    const eventName = text(fact, "eventName");
    if (!eventName) continue;
    const count = fact.count || 1;

    if (eventName === UP_NEXT_ACTION) {
      const action = text(fact, "action");
      if (action === "steer_undo") steer.undone += count;
      if ((action === "steer_undo" || action === "more_like_this") && fact.subjectId) {
        timeline(fact.subjectId).swaps.push(timeOf(fact));
      }
      if (action !== "steer") continue;
      const status = text(fact, "steerStatus");
      if (status === "ok") {
        steer.applied += count;
        const sessionId = fact.subjectId;
        if (sessionId) timeline(sessionId).steers.push({ at: timeOf(fact), count });
      } else if (status === "nothing_fits") {
        steer.nothingFits += count;
      } else if (status) {
        steer.notUnderstood += count;
      }
    } else if (eventName === ASK_DJ) {
      ask.sentences += count;
      const intent = text(fact, "intent");
      if (intent && (ASK_DJ_INTENTS as readonly string[]).includes(intent)) ask.byIntent[intent as Intent] += count;
      const outcome = text(fact, "routeOutcome");
      if (outcome && (ASK_DJ_ROUTE_OUTCOMES as readonly string[]).includes(outcome)) {
        ask.byRouteOutcome[outcome as RouteOutcome] += count;
      }
      if (intent === "ask" && typeof fact.dimensions.grounded === "boolean") {
        ask.answers += count;
        if (fact.dimensions.grounded) ask.groundedAnswers += count;
      }
    } else {
      const sessionId = text(fact, "agentSessionId");
      const trackId = trackOf(fact);
      if (!sessionId || !trackId) continue;
      if (eventName === PLAYBACK_START) {
        timeline(sessionId).starts.push({ at: timeOf(fact), trackId });
      } else if (eventName === PLAYBACK_PLAYED_THROUGH) {
        timeline(sessionId).outcomes.push({ at: timeOf(fact), trackId });
      } else if (eventName === LIBRARY_SAVED) {
        timeline(sessionId).outcomes.push({ at: timeOf(fact), trackId });
      }
    }
  }

  for (const session of sessions.values()) {
    if (session.steers.length === 0) continue;
    const starts = [...session.starts].sort((left, right) => left.at - right.at);
    const steers = [...session.steers].sort((left, right) => left.at - right.at);
    steers.forEach((current, index) => {
      // A later steer, an Undo or a "More like this" replaces the picks, closing this window.
      const until = Math.min(
        steers[index + 1]?.at ?? Number.POSITIVE_INFINITY,
        ...session.swaps.filter((at) => at > current.at),
      );
      const firstNext = starts.findIndex((start) => start.at > current.at);
      if (firstNext < 0) return;
      const next = starts.slice(firstNext, firstNext + STEER_LOOKAHEAD_PICKS).filter((start) => start.at < until);
      if (next.length === 0) return;
      steer.withPlays += current.count;
      const succeeded = next.some((start) => {
        // The outcome belongs to this play: after it started, before the session's next start.
        const position = starts.indexOf(start);
        const playEnds = starts[position + 1]?.at ?? Number.POSITIVE_INFINITY;
        return session.outcomes.some(
          (outcome) => outcome.trackId === start.trackId && outcome.at >= start.at && outcome.at < playEnds,
        );
      });
      if (succeeded) steer.succeeded += current.count;
    });
  }

  const modelAttempts = ask.byRouteOutcome.model + ask.byRouteOutcome.fallback;
  return {
    steer: { ...steer, successRate: ratio(steer.succeeded, steer.withPlays) },
    askDj: {
      ...ask,
      modelAttempts,
      fallbackShare: ratio(ask.byRouteOutcome.fallback, modelAttempts),
      limitHits: ask.byRouteOutcome.limit,
      groundedRate: ratio(ask.groundedAnswers, ask.answers),
    },
  };
}
