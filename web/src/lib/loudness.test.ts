import { describe, expect, it } from "vitest";
import { mixCurve, waveformBars } from "./loudness";

const encode = (values: number[]) => btoa(String.fromCharCode(...values));

describe("loudness curves (#3033)", () => {
  it("prefers the full mix, and otherwise takes the loudest part at each step", () => {
    expect([...mixCurve({ hz: 20, parts: { vocals: encode([9]), original: encode([1, 2]) } })!]).toEqual([1, 2]);
    expect([...mixCurve({ hz: 20, parts: { vocals: encode([0, 200]), drums: encode([90, 10, 30]) } })!]).toEqual([90, 200, 30]);
    expect(mixCurve({ hz: 20, parts: {} })).toBeNull();
    expect(mixCurve(null)).toBeNull();
  });

  it("draws the song's own shape: quiet intro low, loudest part full, silence flat", () => {
    const curve = Uint8Array.from([...Array(100).fill(150), ...Array(100).fill(230), ...Array(100).fill(180)]);
    const bars = waveformBars(curve, 30);
    expect(bars).toHaveLength(30);
    expect(bars[0]).toBe(0);
    expect(bars[15]).toBe(1);
    expect(bars[25]).toBeGreaterThan(0);
    expect(bars[25]).toBeLessThan(0.5);
    expect(waveformBars(new Uint8Array(50), 4)).toEqual([0, 0, 0, 0]);
    expect(waveformBars(new Uint8Array(0), 4)).toEqual([]);
  });

  it("copes with a song shorter than its bars", () => {
    expect(waveformBars(Uint8Array.from([100, 200]), 6).every(Number.isFinite)).toBe(true);
  });
});
