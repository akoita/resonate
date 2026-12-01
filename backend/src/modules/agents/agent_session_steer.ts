import { discoveryArtistKey } from "../recommendations/discovery-policy";
import type { DiscoveryCandidate } from "../recommendations/discovery-ranking.service";
import { genreExcludedBy, isKnownGenreTerm, normalizeGenreTerm } from "../recommendations/genre_families";
import { buildArtistNameIndex, matchArtistName, sanitizeArtistNames } from "./agent_session_artists";
import {
  SESSION_REQUEST_BPM_MAX,
  SESSION_REQUEST_BPM_MIN,
  type AgentSessionEnergy,
  type AgentSessionTempoRange,
} from "./agent_session_request";

/**
 * Steer a live AI DJ session in a sentence (#2772): "a bit slower", "calmer",
 * "more like this artist", "no more drill". The sentence is read once by
 * {@link parseSessionSteer} and turned into a {@link SessionSteer}: plain
 * values, relative to the track playing now, that the client holds while the
 * steer chip is shown and sends back with each pick request. The sentence
 * itself is never stored, logged, published or sent to a model.
 *
 * Pure: no database, no network, no logging, no clock.
 */

/** Longest steer sentence the route accepts. */
export const SESSION_STEER_TEXT_MAX_LENGTH = 200;
/** Most exclusions (genres plus artists) one steer can hold. */
export const SESSION_STEER_MAX_EXCLUSIONS = 8;
const STEER_TERM_MAX_LENGTH = 64;
const ARTIST_KEY_MAX_LENGTH = 160;
const SEED_TRACK_ID_MAX_LENGTH = 128;
/** How far a relative tempo steer moves from the track playing now. */
export const STEER_TEMPO_STEP_BPM = 6;
/** Where "slower" and "faster" land when the playing track has no measured tempo. */
export const STEER_UNMEASURED_SLOWER_MAX_BPM = 100;
export const STEER_UNMEASURED_FASTER_MIN_BPM = 120;

export const SESSION_STEER_KINDS = [
  "energy_up",
  "energy_down",
  "tempo_up",
  "tempo_down",
  "more_like_track",
  "more_like_artist",
  "drop_genre",
  "drop_artist",
] as const;
export type SessionSteerKind = (typeof SESSION_STEER_KINDS)[number];

/** What the listener asked for that the DJ cannot do yet, said plainly. */
export type SessionSteerUnsupported = "vocals";

export type SessionSteerChange =
  | { kind: "energy_up" | "energy_down" | "tempo_up" | "tempo_down" | "more_like_track" | "more_like_artist" }
  | { kind: "drop_genre"; genre: string }
  /** `name` null: the artist playing now ("no more of this artist"). */
  | { kind: "drop_artist"; name: string | null };

export type SessionSteerParse = {
  changes: SessionSteerChange[];
  unsupported: SessionSteerUnsupported[];
  /** Clauses no rule read; shown back to the listener once, never kept. */
  unparsed: string[];
};

/**
 * The steer a session follows. Values only, never the sentence. The client
 * holds it while the chip is shown and sends it with every pick request; the
 * server validates it again each time ({@link sanitizeSessionSteer}).
 */
export type SessionSteer = {
  kinds: SessionSteerKind[];
  energy?: AgentSessionEnergy;
  tempoBpm?: AgentSessionTempoRange;
  /** "More like this track": a track of this session (checked by the server per request). */
  seedTrackId?: string;
  /** "More like this artist": catalog spellings, seed neighbours for retrieval. */
  likeArtists?: string[];
  /** "No more <genre>": normalized genre terms. */
  excludeGenres?: string[];
  /** "No more <artist>": artist keys of the policy stage (`discoveryArtistKey`). */
  excludeArtistKeys?: string[];
  /** Display names of the dropped artists, for the chip. */
  excludeArtistNames?: string[];
};

