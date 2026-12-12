import { describe, expect, it } from "vitest";
import { isFullyAiGenerated } from "./fullyAiNotForSale";

describe("isFullyAiGenerated", () => {
  it("matches only the fully AI-generated level", () => {
    expect(isFullyAiGenerated({ level: "all" })).toBe(true);
    expect(isFullyAiGenerated("ALL")).toBe(true);
    expect(isFullyAiGenerated(" all ")).toBe(true);
    expect(isFullyAiGenerated({ level: "partly" })).toBe(false);
    expect(isFullyAiGenerated({ level: "none" })).toBe(false);
    expect(isFullyAiGenerated({ level: "undeclared" })).toBe(false);
    expect(isFullyAiGenerated("PARTLY")).toBe(false);
    expect(isFullyAiGenerated(null)).toBe(false);
    expect(isFullyAiGenerated(undefined)).toBe(false);
    expect(isFullyAiGenerated({})).toBe(false);
  });
});
