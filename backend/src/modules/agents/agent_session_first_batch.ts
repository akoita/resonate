import type { AgentRuntimeRunResult } from "./agent_runtime.types";
import type { AgentSessionRequest } from "./agent_session_request";
import type { MyMixPreferences } from "./agent_my_mix";

/**
 * A fast first track (#2749): a new session's first picks come from the deterministic selector
 * before the start replies, so playback begins at once. When a model would choose the batch,
 * only the first few are kept and the model chooses the rest in the background.
 */

/** Picks kept from the deterministic first batch when a model chooses the rest. */
export const FIRST_BATCH_SIZE = 3;
/** How long the start waits for its first batch before replying without it. */
export const FIRST_BATCH_BUDGET_MS = 6_000;
/** How long the start waits for the learned taste profile before choosing without it. */
export const TASTE_PROFILE_BUDGET_MS = 1_500;

/** What recording one run's picks needs to know about the session. */
export interface SessionRunContext {
  userId: string;
  sessionId: string;
  myMix?: MyMixPreferences | null;
  request?: AgentSessionRequest | null;
}

export type Settled<T> =
  | { kind: "done"; value: T }
  | { kind: "failed"; error: unknown }
  | { kind: "pending" };

/** Waits for `promise` up to `ms`. A promise still running after that is left to run. */
export async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Settled<T>>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "pending" }), ms);
  });
  try {
    return await Promise.race([
      promise.then(
        (value): Settled<T> => ({ kind: "done", value }),
        (error: unknown): Settled<T> => ({ kind: "failed", error }),
      ),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The track ids a run picked, in order. */
export function runResultTrackIds(result: AgentRuntimeRunResult): string[] {
  if ("tracks" in result) return result.tracks.map((track) => track.trackId);
  if (result.picks) return result.picks.map((pick) => pick.trackId);
  return result.trackId ? [result.trackId] : [];
}

/** The first `size` picks of a run, for the short first batch. */
export function firstBatchOf(result: AgentRuntimeRunResult, size: number): AgentRuntimeRunResult {
  if ("tracks" in result) return { ...result, tracks: result.tracks.slice(0, size) };
  if (result.picks) return { ...result, picks: result.picks.slice(0, size) };
  return result;
}

/** A run without the tracks already recorded for the session (the first batch). */
export function withoutRunTracks(result: AgentRuntimeRunResult, trackIds: readonly string[]): AgentRuntimeRunResult {
  if (trackIds.length === 0) return result;
  const recorded = new Set(trackIds);
  if ("tracks" in result) return { ...result, tracks: result.tracks.filter((track) => !recorded.has(track.trackId)) };
  if (result.picks) return { ...result, picks: result.picks.filter((pick) => !recorded.has(pick.trackId)) };
  if (result.trackId && recorded.has(result.trackId)) {
    const { trackId: _trackId, ...rest } = result;
    return rest;
  }
  return result;
}

/** The result's tracks marked as outside the request; they play, but do not meet it (ADR-TE-4). */
export function runResultOffRequestIds(result: AgentRuntimeRunResult): string[] {
  if ("tracks" in result) {
    return result.tracks
      .filter((track) => (track.pick as { requestMatch?: boolean } | undefined)?.requestMatch === false)
      .map((track) => track.trackId);
  }
  return (result.picks ?? []).filter((pick) => pick.requestMatch === false).map((pick) => pick.trackId);
}
