import {
  buildReferenceFixturePcmWav,
  compositeIsolatedAccompaniment,
  computeLevelMatchGainDb,
  encodePcm16Wav,
  parsePcm16Wav,
  verifyUnchangedSamplesOutsideEditFades,
} from "../modules/remix/lyria4-sample-preservation";
import { buildSimulatedPcmWav } from "../modules/remix/lyria4-accompaniment.adapter";

describe("Lyria 4 sample preservation & level matching (#2980)", () => {
  it("preserves every sample bit-exact outside the faded edit window", () => {
    const sampleRate = 16000;
    const channels = 2;
    const source = buildReferenceFixturePcmWav(12, "a".repeat(64), sampleRate, channels);
    const part = buildSimulatedPcmWav(4, "b".repeat(64), sampleRate, channels);

    const composite = compositeIsolatedAccompaniment(source, part, {
      startSeconds: 3,
      durationSeconds: 4,
      fadeSeconds: 0.05,
    });

    const report = verifyUnchangedSamplesOutsideEditFades(source, composite, {
      startSeconds: 3,
      durationSeconds: 4,
      fadeSeconds: 0.05,
    });

    expect(report.intact).toBe(true);
    expect(report.mismatchedSamples).toBe(0);
    expect(report.firstMismatchSampleIndex).toBeNull();
    expect(report.checkedSamples).toBeGreaterThan(sampleRate * channels * 7);
    expect(report.compositeSha256).not.toBe(report.sourceSha256);
  });

  it("detects even a single-sample mutation outside edit fades", () => {
    const sampleRate = 8000;
    const channels = 1;
    const source = buildReferenceFixturePcmWav(6, "c".repeat(64), sampleRate, channels);
    const part = buildSimulatedPcmWav(2, "d".repeat(64), sampleRate, channels);

    const composite = compositeIsolatedAccompaniment(source, part, {
      startSeconds: 2,
      durationSeconds: 2,
      fadeSeconds: 0.02,
    });

    // Mutate sample at frame 100 (0.0125s, strictly before the 2.0s edit window).
    const parsed = parsePcm16Wav(composite);
    parsed.samples[100] = parsed.samples[100] === 0 ? 1 : 0;
    const tampered = encodePcm16Wav(parsed.samples, parsed.sampleRate, parsed.channels);

    const report = verifyUnchangedSamplesOutsideEditFades(source, tampered, {
      startSeconds: 2,
      durationSeconds: 2,
      fadeSeconds: 0.02,
    });

    expect(report.intact).toBe(false);
    expect(report.mismatchedSamples).toBe(1);
    expect(report.firstMismatchSampleIndex).toBe(100);
  });

  it("computes clamped dB trim for level-matched A/B audition", () => {
    const quiet = new Int16Array(1600).fill(500);
    const loud = new Int16Array(1600).fill(2000);

    const trimQuietToLoud = computeLevelMatchGainDb(loud, quiet, {
      startFrame: 0,
      endFrame: 1600,
      channels: 1,
    });
    const trimLoudToQuiet = computeLevelMatchGainDb(quiet, loud, {
      startFrame: 0,
      endFrame: 1600,
      channels: 1,
    });

    // 4x amplitude difference = ~12.04 dB, clamped to +/-12 dB.
    expect(trimQuietToLoud).toBe(12);
    expect(trimLoudToQuiet).toBe(-12);
  });
});
