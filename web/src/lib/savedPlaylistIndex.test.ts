import { afterEach, describe, expect, it, vi } from "vitest";

const listSavedPlaylistsAPI = vi.fn();
vi.mock("./api", () => ({ listSavedPlaylistsAPI: (...args: unknown[]) => listSavedPlaylistsAPI(...args) }));

import {
  readSavedPlaylistIndex,
  resetSavedPlaylistIndexForTests,
  setSavedPlaylistEntry,
  syncSavedPlaylistIndex,
} from "./savedPlaylistIndex";

describe("saved playlist index", () => {
  afterEach(() => {
    resetSavedPlaylistIndexForTests();
    listSavedPlaylistsAPI.mockReset();
  });

  it("loads the saved list once per token, however many cards ask", async () => {
    listSavedPlaylistsAPI.mockResolvedValue([{ id: "pl-1", savedPlaylistId: "sv-1" }]);
    syncSavedPlaylistIndex("tok-a");
    syncSavedPlaylistIndex("tok-a");
    syncSavedPlaylistIndex("tok-a");
    await vi.waitFor(() => expect(listSavedPlaylistsAPI).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    syncSavedPlaylistIndex("tok-a");
    expect(listSavedPlaylistsAPI).toHaveBeenCalledTimes(1);
    expect(listSavedPlaylistsAPI).toHaveBeenCalledWith("tok-a");
    expect(readSavedPlaylistIndex().get("pl-1")).toBe("sv-1");
  });

  it("does not fetch while signed out and reloads for a new token", async () => {
    listSavedPlaylistsAPI.mockResolvedValue([]);
    syncSavedPlaylistIndex(null);
    expect(listSavedPlaylistsAPI).not.toHaveBeenCalled();
    syncSavedPlaylistIndex("tok-a");
    syncSavedPlaylistIndex("tok-b");
    await vi.waitFor(() => expect(listSavedPlaylistsAPI).toHaveBeenCalledTimes(2));
    expect(listSavedPlaylistsAPI).toHaveBeenLastCalledWith("tok-b");
  });

  it("records saves and removals right away", () => {
    setSavedPlaylistEntry("pl-1", "sv-1");
    setSavedPlaylistEntry("pl-2", "sv-2");
    setSavedPlaylistEntry("pl-1", null);
    expect(readSavedPlaylistIndex().has("pl-1")).toBe(false);
    expect(readSavedPlaylistIndex().get("pl-2")).toBe("sv-2");
  });
});
