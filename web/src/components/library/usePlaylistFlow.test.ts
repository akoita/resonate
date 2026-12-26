import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalTrack } from "../../shared/player/track";

const loadFlowOrder = vi.fn();
vi.mock("../../lib/flow/flowFacts", () => ({
  FLOW_MAX_TRACKS: 200,
  loadFlowFacts: vi.fn(async () => new Map()),
  loadFlowOrder: (...args: unknown[]) => loadFlowOrder(...args),
}));

import { orderEntriesForFlow } from "./usePlaylistFlow";

const entry = (id: string, catalogTrackId?: string) => ({
  id,
  track: { id, title: id, catalogTrackId: catalogTrackId ?? null, source: catalogTrackId ? "remote" : "local" } as unknown as LocalTrack,
});

beforeEach(() => loadFlowOrder.mockReset());
afterEach(() => vi.clearAllMocks());

describe("orderEntriesForFlow", () => {
  it("maps catalog ids back to playlist entries, keeping device files by their own id", async () => {
    loadFlowOrder.mockResolvedValue(["cat-2", "file-1", "cat-1"]);
    const result = await orderEntriesForFlow([entry("row-1", "cat-1"), entry("file-1"), entry("row-2", "cat-2")]);
    expect(loadFlowOrder).toHaveBeenCalledWith(["cat-1", "file-1", "cat-2"]);
    expect(result).toEqual({ status: "ordered", trackIds: ["row-2", "file-1", "row-1"] });
  });

  it("keeps entries of the same catalog track together", async () => {
    loadFlowOrder.mockResolvedValue(["cat-2", "cat-1"]);
    const result = await orderEntriesForFlow([entry("row-1", "cat-1"), entry("row-2", "cat-2"), entry("row-3", "cat-1")]);
    expect(result).toEqual({ status: "ordered", trackIds: ["row-2", "row-1", "row-3"] });
  });

  it("says so when nothing would move, when the list is too long, and when the server fails", async () => {
    loadFlowOrder.mockResolvedValueOnce(["cat-1", "cat-2"]);
    expect(await orderEntriesForFlow([entry("a", "cat-1"), entry("b", "cat-2")])).toEqual({ status: "unchanged" });
    expect(await orderEntriesForFlow([entry("a", "cat-1")])).toEqual({ status: "unchanged" });
    expect(await orderEntriesForFlow(Array.from({ length: 201 }, (_, i) => entry(`r${i}`, `c${i}`)))).toEqual({ status: "too_long" });
    loadFlowOrder.mockResolvedValueOnce(null);
    expect(await orderEntriesForFlow([entry("a", "cat-1"), entry("b", "cat-2")])).toEqual({ status: "failed" });
  });
});
