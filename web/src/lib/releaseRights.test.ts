import { describe, expect, it } from "vitest";
import en from "../i18n/messages/en.json";
import fr from "../i18n/messages/fr.json";
import { releaseRightsLineKey, rightsLineNeedsAttention, seesFullRightsPanel } from "./releaseRights";
import { RIGHTS_VERIFICATION_COPY } from "./verificationSemantics";

const KEYS = [...Object.keys(RIGHTS_VERIFICATION_COPY), "ai_generated"];

describe("release rights line (#3029)", () => {
  it("has a sentence for every review state in both languages", () => {
    for (const messages of [en, fr]) {
      expect(Object.keys(messages.Release.rights).sort()).toEqual([...KEYS].sort());
    }
  });

  it("never brings deposits or personhood into the plain line, and keeps 'verified' out of it", () => {
    for (const line of Object.values(en.Release.rights)) {
      expect(line).not.toMatch(/deposit|stake|escrow|human|verified/i);
    }
  });

  it("follows the review state, then the older status", () => {
    expect(releaseRightsLineKey({ reviewState: "disputed", verificationStatus: "rights_verified" })).toBe("disputed");
    expect(releaseRightsLineKey({ verificationStatus: "platform_reviewed" })).toBe("approved_with_limits");
    expect(releaseRightsLineKey({})).toBe("not_reviewed");
  });

  it("explains AI-generated releases, unless a review says something stronger", () => {
    expect(releaseRightsLineKey({ aiGenerated: true })).toBe("ai_generated");
    expect(releaseRightsLineKey({ aiGenerated: true, reviewState: "disputed" })).toBe("disputed");
  });

  it("flags only the states a listener should notice", () => {
    expect(KEYS.filter((key) => rightsLineNeedsAttention(key as never))).toEqual(["denied", "disputed"]);
  });

  it("opens the full panel for people who manage or review the release only", () => {
    expect(seesFullRightsPanel({ manages: true, role: "listener" })).toBe(true);
    expect(seesFullRightsPanel({ manages: false, role: "operator" })).toBe(true);
    expect(seesFullRightsPanel({ manages: false, role: "listener" })).toBe(false);
    expect(seesFullRightsPanel({ manages: false, role: null })).toBe(false);
  });
});
