import { describe, expect, it } from "vitest";
import { suggestedCredit } from "./artistCredit";

const account = { displayName: "Nova", profileType: "manager" };

describe("suggestedCredit", () => {
  it("fills in the name of an account that uploads its own music", () => {
    expect(suggestedCredit({ ...account, uploadsFor: "own" })).toBe("Nova");
  });

  it("never fills in a manager's or label's name", () => {
    expect(suggestedCredit({ ...account, uploadsFor: "managed" })).toBe("");
    expect(suggestedCredit({ displayName: "Nova", profileType: "public_artist", uploadsFor: "managed" })).toBe("");
  });

  it("leaves accounts that never answered as they were", () => {
    expect(suggestedCredit({ ...account, uploadsFor: null })).toBe("");
    expect(suggestedCredit({ displayName: "Nova" })).toBe("");
    expect(suggestedCredit({ displayName: "Nova", profileType: "public_artist" })).toBe("Nova");
    expect(suggestedCredit(null)).toBe("");
  });
});
