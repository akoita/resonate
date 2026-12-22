import type { RightsEvidenceKind, RightsEvidenceStrength } from "./api";
import { getCreatorRightsEvidenceOption, normalizeRightsEvidenceUrl } from "./rightsEvidence";

/** Rights evidence an artist may add while uploading, before the release exists. */
export type UploadRightsEvidence = {
  summary: string;
  evidenceKind: RightsEvidenceKind;
  title: string;
  sourceUrl: string;
  claimedRightsholder: string;
  sourceLabel: string;
  artistName: string;
  publicationDate: string;
  isrc: string;
  upc: string;
  description: string;
  strength: RightsEvidenceStrength;
};

export const EMPTY_UPLOAD_RIGHTS_EVIDENCE: UploadRightsEvidence = {
  summary: "",
  evidenceKind: "proof_of_control",
  title: "",
  sourceUrl: "",
  claimedRightsholder: "",
  sourceLabel: "",
  artistName: "",
  publicationDate: "",
  isrc: "",
  upc: "",
  description: "",
  strength: "high",
};

/** Whether anything was typed. The two pickers always have a value, so they do not count. */
export function hasUploadRightsEvidence(evidence: UploadRightsEvidence): boolean {
  return Object.entries(evidence).some(
    ([field, value]) => field !== "evidenceKind" && field !== "strength" && value.trim().length > 0,
  );
}

/** What must be fixed before the evidence can be sent, or null when it is complete or empty. */
export function uploadRightsEvidenceProblem(evidence: UploadRightsEvidence): string | null {
  if (!hasUploadRightsEvidence(evidence)) return null;
  const complete =
    evidence.summary.trim().length > 20 &&
    Boolean(evidence.title.trim() && evidence.sourceUrl.trim() && evidence.claimedRightsholder.trim());
  if (!complete) {
    return "Complete the rights summary, evidence title, evidence URL, and claimed rightsholder, or clear the evidence fields before publishing.";
  }
  try {
    normalizeRightsEvidenceUrl(evidence.sourceUrl);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Please provide a valid rights evidence URL before publishing.";
  }
}

/** The review request sent once the release exists. */
export function uploadRightsEvidenceRequest(evidence: UploadRightsEvidence, primaryArtist: string, releaseTitle: string) {
  return {
    summary: evidence.summary.trim(),
    requestedRoute: "STANDARD_ESCROW" as const,
    evidences: [
      {
        kind: evidence.evidenceKind,
        title: evidence.title.trim(),
        sourceUrl: normalizeRightsEvidenceUrl(evidence.sourceUrl),
        claimedRightsholder: evidence.claimedRightsholder.trim(),
        sourceLabel: evidence.sourceLabel.trim() || undefined,
        artistName: evidence.artistName.trim() || primaryArtist.trim() || undefined,
        releaseTitle: releaseTitle.trim(),
        publicationDate: evidence.publicationDate.trim() || undefined,
        isrc: evidence.isrc.trim() || undefined,
        upc: evidence.upc.trim() || undefined,
        description: evidence.description.trim() || undefined,
        strength: evidence.strength,
        verificationStatus: "unverified" as const,
        metadata: {
          submissionContext: "upload_flow",
          evidenceLabel: getCreatorRightsEvidenceOption(evidence.evidenceKind).label,
        },
      },
    ],
  };
}
