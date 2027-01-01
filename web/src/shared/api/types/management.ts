export type ManagementScope =
  | "PROFILE_EDIT"
  | "CATALOG_READ"
  | "CATALOG_METADATA"
  | "CATALOG_MEDIA"
  | "TRACK_METADATA"
  | "TRACK_AUDIO";

export type ManagementGrant = {
  id: string;
  artistId: string | null;
  releaseId: string | null;
  scopes: ManagementScope[];
  status: "pending" | "active" | "declined" | "revoked";
  expiresAt: string | null;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  granteeUserId?: string;
  granteeEmail?: string;
  resourceName?: string;
};

export type ManagementTransfer = {
  id: string;
  resourceType: "artist_profile" | "release";
  resourceIds: string[];
  resources?: { id: string; name: string }[];
  status: "pending" | "accepted" | "declined" | "cancelled";
  expiresAt: string | null;
};

export type PendingManagementGrantInvitation = {
  id: string;
  artistId: string | null;
  releaseId: string | null;
  resourceName: string;
  scopes: ManagementScope[];
  expiresAt: string | null;
};

export type PendingManagementTransferInvitation = {
  id: string;
  resourceType: "artist_profile" | "release";
  resources: { id: string; name: string }[];
  expiresAt: string | null;
};

export type PendingManagementInvitations = {
  grants: PendingManagementGrantInvitation[];
  transfers: PendingManagementTransferInvitation[];
};

export type ManagementRecoveryStatus = "pending" | "approved" | "rejected";

export type ManagementTransferRecovery = {
  id: string;
  resourceType: "artist_profile" | "release";
  resourceIds: string[];
  resources: { id: string; name: string }[];
  acceptedAt: string | null;
  eligible: boolean;
  recovery: {
    id: string;
    status: ManagementRecoveryStatus;
    reviewedAt: string | null;
  } | null;
};

export type ManagementRecoveryRequest = {
  id: string;
  transferId: string;
  resourceType: "artist_profile" | "release";
  resources: { id: string; name: string }[];
  requesterEmail: string | null;
  recipientEmail: string | null;
  evidence: string;
  createdAt: string;
};

export type MyManagementRecoveriesResponse = {
  transfers: ManagementTransferRecovery[];
};

export type PendingManagementRecoveriesResponse = {
  requests: ManagementRecoveryRequest[];
};

export type ManagementRecoveryDecision = "approve" | "reject";

export type ManagedArtistSummary = {
  id: string;
  name: string;
  grantId?: string | null;
  scopes?: ManagementScope[];
  source?: "grant" | "approved_claim";
};

export type ManagedReleaseSummary = {
  id: string;
  title: string;
  artistId: string;
  grantId?: string;
  scopes?: ManagementScope[];
};

export type MyManagement = {
  ownedArtists: ManagedArtistSummary[];
  managedArtists: ManagedArtistSummary[];
  ownedReleases: ManagedReleaseSummary[];
  managedReleases: ManagedReleaseSummary[];
  pendingGrants: ManagementGrant[];
  pendingTransfers: ManagementTransfer[];
  outgoingTransfers: (ManagementTransfer & { recipientEmail?: string })[];
};

export type ResourceManagementAccess = {
  resourceType: "artist_profile" | "release";
  resourceId: string;
  currentUserAccess: { isOwner: boolean; scopes: ManagementScope[] };
  grants: ManagementGrant[];
};
