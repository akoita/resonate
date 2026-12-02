/**
 * Plays an outside assistant asked for (#2812, ADR-TE-9.4). When the listener
 * confirms an assistant's play request, the web player remembers which tracks
 * it started, so their playback events carry the agent-intent markers
 * (`initiator: external_agent`, `agentOriginated: true`, `playbackCommandId`).
 * The backend holds those plays out of payout totals until the check passes.
 *
 * Kept in memory for this tab only: it describes what this player is playing
 * right now, not a history.
 */

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;

type Entry = { commandId: string; at: number };
const entries = new Map<string, Entry>();

export type AssistantPlayAttribution = {
  initiator: "external_agent";
  agentOriginated: true;
  playbackCommandId: string;
};

export function markAssistantPlay(commandId: string, trackIds: string[], now = Date.now()) {
  for (const trackId of trackIds) {
    if (!trackId) continue;
    entries.delete(trackId);
    entries.set(trackId, { commandId, at: now });
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

export function getAssistantPlayAttribution(
  trackId: string | undefined,
  now = Date.now(),
): AssistantPlayAttribution | Record<string, never> {
  if (!trackId) return {};
  const entry = entries.get(trackId);
  if (!entry) return {};
  if (now - entry.at > TTL_MS) {
    entries.delete(trackId);
    return {};
  }
  return { initiator: "external_agent", agentOriginated: true, playbackCommandId: entry.commandId };
}

/** Test helper. */
export function resetAssistantPlayAttribution() {
  entries.clear();
}
