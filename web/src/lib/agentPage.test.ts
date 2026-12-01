import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getAgentPage: vi.fn() }));
vi.mock("./api", () => ({ getAgentPage: mocks.getAgentPage }));
vi.mock("./agentMyMix", () => ({ getMyMixLocalContext: () => "weekday_evening" }));
import { AGENT_PAGE_JOIN_MS, pagePart, pageSoundsAllowExplicit, resetAgentPageForTests } from "./agentPage";

const page = (overrides: Record<string, unknown> = {}) => ({
  config: { id: "c" },
  history: [{ id: "s1" }],
  historySummary: { sessionCount: 1 },
  sounds: { minTracks: 3, families: [] },
  soundsAllowExplicit: true,
  rightNow: { status: "ready" },
  mixVocabulary: { genres: ["Soul"], moods: [] },
  tasteMemory: { summary: {} },
  discoveries: { groups: [] },
  failed: [],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  resetAgentPageForTests();
});

it("serves every part of one page load from one request (#2752)", async () => {
  mocks.getAgentPage.mockResolvedValue(page());
  const fallback = vi.fn();
  const now = 1_000;
  const parts = await Promise.all([
    pagePart("tok", "config", fallback, now),
    pagePart("tok", "history", fallback, now),
    pagePart("tok", "historySummary", fallback, now),
    pagePart("tok", "sounds", fallback, now),
    pagePart("tok", "rightNow", fallback, now),
    pagePart("tok", "mixVocabulary", fallback, now),
    pagePart("tok", "tasteMemory", fallback, now),
    pagePart("tok", "discoveries", fallback, now + 2_000),
  ]);
  expect(mocks.getAgentPage).toHaveBeenCalledExactlyOnceWith("tok", "weekday_evening");
  expect(fallback).not.toHaveBeenCalled();
  expect(parts[0]).toEqual({ id: "c" });
  expect(parts[7]).toEqual({ groups: [] });
  expect(pageSoundsAllowExplicit("tok")).toBe(true);
});

it("asks a failed part from its own route", async () => {
  mocks.getAgentPage.mockResolvedValue(page({ sounds: null, failed: ["sounds"] }));
  const fallback = vi.fn().mockResolvedValue({ minTracks: 3, families: [{ id: "jazz" }] });
  await expect(pagePart("tok", "sounds", fallback, 0)).resolves.toEqual({ minTracks: 3, families: [{ id: "jazz" }] });
  expect(fallback).toHaveBeenCalledOnce();
  expect(pageSoundsAllowExplicit("tok")).toBeNull();
});

it("keeps a config the listener does not have yet (null) rather than asking again", async () => {
  mocks.getAgentPage.mockResolvedValue(page({ config: null }));
  const fallback = vi.fn();
  await expect(pagePart("tok", "config", fallback, 0)).resolves.toBeNull();
  expect(fallback).not.toHaveBeenCalled();
});

it("falls back for every part when the page request fails", async () => {
  mocks.getAgentPage.mockRejectedValue(new Error("down"));
  const fallback = vi.fn().mockResolvedValue([{ id: "direct" }]);
  await expect(pagePart("tok", "history", fallback, 0)).resolves.toEqual([{ id: "direct" }]);
  expect(fallback).toHaveBeenCalledOnce();
});

it("never reuses a part: opening the page again, or later, starts a fresh request", async () => {
  mocks.getAgentPage.mockResolvedValueOnce(page({ config: { id: "old" } })).mockResolvedValueOnce(page({ config: { id: "new" } }));
  await pagePart("tok", "config", vi.fn(), 0);
  await expect(pagePart("tok", "config", vi.fn(), 10)).resolves.toEqual({ id: "new" });
  expect(mocks.getAgentPage).toHaveBeenCalledTimes(2);
  mocks.getAgentPage.mockResolvedValueOnce(page());
  await pagePart("tok", "history", vi.fn(), 10 + AGENT_PAGE_JOIN_MS);
  expect(mocks.getAgentPage).toHaveBeenCalledTimes(3);
});

it("never shares a page between listeners", async () => {
  mocks.getAgentPage.mockResolvedValue(page());
  await pagePart("tok-a", "config", vi.fn(), 0);
  await pagePart("tok-b", "history", vi.fn(), 0);
  expect(mocks.getAgentPage.mock.calls.map(([token]) => token)).toEqual(["tok-a", "tok-b"]);
});
