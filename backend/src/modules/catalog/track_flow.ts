import { measuredTrackFeatures } from "../agents/measured_track_features";
import { orderCrateAsSetPath } from "../crates/crate_ordering";
import type { CrateCandidateFacts } from "../crates/crate.types";

/**
 * Flow facts: the measured tempo, key and energy the player and a playlist
 * read to blend one track into the next and to order a list so it flows.
 *
 * Pure: the caller loads the rows. Only full-mix MEASURED values are returned
 * (see `track-audio-features.ts`); a value that was not measured is null and is
 * never guessed. Nothing here ranks or recommends: ordering only rearranges
 * the ids it was given, with the same set-path rules a crate uses.
 */

/** Most track ids one request may carry. */
export const FLOW_MAX_TRACKS = 200;
/** Longest id accepted; catalog ids are far shorter. */
const FLOW_MAX_ID_LENGTH = 100;

export type TrackFlowFacts = {
  trackId: string;
  /** Measured tempo in BPM, one decimal. */
  tempoBpm: number | null;
  /** Camelot code of the measured key, such as "8A". */
  camelot: string | null;
  /** Measured energy, 0..1, two decimals. */
  energy: number | null;
};

export type TrackFlowResponse = {
  /** Facts for the requested tracks that are public and playable, in request order. */
  tracks: TrackFlowFacts[];
  /**
   * Every requested id, each once, ordered so the list flows: compatible keys,
   * small tempo steps and a gentle energy build. Ids with nothing measured keep
   * their place relative to each other.
   */
  order: string[];
};

/**
 * The distinct, well-formed ids of a request body, in first-seen order; null
 * when the body is not a list of ids or carries too many.
 */
export function sanitizeFlowTrackIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > FLOW_MAX_TRACKS) return null;
  const seen = new Set<string>();
  for (const value of input) {
    if (typeof value !== "string") return null;
    const id = value.trim();
    if (!id || id.length > FLOW_MAX_ID_LENGTH) return null;
    seen.add(id);
  }
  return [...seen];
}

function round(value: number | null, digits: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** Facts of one track from the raw `audioFeatures` JSON of its current original stem. */
export function trackFlowFacts(trackId: string, originalAudioFeatures: unknown): TrackFlowFacts {
  const measured = measuredTrackFeatures(originalAudioFeatures);
  return {
    trackId,
    tempoBpm: round(measured.tempoBpm, 1),
    camelot: measured.camelot,
    energy: round(measured.energy, 2),
  };
}

/**
 * Orders `trackIds` as a set path. An id without facts counts as unknown on
 * every axis, which the set path treats as neutral. Equal steps keep the
 * listener's own order, so a list with nothing measured comes back unchanged.
 */
export function orderForFlow(
  trackIds: readonly string[],
  factsById: ReadonlyMap<string, TrackFlowFacts>,
): string[] {
  const lines = trackIds.map((trackId, index) => {
    const known = factsById.get(trackId);
    const facts = {
      trackId,
      tempoBpm: known?.tempoBpm ?? null,
      camelot: known?.camelot ?? null,
      energy: known?.energy ?? null,
    } as CrateCandidateFacts;
    // Earlier in the listener's order wins a tie.
    return { facts, score: -index };
  });
  return orderCrateAsSetPath(lines).map((line) => line.facts.trackId);
}
