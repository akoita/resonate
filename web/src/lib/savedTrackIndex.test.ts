import { afterEach, describe, expect, it, vi } from "vitest";

const listTracks = vi.fn();
vi.mock("./localLibrary", () => ({ listTracks: (...args: unknown[]) => listTracks(...args) }));

import {
  addSavedTracks,
  allTracksSaved,
  readSavedTrackIndex,
  removeSavedTracks,
  resetSavedTrackIndexForTests,
  savedRowIds,
  syncSavedTrackIndex,
} from "./savedTrackIndex";

describe("saved track index", () => {
  afterEach(() => {
    resetSavedTrackIndexForTests();
    listTracks.mockReset();
  });

  it("lists the library once per token, however many cards ask", async () => {
    listTracks.mockResolvedValue([{ id: "t-1", catalogTrackId: "t-1" }, { id: "row-2", catalogTrackId: "t-2" }]);
    syncSavedTrackIndex("tok-a");
    syncSavedTrackIndex("tok-a");
    await vi.waitFor(() => expect(readSavedTrackIndex().size).toBeGreaterThan(0));
    syncSavedTrackIndex("tok-a");
    expect(listTracks).toHaveBeenCalledTimes(1);
    expect(readSavedTrackIndex().get("t-1")).toBe("t-1");
    expect(readSavedTrackIndex().get("t-2")).toBe("row-2");
    expect(readSavedTrackIndex().has("row-2")).toBe(false);
  });

  it("reloads for a new token, and reads this device while signed out", async () => {
    listTracks.mockResolvedValue([]);
    syncSavedTrackIndex(null);
    syncSavedTrackIndex("tok-a");
    await vi.waitFor(() => expect(listTracks).toHaveBeenCalledTimes(2));
  });

  it("records saves and removals right away, and finds the rows to remove", () => {
    addSavedTracks([
      { id: "row-1", catalogTrackId: "t-1" },
      { id: "row-2", catalogTrackId: "t-2" },
    ] as never);
    expect(savedRowIds(readSavedTrackIndex(), ["t-1", "t-2", "t-9"])).toEqual(["row-1", "row-2"]);
    removeSavedTracks(["t-1"]);
    expect(readSavedTrackIndex().has("t-1")).toBe(false);
    expect(readSavedTrackIndex().get("t-2")).toBe("row-2");
  });

  it("counts a release or artist as saved only when every track is", () => {
    const index = new Map([["t-1", "r-1"], ["t-2", "r-2"]]);
    expect(allTracksSaved(index, ["t-1", "t-2"])).toBe(true);
    expect(allTracksSaved(index, ["t-1", "t-3"])).toBe(false);
    expect(allTracksSaved(index, [])).toBe(false);
  });
});