/** What the policy stage leaves out for a steered session. */
export type SessionSteerExclusions = {
  genres: readonly string[];
  artistKeys: readonly string[];
};

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function normalizeSteerText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}'&\-\s,;.!?]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CLAUSE_SPLIT = /\s*(?:[,;.!?]+|\band then\b|\bthen\b|\band\b|\bbut\b|\bplus\b|&)\s*/u;
const FILLER = /^(?:(?:please|pls|can you|could you|let's|lets|let us|i want|i'd like|id like|give me|play|go|make it|keep it|maybe|just|ok|okay|now|dj)\s+)+/u;
const TRAILING_FILLER = /\s+(?:please|pls|thanks|thank you|for now|for a bit|for a while|now)$/u;

const VOCALS = /\b(?:vocals?|voices?|singing|singer'?s? voice|sung|instrumentals?|lyrics|acapella|a cappella|rapping)\b/u;
const TEMPO_DOWN = /\b(?:slower|slow (?:it )?down|slow|lower bpm|less bpm|fewer bpm|downtempo|down tempo|less fast|not so fast)\b/u;
const TEMPO_UP = /\b(?:faster|speed (?:it )?up|quicker|higher bpm|more bpm|uptempo|up tempo|more tempo|less slow|not so slow)\b/u;
const ENERGY_DOWN =
  /\b(?:less energy|lower energy|less energetic|less intense|less hype|less loud|calmer|calm(?: it)?(?: down)?|chill(?:er)?|chill out|more chill|softer|soft|mellow(?:er)?|relax(?:ed|ing)?|quieter|quiet|gentler|gentle|tone it down|wind down|laid back|more relaxed)\b/u;
const ENERGY_UP =
  /\b(?:more energy|higher energy|more energetic|energetic|energy up|harder|hype(?:r|d)?|livelier|lively|more upbeat|upbeat|pump it up|turn it up|pick it up|wake me up|louder|more intense|intense|less chill|less mellow|less calm|more punch|punchier)\b/u;
const MORE_LIKE_ARTIST =
  /\b(?:more (?:like|of|from|by) (?:this|that|the same) (?:artist|singer|rapper|band|producer|group|dj)|same artist|more (?:from|by|of) (?:them|him|her))\b/u;
const MORE_LIKE_TRACK =
  /\b(?:more like (?:this|that)(?: (?:one|track|song|tune))?|similar(?: to (?:this|that)(?: (?:one|track|song|tune))?)?|keep (?:it|this) going|more of (?:this|that)(?: (?:one|track|song|tune|vibe|sound))?)\b/u;
const DROP = /^(?:no more|no|not|none of|without|stop(?: playing)?|skip|drop|enough(?: of)?|cut(?: out)?|lose|ban|less|fewer|nothing (?:from|by))\s+(.+)$/u;
const CURRENT_ARTIST = /^(?:(?:this|that|the same|the current) (?:artist|singer|rapper|band|producer|group|dj|guy|one)|them|him|her)$/u;
const DROP_NOISE = /^(?:of |the |any |more |some )+|\s+(?:tracks?|songs?|tunes?|music|stuff|please|anymore|any more|for now|again)$/gu;

function cleanDropTarget(raw: string): string {
  let target = raw.trim();
  for (let i = 0; i < 4; i += 1) {
    const next = target.replace(DROP_NOISE, "").trim();
    if (next === target) break;
    target = next;
  }
  return target.slice(0, STEER_TERM_MAX_LENGTH);
}

function readClause(clause: string, into: SessionSteerParse): void {
  const text = clause.replace(FILLER, "").replace(TRAILING_FILLER, "").replace(/^a (?:bit|little|lot|touch) /u, "").trim();
  if (!text) return;
  if (VOCALS.test(text)) {
    if (!into.unsupported.includes("vocals")) into.unsupported.push("vocals");
    return;
  }
  let matched = false;
  // Tempo and energy before drops: "less energy" and "less fast" are directions, not exclusions.
  if (TEMPO_DOWN.test(text)) {
    into.changes.push({ kind: "tempo_down" });
    matched = true;
  } else if (TEMPO_UP.test(text)) {
    into.changes.push({ kind: "tempo_up" });
    matched = true;
  }
  if (ENERGY_DOWN.test(text)) {
    into.changes.push({ kind: "energy_down" });
    matched = true;
  } else if (ENERGY_UP.test(text)) {
    into.changes.push({ kind: "energy_up" });
    matched = true;
  }
  if (matched) return;
  const drop = DROP.exec(text);
  if (drop) {
    const target = cleanDropTarget(drop[1]);
    if (CURRENT_ARTIST.test(target)) {
      into.changes.push({ kind: "drop_artist", name: null });
      return;
    }
    if (isKnownGenreTerm(target)) {
      into.changes.push({ kind: "drop_genre", genre: normalizeGenreTerm(target) });
      return;
    }
    if (target.length >= 2) {
      into.changes.push({ kind: "drop_artist", name: target });
      return;
    }
  }
  // After drops: "no more of this artist" is a drop, not "more of this artist".
  if (MORE_LIKE_ARTIST.test(text)) {
    into.changes.push({ kind: "more_like_artist" });
    return;
  }
  if (MORE_LIKE_TRACK.test(text)) {
    into.changes.push({ kind: "more_like_track" });
    return;
  }
  into.unparsed.push(text.slice(0, STEER_TERM_MAX_LENGTH));
}

/** Reads a steer sentence by rules alone. Never throws; empty input gives an empty parse. */
export function parseSessionSteer(text: unknown): SessionSteerParse {
  const parsed: SessionSteerParse = { changes: [], unsupported: [], unparsed: [] };
  if (typeof text !== "string") return parsed;
  const normalized = normalizeSteerText(text.slice(0, SESSION_STEER_TEXT_MAX_LENGTH));
  for (const clause of normalized.split(CLAUSE_SPLIT)) readClause(clause.trim(), parsed);
  parsed.unparsed = parsed.unparsed.slice(0, 4);
  return parsed;
}

// ---------------------------------------------------------------------------
// Resolution against the track playing now
// ---------------------------------------------------------------------------

/** What the server knows about the track playing now, from the catalog and measured features. */
export type SteerCurrentTrack = {
  trackId: string;
  /** Measured energy band, else the descriptor's; undefined when unknown. */
  energyBand?: string;
  /** Measured tempo only; an inferred tempo is a hash and never counts. */
  measuredTempoBpm?: number;
  artistName?: string;
  /** The artist's policy-stage keys (credited performer and display name may differ). */
  artistKeys?: string[];
};

/** An artist of this session's picks: the display name and its policy-stage key. */
export type SteerSessionArtist = { name: string; keys: string[] };

export type SessionSteerResolution = {
  /** Null when nothing in the sentence could be applied. */
  steer: SessionSteer | null;
  /** Short, listener-facing summary of the whole steer ("Slower, calmer, no drill"). */
  label: string;
  /** Plain notes on what the DJ could not do. */
  notes: string[];
};

const ENERGY_ORDER: AgentSessionEnergy[] = ["low", "medium", "high"];

function isEnergy(value: unknown): value is AgentSessionEnergy {
  return value === "low" || value === "medium" || value === "high";
}

function shiftEnergy(band: string | undefined, direction: 1 | -1): AgentSessionEnergy {
  if (!isEnergy(band)) return direction > 0 ? "high" : "low";
  const index = ENERGY_ORDER.indexOf(band) + direction;
  return ENERGY_ORDER[Math.max(0, Math.min(ENERGY_ORDER.length - 1, index))];
}

function clampBpm(value: number): number {
  return Math.round(Math.max(SESSION_REQUEST_BPM_MIN, Math.min(SESSION_REQUEST_BPM_MAX, value)));
}

function isMeasuredTempo(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function tempoFor(direction: 1 | -1, measured?: number): AgentSessionTempoRange {
  if (!isMeasuredTempo(measured)) {
    return direction > 0
      ? { min: STEER_UNMEASURED_FASTER_MIN_BPM, max: null }
      : { min: null, max: STEER_UNMEASURED_SLOWER_MAX_BPM };
  }
  return direction > 0
    ? { min: clampBpm(measured + STEER_TEMPO_STEP_BPM), max: null }
    : { min: null, max: clampBpm(measured - STEER_TEMPO_STEP_BPM) };
}

function addUnique<T>(list: T[] | undefined, value: T): T[] {
  const next = [...(list ?? [])];
  if (!next.includes(value)) next.push(value);
  return next;
}

function withKind(kinds: SessionSteerKind[], kind: SessionSteerKind): SessionSteerKind[] {
  const opposite: Partial<Record<SessionSteerKind, SessionSteerKind>> = {
    energy_up: "energy_down",
    energy_down: "energy_up",
    tempo_up: "tempo_down",
    tempo_down: "tempo_up",
  };
  const drop = opposite[kind];
  return addUnique(kinds.filter((existing) => existing !== drop), kind);
}

/** The chip's words for a steer, in a fixed order. */
export function sessionSteerLabel(steer: SessionSteer | null | undefined): string {
  if (!steer) return "";
  const parts: string[] = [];
  if (steer.kinds.includes("tempo_down")) parts.push("slower");
  if (steer.kinds.includes("tempo_up")) parts.push("faster");
  if (steer.kinds.includes("energy_down")) parts.push("calmer");
  if (steer.kinds.includes("energy_up")) parts.push("more energy");
  if (steer.seedTrackId) parts.push("more like this track");
  for (const name of steer.likeArtists ?? []) parts.push(`more like ${name}`);
  for (const genre of steer.excludeGenres ?? []) parts.push(`no ${genre}`);
  for (const name of steer.excludeArtistNames ?? []) parts.push(`no ${name}`);
  const label = parts.join(", ");
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : "";
}

/**
 * Turns a parse into the steer the session follows, relative to the track
 * playing now, on top of the steer already in force (`previous`). Energy and
 * tempo move one step from the playing track; a newer direction replaces an
 * older one. Exclusions and "more like" artists add up.
 */
export function resolveSessionSteer(
  parse: SessionSteerParse,
  context: {
    current?: SteerCurrentTrack;
    sessionArtists?: readonly SteerSessionArtist[];
    previous?: SessionSteer | null;
  },
): SessionSteerResolution {
  const notes: string[] = [];
  const current = context.current;
  const previous = context.previous ?? null;
  const steer: SessionSteer = previous
    ? {
        ...previous,
        kinds: [...previous.kinds],
        ...(previous.likeArtists ? { likeArtists: [...previous.likeArtists] } : {}),
        ...(previous.excludeGenres ? { excludeGenres: [...previous.excludeGenres] } : {}),
        ...(previous.excludeArtistKeys ? { excludeArtistKeys: [...previous.excludeArtistKeys] } : {}),
        ...(previous.excludeArtistNames ? { excludeArtistNames: [...previous.excludeArtistNames] } : {}),
      }
    : { kinds: [] };
  let applied = 0;
  let tempoUnmeasured = false;

  for (const change of parse.changes) {
    switch (change.kind) {
      case "energy_up":
      case "energy_down": {
        steer.energy = shiftEnergy(current?.energyBand, change.kind === "energy_up" ? 1 : -1);
        steer.kinds = withKind(steer.kinds, change.kind);
        applied += 1;
        break;
      }
      case "tempo_up":
      case "tempo_down": {
        steer.tempoBpm = tempoFor(change.kind === "tempo_up" ? 1 : -1, current?.measuredTempoBpm);
        if (!isMeasuredTempo(current?.measuredTempoBpm)) tempoUnmeasured = true;
        steer.kinds = withKind(steer.kinds, change.kind);
        applied += 1;
        break;
      }
      case "more_like_track": {
        if (!current?.trackId) {
          notes.push("Nothing from this session is playing, so there is no track to follow.");
          break;
        }
        steer.seedTrackId = current.trackId;
        steer.kinds = withKind(steer.kinds, "more_like_track");
        applied += 1;
        break;
      }
      case "more_like_artist": {
        if (!current?.artistName) {
          notes.push("The track playing now has no credited artist to follow.");
          break;
        }
        steer.likeArtists = addUnique(steer.likeArtists, current.artistName).slice(-3);
        steer.kinds = withKind(steer.kinds, "more_like_artist");
        applied += 1;
        break;
      }
      case "drop_genre": {
        steer.excludeGenres = addUnique(steer.excludeGenres, change.genre);
        steer.kinds = withKind(steer.kinds, "drop_genre");
        applied += 1;
        break;
      }
      case "drop_artist": {
        const artist = change.name === null
          ? current?.artistKeys?.length && current.artistName
            ? { name: current.artistName, keys: current.artistKeys }
            : undefined
          : findSessionArtist(change.name, context.sessionArtists ?? []);
        if (!artist) {
          notes.push(
            change.name === null
              ? "The track playing now has no credited artist to leave out."
              : `I couldn't find "${change.name}" among this session's artists or the genres I know.`,
          );
          break;
        }
        for (const key of artist.keys) steer.excludeArtistKeys = addUnique(steer.excludeArtistKeys, key);
        steer.excludeArtistNames = addUnique(steer.excludeArtistNames, artist.name);
        // Following an artist and leaving them out cannot both hold: the newer wins.
        if (steer.likeArtists) {
          steer.likeArtists = steer.likeArtists.filter((name) => name !== artist.name);
          if (steer.likeArtists.length === 0) {
            delete steer.likeArtists;
            steer.kinds = steer.kinds.filter((kind) => kind !== "more_like_artist");
          }
        }
        steer.kinds = withKind(steer.kinds, "drop_artist");
        applied += 1;
        break;
      }
    }
  }

  if (tempoUnmeasured) {
    notes.push(
      `This track's tempo isn't measured yet, so "slower" means under ${STEER_UNMEASURED_SLOWER_MAX_BPM} BPM and "faster" over ${STEER_UNMEASURED_FASTER_MIN_BPM} BPM.`,
    );
  }
  if (parse.unsupported.includes("vocals")) {
    notes.push("I can't tell vocals from instrumentals yet, so I left that part out.");
  }
  if (
    (steer.excludeGenres?.length ?? 0) > SESSION_STEER_MAX_EXCLUSIONS ||
    (steer.excludeArtistNames?.length ?? 0) > SESSION_STEER_MAX_EXCLUSIONS
  ) {
    notes.push(`A steer keeps at most ${SESSION_STEER_MAX_EXCLUSIONS} things out; the oldest were let back in.`);
  }
  const resolved = applied === 0 ? previous : sanitizeSessionSteer(steer) ?? null;
  return { steer: resolved, label: sessionSteerLabel(resolved), notes };
}

function findSessionArtist(name: string, artists: readonly SteerSessionArtist[]): SteerSessionArtist | undefined {
  if (artists.length === 0) return undefined;
  const index = buildArtistNameIndex(artists.map((artist) => artist.name));
  const spelling = matchArtistName(name, index);
  return spelling ? artists.find((artist) => artist.name === spelling) : undefined;
}

// ---------------------------------------------------------------------------
// Validation of a steer sent back by the client
// ---------------------------------------------------------------------------

function boundedStrings(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed || trimmed.length > maxLength || out.includes(trimmed)) continue;
    out.push(trimmed);
  }
  return out.slice(-maxItems);
}

