import { describe, expect, it } from "vitest";
import { claudeErrorMessage, claudeNotice, lastUsedLabel, safeResumeUrl } from "./assistantConsent";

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

describe("Continue with Claude notes (#3004)", () => {
  it("tells an existing account owner to sign in to link, and a new person to create an account", () => {
    expect(claudeNotice({ match: "email", email: "ada@example.test" })).toContain("sign in to it to link Claude");
    expect(claudeNotice({ match: "new", email: "ada@example.test" })).toContain("Create your Resonate account");
    expect(claudeNotice({ match: "new", email: null })).toMatch(/^You signed in with Claude\. /);
    expect(claudeNotice({ match: "linked", email: "ada@example.test" })).toBeNull();
  });

  it("explains a Claude sign-in that did not finish", () => {
    expect(claudeErrorMessage("cancelled")).toContain("cancelled");
    expect(claudeErrorMessage("failed")).toContain("another way");
    expect(claudeErrorMessage("unavailable")).toContain("can't be used");
    expect(claudeErrorMessage(null)).toBeNull();
    expect(claudeErrorMessage("<script>")).toBeNull();
  });
});
