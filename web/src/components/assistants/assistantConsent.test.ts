import { describe, expect, it } from "vitest";
import { lastUsedLabel, safeResumeUrl } from "./assistantConsent";

describe("assistant consent helpers (#2807)", () => {
  it("resumes only on Resonate's own sign-in server", () => {
    const api = "https://api.example.test";
    expect(safeResumeUrl("https://api.example.test/oauth/auth/abc", api)).toBe("https://api.example.test/oauth/auth/abc");
    expect(safeResumeUrl("https://evil.example/oauth/auth/abc", api)).toBeNull();
    expect(safeResumeUrl("javascript:alert(1)", api)).toBeNull();
    expect(safeResumeUrl("/oauth/auth/abc", api)).toBeNull();
    expect(safeResumeUrl("https://api.example.test.evil.example/x", api)).toBeNull();
  });

  it("says when an assistant was last used", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(lastUsedLabel(null, now)).toBe("Not used yet");
    expect(lastUsedLabel("2026-12-02T11:59:30Z", now)).toBe("Used just now");
    expect(lastUsedLabel("2026-12-02T11:30:00Z", now)).toBe("Used 30 minutes ago");
    expect(lastUsedLabel("2026-12-02T09:00:00Z", now)).toBe("Used 3 hours ago");
    expect(lastUsedLabel("2026-11-30T12:00:00Z", now)).toBe("Used 2 days ago");
  });
});