function sanitizeTempo(value: unknown): AgentSessionTempoRange | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { min, max } = value as { min?: unknown; max?: unknown };
  const side = (side: unknown): number | null =>
    typeof side === "number" && Number.isFinite(side) ? clampBpm(side) : null;
  const range = { min: side(min), max: side(max) };
  if (range.min === null && range.max === null) return undefined;
  if (range.min !== null && range.max !== null && range.min > range.max) return undefined;
  return range;
}

/**
 * Validates a steer the client sent back (untrusted). Unknown kinds and
 * malformed values are dropped; a steer with nothing left is undefined. The
 * seed track still has to belong to the session, which the caller checks.
 */
export function sanitizeSessionSteer(value: unknown): SessionSteer | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const kinds = Array.isArray(raw.kinds)
    ? [...new Set(raw.kinds.filter((kind): kind is SessionSteerKind =>
        (SESSION_STEER_KINDS as readonly string[]).includes(kind as string)))]
    : [];
  const steer: SessionSteer = { kinds: [] };
  if (isEnergy(raw.energy) && (kinds.includes("energy_up") || kinds.includes("energy_down"))) {
    steer.energy = raw.energy;
    steer.kinds.push(kinds.includes("energy_up") ? "energy_up" : "energy_down");
  }
  const tempo = sanitizeTempo(raw.tempoBpm);
  if (tempo && (kinds.includes("tempo_up") || kinds.includes("tempo_down"))) {
    steer.tempoBpm = tempo;
    steer.kinds.push(kinds.includes("tempo_up") ? "tempo_up" : "tempo_down");
  }
  if (
    kinds.includes("more_like_track") &&
    typeof raw.seedTrackId === "string" &&
    raw.seedTrackId.trim() &&
    raw.seedTrackId.length <= SEED_TRACK_ID_MAX_LENGTH
  ) {
    steer.seedTrackId = raw.seedTrackId.trim();
    steer.kinds.push("more_like_track");
  }
  const likeArtists = kinds.includes("more_like_artist") ? sanitizeArtistNames(raw.likeArtists) : [];
  if (likeArtists.length > 0) {
    steer.likeArtists = likeArtists;
    steer.kinds.push("more_like_artist");
  }
  const genres = kinds.includes("drop_genre")
    ? boundedStrings(raw.excludeGenres, SESSION_STEER_MAX_EXCLUSIONS, STEER_TERM_MAX_LENGTH)
        .map(normalizeGenreTerm)
        .filter(Boolean)
    : [];
  const keys = kinds.includes("drop_artist")
    ? boundedStrings(raw.excludeArtistKeys, SESSION_STEER_MAX_EXCLUSIONS * 2, ARTIST_KEY_MAX_LENGTH).filter((key) =>
        /^(?:name|id):/u.test(key),
      )
    : [];
  // Newest kept. An artist can carry two keys (credited performer and display name).
  const keepKeys = keys.slice(-SESSION_STEER_MAX_EXCLUSIONS * 2);
  const keepGenres = genres.slice(-SESSION_STEER_MAX_EXCLUSIONS);
  if (keepGenres.length > 0) {
    steer.excludeGenres = [...new Set(keepGenres)];
    steer.kinds.push("drop_genre");
  }
  if (keepKeys.length > 0) {
    steer.excludeArtistKeys = keepKeys;
    const names = boundedStrings(raw.excludeArtistNames, SESSION_STEER_MAX_EXCLUSIONS, STEER_TERM_MAX_LENGTH);
    if (names.length > 0) steer.excludeArtistNames = names;
    steer.kinds.push("drop_artist");
  }
  return steer.kinds.length > 0 ? steer : undefined;
}

