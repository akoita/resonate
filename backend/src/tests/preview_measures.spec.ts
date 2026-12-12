import { aiDeclarationRows, guard, guardedShare, median, resolvePeriod, weekBuckets } from "../modules/preview_measures/preview_measures.service";

describe("preview measures helpers (#2670)", () => {
  it("hides counts from 1 to 4", () => {
    expect(guard(0)).toBe(0);
    expect(guard(1)).toBeNull();
    expect(guard(4)).toBeNull();
    expect(guard(5)).toBe(5);
  });

  it("gives a share only on a base of five or more, and never reveals a hidden part", () => {
    expect(guardedShare(5, 6)).toBe(83.3);
    expect(guardedShare(0, 5)).toBe(0);
    expect(guardedShare(2, 10)).toBeNull();
    expect(guardedShare(4, 4)).toBeNull();
  });

  it("finds the median", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it("checks the period and splits it into weeks", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    const fallback = resolvePeriod(undefined, undefined, now);
    expect(fallback.to).toEqual(now);
    expect(fallback.from).toEqual(new Date("2026-11-12T00:00:00Z"));
    expect(() => resolvePeriod("nope")).toThrow("Use dates like");
    expect(() => resolvePeriod("2026-12-02", "2026-12-01")).toThrow("before the end date");
    expect(() => resolvePeriod("2026-01-01", "2026-12-01")).toThrow("at most 92 days");
    const weeks = weekBuckets({ from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-11-17T00:00:00Z") });
    expect(weeks.map((w) => w.end.toISOString())).toEqual([
      "2026-11-08T00:00:00.000Z",
      "2026-11-15T00:00:00.000Z",
      "2026-11-17T00:00:00.000Z",
    ]);
  });
});

describe("aiDeclarationRows (#1164)", () => {
  it("lists every level in a fixed order and hides small groups", () => {
    // The total is hidden too, or it would give the hidden ALL count away.
    const rows = aiDeclarationRows(new Map([["NONE", 9], ["ALL", 3], ["UNDECLARED", 8]]));
    expect(rows.total).toBeNull();
    // Shares are hidden too: 9 at 45% would give the total, and with it the hidden 3.
    expect(rows.levels).toEqual([
      { level: "NONE", count: 9, share: null },
      { level: "PARTLY", count: 0, share: null },
      { level: "ALL", count: null, share: null },
      { level: "UNDECLARED", count: 8, share: null },
    ]);
  });

  it("gives no share when the total is under five", () => {
    const rows = aiDeclarationRows(new Map([["NONE", 2]]));
    expect(rows.total).toBeNull();
    expect(rows.levels[0]).toEqual({ level: "NONE", count: null, share: null });
  });
});

describe("aiDeclarationRows totals (#1164)", () => {
  it("shows the total when no level is hidden", () => {
    const rows = aiDeclarationRows(new Map([["NONE", 5], ["ALL", 5]]));
    expect(rows.total).toBe(10);
    expect(rows.levels[0]).toEqual({ level: "NONE", count: 5, share: 50 });
  });

  it("hides a level named in hide (fewer than five listeners) however many plays it has", () => {
    const rows = aiDeclarationRows(new Map([["NONE", 20], ["ALL", 6]]), new Set(["ALL"]));
    expect(rows.levels[2]).toEqual({ level: "ALL", count: null, share: null });
    expect(rows.total).toBeNull();
  });
});
