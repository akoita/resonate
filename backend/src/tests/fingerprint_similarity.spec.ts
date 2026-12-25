/**
 * Audio fingerprint similarity (#3010): re-encoded, trimmed and unrelated
 * audio, and what a set of matches means for an upload.
 */
import {
  compareFingerprints,
  findSameRecording,
  durationWindow,
  isSameRecording,
  parseRawFingerprint,
} from "../modules/fingerprint/fingerprint-similarity";
import { type AudioMatch, decideOnMatches } from "../modules/fingerprint/fingerprint.service";

/** Deterministic pseudo-random 32-bit values (xorshift). */
function randomFrames(count: number, seed: number): Uint32Array {
  let state = seed >>> 0 || 1;
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out[i] = state;
  }
  return out;
}

/** Flips about `share` of the bits, like a lossy re-encode does. */
function withNoise(frames: Uint32Array, share: number, seed: number): Uint32Array {
  const noise = randomFrames(frames.length * 32, seed);
  const out = Uint32Array.from(frames);
  for (let i = 0; i < out.length; i += 1) {
    for (let bit = 0; bit < 32; bit += 1) {
      if (noise[i * 32 + bit] / 0xffffffff < share) out[i] = (out[i] ^ (1 << bit)) >>> 0;
    }
  }
  return out;
}

describe("fingerprint similarity (#3010)", () => {
  const song = randomFrames(1200, 7);

  it("parses fpcalc raw output, including negative values, and skips junk", () => {
    expect(Array.from(parseRawFingerprint("1,-1, 3,x,"))).toEqual([1, 0xffffffff, 3]);
    expect(parseRawFingerprint("").length).toBe(0);
    expect(parseRawFingerprint(null).length).toBe(0);
  });

  it("finds identical audio", () => {
    expect(compareFingerprints(song, Uint32Array.from(song))).toMatchObject({ bitErrorRate: 0, offsetFrames: 0 });
  });

  it("finds a re-encoded copy that a hash would miss", () => {
    const comparison = compareFingerprints(song, withNoise(song, 0.08, 11));
    expect(comparison!.bitErrorRate).toBeGreaterThan(0.03);
    expect(isSameRecording(comparison)).toBe(true);
  });

  it("finds a copy with seconds trimmed from the start", () => {
    const trimmed = withNoise(song.slice(40), 0.05, 3);
    const comparison = compareFingerprints(song, trimmed);
    expect(comparison!.offsetFrames).toBe(40);
    expect(isSameRecording(comparison)).toBe(true);
  });

  it("does not match different audio", () => {
    const comparison = compareFingerprints(song, randomFrames(1200, 99));
    expect(comparison!.bitErrorRate).toBeGreaterThan(0.4);
    expect(isSameRecording(comparison)).toBe(false);
  });

  it("does not judge fingerprints too short to compare", () => {
    expect(compareFingerprints(song, song.slice(0, 20))).toBeNull();
    expect(isSameRecording(null)).toBe(false);
  });

  it("compares tracks of close durations only", () => {
    expect(durationWindow(180)).toEqual({ min: 160, max: 200 });
    expect(durationWindow(600)).toEqual({ min: 540, max: 660 });
    expect(durationWindow(5).min).toBe(0);
  });
});

describe("what audio matches mean for an upload (#3010)", () => {
  const match = (overrides: Partial<AudioMatch>): AudioMatch => ({
    trackId: "t",
    artistId: "other",
    artistName: "Other",
    removed: false,
    bitErrorRate: 0.1,
    ...overrides,
  });

  it("passes an upload with no match", () => {
    expect(decideOnMatches([], "me")).toEqual({ quarantine: false });
  });

  it("only warns when the matches are the uploader's own tracks", () => {
    expect(decideOnMatches([match({ artistId: "me" })], "me")).toEqual({ quarantine: false });
  });

  it("holds an upload that matches another artist's track", () => {
    expect(decideOnMatches([match({ artistName: "Ada" })], "me")).toMatchObject({
      quarantine: true,
      stayDown: false,
      reason: expect.stringContaining("Ada"),
    });
  });

  it("keeps a removed work down, even for the same artist", () => {
    expect(decideOnMatches([match({ artistId: "me", removed: true })], "me")).toMatchObject({
      quarantine: true,
      stayDown: true,
    });
  });

  it("finds the same recording quickly, and agrees with the full comparison", () => {
    const song = randomFrames(1200, 5);
    expect(findSameRecording(song, withNoise(song, 0.08, 11))).not.toBeNull();
    expect(findSameRecording(song, song.slice(40))).toMatchObject({ offsetFrames: 40 });
    expect(findSameRecording(song, randomFrames(1200, 99))).toBeNull();
  });
});
