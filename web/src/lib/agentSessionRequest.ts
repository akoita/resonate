/**
 * AI DJ session request helpers (#2037). Pure: no network, no storage.
 *
 * A listener describes the session in their own words; the server turns that
 * into an `AgentSessionRequest` (the listening filters). These helpers turn a
 * request into editable chips, apply chip edits, derive a request from a
 * preset, and explain how well the DJ's picks matched. The typed sentence is
 * never part of a request; it travels separately, only with a session that was
 * typed, and the server never stores or logs it (#2241).
 */

import type {
  AgentRequestCoverage,
  AgentSessionEnergy,
  AgentSessionRequest,
  AgentSessionRequestIgnoredKey,
} from "./api";
import type { MessageKey, Translator } from "../i18n/translator";

export const SESSION_REQUEST_MAX_TEXT_LENGTH = 500;
export const SESSION_ENERGY_BANDS: readonly AgentSessionEnergy[] = ["low", "medium", "high"];

export type RequestChipKind = "genre" | "mood" | "energy" | "bpm" | "artist" | "seed" | "new-artists";

export type RequestChip = {
  /** Stable key passed to {@link removeChip}. */
  key: string;
  kind: RequestChipKind;
  label: string;
};

/** The slice of a session preset a request is derived from. */
type PresetLike = {
  searchVibes: string[];
  preferences: { mood?: string; energy?: AgentSessionEnergy };
  /** The filters the starter's sentence reads as; wins over the fields above. */
  request?: AgentSessionRequest;
};

function titleCase(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}

function formatBpm(bpm: NonNullable<AgentSessionRequest["bpm"]>, t: Translator<"Dj">): string | null {
  const { min, max } = bpm;
  if (min !== null && max !== null) return t("filter.bpmRange", { min, max });
  if (max !== null) return t("filter.bpmUnder", { max });
  if (min !== null) return t("filter.bpmOver", { min });
  return null;
}

/** The editable chips for a request: genres, moods, energy, then tempo. */
export function chipsFromRequest(
  request: AgentSessionRequest | null | undefined,
  t: Translator<"Dj">,
): RequestChip[] {
  if (!request) return [];
  const chips: RequestChip[] = [];
  for (const genre of request.genres) {
    chips.push({ key: `genre:${genre}`, kind: "genre", label: titleCase(genre) });
  }
  for (const mood of request.moods) {
    chips.push({ key: `mood:${mood}`, kind: "mood", label: t("filter.mood", { mood: titleCase(mood) }) });
  }
  if (request.energy) {
    chips.push({ key: "energy", kind: "energy", label: t("filter.energy", { energy: request.energy }) });
  }
  if (request.bpm) {
    const label = formatBpm(request.bpm, t);
    if (label) chips.push({ key: "bpm", kind: "bpm", label });
  }
  return chips;
}

/** The "Like: <Artist>" chips for the catalog artists the sentence named (#2241). */
export function artistChips(artists: readonly string[] | null | undefined, t: Translator<"Dj">): RequestChip[] {
  return (artists ?? []).map((artist) => ({
    key: `artist:${artist}`,
    kind: "artist",
    label: t("filter.like", { artist }),
  }));
}

/** The key of the seed chip (#2244); removing it drops the seed. */
export const SEED_CHIP_KEY = "seed";

/** The "From: <label>" chip for a session seed (#2244). */
export function seedChips(seed: { label: string } | null | undefined, t: Translator<"Dj">): RequestChip[] {
  return seed ? [{ key: SEED_CHIP_KEY, kind: "seed", label: t("filter.from", { label: seed.label }) }] : [];
}

export const NEW_ARTISTS_CHIP_KEY = "new-artists";

/** The "New artists only" chip (#2249): the session plays artists the listener has never played. */
export function newArtistsChips(on: boolean | null | undefined, t: Translator<"Dj">): RequestChip[] {
  return on ? [{ key: NEW_ARTISTS_CHIP_KEY, kind: "new-artists", label: t("filter.newArtists") }] : [];
}

