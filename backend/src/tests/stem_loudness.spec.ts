import { LOUDNESS_HZ, loudnessCurve } from "../modules/catalog/stem_loudness.service";

/** Seconds of a steady tone at `level` (0 to 1), as 16-bit mono PCM at 8 kHz. */
const tone = (seconds: number, level: number) => {
  const pcm = Buffer.alloc(seconds * 8000 * 2);
  for (let index = 0; index < pcm.length / 2; index += 1) {
    pcm.writeInt16LE(Math.round(Math.sin(index / 3) * level * 32767), index * 2);
  }
  return pcm;
};

describe("loudnessCurve (#3033)", () => {
  it("is zero in silence and follows the level", () => {
    const curve = loudnessCurve(Buffer.concat([tone(1, 0), tone(1, 0.1), tone(1, 1), tone(1, 0)]));
    expect(curve).toHaveLength(4 * LOUDNESS_HZ);
    const second = (index: number) => [...curve.subarray(index * LOUDNESS_HZ, (index + 1) * LOUDNESS_HZ)];
    expect(Math.max(...second(0), ...second(3))).toBe(0);
    expect(Math.min(...second(1))).toBeGreaterThan(120);
    expect(Math.min(...second(2))).toBeGreaterThan(Math.max(...second(1)) + 60);
  });

  it("keeps the last short step and answers nothing for no audio", () => {
    expect(loudnessCurve(tone(1, 0.5).subarray(0, 8000 * 2 - 200))).toHaveLength(LOUDNESS_HZ);
    expect(loudnessCurve(Buffer.alloc(0))).toHaveLength(0);
  });
});
