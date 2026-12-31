/** When a play counts (#3012): the server's clock, the listener's progress and the daily cap. */
import {
  COUNTED_PLAY_SECONDS,
  dailyRepeatCap,
  decidePlay,
  PLAY_TOKEN_TTL_MS,
  requiredSecondsFor,
} from "../modules/plays/play-counting.policy";

const issuedAt = new Date("2026-12-17T10:00:00Z");
const after = (seconds: number) => new Date(issuedAt.getTime() + seconds * 1000);
const base = { issuedAt, requiredSeconds: 30, listenedSeconds: 31, countedTodayForTrack: 0, dailyRepeatCap: 10 };

describe("play counting policy (#3012)", () => {
  it("needs 30 seconds, or the whole of a shorter track", () => {
    expect(requiredSecondsFor(200)).toBe(COUNTED_PLAY_SECONDS);
    expect(requiredSecondsFor(12.7)).toBe(12);
    expect(requiredSecondsFor(0.4)).toBe(1);
    expect(requiredSecondsFor(null)).toBe(30);
    expect(requiredSecondsFor(Number.NaN)).toBe(30);
  });

  it("counts a play that lasted 30 seconds on the server's clock", () => {
    expect(decidePlay({ ...base, finishedAt: after(31) })).toEqual({ counted: true });
  });

  it("allows a little clock slack, no more", () => {
    expect(decidePlay({ ...base, finishedAt: after(28.5) })).toEqual({ counted: true });
    expect(decidePlay({ ...base, finishedAt: after(20) })).toEqual({ counted: false, reason: "too_short" });
  });

  it("does not count when the listener says they stopped early, whatever the clock says", () => {
    expect(decidePlay({ ...base, finishedAt: after(300), listenedSeconds: 12 })).toEqual({ counted: false, reason: "too_short" });
    expect(decidePlay({ ...base, finishedAt: after(300), listenedSeconds: Number.NaN })).toMatchObject({ counted: false });
  });

  it("refuses a token older than a day", () => {
    expect(decidePlay({ ...base, finishedAt: new Date(issuedAt.getTime() + PLAY_TOKEN_TTL_MS + 1) })).toEqual({
      counted: false,
      reason: "expired",
    });
  });

  it("stops counting a track for a listener at the daily cap", () => {
    expect(decidePlay({ ...base, finishedAt: after(40), countedTodayForTrack: 9 })).toEqual({ counted: true });
    expect(decidePlay({ ...base, finishedAt: after(40), countedTodayForTrack: 10 })).toEqual({ counted: false, reason: "repeat_cap" });
  });

  it("reads the cap from the deployment, keeping the default for bad values", () => {
    expect(dailyRepeatCap({})).toBe(10);
    expect(dailyRepeatCap({ PLAY_COUNT_DAILY_REPEAT_CAP: "3" })).toBe(3);
    expect(dailyRepeatCap({ PLAY_COUNT_DAILY_REPEAT_CAP: "0" })).toBe(10);
    expect(dailyRepeatCap({ PLAY_COUNT_DAILY_REPEAT_CAP: "lots" })).toBe(10);
  });
});
