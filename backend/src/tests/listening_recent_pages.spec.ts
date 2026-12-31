import { mergeRecentPages, normalizeRecentPage, RECENT_PAGES_CAP } from "../modules/listening_stats/listening_recent_pages";

const NOW = Date.UTC(2026, 11, 23, 12);
const page = (id: string, viewedAt: number, extra: Record<string, unknown> = {}) => ({
  kind: "release",
  id,
  title: `Release ${id}`,
  href: `/release/${id}`,
  viewedAt,
  ...extra,
});

describe("recent pages", () => {
  it("makes one newest-first list from two devices, one entry per page", () => {
    const merged = mergeRecentPages([[page("a", NOW - 50), page("b", NOW - 40)], [page("a", NOW - 10)]], { now: NOW });
    expect(merged.map(({ id, viewedAt }) => [id, viewedAt])).toEqual([["a", NOW - 10], ["b", NOW - 40]]);
  });

  it("forgets what was opened up to a Clear, and what is older than 180 days", () => {
    const old = NOW - 181 * 24 * 60 * 60 * 1000;
    expect(mergeRecentPages([[page("old", old)]], { now: NOW })).toEqual([]);
    const merged = mergeRecentPages([[page("before", NOW - 100), page("after", NOW - 99)]], { now: NOW, forgetBefore: NOW - 100 });
    expect(merged.map(({ id }) => id)).toEqual(["after"]);
  });

  it("keeps the newest entries within the cap", () => {
    const many = Array.from({ length: RECENT_PAGES_CAP + 5 }, (_, index) => page(`p${index}`, NOW - index));
    const merged = mergeRecentPages([many], { now: NOW });
    expect(merged).toHaveLength(RECENT_PAGES_CAP);
    expect(merged[0].id).toBe("p0");
  });

  it("does not let a fast clock put a page in the future", () => {
    expect(normalizeRecentPage(page("a", NOW + 60_000), NOW)?.viewedAt).toBe(NOW);
  });

  it.each([
    ["an unknown kind", { kind: "wallet" }],
    ["an outside link", { href: "https://evil.example" }],
    ["a protocol-relative link", { href: "//evil.example" }],
    ["a backslash link", { href: "/\\evil.example" }],
    ["a script link", { href: "javascript:alert(1)" }],
    ["no title", { title: " " }],
    ["a text time", { viewedAt: "today" }],
  ])("skips %s", (_name, extra) => {
    expect(normalizeRecentPage(page("a", NOW, extra), NOW)).toBeNull();
  });

  it("drops an unsafe image and unknown fields, and keeps the page", () => {
    expect(normalizeRecentPage(page("a", NOW, { imageUrl: "data:text/html,x", note: "x" }), NOW)).toEqual(page("a", NOW));
  });
});
