import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ setItem: vi.fn(), create: vi.fn(), analytics: vi.fn() }));
vi.mock("localforage", () => ({ default: { createInstance: () => ({ setItem: mocks.setItem }) } }));
vi.mock("./api", () => ({ createPlaylistAPI: mocks.create }));
vi.mock("./productAnalytics", () => ({ recordProductAnalyticsFromBrowser: mocks.analytics }));
import { createSessionPlaylist } from "./playlistStore";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => "token" });
  mocks.setItem.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue({ id: "pl-1", name: "AI DJ: Focus", trackIds: ["a", "b"], visibility: "private", createdAt: "", updatedAt: "" });
});
afterEach(() => vi.unstubAllGlobals());

it("saves a session's picks once, in order and without repeats (#2751)", async () => {
  await expect(createSessionPlaylist(" AI DJ: Focus ", ["a", "b", "a"])).resolves.toMatchObject({ id: "pl-1" });
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith("token", { name: "AI DJ: Focus", trackIds: ["a", "b"] });
  expect(mocks.analytics).not.toHaveBeenCalled();
});

it("refuses an empty session and a signed-out listener without writing anything", async () => {
  await expect(createSessionPlaylist("AI DJ: Focus", [])).rejects.toThrow("no tracks");
  vi.stubGlobal("localStorage", { getItem: () => null });
  await expect(createSessionPlaylist("AI DJ: Focus", ["a"])).rejects.toThrow("Sign in");
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.setItem).not.toHaveBeenCalled();
});

it("reports a server failure instead of saving locally", async () => {
  mocks.create.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(createSessionPlaylist("AI DJ: Focus", ["a"])).rejects.toThrow("Unavailable");
  expect(mocks.setItem).not.toHaveBeenCalled();
});

it("saves the rest once when a pick has left the catalogue", async () => {
  mocks.create.mockRejectedValueOnce(Object.assign(new Error("Some tracks are no longer available"), { details: { invalidTrackIds: ["b"] } }));
  await expect(createSessionPlaylist("AI DJ: Focus", ["a", "b", "c"])).resolves.toMatchObject({ id: "pl-1" });
  expect(mocks.create).toHaveBeenCalledTimes(2);
  expect(mocks.create).toHaveBeenLastCalledWith("token", { name: "AI DJ: Focus", trackIds: ["a", "c"] });
});

it("reports the error when every pick has left the catalogue", async () => {
  mocks.create.mockRejectedValueOnce(Object.assign(new Error("Some tracks are no longer available"), { details: { invalidTrackIds: ["a"] } }));
  await expect(createSessionPlaylist("AI DJ: Focus", ["a"])).rejects.toThrow("no longer available");
  expect(mocks.create).toHaveBeenCalledTimes(1);
});
