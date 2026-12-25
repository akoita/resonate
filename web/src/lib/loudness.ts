/** Loudness curves (#3033): the measured shape of a song, for drawing it without its audio. */

export interface TrackLoudness {
  /** Steps per second. */
  hz: number;
  /** Stem type to its curve, base64: one byte per step, 0 silence to 255 full scale. */
  parts: Record<string, string>;
}

export function decodeCurve(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

const FULL_MIX = ["original", "master"];

/** The curve of the whole song: its full mix, or the loudest stem at each step. */
export function mixCurve(loudness: TrackLoudness | null | undefined): Uint8Array | null {
  if (!loudness) return null;
  const full = FULL_MIX.map((type) => loudness.parts[type]).find(Boolean);
  if (full) return decodeCurve(full);
  const curves = Object.values(loudness.parts).map(decodeCurve);
  if (curves.length === 0) return null;
  const mix = new Uint8Array(Math.max(...curves.map((curve) => curve.length)));
  for (const curve of curves) curve.forEach((value, index) => (mix[index] = Math.max(mix[index], value)));
  return mix;
}

/**
 * The song as `count` bar heights from 0 to 1. Heights are relative to the
 * song's own quiet and loud parts, so a quiet song still has a shape.
 */
export function waveformBars(curve: Uint8Array, count: number): number[] {
  if (curve.length === 0) return [];
  const means = Array.from({ length: count }, (_, bar) => {
    const start = Math.floor((bar * curve.length) / count);
    const end = Math.max(start + 1, Math.floor(((bar + 1) * curve.length) / count));
    let sum = 0;
    for (let index = start; index < end; index += 1) sum += curve[index] ?? 0;
    return sum / (end - start);
  });
  const loudest = Math.max(...means);
  if (loudest === 0) return means;
  // Decibels hug the top of the scale; measure from just under the quiet parts instead,
  // and stretch the difference so a breakdown can be seen.
  const sorted = [...means].sort((a, b) => a - b);
  const floor = Math.min(sorted[Math.floor(count * 0.05)], loudest * 0.75);
  return means.map((value) => Math.max(0, (value - floor) / (loudest - floor)) ** 1.7);
}
