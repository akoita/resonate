import { hasFilters } from "./agentSessionRequest";
import { getMyMixLocalContext } from "./agentMyMix";
import { displayGenre } from "./catalogDisplay";
import type { AgentNextPreferences, AgentRightNow, ListeningLaneContextKey } from "./api";
import type { MessageKey, Translator } from "../i18n/translator";

/**
 * "Right now" (#2245): a session with no filters follows the listener's habits
 * for this coarse time of day, and the starter says why in plain words.
 *
 * The context is computed here from the device's local clock and sent as one of
 * eight buckets only, the same buckets My Mix uses: never a timezone, a
 * timestamp or a place.
 */

const PHRASE_KEYS: Record<ListeningLaneContextKey, MessageKey<"Dj">> = {
  "night:weekday": "when.nightWeekday",
  "night:weekend": "when.nightWeekend",
  "morning:weekday": "when.morningWeekday",
  "morning:weekend": "when.morningWeekend",
  "afternoon:weekday": "when.afternoonWeekday",
  "afternoon:weekend": "when.afternoonWeekend",
  "evening:weekday": "when.eveningWeekday",
  "evening:weekend": "when.eveningWeekend",
};

/** "weekday-evening": how the bucket reads in a sentence. */
export function rightNowPhrase(context: ListeningLaneContextKey, t: Translator<"Dj">): string {
  return t(PHRASE_KEYS[context]);
}

/** The starter's visible reason. A cold start says so and names the fallback: the saved vibes, if there are any. */
export function rightNowReason(rightNow: AgentRightNow, hasSavedVibes: boolean, t: Translator<"Dj">): string {
  const when = rightNowPhrase(rightNow.context, t);
  if (rightNow.status === "ready") {
    // One name per genre, as everywhere else ("Musiques du monde" reads "World").
    const highlights = [...new Set(rightNow.highlights.map((label) => displayGenre(label) ?? label))];
    return t("rightNow.ready", { when, highlights: highlights.join(", ") });
  }
  const why = rightNow.reason === "no_context_history" ? t("rightNow.noContext", { when }) : t("rightNow.noHistory");
  return `${why} ${t(hasSavedVibes ? "rightNow.fromVibes" : "rightNow.fromCatalog")}`;
}

/**
 * Adds the "Right now" bucket to the preferences of a session that has no
 * filters of its own, so the server can weight the listener's habits by the
 * time of day. A session with a starter, a sentence, any filter, an artist, a
 * seed or My Mix is returned untouched: its request decides, not the clock.
 *
 * Saved vibes in `genres` are not filters: a plain pick carries them as the
 * cold-start fallback.
 */
export function withRightNowContext(
  preferences: AgentNextPreferences | undefined,
  now = new Date(),
): AgentNextPreferences | undefined {
  const bare = preferences ?? {};
  const hasOwnFilters =
    Boolean(bare.myMix) ||
    Boolean(bare.sessionIntent) ||
    Boolean(bare.sessionIntentName) ||
    hasFilters(bare.request) ||
    Boolean(bare.mood) ||
    Boolean(bare.energy) ||
    Boolean(bare.requestText?.trim()) ||
    (bare.artists?.length ?? 0) > 0 ||
    Boolean(bare.seed) ||
    Boolean(bare.seedTrackId) ||
    bare.newArtists === true;
  if (hasOwnFilters) return preferences;
  return { ...bare, listeningContext: getMyMixLocalContext(now) };
}
