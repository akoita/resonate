"use client";

import { boldPeaks, loudestPeak, type RemixSectionKind } from "../../lib/remixSectionKinds";
import type { RemixSectionGrid } from "../../lib/api";
import { sectionStartLabel } from "../../lib/remixArrangement";
import type { RemixPartSpan } from "../../lib/remixParts";
import {
  formatFxAmount,
  formatFxTone,
  REMIX_FX_STEM_RANGES,
  type RemixFxStem,
  type RemixFxStemPro,
} from "../../lib/remixFx";
import {
  moveBlock,
  removeBlock,
  repeatBlock,
  REMIX_STRUCTURE_MAX_BLOCKS,
  REMIX_STRUCTURE_MAX_BUILDUPS,
  structureTimeline,
  structureTooLongReason,
  toggleBuildUp,
  toggleFade,
  type RemixStructureEditResult,
  type RemixStructureEditState,
  type RemixStructureSegment,
  type RemixStructureTimeline,
} from "../../lib/remixStructure";
import type { Translator } from "../../i18n/translator";

/**
 * Session view for the Remix Studio (#1879): one row per stem — a channel
 * strip (mute / solo / gain) next to a time-proportional lane showing the
 * stem's waveform, its section on/off cells, a section ruler, and a playhead.
 * Purely presentational: every edit is reported through callbacks, and the
 * playhead polls `getPositionSec` itself so the parent never re-renders per
 * animation frame.
 */

export type LaneStem = {
  stemId: string;
  name: string;
  type: string;
  muted: boolean;
  soloed: boolean;
  soloedOut: boolean;
  gainDb: number | null;
  /**
   * Per-block on/off mask (#1899: indexed by timeline block; without a
   * structure the blocks are the grid's sections); null = every block on.
   */
  sections: boolean[] | null;
  /** 0..1 amplitude buckets across the whole stem; null = still loading. */
  peaks: number[] | null;
  /** Per-stem effects (#1897); absent = defaults. */
  fx?: RemixFxStem;
  /** Per-stem Pro EQ and pan (#1903); absent = defaults. */
  pro?: RemixFxStemPro;
};

/** The beat lane (#1902): shown under the stems only when a beat exists. */
export type LaneBeat = {
  /** "Punchy", "808", "Lo-fi". */
  kitLabel: string;
  /** Saved mute (the render skips a muted beat). */
  muted: boolean;
  soloed: boolean;
  soloedOut: boolean;
  gainDb: number;
  /** Per-block on/off; null = every block on. */
  blocks: boolean[] | null;
  /** 0..1 buckets across `durationSec` of timeline; null = building. */
  peaks: number[] | null;
  /** Timeline seconds the peaks cover. */
  durationSec: number | null;
};

/**
 * An AI part lane (#1901): one instrument playing one AI take, looped on
 * the timeline blocks it is on. Shown under the beat, one per part.
 */
export type LanePart = {
  partId: string;
  /** Always AI-labelled: "AI Bass". */
  name: string;
  /** e.g. "Take 2 · 4 bars"; null when the take is unknown. */
  takeLabel: string | null;
  /** Saved mute (the render skips a muted part). */
  muted: boolean;
  soloed: boolean;
  soloedOut: boolean;
  gainDb: number;
  /** Per-block on/off; null = every block on. */
  blocks: boolean[] | null;
  /**
   * Per block: why the part can never play there (a pickup block), or
   * null. Such cells are inert and say why.
   */
  cellNotes: (string | null)[];
  /** Where the loop plays (timeline time), from `partPlacementSpans`. */
  spans: RemixPartSpan[];
  /** The take's loop length in seconds; null when unknown. */
  loopSec: number | null;
  /** 0..1 buckets across one loop of the take; null = still loading. */
  peaks: number[] | null;
};

/** Section-menu actions on one timeline block (#1899). */
export type LaneBlockAction =
  | "repeat"
  | "remove"
  | "earlier"
  | "later"
  | "fade_in"
  | "fade_out"
  | "build_up";

export type LaneBlockMenuEntry = {
  action: LaneBlockAction;
  label: string;
  /** Fade / build-up entries only: whether it is on (a checkable entry). */
  checked?: boolean;
  enabled: boolean;
  /** Honest reason the entry is unavailable; null when enabled. */
  reason: string | null;
};

