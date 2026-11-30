import type { AgentEvent } from "../../hooks/useAgentEvents";

/**
 * A fast first track (#2749). The start reply carries the session's first picks, more follow as
 * live session events, and the panel never polls Session History to find them.
 */

/** When, after a start, the panel fetches history in case a live event was missed (backed off). */
export const FIRST_PICKS_CATCH_UP_MS: readonly number[] = [10_000, 20_000, 35_000];
/** When, after a start, the panel fetches history for picks that follow the first ones. */
export const REFINEMENT_CATCH_UP_MS: readonly number[] = [30_000, 60_000, 100_000];
/** How long the panel waits for the picks that follow the first ones before it stops listening. */
export const REFINEMENT_MAX_WAIT_MS = 120_000;

/**
 * The newest event that can change a session's picks: a DJ decision (which may say the run failed)
 * or picks recorded to Session History. The feed is newest first.
 */
export function latestPickUpdate(events: readonly AgentEvent[]): AgentEvent | null {
    return events.find((event) => event.type === "agent.decision_made" || event.type === "agent.picks_recorded") ?? null;
}

/**
 * What a start reply says will happen next: play the picks it carries, wait for live events, the
 * run failed, or it found nothing to play. Older servers send none of the fields: keep waiting.
 */
export function startOutcome(result: {
    firstTrackIds?: string[];
    refining?: boolean;
    failed?: boolean;
}): "play" | "wait" | "failed" | "empty" {
    if (result.failed) return "failed";
    if (result.firstTrackIds && result.firstTrackIds.length > 0) return "play";
    if (result.firstTrackIds && result.refining === false) return "empty";
    return "wait";
}

/** Picks recorded for the session that the DJ set has not seen yet, in order. */
export function unseenTrackIds(trackIds: readonly string[], seen: ReadonlySet<string>): string[] {
    const fresh: string[] = [];
    for (const id of trackIds) {
        if (!seen.has(id) && !fresh.includes(id)) fresh.push(id);
    }
    return fresh;
}