/** The exclusions the policy stage applies for a steer; undefined when there are none. */
export function steerExclusionsOf(steer: SessionSteer | null | undefined): SessionSteerExclusions | undefined {
  const genres = steer?.excludeGenres ?? [];
  const artistKeys = steer?.excludeArtistKeys ?? [];
  return genres.length > 0 || artistKeys.length > 0 ? { genres, artistKeys } : undefined;
}

/**
 * Whether a candidate is left out by a steer's exclusions: its policy-stage
 * artist key was dropped, or its genre (release label or descriptor families)
 * was ("no more drill").
 */
export function isExcludedBySteer(
  candidate: { artistKey: string; genre?: string | null; descriptorFamilies?: readonly string[] | null },
  exclusions: SessionSteerExclusions | undefined,
): boolean {
  if (!exclusions) return false;
  if (exclusions.artistKeys.includes(candidate.artistKey)) return true;
  return exclusions.genres.some((term) => genreExcludedBy(candidate.genre, candidate.descriptorFamilies, term));
}

/**
 * The policy-stage predicate for a steer's exclusions (#2772), or undefined
 * when the steer leaves nothing out. Descriptor families are read from the
 * candidate itself or, when the caller has them apart, from `familiesById`.
 */
export function steerCandidateFilter(
  exclusions: SessionSteerExclusions | undefined,
  familiesById?: ReadonlyMap<string, readonly string[] | undefined>,
): ((candidate: DiscoveryCandidate) => boolean) | undefined {
  if (!exclusions) return undefined;
  return (candidate) =>
    isExcludedBySteer(
      {
        artistKey: discoveryArtistKey(candidate),
        genre: candidate.release?.genre ?? null,
        descriptorFamilies:
          (candidate as { descriptorFamilies?: readonly string[] }).descriptorFamilies ?? familiesById?.get(candidate.id),
      },
      exclusions,
    );
}