/** Runs one section-menu action through the structure ops; null = refused. */
export function blockActionResult(
  state: RemixStructureEditState,
  index: number,
  action: LaneBlockAction,
  grid: Pick<RemixSectionGrid, "sections" | "durationSeconds">,
): RemixStructureEditResult | null {
  switch (action) {
    case "repeat":
      return repeatBlock(state, index, grid);
    case "remove":
      return removeBlock(state, index);
    case "earlier":
      return moveBlock(state, index, -1);
    case "later":
      return moveBlock(state, index, 1);
    case "fade_in":
      return toggleFade(state, index, "in");
    case "fade_out":
      return toggleFade(state, index, "out");
    case "build_up":
      return toggleBuildUp(state, index);
  }
}

function refusalReason(
  state: RemixStructureEditState,
  action: LaneBlockAction,
  grid: Pick<RemixSectionGrid, "durationSeconds">,
): string {
  switch (action) {
    case "repeat":
      return state.blocks.length >= REMIX_STRUCTURE_MAX_BLOCKS
        ? `The song can't have more than ${REMIX_STRUCTURE_MAX_BLOCKS} sections`
        : structureTooLongReason(grid);
    case "remove":
      return "The song needs at least one section";
    case "earlier":
      return "This is already the first section";
    case "later":
      return "This is already the last section";
    case "build_up":
      return `A remix can have at most ${REMIX_STRUCTURE_MAX_BUILDUPS} build-ups`;
    default:
      return "This section can't fade";
  }
}

const BLOCK_MENU_ITEMS: readonly { action: LaneBlockAction; label: string }[] = [
  { action: "repeat", label: "Repeat this section" },
  { action: "remove", label: "Remove" },
  { action: "earlier", label: "Move earlier" },
  { action: "later", label: "Move later" },
  { action: "fade_in", label: "Fade in" },
  { action: "fade_out", label: "Fade out" },
  { action: "build_up", label: "Build-up" },
];

/**
 * The "⋯" menu entries for block `index` (#1899): an entry whose structure
 * op refuses is disabled with a plain reason, never a dead button.
 */
export function blockMenuEntries(
  state: RemixStructureEditState,
  index: number,
  grid: Pick<RemixSectionGrid, "sections" | "durationSeconds">,
): LaneBlockMenuEntry[] {
  const block = state.blocks[index];
  return BLOCK_MENU_ITEMS.map(({ action, label }) => {
    const enabled = blockActionResult(state, index, action, grid) !== null;
    return {
      action,
      label,
      ...(action === "fade_in" ? { checked: block?.fadeIn === true } : {}),
      ...(action === "fade_out" ? { checked: block?.fadeOut === true } : {}),
      ...(action === "build_up" ? { checked: block?.buildUp === true } : {}),
      enabled,
      reason: enabled ? null : refusalReason(state, action, grid),
    };
  });
}

/**
 * Arrow-key navigation inside a menu: Down/Up wrap, Home/End jump; null for
 * any other key. `current` −1 = nothing focused yet.
 */
