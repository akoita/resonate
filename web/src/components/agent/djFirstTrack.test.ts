import { describe, expect, it } from "vitest";
import type { AgentEvent } from "../../hooks/useAgentEvents";
import { latestPickUpdate, startOutcome, unseenTrackIds } from "./djFirstTrack";

const event = (id: string, type: string, extra: Partial<AgentEvent> = {}): AgentEvent => ({
  id, type, sessionId: "s1", message: "", timestamp: "", icon: "", ...extra,
});

describe("a fast first track (#2749)", () => {
  it("plays the picks a start reply carries, waits for live events otherwise, and knows a failed start", () => {
    expect(startOutcome({ firstTrackIds: ["a"], refining: true })).toBe("play");
    expect(startOutcome({ firstTrackIds: ["a"], refining: false })).toBe("play");
    expect(startOutcome({ firstTrackIds: [], refining: true })).toBe("wait");
    expect(startOutcome({ firstTrackIds: [], refining: false })).toBe("empty");
    expect(startOutcome({ firstTrackIds: [], refining: false, failed: true })).toBe("failed");
    // An older server sends neither field: keep waiting for the picks.
    expect(startOutcome({})).toBe("wait");
  });

  it("reads the newest decision or recorded picks from a newest-first feed", () => {
    const feed = [event("e3", "agent.selection"), event("e2", "agent.decision_made", { failed: true }), event("e1", "agent.decision_made")];
    expect(latestPickUpdate(feed)?.id).toBe("e2");
    expect(latestPickUpdate([event("e4", "agent.picks_recorded"), ...feed])?.id).toBe("e4");
    expect(latestPickUpdate([event("e1", "session.started")])).toBeNull();
  });

  it("keeps only picks the DJ set has not seen, once each, in order", () => {
    expect(unseenTrackIds(["a", "b", "x", "y", "x"], new Set(["a", "b"]))).toEqual(["x", "y"]);
    expect(unseenTrackIds(["a"], new Set(["a"]))).toEqual([]);
  });
});
