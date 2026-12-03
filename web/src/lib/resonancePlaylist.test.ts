import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getItem: vi.fn(), setItem: vi.fn(), update: vi.fn(), analytics: vi.fn() }));
vi.mock("localforage", () => ({ default: { createInstance: () => ({ getItem: mocks.getItem, setItem: mocks.setItem }) } }));
vi.mock("./api", () => ({ updatePlaylistAPI: mocks.update }));
vi.mock("./productAnalytics", () => ({ recordProductAnalyticsFromBrowser: mocks.analytics }));
import {
  addTrackRefsToPlaylist,
  addTrackToPlaylist,
  addTracksToPlaylist,
  isReadOnlyPlaylist,
  removeTrackFromPlaylist,
  removeTracksFromPlaylist,
  renamePlaylist,
  reorderTracks,
  type Playlist,
} from "./playlistStore";

const year: Playlist = {
  id: "pl-year",
  name: "Resonance 2026",
  trackIds: ["a", "b"],
  folderId: null,
  visibility: "private",
  kind: "resonance",
  recapYear: 2026,
  createdAt: "",
  updatedAt: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => "token" });
  mocks.getItem.mockImplementation(async () => ({ ...year, trackIds: [...year.trackIds] }));
});
afterEach(() => vi.unstubAllGlobals());

it("treats only listener-made playlists as editable", () => {
  expect(isReadOnlyPlaylist(year)).toBe(true);
  expect(isReadOnlyPlaylist({ kind: "user" })).toBe(false);
  // Playlists cached before the field existed are the listener's own.
  expect(isReadOnlyPlaylist({})).toBe(false);
  expect(isReadOnlyPlaylist(null)).toBe(false);
});

it("never renames a Resonance year or changes its songs", async () => {
  await expect(renamePlaylist(year.id, "Mine now")).resolves.toBeNull();
  await expect(addTrackToPlaylist(year.id, "c")).resolves.toBeNull();
  await expect(addTracksToPlaylist(year.id, ["c"])).resolves.toBeNull();
  await expect(addTrackRefsToPlaylist(year.id, [{ id: "c" }])).resolves.toBeNull();
  await expect(removeTrackFromPlaylist(year.id, "a")).resolves.toBeNull();
  await expect(removeTracksFromPlaylist(year.id, ["a"])).resolves.toBeNull();
  await expect(reorderTracks(year.id, ["b", "a"])).resolves.toBeNull();
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.setItem).not.toHaveBeenCalled();
});

it("still edits the listener's own playlists", async () => {
  mocks.getItem.mockResolvedValue({ ...year, kind: "user", trackIds: ["a"] });
  mocks.update.mockResolvedValue({ updatedAt: "now" });
  await expect(addTrackToPlaylist(year.id, "c")).resolves.toMatchObject({ trackIds: ["a", "c"] });
  expect(mocks.update).toHaveBeenCalledWith(year.id, "token", { trackIds: ["a", "c"] });
});
