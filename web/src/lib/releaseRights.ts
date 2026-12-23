import { normalizeRightsVerificationState, type RightsVerificationState } from "./verificationSemantics";

/**
 * The one plain sentence a listener reads about a release's rights (#3029).
 * Each review state keeps its own sentence, so the plain line never claims more
 * than the label behind it (docs/features/verification_language.md). It says
 * nothing about deposits, account trust or human verification: those are
 * separate signals, one tap away in the full detail.
 */
export type RightsLineKey = RightsVerificationState | "ai_generated";

export function releaseRightsLineKey(input: {
  reviewState?: string | null;
  verificationStatus?: string | null;
  aiGenerated?: boolean;
}): RightsLineKey {
  const state = normalizeRightsVerificationState(input.reviewState || input.verificationStatus);
  // Resonate made it, so "not reviewed" would point at an artist who isn't there.
  return input.aiGenerated && state === "not_reviewed" ? "ai_generated" : state;
}

/** States a listener should notice; everything else stays quiet. */
export function rightsLineNeedsAttention(key: RightsLineKey): boolean {
  return key === "disputed" || key === "denied";
}

const FULL_DETAIL_ROLES = new Set(["admin", "operator", "curator"]);

/** Who sees the full rights panel straight away: people who manage or review the release. */
export function seesFullRightsPanel(input: { manages: boolean; role?: string | null }): boolean {
  return input.manages || FULL_DETAIL_ROLES.has(input.role ?? "");
}
