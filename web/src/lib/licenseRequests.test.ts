import { describe, expect, it } from "vitest";
import { licenseRequestErrorKey, licenseRequestKindKey, licenseRequestStatusKey } from "./licenseRequests";

describe("licence request message keys (#3133)", () => {
  it.each([
    ["own_track", "error.ownTrack"],
    ["artist_unreachable", "error.artistUnreachable"],
    ["already_asked", "error.alreadyAsked"],
    ["daily_limit", "error.dailyLimit"],
    ["fully_ai_not_paid", "error.aiNotPaid"],
  ])("names the reason for %s", (code, key) => {
    expect(licenseRequestErrorKey(code)).toBe(key);
  });

  it("falls back to a plain 'not sent' for an unknown or missing code", () => {
    expect(licenseRequestErrorKey("server_exploded")).toBe("error.send");
    expect(licenseRequestErrorKey(null)).toBe("error.send");
    expect(licenseRequestErrorKey(undefined)).toBe("error.send");
    // A code is never read as a property of Object.prototype.
    expect(licenseRequestErrorKey("constructor")).toBe("error.send");
  });

  it("labels the two kinds and the three statuses", () => {
    expect(licenseRequestKindKey("business_use")).toBe("kind.business");
    expect(licenseRequestKindKey("release_outside")).toBe("kind.release");
    expect(licenseRequestStatusKey("pending")).toBe("status.pending");
    expect(licenseRequestStatusKey("open")).toBe("status.open");
    expect(licenseRequestStatusKey("declined")).toBe("status.declined");
  });
});
