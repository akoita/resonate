/**
 * Audio fingerprint similarity (#3010).
 *
 * A Chromaprint raw fingerprint is a list of 32-bit sub-fingerprints, about
 * eight per second of audio. Two encodings of the same recording give lists
 * that differ in a few bits, and a trimmed copy gives the same list shifted.
 * Comparing a hash of the whole list only finds byte-identical fingerprints;
 * this compares the lists themselves: for each offset within a window, the
 * share of differing bits over the overlap (the bit error rate). Unrelated
 * audio sits near 0.5; the same recording, re-encoded, well under 0.2.
 *
 * Pure: no Nest, no Prisma.
 */

/** Sub-fingerprints per second of audio, as Chromaprint produces them. */
export const FRAMES_PER_SECOND = 8;
/** Largest shift tried, in frames (about 15 seconds trimmed or added at the start). */
export const DEFAULT_MAX_OFFSET_FRAMES = 15 * FRAMES_PER_SECOND;
/** Fewest overlapping frames a comparison needs (about 10 seconds). */
export const MIN_OVERLAP_FRAMES = 10 * FRAMES_PER_SECOND;
/** At or under this bit error rate, the audio is treated as the same recording. */
export const SAME_RECORDING_MAX_BER = 0.2;

export interface FingerprintComparison {
  /** Share of differing bits at the best offset, 0 (identical) to 1. */
  bitErrorRate: number;
  /** Frames compared at the best offset. */
  overlapFrames: number;
  /** Shift of `b` against `a`, in frames, at the best offset. */
  offsetFrames: number;
}

/** Parses "123,-456,..." (fpcalc -raw) into unsigned 32-bit values; drops anything malformed. */
export function parseRawFingerprint(raw: string | null | undefined): Uint32Array {
  if (!raw) return new Uint32Array(0);
  const values: number[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!/^-?\d+$/.test(trimmed)) continue;
    values.push(Number(trimmed) >>> 0);
  }
  return Uint32Array.from(values);
}

function popcount32(value: number): number {
  let v = value - ((value >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Best alignment of two fingerprints within `maxOffsetFrames`. Returns null
 * when no offset overlaps by at least `minOverlapFrames` (one of them is too
 * short to judge).
 */
export function compareFingerprints(
  a: Uint32Array,
  b: Uint32Array,
  options: { maxOffsetFrames?: number; minOverlapFrames?: number } = {},
): FingerprintComparison | null {
  const maxOffset = options.maxOffsetFrames ?? DEFAULT_MAX_OFFSET_FRAMES;
  const minOverlap = Math.max(1, options.minOverlapFrames ?? MIN_OVERLAP_FRAMES);
  let best: FingerprintComparison | null = null;
  for (let offset = -maxOffset; offset <= maxOffset; offset += 1) {
    const startA = Math.max(0, offset);
    const startB = Math.max(0, -offset);
    const overlap = Math.min(a.length - startA, b.length - startB);
    if (overlap < minOverlap) continue;
    let differing = 0;
    for (let i = 0; i < overlap; i += 1) {
      differing += popcount32((a[startA + i] ^ b[startB + i]) >>> 0);
    }
    const bitErrorRate = differing / (overlap * 32);
    if (!best || bitErrorRate < best.bitErrorRate) {
      best = { bitErrorRate, overlapFrames: overlap, offsetFrames: offset };
      if (bitErrorRate === 0) break;
    }
  }
  return best;
}

/** True when the comparison says both fingerprints come from the same recording. */
export function isSameRecording(comparison: FingerprintComparison | null): boolean {
  return comparison !== null && comparison.bitErrorRate <= SAME_RECORDING_MAX_BER;
}

/**
 * Durations close enough to compare: within 10% or 20 seconds, whichever is
 * larger, so edits and trims still meet their source.
 */
export function durationWindow(durationSeconds: number): { min: number; max: number } {
  const slack = Math.max(20, durationSeconds * 0.1);
  return { min: Math.max(0, durationSeconds - slack), max: durationSeconds + slack };
}

/** Every how many frames the quick first pass samples. */
const PREFILTER_STRIDE = 8;
/** A sampled bit error rate above this rules an offset out before the full pass. */
const PREFILTER_MAX_BER = 0.35;

/**
 * Whether `b` is the same recording as `a`, at any offset within the window.
 * Cheaper than `compareFingerprints` for the yes/no question: each offset is
 * first checked on every eighth frame, and the full pass stops as soon as the
 * offset can no longer reach the threshold. Returns the first offset that
 * qualifies, or null.
 */
export function findSameRecording(
  a: Uint32Array,
  b: Uint32Array,
  options: { maxOffsetFrames?: number; minOverlapFrames?: number; maxBitErrorRate?: number } = {},
): FingerprintComparison | null {
  const maxOffset = options.maxOffsetFrames ?? DEFAULT_MAX_OFFSET_FRAMES;
  const minOverlap = Math.max(1, options.minOverlapFrames ?? MIN_OVERLAP_FRAMES);
  const maxBer = options.maxBitErrorRate ?? SAME_RECORDING_MAX_BER;
  for (let offset = -maxOffset; offset <= maxOffset; offset += 1) {
    const startA = Math.max(0, offset);
    const startB = Math.max(0, -offset);
    const overlap = Math.min(a.length - startA, b.length - startB);
    if (overlap < minOverlap) continue;

    let sampledDiffering = 0;
    let sampled = 0;
    for (let i = 0; i < overlap; i += PREFILTER_STRIDE) {
      sampledDiffering += popcount32((a[startA + i] ^ b[startB + i]) >>> 0);
      sampled += 1;
    }
    if (sampledDiffering / (sampled * 32) > PREFILTER_MAX_BER) continue;

    const budget = maxBer * overlap * 32;
    let differing = 0;
    let i = 0;
    for (; i < overlap && differing <= budget; i += 1) {
      differing += popcount32((a[startA + i] ^ b[startB + i]) >>> 0);
    }
    if (i === overlap && differing <= budget) {
      return { bitErrorRate: differing / (overlap * 32), overlapFrames: overlap, offsetFrames: offset };
    }
  }
  return null;
}
