/**
 * Section kinds for the Remix Studio arrangement (#2941): intro, verse,
 * chorus, drop, bridge and outro, guessed on the device from how loud each
 * section is in the stems' waveforms. There is no structure detector yet, so
 * the studio labels these as a guess; the artist's intro and outro cues win.
 */

export type RemixSectionKind =
  | "intro"
  | "verse"
  | "chorus"
  | "drop"
  | "bridge"
  | "outro"
  | "section";

export const REMIX_SECTION_KIND_LABELS: Record<RemixSectionKind, string> = {
  intro: "Intro",
  verse: "Verse",
  chorus: "Chorus",
  drop: "Drop",
  bridge: "Bridge",
  outro: "Outro",
  section: "Section",
};

/** Legend order. */
export const REMIX_SECTION_KINDS: readonly RemixSectionKind[] = [
  "intro",
  "verse",
  "chorus",
  "drop",
  "bridge",
  "outro",
  "section",
];

/**
 * Tailwind classes per kind, spelled out so the build keeps them. `cell` is
 * an "on" lane cell, `bar` the ruler's colour bar, `swatch` the legend dot.
 */
export const REMIX_SECTION_KIND_STYLES: Record<
  RemixSectionKind,
  { cell: string; bar: string; swatch: string; text: string }
> = {
  intro: {
    cell: "bg-sky-500/30 border-sky-400/60 hover:bg-sky-500/40",
    bar: "bg-sky-400",
    swatch: "bg-sky-400",
    text: "text-sky-200",
  },
  verse: {
    cell: "bg-indigo-500/30 border-indigo-400/60 hover:bg-indigo-500/40",
    bar: "bg-indigo-400",
    swatch: "bg-indigo-400",
    text: "text-indigo-200",
  },
  chorus: {
    cell: "bg-pink-500/30 border-pink-400/60 hover:bg-pink-500/40",
    bar: "bg-pink-400",
    swatch: "bg-pink-400",
    text: "text-pink-200",
  },
  drop: {
    cell: "bg-orange-500/30 border-orange-400/60 hover:bg-orange-500/40",
    bar: "bg-orange-400",
    swatch: "bg-orange-400",
    text: "text-orange-200",
  },
  bridge: {
    cell: "bg-emerald-500/30 border-emerald-400/60 hover:bg-emerald-500/40",
    bar: "bg-emerald-400",
    swatch: "bg-emerald-400",
    text: "text-emerald-200",
  },
  outro: {
    cell: "bg-yellow-500/25 border-yellow-300/60 hover:bg-yellow-500/35",
    bar: "bg-yellow-300",
    swatch: "bg-yellow-300",
    text: "text-yellow-100",
  },
  section: {
    cell: "bg-purple-500/30 border-purple-400/60 hover:bg-purple-500/40",
    bar: "bg-purple-400",
    swatch: "bg-purple-400",
    text: "text-zinc-300",
  },
};

export type SectionInterval = { startSec: number; endSec: number };

export type SectionKindStem = {
  /** The stem type (`vocals`, `drums`, …); case does not matter. */
  type: string;
  /** Waveform peaks 0..1 spread evenly over `durationSeconds`; null = not loaded. */
  peaks: readonly number[] | null;
};

/** Below this share of the loudest section, a section is quiet. */
const QUIET = 0.6;
/** At or above this share of the loudest section, a section is a peak. */
const LOUD = 0.85;
/** Below this share of a section's level, the vocals sit out. */
const VOCALS_OUT_SHARE = 0.15;
/** Sections closer than this in loudness read as a flat track. */
const FLAT_SPREAD = 0.15;

/** Mean peak of `peaks` over `startSec..endSec`; null when nothing covers it. */
export function meanPeak(
  peaks: readonly number[],
  durationSeconds: number,
  { startSec, endSec }: SectionInterval,
): number | null {
  const count = peaks.length;
  if (count === 0 || !(durationSeconds > 0) || !(endSec > startSec)) return null;
  const from = Math.max(0, Math.floor((startSec / durationSeconds) * count));
  const to = Math.min(count, Math.max(from + 1, Math.ceil((endSec / durationSeconds) * count)));
  if (from >= count) return null;
  let sum = 0;
  for (let index = from; index < to; index += 1) {
    const peak = peaks[index];
    sum += Number.isFinite(peak) ? Math.min(1, Math.max(0, peak)) : 0;
  }
  return sum / (to - from);
}

function stemEnergy(
  stems: readonly SectionKindStem[],
  durationSeconds: number,
  sections: readonly SectionInterval[],
): number[] | null {
  // Wait for every stem, so the names don't change as waveforms arrive.
  if (stems.length === 0 || stems.some((stem) => stem.peaks === null)) return null;
  const loaded = stems.filter((stem) => stem.peaks && stem.peaks.length > 0);
  if (loaded.length === 0) return null;
  return sections.map((section) =>
    loaded.reduce(
      (sum, stem) => sum + (meanPeak(stem.peaks ?? [], durationSeconds, section) ?? 0),
      0,
    ),
  );
}

function relative(values: number[]): number[] {
  const max = Math.max(...values);
  return max > 0 ? values.map((value) => value / max) : values.map(() => 0);
}

/**
 * Guesses each section's kind from the stems' loudness (#2941). Quiet
 * opening sections are the intro and quiet closing ones the outro; the
 * loudest sections are the chorus, or the drop when the drums carry them and
 * the vocals sit out; a quiet dip after the first chorus is the bridge; the
 * rest are verses. A flat track, a track with fewer than three sections or
 * one without loaded waveforms stays "section" throughout.
 */
