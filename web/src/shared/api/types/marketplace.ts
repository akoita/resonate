// ========== Marketplace API ==========

export type APIListing = {
  listingId: string;
  tokenId: string;
  chainId: number;
  seller: string;
  price: string;
  amount: string;
  paymentToken: string;
  licenseType?: "personal" | "remix" | "commercial";
  royaltyBps?: number | null;
  tierListings?: Partial<Record<"personal" | "remix" | "commercial", string>> | null;
  status: string;
  expiresAt: string;
  listedAt: string;
  soldAt?: string;
  stem?: {
    id: string;
    title: string;
    type: string;
    track?: string;
  };
};

export type StemMintAuthorization = {
  stemId: string;
  chainId: number;
  contractAddress: `0x${string}`;
  tokenURI: string;
  authorization: {
    minter: `0x${string}`;
    to: `0x${string}`;
    amount: string;
    protectionId: string;
    royaltyReceiver: `0x${string}`;
    royaltyBps: number;
    remixable: boolean;
    parentIds: string[];
    deadline: string;
    nonce: `0x${string}`;
  };
  signature: `0x${string}`;
};

/**
 * EIP-712 voucher authorizing a ContentProtection `attestRelease`/`attest`
 * call. The backend (which holds the attestation-signer key) verifies the
 * caller's right to attest the release and returns a signed `(deadline,
 * signature)` pair the on-chain contract checks against `msg.sender`.
 */
export type AttestationVoucher = {
  attester: `0x${string}`;
  tokenId: string;
  deadline: number;
  signature: `0x${string}`;
};

// ========== Payout Eligibility API (#1498, ADR-BM-5) ==========

/** Stable machine codes for why an artist can/can't receive payouts. */
export type PayoutEligibilityReasonCode =
  | "human_verification_required"
  | "rights_review_required"
  | "payout_release_blocked"
  | "payouts_restricted"
  | "identity_verification_required"
  | "artist_profile_required";

export type PayoutEligibilityReason = {
  code: PayoutEligibilityReasonCode;
  /** Plain-language explanation. */
  message: string;
  /** The exact next step that unblocks this reason. */
  resolution: string;
};

/** The input states the gate evaluated, surfaced for honest display. */
export type PayoutEligibilityInputs = {
  humanVerificationState: "unverified" | "human_verified";
  rightsReviewState: string;
  payoutRelease: "none" | "held" | "standard" | "trusted";
  rightsFlags: string[];
  /** #2895: the payment provider's identity check, or not_required on this deployment. */
  payeeVerificationState?: "verified" | "not_verified" | "not_required";
  rightsRoute: string | null;
  hasReleases: boolean;
};

// ========== Payee verification (#2895) ==========

export type PayeeVerificationStatus = "not_started" | "pending" | "verified" | "needs_more" | "refused";

/** Settings → Get paid: the identity check a payment provider runs before anyone earns. */
export type PayeeVerificationState = {
  /** Whether a verified identity is required to earn on this deployment. */
  required: boolean;
  /** Whether the check can be started here. */
  available: boolean;
  status: PayeeVerificationStatus;
  country: string | null;
  verifiedAt: string | null;
};

export type PayoutEligibility = {
  artistId: string | null;
  eligible: boolean;
  reasons: PayoutEligibilityReason[];
  inputs: PayoutEligibilityInputs | null;
};

// ============ Immediate-delivery consent (#1776) ============

/** Whether a purchase has been delivered, or is held until the withdrawal period ends. */
export type DeliveryState = { state: "released" } | { state: "held"; availableAt: string };

export type PurchaseConsentSurface =
  | "stem_purchase"
  | "punchline_collect"
  | "credit_topup"
  | "collectible_mint"
  /** An Artist Pro subscription start (#2407); recorded by the subscription checkout only. */
  | "subscription";

/** The checkout wording, served by the backend so the app never carries its own copy. */
export type PurchaseConsentWording = {
  version: string;
  reviewStatus: string;
  heading: string;
  intro: string;
  deliverNow: { label: string; description: string; acknowledgement: string };
  wait: { label: string; description: string };
  mint: { explanation: string };
  confirmation: string;
};

export type PurchaseConsentRecord = {
  id: string;
  surface: PurchaseConsentSurface;
  subjectId: string;
  subjectLabel: string;
  licenseType: string | null;
  consented: boolean;
  acknowledgedWaiver: boolean;
  textVersion: string;
  transactionHash: string | null;
  purchaseRef: string | null;
  deliveryAvailableAt: string | null;
  createdAt: string;
};
