import { describe, expect, it } from "vitest";
import { AI_DJ_HREF, aiDjStarterHref, starterIntentFrom } from "./aiDjRoute";

describe("AI DJ route (#2746)", () => {
  it("is its own page", () => {
    expect(AI_DJ_HREF).toBe("/dj");
  });

  it("round-trips a starter intent through the URL", () => {
    const href = aiDjStarterHref("late night");
    expect(href).toBe("/dj?starter=late%20night");
    expect(starterIntentFrom(href.slice(href.indexOf("?")))).toBe("late night");
  });

  it("reads no starter from an empty or blank search", () => {
    expect(starterIntentFrom("")).toBeNull();
    expect(starterIntentFrom("?starter=%20")).toBeNull();
  });
});