/** The artists left after removing an artist chip; other keys leave them unchanged. */
export function removeArtistChip(artists: readonly string[], chipKey: string): string[] {
  if (!chipKey.startsWith("artist:")) return [...artists];
  const artist = chipKey.slice("artist:".length);
  return artists.filter((candidate) => candidate !== artist);
}

/** The request with one chip removed. Unknown keys return the request unchanged. */
export function removeChip(request: AgentSessionRequest, chipKey: string): AgentSessionRequest {
  if (chipKey === "energy") return { ...request, energy: null };
  if (chipKey === "bpm") return { ...request, bpm: null };
  if (chipKey.startsWith("genre:")) {
    const genre = chipKey.slice("genre:".length);
    return { ...request, genres: request.genres.filter((candidate) => candidate !== genre) };
  }
  if (chipKey.startsWith("mood:")) {
    const mood = chipKey.slice("mood:".length);
    return { ...request, moods: request.moods.filter((candidate) => candidate !== mood) };
  }
  return request;
}

/** The request with the energy band replaced (or cleared with null). */
export function setEnergy(
  request: AgentSessionRequest,
  band: AgentSessionEnergy | null,
): AgentSessionRequest {
  return { ...request, energy: band };
}

/** The request with the tempo range replaced (or cleared with null). */
export function setBpm(
  request: AgentSessionRequest,
  bpm: NonNullable<AgentSessionRequest["bpm"]> | null,
): AgentSessionRequest {
  return { ...request, bpm };
}

/** The tempo range the server accepts, in BPM (mirrors the backend's request limits). */
export const SESSION_TEMPO_MIN_BPM = 40;
export const SESSION_TEMPO_MAX_BPM = 220;

export type TempoDraft =
  | { kind: "clear" }
  | { kind: "range"; bpm: NonNullable<AgentSessionRequest["bpm"]> }
  | { kind: "invalid"; message: string };

/**
 * Reads the two Tempo inputs. Both empty clears the filter; one bound alone is an open range
 * ("over 120", "under 100"); a typed value outside the supported range, or a minimum above the
 * maximum, is invalid and is not applied, so a half-typed number never changes the session.
 */
export function readTempoDraft(minText: string, maxText: string, t: Translator<"Dj">): TempoDraft {
  const bound = (text: string): number | null | "invalid" => {
    const trimmed = text.trim();
    if (trimmed === "") return null;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return "invalid";
    const value = Number(trimmed);
    return value >= SESSION_TEMPO_MIN_BPM && value <= SESSION_TEMPO_MAX_BPM ? value : "invalid";
  };
  const min = bound(minText);
  const max = bound(maxText);
  if (min === "invalid" || max === "invalid") {
    return { kind: "invalid", message: t("prompt.tempoRange", { min: SESSION_TEMPO_MIN_BPM, max: SESSION_TEMPO_MAX_BPM }) };
  }
  if (min === null && max === null) return { kind: "clear" };
  if (min !== null && max !== null && min > max) {
    return { kind: "invalid", message: t("prompt.tempoOrder") };
  }
  return { kind: "range", bpm: { min, max } };
}

/** An empty request, the starting point for a sentence that yields nothing. */
export function emptyRequest(): AgentSessionRequest {
  return { genres: [], moods: [], energy: null, bpm: null };
}

/** The request a preset stands for, so a preset chip shows (and edits) real filters. */
export function requestFromPreset(preset: PresetLike): AgentSessionRequest {
  if (preset.request) {
    return {
      genres: [...preset.request.genres],
      moods: [...preset.request.moods],
      energy: preset.request.energy,
      bpm: preset.request.bpm ? { ...preset.request.bpm } : null,
    };
  }
  const mood = preset.preferences.mood;
  return {
    genres: [...preset.searchVibes],
    moods: mood ? [mood] : [],
    energy: preset.preferences.energy ?? null,
    bpm: null,
  };
}

