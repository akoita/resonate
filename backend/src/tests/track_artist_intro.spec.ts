import {
  baseMimeType,
  buildIntroDecodeArgs,
  buildIntroEncodeArgs,
  checkIntroDuration,
  isAcceptedIntroMimeType,
  isOwnVoiceConfirmed,
  ownerTrackIntroView,
  TRACK_INTRO_SAMPLE_RATE,
} from "../modules/catalog/track_artist_intro";

const pcmBytes = (ms: number) => Math.round((ms / 1000) * TRACK_INTRO_SAMPLE_RATE) * 2;

describe("artist intro checks (#2795)", () => {
  it("accepts recorder and common audio types, with codec parameters", () => {
    expect(baseMimeType("audio/webm;codecs=opus")).toBe("audio/webm");
    for (const type of ["audio/webm;codecs=opus", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "AUDIO/X-M4A"]) {
      expect(isAcceptedIntroMimeType(type)).toBe(true);
    }
    for (const type of ["video/mp4", "image/png", "application/octet-stream", "", null, undefined]) {
      expect(isAcceptedIntroMimeType(type)).toBe(false);
    }
  });

  it("takes only an explicit own-voice confirmation", () => {
    expect(isOwnVoiceConfirmed(true)).toBe(true);
    expect(isOwnVoiceConfirmed("true")).toBe(true);
    for (const value of [false, "false", "1", "yes", 1, undefined, null, ""]) expect(isOwnVoiceConfirmed(value)).toBe(false);
  });

  it("measures 5 to 20 seconds from the decoded audio, with a little slack at the end", () => {
    expect(checkIntroDuration(pcmBytes(4_900)).ok).toBe(false);
    expect(checkIntroDuration(pcmBytes(5_000))).toEqual({ ok: true, durationMs: 5_000 });
    expect(checkIntroDuration(pcmBytes(20_400))).toEqual({ ok: true, durationMs: 20_000 });
    expect(checkIntroDuration(pcmBytes(20_600)).ok).toBe(false);
  });

  it("decodes with a time limit and keeps nothing of the upload but audio", () => {
    const decode = buildIntroDecodeArgs("/tmp/in", "/tmp/out.pcm");
    expect(decode).toEqual(expect.arrayContaining(["-nostdin", "-t", "25", "-vn", "-f", "s16le"]));
    const encode = buildIntroEncodeArgs("/tmp/out.pcm", "/tmp/out.mp3");
    expect(encode).toEqual(expect.arrayContaining(["-map_metadata", "-1", "-c:a", "libmp3lame", "-t", "20"]));
  });

  it("shows owners only known statuses", () => {
    const updatedAt = new Date("2026-12-01T10:00:00Z");
    expect(ownerTrackIntroView({ status: "removed", durationMs: 8000, updatedAt })).toEqual({
      status: "removed",
      durationMs: 8000,
      updatedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(ownerTrackIntroView({ status: "odd", durationMs: 8000, updatedAt }).status).toBe("active");
  });
});