export function guessSectionKinds(input: {
  sections: readonly SectionInterval[];
  durationSeconds: number;
  stems: readonly SectionKindStem[];
}): RemixSectionKind[] {
  const { sections, durationSeconds, stems } = input;
  const count = sections.length;
  const fallback = sections.map((): RemixSectionKind => "section");
  if (count < 3) return fallback;
  const total = stemEnergy(stems, durationSeconds, sections);
  if (!total) return fallback;
  const rel = relative(total);
  if (Math.max(...rel) - Math.min(...rel) < FLAT_SPREAD) return fallback;

  const isType = (pattern: RegExp) => (stem: SectionKindStem) => pattern.test(stem.type);
  const drumStems = stems.filter(isType(/drum|perc/i));
  const vocalStems = stems.filter(isType(/vocal|voice/i));
  const drums = drumStems.length > 0 ? stemEnergy(drumStems, durationSeconds, sections) : null;
  const vocals = vocalStems.length > 0 ? stemEnergy(vocalStems, durationSeconds, sections) : null;
  const drumsRel = drums ? relative(drums) : null;
  // Vocal presence against the whole mix, so bleed in a vocals stem of an
  // instrumental doesn't count as singing.
  const vocalShare = vocals ? vocals.map((value, index) => (total[index] > 0 ? value / total[index] : 0)) : null;

  const kinds: RemixSectionKind[] = sections.map(() => "verse");
  const edgeLimit = Math.max(1, Math.floor(count / 4));

  let introEnd = 0;
  while (introEnd < edgeLimit && rel[introEnd] < QUIET) {
    kinds[introEnd] = "intro";
    introEnd += 1;
  }
  let outroStart = count;
  while (count - outroStart < edgeLimit && outroStart - 1 >= introEnd && rel[outroStart - 1] < QUIET) {
    outroStart -= 1;
    kinds[outroStart] = "outro";
  }

  let firstPeak = -1;
  for (let index = introEnd; index < outroStart; index += 1) {
    if (rel[index] < LOUD) continue;
    if (firstPeak < 0) firstPeak = index;
    const drumHeavy = drumsRel ? drumsRel[index] >= LOUD : false;
    const vocalsOut = vocalShare ? vocalShare[index] < VOCALS_OUT_SHARE : true;
    kinds[index] = drumHeavy && vocalsOut ? "drop" : "chorus";
  }

  if (firstPeak >= 0) {
    const half = count / 2;
    for (let index = Math.max(firstPeak + 1, Math.ceil(half)); index < outroStart - 1; index += 1) {
      if (kinds[index] !== "verse" || rel[index] >= QUIET) continue;
      const peakAfter = kinds.slice(index + 1, outroStart).some((kind) => kind === "chorus" || kind === "drop");
      if (peakAfter) {
        kinds[index] = "bridge";
        break;
      }
    }
  }
  return kinds;
}

/** Whether two spans overlap by more than half of `span`. */
function mostlyInside(span: SectionInterval, cue: SectionInterval): boolean {
  const overlap = Math.min(span.endSec, cue.endSec) - Math.max(span.startSec, cue.startSec);
  return overlap > (span.endSec - span.startSec) / 2;
}

/**
 * Kinds per lane column (timeline block): the guess for the block's source
 * section, unless the artist's intro or outro cue covers most of the block
 * (#2941). Cue spans and columns are both in timeline seconds.
 */
export function columnCueKinds(
  columns: readonly { outStartSec: number; outEndSec: number }[],
  cues?: { intro: SectionInterval | null; outro: SectionInterval | null } | null,
): (RemixSectionKind | null)[] {
  return columns.map((column) => {
    const span = { startSec: column.outStartSec, endSec: column.outEndSec };
    if (cues?.intro && mostlyInside(span, cues.intro)) return "intro";
    if (cues?.outro && mostlyInside(span, cues.outro)) return "outro";
    return null;
  });
}

export function columnSectionKinds(
  columns: readonly { section: number; outStartSec: number; outEndSec: number }[],
  sectionKinds: readonly RemixSectionKind[],
  cues?: { intro: SectionInterval | null; outro: SectionInterval | null } | null,
): RemixSectionKind[] {
  const fromCues = columnCueKinds(columns, cues);
  return columns.map(
    (column, index) => fromCues[index] ?? sectionKinds[column.section] ?? "section",
  );
}

/**
 * Peaks scaled for a bolder waveform (#2941): normalized to `reference`
 * (the loudest peak across the session's stems, so a quiet stem still looks
 * quiet; its own loudest peak when absent), then lifted (a 0.7 power).
 */
export function boldPeaks(peaks: readonly number[], reference?: number): number[] {
  let max = reference ?? 0;
  if (reference === undefined) {
    for (const peak of peaks) if (Number.isFinite(peak) && peak > max) max = peak;
  }
  if (!(max > 0)) return peaks.map(() => 0);
  return peaks.map((peak) =>
    Number.isFinite(peak) && peak > 0 ? Math.pow(Math.min(1, peak / max), 0.7) : 0,
  );
}

/** The loudest finite peak across several peak lists; 0 when none. */
export function loudestPeak(lists: readonly (readonly number[] | null)[]): number {
  let max = 0;
  for (const list of lists) {
    if (!list) continue;
    for (const peak of list) if (Number.isFinite(peak) && peak > max) max = peak;
  }
  return max;
}
