import type {
  ManagementGrant,
  ManagementRecoveryDecision,
  ManagementScope,
  ManagementTransfer,
  ManagementTransferRecovery,
  MyManagement,
  MyManagementRecoveriesResponse,
  PendingManagementInvitations,
  PendingManagementRecoveriesResponse,
  ResourceManagementAccess,
} from "../../shared/api/types";
import { apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

export function canRequestManagementTransferRecovery(transfer: ManagementTransferRecovery) {
  return transfer.eligible
    && transfer.recovery?.status !== "pending"
    && transfer.recovery?.status !== "approved";
}

export function getMyManagement(token: string) {
  return apiRequest<MyManagement>("/management/me", {}, token);
}

export function getPendingManagementInvitations(token: string) {
  return apiRequest<PendingManagementInvitations>(
    "/management/invitations/pending",
    { cache: "no-store" },
    token,
  );
}

export function getMyManagementRecoveries(token: string) {
  return apiRequest<MyManagementRecoveriesResponse>("/management/recoveries/me", { cache: "no-store" }, token);
}

export function requestManagementTransferRecovery(token: string, transferId: string, evidence: string) {
  return apiRequest<unknown>(
    `/management/transfers/${encodeURIComponent(transferId)}/recovery-requests`,
    { method: "POST", body: JSON.stringify({ evidence }) },
    token,
  ).then(() => undefined);
}

export function getPendingManagementRecoveries(token: string) {
  return apiRequest<PendingManagementRecoveriesResponse>("/management/recoveries/pending", { cache: "no-store" }, token);
}

export function reviewManagementRecovery(
  token: string,
  recoveryId: string,
  input: { decision: ManagementRecoveryDecision; note: string },
  stepUpProof?: string,
) {
  return apiRequest<unknown>(
    `/management/recoveries/${encodeURIComponent(recoveryId)}`,
    { method: "PATCH", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  ).then(() => undefined);
}

// A visitor who does not manage the artist or release gets 403. That is an
// answer, not an error worth logging on every public page view.
export function getArtistManagementAccess(token: string, artistId: string) {
  return apiRequest<ResourceManagementAccess>(
    `/management/artists/${encodeURIComponent(artistId)}/access`, { silentErrorCodes: [403] }, token,
  );
}

export function getReleaseManagementAccess(token: string, releaseId: string) {
  return apiRequest<ResourceManagementAccess>(
    `/management/releases/${encodeURIComponent(releaseId)}/access`, { silentErrorCodes: [403] }, token,
  );
}

export function inviteManager(
  token: string,
  input: {
    recipientEmail: string;
    artistId?: string;
    releaseId?: string;
    scopes: ManagementScope[];
    expiresAt?: string;
  },
) {
  return apiRequest<ManagementGrant>(
    "/management/grants", { method: "POST", body: JSON.stringify(input) }, token,
  );
}

/** Narrow an accepted grant immediately; broader access requires a new invitation. */
export function narrowManagementGrant(
  token: string,
  grantId: string,
  input: { scopes?: ManagementScope[]; expiresAt?: string },
) {
  return apiRequest<ManagementGrant>(
    `/management/grants/${encodeURIComponent(grantId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export function respondToManagementGrant(
  token: string,
  grantId: string,
  action: "accept" | "decline" | "revoke",
) {
  return apiRequest<ManagementGrant>(
    `/management/grants/${encodeURIComponent(grantId)}/${action}`,
    { method: "POST" }, token,
  );
}

export function inviteManagementTransfer(
  token: string,
  input: {
    recipientEmail: string;
    artistId?: string;
    releaseIds?: string[];
    allManagedReleases?: boolean;
    expiresAt?: string;
  },
) {
  return apiRequest<ManagementTransfer>(
    "/management/transfers", { method: "POST", body: JSON.stringify(input) }, token,
  );
}

export function respondToManagementTransfer(
  token: string,
  transferId: string,
  action: "accept" | "decline" | "cancel",
) {
  return apiRequest<ManagementTransfer>(
    `/management/transfers/${encodeURIComponent(transferId)}/${action}`,
    { method: "POST" }, token,
  );
}
