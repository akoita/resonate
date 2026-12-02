import { describe, expect, it } from "vitest";
import { socialShareTargets } from "./resonanceSocial";

describe("Resonance post links", () => {
  const targets = socialShareTargets("My 2026 in Resonance: 12h & 38 artists", "https://example.test/resonance");

  it("offers X first, then the other networks", () => {
    expect(targets.map((target) => target.id)).toEqual(["x", "bluesky", "threads", "linkedin", "facebook", "whatsapp", "telegram"]);
  });

  it("fills in the caption and link, safely encoded", () => {
    const x = new URL(targets[0].href);
    expect(x.origin).toBe("https://x.com");
    expect(x.searchParams.get("text")).toBe("My 2026 in Resonance: 12h & 38 artists");
    expect(x.searchParams.get("url")).toBe("https://example.test/resonance");
    for (const target of targets) {
      expect(new URL(target.href).protocol).toBe("https:");
      expect(decodeURIComponent(target.href)).toContain("https://example.test/resonance");
    }
  });
});
