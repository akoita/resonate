import type { AgentMixCoverage } from "./api";
import { myMixCoverageNotes } from "./agentMyMix";
import type { Translator } from "../i18n/translator";

/**
 * Plain words for an AI DJ pick that came back empty (#2056). The backend's
 * selector reason says whether nothing in the catalog matches the session's
 * filters (the gap is recorded as demand, ADR-TE-4) or whether every matching
 * track has already played; the raw status code is never shown.
 */
const NO_MATCH_REASONS = new Set(["no_matching_taste_candidates", "empty_catalog"]);

export function humanPickReason(
  status: string | undefined,
  reason: string | undefined,
  mixCoverage: AgentMixCoverage | null | undefined,
  t: Translator<"Dj">,
): string {
  const mixNotes = myMixCoverageNotes(mixCoverage, t);
  if (status === "no_tracks") {
    if (mixNotes.length > 0) return mixNotes.join(" ");
    return t(reason && NO_MATCH_REASONS.has(reason) ? "empty.noMatch" : "empty.allHeard");
  }
  const reasonText = t(
    status === "all_rejected"
      ? "empty.rejected"
      : reason === "no_matching_taste_candidates" ? "empty.noVibes" : "empty.unknown",
  );
  return mixNotes.length > 0 ? `${reasonText} ${mixNotes.join(" ")}` : reasonText;
}

/**
 * The same for a session that has already played something, where "nothing
 * matches" would be wrong: the matches, or the nearest tracks, are used up.
 */
export function noMorePicksReason(
  status: string | undefined,
  reason: string | undefined,
  mixCoverage: AgentMixCoverage | null | undefined,
  t: Translator<"Dj">,
): string {
  if (status === "no_tracks" && myMixCoverageNotes(mixCoverage, t).length === 0) return t("empty.usedUp");
  return humanPickReason(status, reason, mixCoverage, t);
}
