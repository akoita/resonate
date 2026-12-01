/**
 * What listeners asked the DJ for (#2797): the request combinations behind a
 * live-session steer or an Ask the DJ request, reduced to fixed vocabularies
 * (genre family, mood, energy, tempo band, vocals), and whether the catalog
 * had nothing that fit. Artists see only counts of combinations that at least
 * k distinct listeners asked for; listener text is never stored or shown
 * (ADR-TE-8).
 *
 * Pure: no database, no network, no clock.
 */
import type { AgentSessionEnergy, AgentSessionRequest, AgentSessionTempoRange } from "../agents/agent_session_request";
import { primaryGenreFamily, genreFamilyById, genreFamilyNamed } from "../recommendations/genre_families";
import { TASTE_EDIT_MOODS } from "../recommendations/taste_edit_vocabulary";

export const DJ_REQUEST_WINDOW_DAYS = 28;
/** Most combinations shown; the rest are the long tail and add nothing an artist can act on. */
export const DJ_REQUEST_MAX_ROWS = 12;

export const DJ_REQUEST_ENERGIES = ["low", "medium", "high"] as const satisfies readonly AgentSessionEnergy[];
export const DJ_REQUEST_TEMPO_BANDS = ["slow", "mid", "fast"] as const;
export type DjRequestTempoBand = (typeof DJ_REQUEST_TEMPO_BANDS)[number];

/** Below this BPM a request is slow, above the second it is fast. */
const SLOW_BELOW_BPM = 95;
const FAST_ABOVE_BPM = 125;

/** One request, as values from fixed vocabularies only. */
export type DjRequestCombination = {
  genreFamily: string | null;
  mood: string | null;
  energy: AgentSessionEnergy | null;
  tempoBand: DjRequestTempoBand | null;
  vocals: boolean;
};

/** What the artists' analytics show for one combination. Nothing identifies a listener or a session. */
export type DjRequestDemandRow = DjRequestCombination & {
  /** The family's display name, for the artist's analytics. */
  genreFamilyLabel: string | null;
  listeners: number;
  requests: number;
  nothingFits: number;
};

export type DjRequestDemandResult = {
  status: "ready" | "thin_data" | "unavailable";
  minimumListeners: number;
  windowDays: number;
  rows: DjRequestDemandRow[];
};

/** A family id the platform defines, whatever spelling the request used; null otherwise. */
export function djRequestGenreFamily(genres: readonly string[] | undefined): string | null {
  const ids = new Set<string>();
  for (const genre of genres ?? []) {
    if (typeof genre !== "string") continue;
    const family = genreFamilyById(genre) ?? genreFamilyNamed(genre) ?? primaryGenreFamily(genre);
    if (family) ids.add(family.id);
  }
  return [...ids].sort()[0] ?? null;
}

export function djRequestMood(moods: readonly string[] | undefined): string | null {
  const known = (moods ?? []).filter((mood) => typeof mood === "string" && TASTE_EDIT_MOODS.includes(mood));
  return [...new Set(known)].sort()[0] ?? null;
}

export function djRequestTempoBand(range: AgentSessionTempoRange | null | undefined): DjRequestTempoBand | null {
  if (!range) return null;
  const { min, max } = range;
  const valid = (value: number | null) => typeof value === "number" && Number.isFinite(value) && value > 0;
  if (!valid(min) && !valid(max)) return null;
  const center = valid(min) && valid(max) ? (min! + max!) / 2 : (valid(min) ? min! + 10 : max! - 10);
  if (center < SLOW_BELOW_BPM) return "slow";
  if (center > FAST_ABOVE_BPM) return "fast";
  return "mid";
}

/**
 * The combination a steered pick request asked for, or null when it names
 * nothing from the vocabularies. Every field is checked against its fixed
 * list, so nothing else (an artist name, a typed word) can reach storage.
 */
export function djRequestCombination(input: {
  request?: Partial<AgentSessionRequest> | null;
  energy?: AgentSessionEnergy | null;
  tempoBpm?: AgentSessionTempoRange | null;
  vocals?: boolean;
}): DjRequestCombination | null {
  const energy = DJ_REQUEST_ENERGIES.find((value) => value === (input.energy ?? input.request?.energy)) ?? null;
  const combination: DjRequestCombination = {
    genreFamily: djRequestGenreFamily(input.request?.genres),
    mood: djRequestMood(input.request?.moods),
    energy,
    tempoBand: djRequestTempoBand(input.tempoBpm ?? input.request?.bpm),
    vocals: input.vocals === true,
  };
  const empty = !combination.genreFamily && !combination.mood && !combination.energy && !combination.tempoBand && !combination.vocals;
  return empty ? null : combination;
}

/** A stable key for one combination: same values, same key. */
export function djRequestCombinationKey(combination: DjRequestCombination): string {
  return [
    `genre=${combination.genreFamily ?? "-"}`,
    `mood=${combination.mood ?? "-"}`,
    `energy=${combination.energy ?? "-"}`,
    `tempo=${combination.tempoBand ?? "-"}`,
    `vocals=${combination.vocals ? "yes" : "-"}`,
  ].join("|");
}

type Observation = DjRequestCombination & { userId: string; nothingFits: boolean };

/**
 * Group observations by combination and keep only those at least
 * `minimumListeners` distinct listeners asked for. Most "nothing fits" first,
 * then most listeners. No listener id leaves this function.
 */
export function aggregateDjRequestDemand(
  observations: readonly Observation[],
  minimumListeners: number,
): DjRequestDemandRow[] {
  const buckets = new Map<string, { combination: DjRequestCombination; listeners: Set<string>; requests: number; nothingFits: number }>();
  for (const row of observations) {
    const combination: DjRequestCombination = {
      genreFamily: row.genreFamily,
      mood: row.mood,
      energy: row.energy,
      tempoBand: row.tempoBand,
      vocals: row.vocals,
    };
    const key = djRequestCombinationKey(combination);
    const bucket = buckets.get(key) ?? { combination, listeners: new Set<string>(), requests: 0, nothingFits: 0 };
    bucket.listeners.add(row.userId);
    bucket.requests += 1;
    if (row.nothingFits) bucket.nothingFits += 1;
    buckets.set(key, bucket);
  }
  const floor = Math.max(1, Math.floor(minimumListeners));
  return [...buckets.values()]
    .filter((bucket) => bucket.listeners.size >= floor)
    .map((bucket) => ({
      ...bucket.combination,
      genreFamilyLabel: bucket.combination.genreFamily ? genreFamilyById(bucket.combination.genreFamily)?.label ?? null : null,
      listeners: bucket.listeners.size,
      requests: bucket.requests,
      nothingFits: bucket.nothingFits,
    }))
    .sort((a, b) => b.nothingFits - a.nothingFits || b.listeners - a.listeners || b.requests - a.requests ||
      djRequestCombinationKey(a).localeCompare(djRequestCombinationKey(b)))
    .slice(0, DJ_REQUEST_MAX_ROWS);
}
