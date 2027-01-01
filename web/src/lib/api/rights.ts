import type {
  AdminTakedownNotice,
  CreatorTakedownNotice,
  CuratorProfile,
  CuratorReportingPolicy,
  HumanVerificationStatus,
  ReleaseRightsUpgradeRequestStatus,
  ReleaseRightsUpgradeRequestedRoute,
  RightsEvidenceBundleInput,
  RightsEvidenceBundleRecord,
  RightsEvidenceInput,
  RightsRouteReassessmentRecord,
  RightsRouteReassessmentTrigger,
  TakedownNoticeInput,
  TakedownNoticeReceipt,
  TakedownStatus,
  TrustedSourceArtistLinkRecord,
  TrustedSourceLinkRequestRecord,
  TrustedSourceTrustLevel,
  TrustedSourceType,
  UploadRightsRoute,
  ReleaseContentProtectionData,
  ReleaseRightsUpgradeRequestRecord,
} from "../../shared/api/types";
import { API_BASE, apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

export async function getCuratorProfile(address: string) {
  return apiRequest<CuratorProfile>(`/metadata/curators/${address.toLowerCase()}`);
}

export async function getCuratorReportingPolicy(address: string) {
  return apiRequest<CuratorReportingPolicy>(`/metadata/curators/${address.toLowerCase()}/reporting-policy`);
}

export async function getHumanVerificationStatus(address: string) {
  return apiRequest<HumanVerificationStatus>(`/metadata/curators/${address.toLowerCase()}/verification`);
}

export async function getReleaseContentProtectionStatus(releaseId: string) {
  const response = await fetch(`${API_BASE}/metadata/content-protection/release/${releaseId}`, {
    cache: "no-store",
    headers: { "Cache-Control": "no-cache" },
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${detail || response.statusText}`);
  }
  return response.json() as Promise<ReleaseContentProtectionData>;
}

export async function submitHumanVerification(
  address: string,
  input: { provider?: string; proof?: string },
  token: string,
) {
  return apiRequest<CuratorProfile>(`/metadata/curators/${address.toLowerCase()}/verification`, {
    method: "POST",
    body: JSON.stringify(input),
  }, token);
}

export async function submitRightsEvidenceBundle(
  input: RightsEvidenceBundleInput,
  token: string,
) {
  return apiRequest<RightsEvidenceBundleRecord>("/metadata/evidence/bundles", {
    method: "POST",
    body: JSON.stringify(input),
  }, token);
}

export async function createRightsRouteReassessment(
  releaseId: string,
  input: {
    trigger?: RightsRouteReassessmentTrigger;
    reason?: string;
    recommendedRoute?: UploadRightsRoute;
    evidenceSubjectType?: string;
    evidenceSubjectId?: string;
    trustedSourceLinkId?: string;
    rightsUpgradeRequestId?: string;
    flags?: string[];
  },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord>(
    `/metadata/rights-reassessments/releases/${releaseId}`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function sampleRightsRouteAudits(
  input: { limit?: number; reason?: string },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord[]>(
    "/metadata/rights-reassessments/audit-sample",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function reviewRightsRouteReassessment(
  reassessmentId: string,
  input: {
    action: "apply_route" | "confirm_current" | "dismiss";
    nextRoute?: UploadRightsRoute;
    reason?: string;
  },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord>(
    `/metadata/rights-reassessments/${reassessmentId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function submitTrustedSourceLinkRequest(
  input: {
    requestedSourceType: TrustedSourceType;
    sourceName: string;
    sourceKey?: string;
    requestedTrustLevel?: TrustedSourceTrustLevel;
    proofSummary: string;
    domain?: string;
    feedUrl?: string;
    traceability?: Record<string, unknown>;
    evidences?: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<TrustedSourceLinkRequestRecord>(
    "/metadata/trusted-sources/link-requests",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function listMyTrustedSourceLinks(token: string) {
  return apiRequest<TrustedSourceArtistLinkRecord[]>(
    "/metadata/trusted-sources/links/me",
    {},
    token,
  );
}

export async function listPendingTrustedSourceLinkRequests(
  token: string,
  limit = 20,
) {
  return apiRequest<TrustedSourceLinkRequestRecord[]>(
    `/metadata/trusted-sources/link-requests/pending?limit=${limit}`,
    {},
    token,
  );
}

export async function reviewTrustedSourceLinkRequest(
  requestId: string,
  input: {
    action: "under_review" | "approve" | "deny";
    decisionReason?: string;
    trustLevel?: TrustedSourceTrustLevel;
    reviewState?: "active" | "suspended" | "revoked";
  },
  token: string,
) {
  return apiRequest<TrustedSourceLinkRequestRecord>(
    `/metadata/trusted-sources/link-requests/${requestId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function getLatestReleaseRightsUpgradeRequest(
  releaseId: string,
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord | null>(
    `/metadata/release-rights/releases/${releaseId}`,
    {},
    token,
  );
}

export async function submitReleaseRightsUpgradeRequest(
  releaseId: string,
  input: {
    summary: string;
    requestedRoute?: ReleaseRightsUpgradeRequestedRoute;
    evidences: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord>(
    `/metadata/release-rights/releases/${releaseId}/request`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function listPendingReleaseRightsUpgradeRequests(
  token: string,
  limit = 20,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord[]>(
    `/metadata/release-rights/requests/pending?limit=${limit}`,
    {},
    token,
  );
}

export async function reviewReleaseRightsUpgradeRequest(
  requestId: string,
  input: {
    action: ReleaseRightsUpgradeRequestStatus;
    decisionReason?: string;
    note?: string;
    evidences?: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord>(
    `/metadata/release-rights/requests/${requestId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export function fileTakedownNotice(input: TakedownNoticeInput) {
  return apiRequest<TakedownNoticeReceipt>("/api/dmca/report", {
    method: "POST",
    body: JSON.stringify(input),
    silentErrorCodes: [400, 404, 429],
  });
}

export function getMyTakedownNotices(token: string) {
  return apiRequest<CreatorTakedownNotice[]>("/api/dmca/mine", {}, token);
}

export function fileTakedownCounterNotice(token: string, reportId: string, counterNotice: string) {
  return apiRequest<{ id: string; status: TakedownStatus }>(
    "/api/dmca/counter",
    { method: "POST", body: JSON.stringify({ reportId, counterNotice }) },
    token,
  );
}

export function listAdminTakedownNotices(token: string, status?: TakedownStatus) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return apiRequest<AdminTakedownNotice[]>(`/api/dmca${query}`, {}, token);
}

export function resolveTakedownNotice(
  token: string,
  reportId: string,
  input: { outcome: "upheld" | "rejected"; statementOfReasons?: string },
  stepUpProof?: string,
) {
  return apiRequest<{ outcome: "upheld" | "rejected"; trackId: string }>(
    `/api/dmca/${encodeURIComponent(reportId)}/resolve`,
    { method: "PATCH", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

/** Votes on a dispute as the signed-in juror. */
export function castDisputeJuryVote(token: string, id: string, input: { jurorAddr: string; vote: "reporter" | "creator" }) {
  return apiRequest<unknown>(
    `/metadata/disputes/${encodeURIComponent(id)}/jury-vote`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Admin: open disputes, oldest first. */
export function listPendingDisputes<T>(token: string, limit = 50) {
  return apiRequest<T[]>(`/metadata/disputes/pending?limit=${limit}`, {}, token);
}

export function markDisputeUnderReview(token: string, id: string) {
  return apiRequest<unknown>(`/metadata/disputes/${encodeURIComponent(id)}/review`, { method: "PATCH" }, token);
}

export function resolveDispute(token: string, id: string, outcome: string, stepUpProof?: string) {
  return apiRequest<unknown>(
    `/metadata/disputes/${encodeURIComponent(id)}/resolve`,
    { method: "PATCH", body: JSON.stringify({ outcome }), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}