export function nextMenuIndex(
  key: string,
  current: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * The lane columns: the timeline's blocks, or the grid's sections in order
 * when there is no (or an empty) timeline.
 */
export function laneColumns(
  grid: RemixSectionGrid,
  timeline: RemixStructureTimeline | null | undefined,
): RemixStructureSegment[] {
  return timeline && timeline.segments.length > 0
    ? timeline.segments
    : structureTimeline(grid, null).segments;
}

/** Whether block `index` plays a section an earlier block already played. */
export function isRepeatBlock(
  columns: readonly Pick<RemixStructureSegment, "section">[],
  index: number,
): boolean {
  const section = columns[index]?.section;
  return (
    section !== undefined &&
    columns.slice(0, index).some((column) => column.section === section)
  );
}

/** Bold peaks per peaks list and reference level (#2941), kept while the list lives. */
const BOLD_PEAKS_CACHE = new WeakMap<readonly number[], { reference: number; bold: number[] }>();

/**
 * Bolder waveforms per stem (#2941), scaled to the loudest stem so quiet
 * stems still look quiet. Each stem's list is computed once per level.
 */
export function boldStemPeaksFor(stems: readonly LaneStem[]): Map<string, number[]> {
  const reference = loudestPeak(stems.map((stem) => stem.peaks));
  const result = new Map<string, number[]>();
  for (const stem of stems) {
    if (!stem.peaks) continue;
    let cached = BOLD_PEAKS_CACHE.get(stem.peaks);
    if (!cached || cached.reference !== reference) {
      cached = { reference, bold: boldPeaks(stem.peaks, reference) };
      BOLD_PEAKS_CACHE.set(stem.peaks, cached);
    }
    result.set(stem.stemId, cached.bold);
  }
  return result;
}

/** The kind as a note for the ruler's label: "looks like a chorus", or "your outro cue". */
export function kindNote(
  kind: RemixSectionKind | undefined,
  t: Translator<"Remix">,
  fromCue = false,
): string | null {
  if (!kind || kind === "section") return null;
  return t(fromCue ? "lanes.kindCue" : "lanes.kindGuess", { kind });
}

/** A section named in plain words: "bar 9", "the pickup", "the section at 0:32". */
export function sectionPlaceLabel(grid: RemixSectionGrid, section: number): string {
  const label = sectionColumnLabels(grid)[section] ?? String(section + 1);
  if (grid.kind !== "bars") return `the section at ${label}`;
  return label === "Pickup" ? "the pickup" : `bar ${label}`;
}

/**
 * The part of a stem's waveform one block plays (#1899): the peak buckets
 * covering source seconds `startSec..endSec`, with the peaks spread evenly
 * across `sourceSec`. At least one bucket for a non-empty span.
 */
export function slicePeaks(
  peaks: readonly number[],
  sourceSec: number,
  startSec: number,
  endSec: number,
): number[] {
  const count = peaks.length;
  if (count === 0 || !(sourceSec > 0) || !(endSec > startSec)) return [];
  const from = Math.min(
    count - 1,
    Math.max(0, Math.floor((startSec / sourceSec) * count)),
  );
  const to = Math.min(
    count,
    Math.max(from + 1, Math.ceil((endSec / sourceSec) * count)),
  );
  return peaks.slice(from, to);
}

type LaneFxControl = {
  key: keyof RemixFxStem;
  label: string;
  low: string;
  high: string;
  format(value: number): string;
  /** Compact label for the narrow channel strip. */
  short(value: number): string;
};

/** Tone in one word for the strip; the full label is the valuetext. */
function toneWord(tone: number): string {
  const label = formatFxTone(tone);
  return label.split(" ")[0];
}

/** Per-stem effect controls, in plain language (#1897). */
export const LANE_FX_CONTROLS: readonly LaneFxControl[] = [
  { key: "space", label: "Space", low: "Dry", high: "Roomy", format: formatFxAmount, short: formatFxAmount },
  { key: "echo", label: "Echo", low: "None", high: "Lots", format: formatFxAmount, short: formatFxAmount },
  { key: "tone", label: "Tone", low: "Darker", high: "Brighter", format: formatFxTone, short: toneWord },
];

/** Whether a stem has any non-default effect (the FX button's dot). */
export function laneHasFx(fx: RemixFxStem | undefined): boolean {
  if (!fx) return false;
  return LANE_FX_CONTROLS.some(
    (control) =>
      (fx[control.key] ?? REMIX_FX_STEM_RANGES[control.key].default) !==
      REMIX_FX_STEM_RANGES[control.key].default,
  );
}

/**
 * Minimum on-screen width per column, in CSS pixels: room for the label and
 * the "⋯" section menu (#1899).
 */
export const LANE_MIN_SECTION_PX = 40;

/** Section-menu width, for keeping it on screen. */
export const BLOCK_MENU_WIDTH_PX = 192;

/** A leading section shorter than this share of a full section is a pickup. */
const PICKUP_THRESHOLD = 0.75;

const BARS_PER_SECTION = 8;

/**
 * Ruler labels for each section column. Bar grids count bars from the first
 * full 8-bar section (a short leading section is the "Pickup"); time grids
 * label each column with its start time.
 */
export function sectionColumnLabels(grid: RemixSectionGrid): string[] {
  if (grid.kind !== "bars") {
    return grid.sections.map((interval) => sectionStartLabel(interval));
  }
  const first = grid.sections[0];
  const hasPickup =
    first !== undefined &&
    first.endSec - first.startSec < PICKUP_THRESHOLD * grid.sectionSeconds;
  const firstFullIndex = hasPickup ? 1 : 0;
  return grid.sections.map((_, index) =>
    index < firstFullIndex
      ? "Pickup"
      : String(1 + BARS_PER_SECTION * (index - firstFullIndex)),
  );
}

/**
 * The small type line under a stem name (#2949), or null when the name
 * already says it ("Vocals" / "vocals", "Lead Vocal" / "vocals").
 */
export function stemTypeNote(name: string, type: string): string | null {
  const kind = type.trim().toLowerCase();
  if (!kind) return null;
  // Whole words only: "Monkey loop" does not already say "key".
  const tokens = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const words = new Set(tokens(name.toLowerCase()));
  const says = (word: string) =>
    words.has(word) ||
    words.has(`${word}s`) ||
    (word.length > 3 && word.endsWith("s") && words.has(word.slice(0, -1)));
  const kindWords = tokens(kind);
  return kindWords.length > 0 && kindWords.every(says) ? null : type;
}

/**
 * Closed SVG path for a waveform mirrored around the horizontal center line.
 * Peaks are clamped to 0..1; an empty list yields an empty path.
 */
export function peaksToSvgPath(
  peaks: readonly number[],
  width: number,
  height: number,
): string {
  if (peaks.length === 0 || width <= 0 || height <= 0) return "";
  const mid = height / 2;
  const step = width / peaks.length;
  const round = (value: number) => Math.round(value * 100) / 100;
  const amplitude = peaks.map((peak) =>
    Number.isFinite(peak) ? Math.min(1, Math.max(0, peak)) * mid : 0,
  );
  const xs = amplitude.map((_, index) => round((index + 0.5) * step));
  const top = amplitude.map(
    (amp, index) => `L${xs[index]} ${round(mid - amp)}`,
  );
  const bottom = amplitude
    .map((amp, index) => `L${xs[index]} ${round(mid + amp)}`)
    .reverse();
  return [
    `M0 ${round(mid)}`,
    ...top,
    `L${round(width)} ${round(mid)}`,
    ...bottom,
    "Z",
  ].join(" ");
}

/**
 * Waveform buckets for a looped take drawn across one span (#1901): the
 * loop's peaks repeated `spanSec / loopSec` times, cut where the span ends.
 * At most `maxBuckets` buckets (the loop is subsampled to fit).
 */
export function tilePeaks(
  peaks: readonly number[],
  spanSec: number,
  loopSec: number,
  maxBuckets = 400,
): number[] {
  if (peaks.length === 0 || !(spanSec > 0) || !(loopSec > 0)) return [];
  const exact = (peaks.length * spanSec) / loopSec;
  const count = Math.max(1, Math.min(maxBuckets, Math.round(exact)));
  const out = new Array<number>(count);
  for (let index = 0; index < count; index += 1) {
    const sec = ((index + 0.5) / count) * spanSec;
    const phase = (sec % loopSec) / loopSec;
    out[index] = peaks[Math.min(peaks.length - 1, Math.floor(phase * peaks.length))];
  }
  return out;
}

/** Normalized working mask: a copy of `sections`, or all-on when absent/stale. */
export function sectionMask(
  sections: boolean[] | null,
  count: number,
): boolean[] {
  return sections && sections.length === count
    ? [...sections]
    : new Array<boolean>(count).fill(true);
}

/** Persisted form of a mask: null when every section is on. */
export function normalizeSections(mask: boolean[]): boolean[] | null {
  return mask.every(Boolean) ? null : [...mask];
}

/** Set one section of a stem's mask; returns the normalized result. */
export function applyPaint(
  sections: boolean[] | null,
  count: number,
  index: number,
  value: boolean,
): boolean[] | null {
  const mask = sectionMask(sections, count);
  if (index >= 0 && index < count) mask[index] = value;
  return normalizeSections(mask);
}

/** Timeline length: the explicit duration, else the grid's, else unknown. */
export function timelineSeconds(
  durationSec: number | null,
  grid: RemixSectionGrid | null,
): number | null {
  for (const candidate of [durationSec, grid?.durationSeconds ?? null]) {
    if (candidate !== null && Number.isFinite(candidate) && candidate > 0) {
      return candidate;
    }
  }
  return null;
}

export function formatGainDb(gainDb: number): string {
  return `${gainDb > 0 ? "+" : ""}${gainDb.toFixed(1)} dB`;
}

export function fractionOf(sec: number, totalSec: number): number {
  if (!Number.isFinite(sec) || totalSec <= 0) return 0;
  return Math.min(1, Math.max(0, sec / totalSec));
}

export function percent(sec: number, totalSec: number): string {
  return `${fractionOf(sec, totalSec) * 100}%`;
}

/** Hatching for OFF cells so they read as "cut", not just darker. */
export const OFF_CELL_STYLE = {
  backgroundImage:
    "repeating-linear-gradient(135deg, rgba(161, 161, 170, 0.16) 0 2px, transparent 2px 7px)",
};

/** Channel-strip width; the playhead overlay offsets by the same amount. */
export const STRIP_WIDTH = "w-40 sm:w-60";
export const STRIP_OFFSET = "left-40 sm:left-60";

export type PaintState = { stemId: string; value: boolean; mask: boolean[] };

export type OpenBlockMenu = {
  index: number;
  top: number;
  left: number;
  focus: "first" | "last";
};

/** A copy of `set` with `value` toggled. */
export function toggleInSet(
  set: ReadonlySet<string>,
  value: string,
): ReadonlySet<string> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}
