import { describe, expect, it } from "vitest";
import { formatCurrency, formatDate, formatNumber } from "./format";
import { formatMoney, formatMoneyCompact } from "../lib/shows";

describe("locale-aware formatting (#2936)", () => {
  it("formats numbers and prices for the locale", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(1234567, "fr")).toBe("1 234 567");
    expect(formatCurrency(12.5, "USD")).toBe("$12.50");
    expect(formatCurrency(12.5, "EUR", "fr")).toBe("12,50 €");
  });

  it("returns an empty label for a value that is not a date", () => {
    expect(formatDate("nope", { month: "short", day: "numeric" })).toBe("");
  });

  it("formats dates for the locale, in UTC when asked", () => {
    const day = "2026-12-31T23:30:00Z";
    expect(formatDate(day, { month: "short", day: "numeric", timeZone: "UTC" })).toBe("Dec 31");
    expect(formatDate(day, { month: "long", day: "numeric", timeZone: "UTC" }, "fr")).toBe("31 décembre");
  });

  it("keeps the Shows money wording people already see in English", () => {
    expect(formatMoney(6_720_000, "EUR")).toBe("€67,200");
    expect(formatMoney(6_720_099, "USD")).toBe("$67,200");
    expect(formatMoneyCompact(6_720_000, "EUR")).toBe("€67.2k");
    expect(formatMoneyCompact(95_050, "USD")).toBe("$950.5");
    expect(formatMoneyCompact(95_000, "USD")).toBe("$950");
    expect(formatMoney(6_720_000, "EUR", "fr")).toBe("67 200 €");
  });
});
