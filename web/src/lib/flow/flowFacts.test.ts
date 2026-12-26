import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFlowFactsCache, knownFlowFacts, loadFlowFacts, loadFlowOrder } from "./flowFacts";

const fetchMock = vi.fn();

function answer(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response;
}

beforeEach(() => {
  clearFlowFactsCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("loadFlowFacts", () => {
  it("asks once per track and remembers a track without facts as unknown", async () => {
    fetchMock.mockResolvedValue(answer({ tracks: [{ trackId: "a", tempoBpm: 120, camelot: "8A", energy: 0.5 }], order: ["a", "b"] }));
    const facts = await loadFlowFacts(["a", "b", "a", null]);
    expect(facts.get("a")).toEqual({ tempoBpm: 120, camelot: "8A", energy: 0.5 });
    expect(facts.get("b")).toEqual({ tempoBpm: null, camelot: null, energy: null });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ trackIds: ["a", "b"] });

    await loadFlowFacts(["a", "b"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(knownFlowFacts("a")?.camelot).toBe("8A");
  });

  it("leaves a track out after a failed request, so a later call tries again", async () => {
    fetchMock.mockResolvedValueOnce(answer({}, false));
    expect((await loadFlowFacts(["a"])).size).toBe(0);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await loadFlowFacts(["a"])).size).toBe(0);
    expect(knownFlowFacts("a")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("loadFlowOrder", () => {
  it("returns the server's order when it holds every id once", async () => {
    fetchMock.mockResolvedValue(answer({ tracks: [], order: ["b", "a", "c"] }));
    expect(await loadFlowOrder(["a", "b", "c"])).toEqual(["b", "a", "c"]);
  });

  it("refuses an order that lost, added or repeated an id", async () => {
    fetchMock.mockResolvedValueOnce(answer({ tracks: [], order: ["b", "a"] }));
    expect(await loadFlowOrder(["a", "b", "c"])).toBeNull();
    fetchMock.mockResolvedValueOnce(answer({ tracks: [], order: ["b", "a", "a"] }));
    expect(await loadFlowOrder(["a", "b", "c"])).toBeNull();
    fetchMock.mockResolvedValueOnce(answer({ tracks: [], order: ["b", "a", "x"] }));
    expect(await loadFlowOrder(["a", "b", "c"])).toBeNull();
  });

  it("does not ask for fewer than two tracks or more than one request holds", async () => {
    expect(await loadFlowOrder(["a"])).toBeNull();
    expect(await loadFlowOrder(Array.from({ length: 201 }, (_, i) => `t${i}`))).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
