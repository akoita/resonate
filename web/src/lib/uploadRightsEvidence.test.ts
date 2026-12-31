import { describe, expect, it } from "vitest";
import {
  EMPTY_UPLOAD_RIGHTS_EVIDENCE,
  hasUploadRightsEvidence,
  uploadRightsEvidenceProblem,
  uploadRightsEvidenceRequest,
} from "./uploadRightsEvidence";

const complete = {
  ...EMPTY_UPLOAD_RIGHTS_EVIDENCE,
  summary: "I wrote and recorded this song myself.",
  title: "Distributor statement",
  sourceUrl: "https://example.test/statement",
  claimedRightsholder: "Aya Lune",
};

describe("rights evidence added while uploading", () => {
  it("is optional, and all or nothing once started", () => {
    expect(hasUploadRightsEvidence(EMPTY_UPLOAD_RIGHTS_EVIDENCE)).toBe(false);
    expect(uploadRightsEvidenceProblem(EMPTY_UPLOAD_RIGHTS_EVIDENCE)).toBeNull();
    expect(uploadRightsEvidenceProblem({ ...EMPTY_UPLOAD_RIGHTS_EVIDENCE, upc: "1" })).toMatch(/^Complete the rights summary/);
    expect(uploadRightsEvidenceProblem(complete)).toBeNull();
  });

  it("asks for a standard review of the release", () => {
    const request = uploadRightsEvidenceRequest(complete, " Aya Lune ", "Night Drive ");
    expect(request.requestedRoute).toBe("STANDARD_ESCROW");
    expect(request.evidences[0]).toMatchObject({
      kind: "proof_of_control",
      artistName: "Aya Lune",
      releaseTitle: "Night Drive",
      sourceUrl: "https://example.test/statement",
      verificationStatus: "unverified",
      metadata: { submissionContext: "upload_flow" },
    });
  });
});
