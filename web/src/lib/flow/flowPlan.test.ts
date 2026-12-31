import { describe, expect, it } from "vitest";
import {
  FLOW_MAX_SHARE_OF_OUTGOING,
  flowGains,
  flowKeyRelation,
  flowOverlap,
  flowTempoRelation,
  planFlow,
  UNKNOWN_FLOW_FACTS,
  type FlowFacts,
  type FlowPlanInput,
} from "./flowPlan";

const facts = (tempoBpm: number | null, camelot: string | null = null): FlowFacts => ({ tempoBpm, camelot, energy: null });

function input(over: Partial<FlowPlanInput> = {}): FlowPlanInput {
  return {
    mode: "gentle",
    canFade: true,
    from: { id: "a", durationSeconds: 200, releaseId: "r1", facts: facts(120, "8A") },
    to: { id: "b", durationSeconds: 180, releaseId: "r2", hasArtistIntro: false, facts: facts(122, "8A") },
    repeating: false,
    looping: false,
    stemsPlaying: false,
    ...over,
  };
}

describe("flowKeyRelation", () => {
  it("reads the Camelot wheel", () => {
    expect(flowKeyRelation("8A", "8A")).toBe("same");
    expect(flowKeyRelation("8A", "8B")).toBe("neighbor");
    expect(flowKeyRelation("12A", "1A")).toBe("neighbor");
    expect(flowKeyRelation("8A", "9B")).toBe("clash");
    expect(flowKeyRelation("8A", "3A")).toBe("clash");
    expect(flowKeyRelation("8A", null)).toBe("unknown");
    expect(flowKeyRelation("H9", "8A")).toBe("unknown");
  });
});

describe("flowTempoRelation", () => {
  it("tells same, close, half-time and apart", () => {
    expect(flowTempoRelation(120, 121)).toBe("same");
    expect(flowTempoRelation(120, 126)).toBe("close");
    expect(flowTempoRelation(162, 82)).toBe("halfTime");
    expect(flowTempoRelation(82, 162)).toBe("halfTime");
    expect(flowTempoRelation(90, 128)).toBe("apart");
    expect(flowTempoRelation(null, 128)).toBe("unknown");
  });
});

describe("flowOverlap", () => {
  it("lasts a whole number of beats inside the style's window", () => {
    expect(flowOverlap("gentle", 120)).toEqual({ seconds: 4, beats: 8 });
    expect(flowOverlap("long", 120)).toEqual({ seconds: 8, beats: 16 });
    expect(flowOverlap("gentle", 162).beats).toBe(16);
  });

  it("falls back to seconds when the tempo is unknown", () => {
    expect(flowOverlap("gentle", null)).toEqual({ seconds: 5, beats: null });
  });
});

describe("planFlow", () => {
  it("blends gently by default and keeps the facts it used", () => {
    expect(planFlow(input())).toEqual({
      kind: "blend", style: "gentle", seconds: 4, beats: 8, tempo: "close", key: "same", byParts: false, bpmDelta: 2,
    });
  });

  it.each([
    ["off", input({ mode: "off" })],
    ["last", input({ to: null })],
    ["repeat", input({ repeating: true })],
    ["loop", input({ looping: true })],
    ["stems", input({ stemsPlaying: true })],
    ["unsupported", input({ canFade: false })],
    ["short", input({ from: { id: "a", durationSeconds: 30, facts: UNKNOWN_FLOW_FACTS } })],
    ["short", input({ from: { id: "a", durationSeconds: null, facts: UNKNOWN_FLOW_FACTS } })],
    ["album", input({ to: { id: "b", durationSeconds: 180, releaseId: "r1", hasArtistIntro: false, facts: UNKNOWN_FLOW_FACTS } })],
    ["intro", input({ to: { id: "b", durationSeconds: 180, releaseId: "r2", hasArtistIntro: true, facts: UNKNOWN_FLOW_FACTS } })],
    ["repeat", input({ to: { id: "a", durationSeconds: 200, releaseId: null, hasArtistIntro: false, facts: UNKNOWN_FLOW_FACTS } })],
    ["intro", input({ to: "shuffled", queueHasArtistIntro: true })],
  ] as const)("does not blend: %s", (reason, given) => {
    expect(planFlow(given)).toEqual({ kind: "none", reason });
  });

  it("blends into a shuffled track without facts about it", () => {
    const plan = planFlow(input({ to: "shuffled" }));
    expect(plan).toMatchObject({ kind: "blend", style: "gentle", tempo: "unknown", key: "unknown", bpmDelta: null });
  });

  it("long mode: long when tempo and key suit, quick when tempos are apart, gentle on a key clash", () => {
    expect(planFlow(input({ mode: "long" }))).toMatchObject({ style: "long", seconds: 8, beats: 16 });
    const apart = input({ mode: "long" });
    apart.to = { id: "b", durationSeconds: 180, releaseId: "r2", hasArtistIntro: false, facts: facts(90, "8A") };
    expect(planFlow(apart)).toMatchObject({ style: "quick", tempo: "apart" });
    const clash = input({ mode: "long" });
    clash.to = { id: "b", durationSeconds: 180, releaseId: "r2", hasArtistIntro: false, facts: facts(121, "3B") };
    expect(planFlow(clash)).toMatchObject({ style: "gentle", key: "clash" });
  });

  it("never overlaps more than 8% of the outgoing track, so it starts after the heard-through mark", () => {
    const plan = planFlow(input({ mode: "long", from: { id: "a", durationSeconds: 60, facts: facts(120, "8A") } }));
    expect(plan.kind).toBe("blend");
    if (plan.kind !== "blend") return;
    expect(plan.seconds).toBeCloseTo(60 * FLOW_MAX_SHARE_OF_OUTGOING);
    expect(plan.beats).toBeNull();
    expect((60 - plan.seconds) / 60).toBeGreaterThan(0.9);
  });
});

describe("flowGains", () => {
  it("keeps the combined power constant", () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const g = flowGains(p);
      expect(g.out ** 2 + g.in ** 2).toBeCloseTo(1);
    }
    expect(flowGains(0)).toEqual({ out: 1, in: 0 });
    expect(flowGains(2).in).toBe(1);
  });
});

describe("handover by parts", () => {
  const withParts = (over: Partial<FlowPlanInput> = {}) => {
    const base = input(over);
    return { ...base, from: { ...base.from, hasParts: true } };
  };

  it("is chosen only in the parts mode, for a track that has parts", () => {
    expect(planFlow(withParts({ mode: "parts" }))).toMatchObject({ style: "long", byParts: true });
    expect(planFlow(input({ mode: "parts" }))).toMatchObject({ style: "long", byParts: false });
    expect(planFlow(withParts({ mode: "long" }))).toMatchObject({ byParts: false });
    expect(planFlow(withParts({ mode: "gentle" }))).toMatchObject({ byParts: false });
  });

  it("falls back to a plain blend when the blend is too short for it", () => {
    const apart = withParts({ mode: "parts" });
    apart.to = { id: "b", durationSeconds: 180, releaseId: "r2", hasArtistIntro: false, facts: facts(170, "8A") };
    expect(planFlow(apart)).toMatchObject({ style: "quick", byParts: false });
    const short = withParts({ mode: "parts" });
    short.from = { ...short.from, durationSeconds: 46 };
    expect(planFlow(short)).toMatchObject({ byParts: false });
  });
});
