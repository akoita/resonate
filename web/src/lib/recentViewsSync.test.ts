import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRecentListening, getRecentListening, saveRecentPages, type ListeningRecent } from "./api";
import { readRecentClearedAt, readRecentViews, recordRecentView, RECENT_VIEWS_CHANGED_EVENT } from "./recentViews";
import { clearRecentEverywhere, rememberRecentView, syncRecent } from "./recentViewsSync";

vi.mock("./api", () => ({
  getRecentListening: vi.fn(),
  saveRecentPages: vi.fn(async () => ({ saved: true })),
  clearRecentListening: vi.fn(),
}));

const NOW = Date.now();
const view = (id: string, viewedAt: number) => ({
  kind: "release" as const,
  id,
  title: id,
  href: `/release/${id}`,
  viewedAt,
});
const account = (overrides: Partial<ListeningRecent>) =>
  vi.mocked(getRecentListening).mockResolvedValue({
    schemaVersion: "listening-recent/v1",
    recording: true,
    items: [],
    pages: [],
    clearedAt: null,
    ...overrides,
  });
const ids = () => readRecentViews("u1").map(({ id }) => id);
const sent = () => vi.mocked(saveRecentPages).mock.calls.map(([, pages]) => pages.map((page) => (page as { id: string }).id));

let events: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  events = [];
  const store = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
    dispatchEvent: (event: Event) => events.push(event.type),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("recentViewsSync", () => {
  it("brings in pages from another device and sends the ones only this browser has", async () => {
    recordRecentView("u1", view("here", NOW - 10));
    recordRecentView("u1", view("both", NOW - 30));
    account({ pages: [view("there", NOW - 20), view("both", NOW - 30)] });
    await syncRecent("token", "u1");
    expect(ids()).toEqual(["here", "there", "both"]);
    expect(sent()).toEqual([["here"]]);
  });

  it("is quiet once both sides agree", async () => {
    recordRecentView("u1", view("a", NOW - 10));
    account({ pages: [view("a", NOW - 10)] });
    events = [];
    await syncRecent("token", "u1");
    expect(sent()).toEqual([]);
    expect(events).not.toContain(RECENT_VIEWS_CHANGED_EVENT);
  });

  it("applies a Clear made on another device", async () => {
    recordRecentView("u1", view("old", NOW - 50));
    recordRecentView("u1", view("new", NOW - 10));
    account({ clearedAt: new Date(NOW - 20).toISOString() });
    await syncRecent("token", "u1");
    expect(ids()).toEqual(["new"]);
    expect(readRecentClearedAt("u1")).toBe(NOW - 20);
    expect(sent()).toEqual([["new"]]);
  });

  it("keeps pages in this browser when plays are not remembered, or the backend is older", async () => {
    recordRecentView("u1", view("a", NOW - 10));
    account({ recording: false });
    await syncRecent("token", "u1");
    account({ pages: undefined, clearedAt: undefined });
    await syncRecent("token", "u1");
    expect(ids()).toEqual(["a"]);
    expect(sent()).toEqual([]);
  });

  it("does not send again a page too old for the account to keep", async () => {
    recordRecentView("u1", view("old", NOW - 181 * 24 * 60 * 60 * 1000));
    account({});
    await syncRecent("token", "u1");
    expect(sent()).toEqual([]);
  });

  it("remembers an opened page here even when the account can't be reached", async () => {
    account({});
    await syncRecent("token", "u1");
    vi.mocked(saveRecentPages).mockRejectedValueOnce(new Error("offline"));
    rememberRecentView("token", "u1", view("a", NOW));
    expect(ids()).toEqual(["a"]);
    expect(sent()).toEqual([["a"]]);
  });

  it("never sends a page opened while plays were not remembered, even after the listener agrees", async () => {
    recordRecentView("u1", view("before", NOW - 30));
    account({ recording: false });
    await syncRecent("token", "u1");
    rememberRecentView("token", "u1", view("during", NOW - 20));
    account({ recording: true });
    await syncRecent("token", "u1");
    expect(sent()).toEqual([]);
    rememberRecentView("token", "u1", view("after", NOW - 10));
    expect(sent()).toEqual([["after"]]);
    expect(ids()).toEqual(["after", "during", "before"]);
  });

  it("dates opened pages in server time when this device's clock is wrong", async () => {
    account({ serverTime: new Date(Date.now() + 600_000).toISOString() });
    await syncRecent("token", "u1");
    const opened = { kind: "release" as const, id: "a", title: "a", href: "/release/a" };
    rememberRecentView("token", "u1", opened);
    expect(readRecentViews("u1")[0].viewedAt).toBeGreaterThan(Date.now() + 590_000);
  });

  it("clears nothing when the account can't be reached, so Clear can be tried again", async () => {
    recordRecentView("u1", view("a", NOW - 10));
    vi.mocked(clearRecentListening).mockRejectedValueOnce(new Error("offline"));
    await expect(clearRecentEverywhere("token", "u1")).rejects.toThrow("offline");
    expect(ids()).toEqual(["a"]);
    vi.mocked(clearRecentListening).mockResolvedValueOnce({ clearedAt: new Date(NOW).toISOString() });
    await clearRecentEverywhere("token", "u1");
    expect(ids()).toEqual([]);
    expect(readRecentClearedAt("u1")).toBe(NOW);
  });
});
