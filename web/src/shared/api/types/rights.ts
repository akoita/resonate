import type {
  ContentProvenanceState,
  HumanVerificationState,
  PlatformReviewState,
  RightsReviewState,
  RightsVerificationState,
} from "../../verificationSemantics";

export type HumanVerificationStatus = {
  verified: boolean;
  provider: string | null;
  status: string;
  score: number | null;
  threshold: number | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  requiredAfterReports: number;
  availableProviders?: Array<"mock" | "passport" | "worldcoin">;
  defaultProvider?: "mock" | "passport" | "worldcoin";
};

export type CuratorStakeTier = {
  key: string;
  label: string;
  description: string;
  multiplierBps: number;
};

export type CuratorBadge = {
  key: string;
  label: string;
  tone: "neutral" | "success" | "warning";
  description: string;
};

export type CuratorProfile = {
  walletAddress: string;
  score: number;
  effectiveScore: number;
  decayPenalty: number;
  successfulFlags: number;
  rejectedFlags: number;
  totalBounties: number;
  reportsFiled: number;
  activeReports: number;
  resolutionRate: number | null;
  lastActiveAt: string | null;
  stakeTier: CuratorStakeTier;
  humanVerification: HumanVerificationStatus;
  requiresHumanVerification: boolean;
  badges: CuratorBadge[];
};

export type CuratorReportingPolicy = {
  walletAddress: string;
  reportsFiled: number;
  requiresHumanVerification: boolean;
  message: string;
  stakeTier: CuratorStakeTier;
  humanVerification: HumanVerificationStatus;
};

export type RightsEvidenceSubjectType =
  | "upload"
  | "release"
  | "track"
  | "dispute"
  | "trusted_source_link_request";

export type RightsEvidenceRole = "reporter" | "creator" | "ops" | "trusted_source" | "system";

export type RightsEvidenceKind =
  | "trusted_catalog_reference"
  | "fingerprint_match"
  | "prior_publication"
  | "rights_metadata"
  | "proof_of_control"
  | "legal_notice"
  | "narrative_statement"
  | "internal_review_note"
  | "remix_watermark_match";

export type RightsEvidenceStrength = "low" | "medium" | "high" | "very_high";

export type RightsEvidenceVerificationStatus =
  | "unverified"
  | "verified"
  | "rejected"
  | "system_generated";

export type RightsEvidenceBundlePurpose =
  | "upload_review"
  | "dispute_report"
  | "creator_response"
  | "ops_review"
  | "jury_packet"
  | "rights_upgrade_request"
  | "trusted_source_link_request";

export type TrustedSourceType =
  | "distributor"
  | "label"
  | "official_artist_team"
  | "catalog_operator";

export type TrustedSourceTrustLevel = "standard" | "high" | "very_high";

export type TrustedSourceReviewState =
  | "pending_review"
  | "active"
  | "suspended"
  | "revoked"
  | "denied";

export type TrustedSourceLinkStatus = "active" | "suspended" | "revoked";

export type TrustedSourceLinkRequestStatus =
  | "submitted"
  | "under_review"
  | "approved"
  | "denied";

export type ReleaseRightsUpgradeRequestStatus =
  | "submitted"
  | "under_review"
  | "more_evidence_requested"
  | "approved_standard_escrow"
  | "approved_trusted_fast_path"
  | "denied";

export type ReleaseRightsUpgradeRequestedRoute =
  | "STANDARD_ESCROW"
  | "TRUSTED_FAST_PATH";

export type UploadRightsRoute =
  | "BLOCKED"
  | "QUARANTINED_REVIEW"
  | "LIMITED_MONITORING"
  | "STANDARD_ESCROW"
  | "TRUSTED_FAST_PATH";

export type RightsRouteReassessmentTrigger =
  | "evidence_submitted"
  | "trusted_source_linked"
  | "trusted_source_revoked"
  | "dispute_opened"
  | "appeal_opened"
  | "dmca_takedown"
  | "fingerprint_conflict"
  | "audit_sample"
  | "manual_review";

export type RightsRouteReassessmentStatus =
  | "pending_review"
  | "applied"
  | "confirmed_current"
  | "dismissed";

export type RightsEvidenceInput = {
  kind: RightsEvidenceKind;
  title: string;
  description?: string | null;
  sourceUrl?: string | null;
  sourceLabel?: string | null;
  claimedRightsholder?: string | null;
  artistName?: string | null;
  releaseTitle?: string | null;
  publicationDate?: string | null;
  isrc?: string | null;
  upc?: string | null;
  fingerprintConfidence?: number | null;
  strength?: RightsEvidenceStrength;
  verificationStatus?: RightsEvidenceVerificationStatus;
  attachments?: string[] | null;
  metadata?: Record<string, unknown> | null;
};

