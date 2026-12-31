import {
  FLOW_MAX_TRACKS,
  orderForFlow,
  sanitizeFlowTrackIds,
  trackFlowFacts,
  type TrackFlowFacts,
} from "../modules/catalog/track_flow";

const facts = (trackId: string, tempoBpm: number | null, camelot: string | null, energy: number | null): TrackFlowFacts => ({
  trackId,
  tempoBpm,
  camelot,
  energy,
});

describe("sanitizeFlowTrackIds", () => {
  it("trims and de-duplicates, keeping first-seen order", () => {
    expect(sanitizeFlowTrackIds(["b", " a ", "b"])).toEqual(["b", "a"]);
  });

  it("refuses anything that is not a bounded list of ids", () => {
    expect(sanitizeFlowTrackIds(undefined)).toBeNull();
    expect(sanitizeFlowTrackIds("a")).toBeNull();
    expect(sanitizeFlowTrackIds([])).toBeNull();
    expect(sanitizeFlowTrackIds(["a", 2])).toBeNull();
    expect(sanitizeFlowTrackIds(["a", " "])).toBeNull();
    expect(sanitizeFlowTrackIds(["x".repeat(101)])).toBeNull();
    expect(sanitizeFlowTrackIds(Array.from({ length: FLOW_MAX_TRACKS + 1 }, (_, i) => `t${i}`))).toBeNull();
    expect(sanitizeFlowTrackIds(Array.from({ length: FLOW_MAX_TRACKS }, (_, i) => `t${i}`))).toHaveLength(FLOW_MAX_TRACKS);
  });
});

describe("trackFlowFacts", () => {
  it("answers nulls when nothing was measured", () => {
    expect(trackFlowFacts("t1", null)).toEqual(facts("t1", null, null, null));
    expect(trackFlowFacts("t1", { junk: true })).toEqual(facts("t1", null, null, null));
  });
});

describe("orderForFlow", () => {
  it("keeps the listener's order when nothing is measured", () => {
    const ids = ["c", "a", "b", "d"];
    expect(orderForFlow(ids, new Map())).toEqual(ids);
  });

  it("builds energy up and keeps compatible keys next to each other", () => {
    const list = [
      facts("high", 126, "9A", 0.9),
      facts("low", 120, "8A", 0.2),
      facts("mid", 122, "8A", 0.5),
    ];
    const order = orderForFlow(list.map((f) => f.trackId), new Map(list.map((f) => [f.trackId, f])));
    expect(order).toEqual(["low", "mid", "high"]);
  });

  it("returns every id exactly once, known or not", () => {
    const list = [facts("a", 100, "1A", 0.4), facts("b", 140, "7B", 0.8)];
    const ids = ["a", "local-file", "b", "other"];
    const order = orderForFlow(ids, new Map(list.map((f) => [f.trackId, f])));
    expect([...order].sort()).toEqual([...ids].sort());
  });
});
