/** A song as the parts it is made of, for drawing it as it plays (#3035). */
import { mixCurve, type TrackLoudness } from "./loudness";

export type PartKind = "voice" | "drums" | "bass" | "rest" | "mix";

export interface SongPart {
  kind: PartKind;
  /** Loudness over time, 0 (silent) to 1 (this part at its loudest). */
  levels: Float32Array;
  /** The stems to play to hear this part alone. Empty when it can't be soloed. */
  stems: string[];
}

export interface SongParts {
  hz: number;
  seconds: number;
  parts: SongPart[];
}

const FULL_MIX = new Set(["original", "master"]);
const KIND_BY_STEM: Record<string, PartKind> = { vocals: "voice", drums: "drums", bass: "bass" };
const ORDER: PartKind[] = ["voice", "drums", "bass", "rest"];

/** Anything 25 dB under the part's loudest moment is left still: it is bleed, not playing. */
const RANGE = (25 / 60) * 255;
/** A stem that never gets past -45 dBFS holds nothing but bleed. */
const EMPTY = 64;

export function partLevels(curve: Uint8Array): Float32Array {
  const peak = curve.reduce((max, value) => Math.max(max, value), 0);
  if (peak < EMPTY) return new Float32Array(curve.length);
  return Float32Array.from(curve, (value) => Math.max(0, (value - (peak - RANGE)) / RANGE) ** 1.5);
}

/**
 * The parts to draw: voice, drums, bass and everything else, or the whole song
 * as one when it isn't separated. Null when nothing has been measured.
 */
export function songParts(loudness: TrackLoudness | null, playableStems: string[]): SongParts | null {
  if (!loudness) return null;
  const playable = new Set(playableStems.map((type) => type.toLowerCase()));
  const byKind = new Map<PartKind, string[]>();
  for (const type of Object.keys(loudness.parts)) {
    if (FULL_MIX.has(type)) continue;
    const kind = KIND_BY_STEM[type] ?? "rest";
    byKind.set(kind, [...(byKind.get(kind) ?? []), type]);
  }
  const part = (kind: PartKind, types: string[], stems: string[]): SongPart | null => {
    const curve = mixCurve({ hz: loudness.hz, parts: Object.fromEntries(types.map((type) => [type, loudness.parts[type]])) });
    return curve?.length ? { kind, levels: partLevels(curve), stems } : null;
  };
  const separated = ORDER.flatMap((kind) => {
    const types = byKind.get(kind);
    return types ? (part(kind, types, types.filter((type) => playable.has(type))) ?? []) : [];
  });
  const parts = separated.length > 1 ? separated : [part("mix", Object.keys(loudness.parts), [])].filter((one) => one !== null);
  if (parts.length === 0) return null;
  return { hz: loudness.hz, parts, seconds: Math.max(...parts.map(({ levels }) => levels.length)) / loudness.hz };
}

/** The level at a moment, smooth between steps and silent outside the song. */
export function levelAt(levels: Float32Array, hz: number, seconds: number): number {
  const position = seconds * hz;
  const index = Math.floor(position);
  const from = levels[index] ?? 0;
  const to = levels[index + 1] ?? 0;
  return from + (to - from) * (position - index);
}

/**
 * Media elements report their time in steps. This runs on between reports and
 * returns to the truth at once after a seek, so the drawing never drifts.
 */
export function createPlaybackClock() {
  let time = 0;
  let at: number | null = null;
  return (reported: number, now: number, playing: boolean): number => {
    const expected = at === null ? reported : time + (now - at) / 1000;
    const gap = reported - expected;
    time = !playing || at === null || Math.abs(gap) > 0.25 ? reported : expected + gap * 0.1;
    at = now;
    return time;
  };
}
