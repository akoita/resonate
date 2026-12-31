/**
 * When a play counts (#3012). Pure: no Nest, no Prisma.
 *
 * The industry counts a stream after 30 seconds of listening. Here the server
 * issues a token when playback starts and judges the finish on its own clock:
 * at least the required seconds must have passed since the token was issued,
 * and the listener must say they reached them. A token is good for one day.
 * A listener's counted plays of one track are capped per day, so a loop or a
 * script cannot pile up plays.
 */

export const COUNTED_PLAY_SECONDS = 30;
/** Clock slack between the browser and the server, in seconds. */
export const CLOCK_TOLERANCE_SECONDS = 2;
export const PLAY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_DAILY_REPEAT_CAP = 10;

export type NotCountedReason = "too_short" | "expired" | "repeat_cap";

export type PlayDecision = { counted: true } | { counted: false; reason: NotCountedReason };

/** 30 seconds, or the whole track when it is shorter (at least one second). */
export function requiredSecondsFor(trackDurationSeconds: number | null | undefined): number {
  if (typeof trackDurationSeconds !== "number" || !Number.isFinite(trackDurationSeconds) || trackDurationSeconds <= 0) {
    return COUNTED_PLAY_SECONDS;
  }
  return Math.max(1, Math.min(COUNTED_PLAY_SECONDS, Math.floor(trackDurationSeconds)));
}

export function decidePlay(input: {
  issuedAt: Date;
  finishedAt: Date;
  requiredSeconds: number;
  listenedSeconds: number;
  countedTodayForTrack: number;
  dailyRepeatCap: number;
}): PlayDecision {
  const elapsedMs = input.finishedAt.getTime() - input.issuedAt.getTime();
  if (elapsedMs > PLAY_TOKEN_TTL_MS) return { counted: false, reason: "expired" };
  const elapsedSeconds = elapsedMs / 1000;
  if (elapsedSeconds + CLOCK_TOLERANCE_SECONDS < input.requiredSeconds) return { counted: false, reason: "too_short" };
  if (!(input.listenedSeconds >= input.requiredSeconds)) return { counted: false, reason: "too_short" };
  if (input.countedTodayForTrack >= input.dailyRepeatCap) return { counted: false, reason: "repeat_cap" };
  return { counted: true };
}

/** `PLAY_COUNT_DAILY_REPEAT_CAP`: a positive whole number; anything else keeps the default. */
export function dailyRepeatCap(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number((env.PLAY_COUNT_DAILY_REPEAT_CAP ?? "").trim());
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_DAILY_REPEAT_CAP;
}