/** Whether the request would steer anything. */
export function hasFilters(request: AgentSessionRequest | null | undefined): boolean {
  if (!request) return false;
  if (request.genres.length > 0 || request.moods.length > 0 || request.energy) return true;
  return !!request.bpm && (request.bpm.min !== null || request.bpm.max !== null);
}

/** Which kinds of filter a request uses; safe for analytics (no values, no text). */
export function requestFilterKeys(request: AgentSessionRequest | null | undefined): string[] {
  if (!request) return [];
  const keys: string[] = [];
  if (request.genres.length > 0) keys.push("genres");
  if (request.moods.length > 0) keys.push("moods");
  if (request.energy) keys.push("energy");
  if (request.bpm && (request.bpm.min !== null || request.bpm.max !== null)) keys.push("bpm");
  return keys;
}

const IGNORED_LABEL_KEYS: Record<AgentSessionRequestIgnoredKey, MessageKey<"Dj">> = {
  keys: "ignored.key",
  requiredStems: "ignored.stems",
  licenseType: "ignored.license",
  maxTotalUsd: "ignored.price",
  maxPerItemUsd: "ignored.price",
  verifiedHumanOnly: "ignored.human",
};

/** Plain-language names for the filters a listening session ignores, de-duplicated. */
export function ignoredKeyLabels(keys: readonly AgentSessionRequestIgnoredKey[], t: Translator<"Dj">): string[] {
  const labels: string[] = [];
  for (const key of keys) {
    const labelKey = IGNORED_LABEL_KEYS[key];
    const label = labelKey ? t(labelKey) : null;
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

function coverageSubject(
  filter: AgentRequestCoverage["gaps"][number]["filter"],
  request: AgentSessionRequest | null | undefined,
  t: Translator<"Dj">,
): string | null {
  if (!request) return null;
  switch (filter) {
    case "bpm":
      return request.bpm ? formatBpm(request.bpm, t) : null;
    case "energy":
      return request.energy ? t("filter.energyInline", { energy: request.energy }) : null;
    case "genres":
      return request.genres.length > 0 ? request.genres.join(", ") : null;
    case "moods":
      return request.moods.length > 0 ? request.moods.join(", ") : null;
    default:
      return null;
  }
}

export type CoverageLine = { kind: "full" | "partial" | "none"; text: string };

/**
 * One plain line about how well the latest picks matched the request, or null
 * when there is nothing to say (no coverage, no picks, or no filters left).
 *
 * - full: every pick matched every filter.
 * - partial: some filters were only partly matched, e.g. "Only 1 of 5 picks
 *   matched 120–125 BPM", largest gap first (as sent).
 * - none: no pick matched any filter. The DJ still plays the closest picks and
 *   says so instead of implying a match (ADR-TE-4: never fill with fakes).
 *
 * Gaps for filters the listener has since removed are dropped. When strong
 * matches were left out (per-artist variety cap, explicit preference) the same
 * line ends with "2 more held back: 1 for variety, 1 explicit"; the explicit
 * preference itself is never overridden.
 *
 * Request-first selection (#2316) adds two honest notes to the same line:
 * - a short set: "8 new tracks match your request", when the catalog has no more
 *   matches and "Fill with similar sounds" is off;
 * - a relaxed variety cap: "3 from Fabolous: the catalog has few matches", when
 *   the DJ let one artist repeat because nothing else matched.
 * Both show even for a seeded session whose request has no filter chips.
 */
export function coverageLine(
  coverage: AgentRequestCoverage | null | undefined,
  request: AgentSessionRequest | null | undefined,
  t: Translator<"Dj">,
): CoverageLine | null {
  if (!coverage || coverage.picks <= 0) return null;
  const isShort = coverage.shortfallReason === "catalog_short";
  const shortSet = isShort ? t("coverage.short", { picks: coverage.picks }) : null;
  // After a gap ("None of the 1 picks matched low energy") the note cannot say the track matches.
  const shortFound = isShort ? t("coverage.shortFound", { picks: coverage.picks }) : null;
  const capNote = capRelaxedText(coverage.capRelaxed, t);
  if (!hasFilters(request) && !shortSet && !capNote) return null;
  const heldBack = heldBackText(coverage.heldBack, t);
  const withNotes = (text: string, { leadsWithShortSet = false } = {}) =>
    [leadsWithShortSet && shortSet ? shortSet : text, ...(!leadsWithShortSet && shortFound ? [shortFound] : []), ...(capNote ? [capNote] : []), ...(heldBack ? [heldBack] : [])].join(" \u00B7 ");
  const gaps = coverage.gaps.flatMap((gap) => {
    if (gap.matched >= coverage.picks) return [];
    const subject = coverageSubject(gap.filter, request, t);
    return subject ? [{ matched: gap.matched, subject }] : [];
  });
  // A short set is not "all picks matched": the line says how many tracks do.
  if (gaps.length === 0) {
    return { kind: "full", text: withNotes(t("coverage.full"), { leadsWithShortSet: true }) };
  }
  if (gaps.length >= requestFilterKeys(request).length && gaps.every((gap) => gap.matched <= 0)) {
    return {
      kind: "none",
      text: withNotes(
        t("coverage.none", {
          subject: gaps.map((gap) => gap.subject).reduce((first, second) => t("coverage.and", { first, second })),
        }),
      ),
    };
  }
  return {
    kind: "partial",
    text: withNotes(
      gaps
        .map((gap) =>
          gap.matched <= 0
            ? t("coverage.partNone", { picks: coverage.picks, subject: gap.subject })
            : t("coverage.partSome", { matched: gap.matched, picks: coverage.picks, subject: gap.subject }),
        )
        .join(" \u00B7 "),
    ),
  };
}

/** `3 from Fabolous: the catalog has few matches`: the DJ let an artist repeat because nothing else matched (#2316). */
function capRelaxedText(relaxed: AgentRequestCoverage["capRelaxed"], t: Translator<"Dj">): string | null {
  if (!relaxed || relaxed.artists <= 0) return null;
  return relaxed.top
    ? t("coverage.capTop", { tracks: relaxed.top.tracks, artist: relaxed.top.artist })
    : t("coverage.cap");
}

/** `2 more held back: 1 for variety, 1 explicit`; undefined when nothing was held back. */
function heldBackText(heldBack: AgentRequestCoverage["heldBack"], t: Translator<"Dj">): string | undefined {
  const variety = Math.max(0, Math.floor(heldBack?.variety ?? 0));
  const explicit = Math.max(0, Math.floor(heldBack?.explicit ?? 0));
  if (variety + explicit <= 0) return undefined;
  const reasons = [
    variety > 0 ? t("coverage.heldVariety", { count: variety }) : null,
    explicit > 0 ? t("coverage.heldExplicit", { count: explicit }) : null,
  ];
  return t("coverage.held", { total: variety + explicit, reasons: reasons.filter(Boolean).join(", ") });
}

type QueuedTrackLike = { id: string; catalogTrackId?: string | null };

/**
 * Indices of the upcoming queue entries (after the current one) that belong to
 * the DJ set, highest first, so removing them in order never shifts an index
 * still to be removed. Tracks the listener queued themselves are left alone.
 */
export function upcomingDjIndices(
  queue: readonly QueuedTrackLike[],
  currentIndex: number,
  setTrackIds: readonly string[],
): number[] {
  const inSet = new Set(setTrackIds);
  const indices: number[] = [];
  for (let index = queue.length - 1; index > currentIndex && index >= 0; index -= 1) {
    const track = queue[index];
    if (inSet.has(track.id) || (track.catalogTrackId && inSet.has(track.catalogTrackId))) {
      indices.push(index);
    }
  }
  return indices;
}

/** The set ids of the queue entries at the given indices (catalog id when present). */
export function trackIdsAt(queue: readonly QueuedTrackLike[], indices: readonly number[]): Set<string> {
  const ids = new Set<string>();
  for (const index of indices) {
    const track = queue[index];
    if (!track) continue;
    ids.add(track.id);
    if (track.catalogTrackId) ids.add(track.catalogTrackId);
  }
  return ids;
}