export type RightsEvidenceBundleInput = {
  subjectType: RightsEvidenceSubjectType;
  subjectId: string;
  submittedByRole: RightsEvidenceRole;
  submittedByAddress?: string | null;
  purpose: RightsEvidenceBundlePurpose;
  summary?: string | null;
  evidences: RightsEvidenceInput[];
};

export type RightsEvidenceRecord = RightsEvidenceInput & {
  id: string;
  subjectType: RightsEvidenceSubjectType;
  subjectId: string;
  submittedByRole: RightsEvidenceRole;
  submittedByAddress?: string | null;
  createdAt: string;
};

export type RightsEvidenceBundleRecord = {
  id: string;
  rightsUpgradeRequestId?: string | null;
  subjectType: RightsEvidenceSubjectType;
  subjectId: string;
  submittedByRole: RightsEvidenceRole;
  submittedByAddress?: string | null;
  purpose: RightsEvidenceBundlePurpose;
  summary?: string | null;
  createdAt: string;
  evidences: RightsEvidenceRecord[];
};

export type TrustedSourceRecord = {
  id: string;
  type: TrustedSourceType;
  name: string;
  sourceKey: string;
  trustLevel: TrustedSourceTrustLevel;
  reviewState: TrustedSourceReviewState;
  domain?: string | null;
  feedUrl?: string | null;
  traceability?: Record<string, unknown> | null;
  createdByAddress?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  revokedAt?: string | null;
  downgradedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TrustedSourceArtistLinkRecord = {
  id: string;
  artistId: string;
  trustedSourceId: string;
  status: TrustedSourceLinkStatus;
  trustLevel: TrustedSourceTrustLevel;
  sourceType: TrustedSourceType;
  approvedBy?: string | null;
  approvedAt?: string | null;
  revokedBy?: string | null;
  revokedAt?: string | null;
  revokeReason?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  trustedSource?: TrustedSourceRecord;
};

export type TrustedSourceLinkRequestRecord = {
  id: string;
  artistId: string;
  trustedSourceId?: string | null;
  requesterAddress: string;
  requestedSourceType: TrustedSourceType;
  sourceName: string;
  sourceKey: string;
  requestedTrustLevel: TrustedSourceTrustLevel;
  proofSummary: string;
  status: TrustedSourceLinkRequestStatus;
  decisionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  artist?: {
    id: string;
    userId: string;
    displayName: string;
  };
  trustedSource?: TrustedSourceRecord | null;
  evidenceBundles?: RightsEvidenceBundleRecord[];
};

export type RightsRouteReassessmentRecord = {
  id: string;
  releaseId: string;
  trigger: RightsRouteReassessmentTrigger;
  status: RightsRouteReassessmentStatus;
  previousRoute?: UploadRightsRoute | string | null;
  recommendedRoute?: UploadRightsRoute | string | null;
  nextRoute?: UploadRightsRoute | string | null;
  reason: string;
  actorAddress?: string | null;
  evidenceSubjectType?: string | null;
  evidenceSubjectId?: string | null;
  trustedSourceLinkId?: string | null;
  rightsUpgradeRequestId?: string | null;
  policyVersion?: string | null;
  flags?: string[] | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  release?: {
    id: string;
    title: string;
    artistId: string;
    rightsRoute?: string | null;
    rightsFlags?: string[] | null;
    rightsReason?: string | null;
    rightsSourceType?: string | null;
    artist?: {
      id: string;
      userId: string;
      displayName: string;
    } | null;
  } | null;
};

// ============ Takedown notices (#2664) ============

export type TakedownCategory = "copyright" | "impersonation" | "illegal_content" | "other";

export type TakedownCapacity = "rights_holder" | "authorized_agent" | "artist_themselves" | "someone_else";

export type TakedownStatus = "pending" | "upheld" | "rejected" | "countered";

export interface TakedownNoticeInput {
  trackId: string;
  claimantName: string;
  claimantCapacity: TakedownCapacity;
  claimantEmail: string;
  originalWorkUrl: string;
  contentLocation?: string;
  category: TakedownCategory;
  reason: string;
  goodFaith: boolean;
  /** Honeypot: always empty from a person. */
  website?: string;
}

export interface TakedownNoticeReceipt {
  id: string;
  trackId: string;
  status: TakedownStatus;
  createdAt: string;
  receiptSent?: boolean;
}

/** A notice about one of the signed-in creator's tracks: never the reporter's identity. */
export interface CreatorTakedownNotice {
  id: string;
  trackId: string;
  trackTitle: string;
  releaseId: string;
  releaseTitle: string;
  category: TakedownCategory;
  status: TakedownStatus;
  statementOfReasons: string | null;
  counterNotice: string | null;
  canCounter: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

/** The operator's view: every field of the notice. */
export interface AdminTakedownNotice {
  id: string;
  trackId: string;
  claimantName: string;
  claimantCapacity: TakedownCapacity | null;
  claimantEmail: string;
  originalWorkUrl: string;
  contentLocation: string | null;
  category: TakedownCategory;
  reason: string;
  goodFaithAt: string | null;
  status: TakedownStatus;
  counterNotice: string | null;
  statementOfReasons: string | null;
  resolvedAt: string | null;
  createdAt: string;
  track: {
    id: string;
    title: string;
    releaseId: string;
    /** #2794: the artist's note on the track, which a report may concern. */
    artistNote?: { text: string; status: string } | null;
    /** #2795: the artist's recorded intro on the track. */
    artistIntro?: { status: string; durationMs: number } | null;
  } | null;
}

export type TrustTier = {
  artistId: string;
  tier: string;
  economicTier?: string;
  stakeAmountWei: string;
  stakeAmountUsd?: string;
  tierStakeAmountWei?: string;
  tierStakeAmountUsd?: string;
  protocolMinimumStakeAmountWei?: string;
  protocolMinimumStakeAmountUsd?: string;
  policySource?: "contract" | "fallback";
  escrowDays: number;
  maxPriceMultiplier: number;
  maxListingPriceWei: string | null;
  maxListingPriceUsd?: string | null;
  maxListingPriceUncapped: boolean;
  /** True when publishing takes no deposit at all on this deployment (#2659). */
  depositWaived?: boolean;
  /** An operator lifted the upload limits for this artist (#2659). */
  uploadLimitsLifted?: boolean;
  totalUploads: number;
  cleanHistory: number;
  disputesLost: number;
  humanVerificationStatus?: HumanVerificationState;
  humanVerifiedAt?: string | null;
  platformReviewStatus?: PlatformReviewState;
};

export type ReleaseContentProtectionData = {
  tokenId?: string | null;
  staked: boolean;
  attested: boolean;
  /** Base units of `stakeAssetSymbol` (e.g. 5000000 for 5 USDC, wei for ETH). */
  stakeAmount: string;
  /** Asset the stake was paid in; ETH/18 when no stake is recorded yet. */
  stakeAssetSymbol?: string;
  stakeAssetDecimals?: number;
  stakeAssetToken?: string;
  /** Canonical USD value of the stake (or of the policy requirement when unstaked). */
  stakeAmountUsd?: string | null;
  depositedAt: string;
  active: boolean;
  escrowDays: number;
  /** Publishing needs no deposit right now (#2659), so "not staked" is expected. */
  depositWaived?: boolean;
  trustTier: string;
  economicTrustTier?: string;
  humanVerificationStatus?: HumanVerificationState;
  humanVerifiedAt?: string | null;
  platformReviewStatus?: PlatformReviewState;
  attestedAt: string;
  provenanceStatus?: ContentProvenanceState;
  rightsReviewState?: RightsReviewState;
  rightsVerificationStatus?: RightsVerificationState;
  rightsUpgradeRequestStatus?: ReleaseRightsUpgradeRequestStatus | null;
  rightsUpgradeRequestedRoute?: "STANDARD_ESCROW" | "TRUSTED_FAST_PATH" | null;
  rightsUpgradeDecisionReason?: string | null;
  rightsUpgradeReviewedAt?: string | null;
};

export type ReleaseRightsUpgradeRequestRecord = {
  id: string;
  releaseId: string;
  artistId: string;
  requestedByAddress: string;
  status: ReleaseRightsUpgradeRequestStatus;
  derivedRightsReviewState?: RightsReviewState | null;
  derivedRightsVerificationStatus?: RightsVerificationState | null;
  requestedRoute: ReleaseRightsUpgradeRequestedRoute;
  currentRouteAtSubmission?: string | null;
  summary?: string | null;
  decisionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  release?: {
    id: string;
    title: string;
    rightsRoute?: string | null;
    rightsFlags?: string[] | null;
    rightsReason?: string | null;
    artist?: {
      id: string;
      userId: string;
      displayName: string;
    } | null;
  } | null;
  evidenceBundles?: RightsEvidenceBundleRecord[];
};
