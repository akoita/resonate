/**
 * Remix Studio "Remix is play" helpers (Vision Sprint 69, epic #2590): the
 * Play/Studio view preference (#2944), the suggested first vibe, the mood
 * pad mapping (#2945), the "Surprise me" dice (#2946) and the summed mix
 * waveform. Pure functions only; the editor wires them to its edits.
 */

import {
  REMIX_FX_MASTER_RANGES,
  REMIX_VIBES,
  type RemixFxMaster,
  type RemixVibeId,
} from "./remixFx";
import {
  BEAT_PRESETS,
  REMIX_BEAT_KIT_IDS,
  type RemixBeatKitId,
  type RemixBeatPresetId,
} from "./remixBeat";
/** The song shapes the Create panel offers (kept in step with RemixCreatePanel). */
export type RemixStructureShapeId = "original" | "extended" | "short";

// ---------------------------------------------------------------------------
// Play / Studio view (#2944): a device preference, never part of the remix.

export type RemixStudioView = "play" | "studio";

export const STUDIO_VIEW_STORAGE_KEY = "resonate.remixStudio.view";

type ViewStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): ViewStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The remembered view; null when unset, unavailable or corrupt. */
export function readStudioView(
  storage: ViewStorage | null = defaultStorage(),
): RemixStudioView | null {
  try {
    const value = storage?.getItem(STUDIO_VIEW_STORAGE_KEY);
    return value === "play" || value === "studio" ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the view; a no-op when storage is unavailable or full. */
export function writeStudioView(
  view: RemixStudioView,
  storage: ViewStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(STUDIO_VIEW_STORAGE_KEY, view);
  } catch {
    // Convenience only.
  }
}

/**
 * The view to open: the remembered one, else Studio for people who already
 * turned Pro mode on (they know the studio), else Play.
 */
export function initialStudioView(input: {
  stored: RemixStudioView | null;
  proMode: boolean;
}): RemixStudioView {
  if (input.stored) return input.stored;
  return input.proMode ? "studio" : "play";
}

// ---------------------------------------------------------------------------
// Suggested first vibe (#2944).

/**
 * A vibe that changes the song audibly: fast songs slow down, slow songs
 * speed up, mid-tempo songs go lo-fi. Unknown tempo → slowed + reverb, the
 * most recognisable restyle.
 */
export function suggestedVibe(bpm: number | null | undefined): RemixVibeId {
  if (bpm === null || bpm === undefined || !Number.isFinite(bpm) || bpm <= 0) {
    return "slowed_reverb";
  }
  if (bpm >= 115) return "slowed_reverb";
  if (bpm <= 88) return "sped_up";
  return "lofi";
}

/** The vibes shown as Play cards (every vibe but "No effects"). */
export const PLAY_VIBES = REMIX_VIBES.filter((vibe) => vibe.master !== null);

/** How long a vibe card audition plays before it lets go. */
export const VIBE_AUDITION_MS = 5000;

/** Hover delay before a card auditions (a pointer passing over stays quiet). */
export const VIBE_AUDITION_HOVER_DELAY_MS = 250;

// ---------------------------------------------------------------------------
// Mood pad (#2945): x = Chill (−1) … Hype (1), y = Dark (−1) … Bright (1).

export type MoodPoint = { x: number; y: number };

export const MOOD_CENTER: MoodPoint = { x: 0, y: 0 };

/**
 * Arrow-key step for the pad: 2/15 of a half moves speed by exactly 0.02,
 * so a key press always lands on a value the controls can hold.
 */
export const MOOD_KEY_STEP = 2 / 15;

/** Drum level range the pad drives, in dB (Chill … Hype). */
export const MOOD_DRUM_GAIN_DB = { chill: -6, hype: 4 } as const;

const SPEED_SPAN = 0.15;
const TONE_SPAN = 0.6;
const WARMTH_MAX = 0.4;
const SPACE_MAX = 0.5;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

function round(value: number, step: number): number {
  const rounded = Math.round(value / step) * step;
  // Avoid -0 and float tails like 0.30000000000000004.
  return Number(rounded.toFixed(4)) + 0;
}

function clampMaster(key: keyof RemixFxMaster, value: number): number {
  const range = REMIX_FX_MASTER_RANGES[key];
  return Math.min(range.max, Math.max(range.min, value));
}

/** A pad position clamped to the square. */
export function clampMood(point: MoodPoint): MoodPoint {
  return { x: clampUnit(point.x), y: clampUnit(point.y) };
}

/**
 * The master controls for a pad position. The centre is the untouched
 * song (every control at its default). Hype speeds up; Chill slows down and
 * opens the room; Dark warms and darkens; Bright brightens.
 */
export function moodMaster(point: MoodPoint): Required<RemixFxMaster> {
  const { x, y } = clampMood(point);
  return {
    speed: clampMaster("speed", round(1 + SPEED_SPAN * x, 0.01)),
    tone: clampMaster("tone", round(TONE_SPAN * y, 0.01)),
    warmth: clampMaster("warmth", round(WARMTH_MAX * Math.max(0, -y), 0.01)),
    space: clampMaster("space", round(SPACE_MAX * Math.max(0, -x), 0.01)),
  };
}

/** The drum stems' gain for a pad position, in 0.5 dB steps. */
export function moodDrumGainDb(point: MoodPoint): number {
  const { x } = clampMood(point);
  const db = x >= 0 ? MOOD_DRUM_GAIN_DB.hype * x : -MOOD_DRUM_GAIN_DB.chill * x;
  return round(db, 0.5);
}

/**
 * Where the current controls sit on the pad (speed → x, tone → y), so the
 * pad shows the mix after a vibe, Describe it or a reset.
 */
export function moodFromMaster(master: RemixFxMaster | null | undefined): MoodPoint {
  const speed = master?.speed ?? 1;
  const tone = master?.tone ?? 0;
  return clampMood({
    x: round((speed - 1) / SPEED_SPAN, 0.01),
    y: round(tone / TONE_SPAN, 0.01),
  });
}

/** Plain words for a pad position, e.g. "Chill and dark". */
export function moodLabel(point: MoodPoint): string {
  const { x, y } = clampMood(point);
  const energy = x <= -0.2 ? "Chill" : x >= 0.2 ? "Hype" : null;
  const colour = y <= -0.2 ? "dark" : y >= 0.2 ? "bright" : null;
  if (energy && colour) return `${energy} and ${colour}`;
  if (energy) return energy;
  if (colour) return colour[0].toUpperCase() + colour.slice(1);
  return "As written";
}

/** Drum stem types the pad's level reaches. */
export const MOOD_DRUM_TYPES: ReadonlySet<string> = new Set(["drums", "percussion"]);

// ---------------------------------------------------------------------------
// Surprise me (#2946).

export type SurpriseRoll = {
  vibeId: RemixVibeId;
  /** null = leave the song shape as it is. */
  shapeId: RemixStructureShapeId | null;
  /** null = no new beat (the current beat, if any, stays). */
  beat: { presetId: RemixBeatPresetId; kit: RemixBeatKitId } | null;
};

/** Added beats sit under the song, not on top of it. */
export const SURPRISE_BEAT_GAIN_DB = -6;

/** How many rolls the history keeps. */
export const SURPRISE_HISTORY_LIMIT = 8;

/** A small seeded generator (mulberry32), so rolls are testable. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  const index = Math.min(items.length - 1, Math.floor(random() * items.length));
  return items[index];
}

/**
 * One tasteful roll: always a vibe (never the one just rolled), sometimes a
 * different song shape among those the song allows, and sometimes a beat
 * when the song has a beat grid (no beat = the current beat stays). Only options the project offers are used.
 */
export function rollSurprise(input: {
  random: () => number;
  /** Song shapes the project can apply now (enabled options). */
  shapes: readonly RemixStructureShapeId[];
  beatAvailable: boolean;
  previous?: SurpriseRoll | null;
}): SurpriseRoll {
  const { random } = input;
  const vibes = PLAY_VIBES.map((vibe) => vibe.id).filter(
    (id) => id !== input.previous?.vibeId,
  );
  const vibeId = pick(vibes.length > 0 ? vibes : PLAY_VIBES.map((v) => v.id), random);
  const shapes = input.shapes.filter((id) => id !== "original");
  const shapeId = shapes.length > 0 && random() < 0.35 ? pick(shapes, random) : null;
  const beat =
    input.beatAvailable && random() < 0.4
      ? {
          presetId: pick(BEAT_PRESETS.map((preset) => preset.id), random),
          kit: pick(REMIX_BEAT_KIT_IDS, random),
        }
      : null;
  return { vibeId, shapeId, beat };
}

const SHAPE_LABELS: Record<RemixStructureShapeId, string> = {
  original: "Original shape",
  extended: "Extended mix",
  short: "Short edit",
};

/** A roll in plain words, e.g. "Lo-fi · Short edit · Boom bap beat". */
export function surpriseLabel(roll: SurpriseRoll): string {
  const vibe = REMIX_VIBES.find((entry) => entry.id === roll.vibeId)?.label ?? roll.vibeId;
  const parts = [vibe];
  if (roll.shapeId) parts.push(SHAPE_LABELS[roll.shapeId]);
  if (roll.beat) {
    const preset = BEAT_PRESETS.find((entry) => entry.id === roll.beat?.presetId);
    parts.push(`${preset?.label ?? "Added"} beat`);
  }
  return parts.join(" · ");
}

/** The history after a roll: newest first, capped. */
export function surpriseHistoryAfter(
  history: readonly SurpriseRoll[],
  roll: SurpriseRoll,
): SurpriseRoll[] {
  return [roll, ...history].slice(0, SURPRISE_HISTORY_LIMIT);
}

// ---------------------------------------------------------------------------
// The Play view's mix waveform.

/**
 * One waveform for the whole mix from the per-stem peaks: the root of the
 * summed squares per bucket, scaled so the loudest bucket fills the height.
 * Null while no stem has decoded.
 */
export function mixPeaks(stemPeaks: ReadonlyArray<readonly number[] | null | undefined>): number[] | null {
  const lists = stemPeaks.filter(
    (peaks): peaks is readonly number[] => !!peaks && peaks.length > 0,
  );
  if (lists.length === 0) return null;
  const length = Math.max(...lists.map((peaks) => peaks.length));
  const out = new Array<number>(length).fill(0);
  for (const peaks of lists) {
    for (let index = 0; index < length; index += 1) {
      // Lists of a different length are stretched onto the longest.
      const value = peaks[Math.floor((index * peaks.length) / length)] ?? 0;
      out[index] += value * value;
    }
  }
  let max = 0;
  for (let index = 0; index < length; index += 1) {
    out[index] = Math.sqrt(out[index]);
    if (out[index] > max) max = out[index];
  }
  return max > 0 ? out.map((value) => value / max) : out;
}
