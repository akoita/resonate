/** The audio-check wait in the upload rights policy (#3011). */
import {
  AUDIO_CHECK_PENDING_REASON,
  evaluateUploadRightsDecision,
  publicStreamingRequiresCheck,
} from "../modules/rights/upload-rights-policy";

const base = {
  sourceType: "direct_upload",
  trustedSourceTypes: [],
  uploaderTier: "new",
  hasMetadataConflict: false,
  hasQuarantinedContent: false,
  hasDmcaContent: false,
};

describe("audio check before public listening (#3011)", () => {
  it("holds an unverified uploader's release while the check is pending", () => {
    const decision = evaluateUploadRightsDecision({ ...base, audioCheckPending: true });
    expect(decision).toMatchObject({ route: "QUARANTINED_REVIEW", reason: AUDIO_CHECK_PENDING_REASON });
    expect(decision.actions.publicVisible).toBe(false);
    expect(decision.flags).toEqual(expect.arrayContaining(["AWAITING_AUDIO_CHECK", "RESTRICT_MARKETPLACE", "RESTRICT_PAYOUTS"]));
  });

  it("publishes on the limited route once the check passed", () => {
    expect(evaluateUploadRightsDecision({ ...base, audioCheckPending: false }).route).toBe("LIMITED_MONITORING");
    expect(evaluateUploadRightsDecision(base).route).toBe("LIMITED_MONITORING");
  });

  it("never holds verified or trusted-source uploaders for it", () => {
    expect(evaluateUploadRightsDecision({ ...base, uploaderTier: "verified", audioCheckPending: true }).route).toBe("STANDARD_ESCROW");
    expect(
      evaluateUploadRightsDecision({ ...base, trustedSourceTypes: ["direct_upload"], audioCheckPending: true }).route,
    ).toBe("TRUSTED_FAST_PATH");
  });

  it("lets stronger findings win over the wait", () => {
    expect(evaluateUploadRightsDecision({ ...base, hasDmcaContent: true, audioCheckPending: true }).route).toBe("BLOCKED");
    const conflict = evaluateUploadRightsDecision({ ...base, hasMetadataConflict: true, audioCheckPending: true });
    expect(conflict.flags).toContain("MAJOR_CATALOG_RISK");
    expect(conflict.flags).not.toContain("AWAITING_AUDIO_CHECK");
  });

  it("is on unless a deployment turns it off", () => {
    expect(publicStreamingRequiresCheck({})).toBe(true);
    expect(publicStreamingRequiresCheck({ PUBLIC_STREAMING_REQUIRES_CHECK: "false" })).toBe(false);
    expect(publicStreamingRequiresCheck({ PUBLIC_STREAMING_REQUIRES_CHECK: "off" })).toBe(false);
    expect(publicStreamingRequiresCheck({ PUBLIC_STREAMING_REQUIRES_CHECK: "true" })).toBe(true);
  });
});
