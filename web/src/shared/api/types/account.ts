import type { PlatformNoticeCategory } from "./notices";

export type WalletRecord = {
  id: string;
  userId: string;
  address: string;
  chainId: number;
  balanceUsd: number;
  monthlyCapUsd: number;
  spentUsd: number;
  accountType?: string | null;
  provider?: string | null;
  ownerAddress?: string | null;
  entryPoint?: string | null;
  factory?: string | null;
  paymaster?: string | null;
  bundler?: string | null;
  salt?: string | null;
  deploymentTxHash?: string | null;
};

/** #2662: why sign-up needs, or refused, an invitation code. */
export type AuthInviteStatus =
  | "invite_required"
  | "invite_invalid"
  | "invite_expired"
  | "invite_used"
  | "invite_artist_cap_reached"
  /** #2881: the invitation was emailed to an address that already has an account. */
  | "invite_existing_account";

/** Welcome test money for newcomers on test networks (staging only). */
export type WelcomeFundsStatus = {
  available: boolean;
  chainId: number;
  amountEth: string | null;
  amountUsdc: string | null;
  eth: "pending" | "sent" | "failed" | null;
  usdc: "pending" | "sent" | "failed" | null;
  canClaim: boolean;
};

export type WelcomeFundsClaim = {
  result:
    | { status: "sent"; amountEth: string | null; amountUsdc: string | null }
    | { status: "skipped" | "failed"; reason: string };
  welcome: WelcomeFundsStatus;
};

/**
 * #1772: the analytics consent decision as the server reports it.
 *
 * `needsDecision` is computed by the server across three states (never
 * recorded / recorded against superseded text / recorded against current
 * text). Clients must use it as given rather than comparing version strings
 * themselves, or the surfaces drift apart.
 */
export type AnalyticsConsentResponse = {
  productAnalytics: boolean;
  decided: boolean;
  needsDecision: boolean;
  /** Version the stored decision was given against, absent when undecided. */
  policyVersion?: string;
  decidedAt?: string;
  /** Version of the consent text the server is serving right now. */
  currentPolicyVersion: string;
};

/**
 * A stale `policyVersion` is a distinct outcome, not a generic failure: the
 * consent text the browser displayed is no longer the text being served, so
 * the caller has to reload it and ask the person again. Retrying with the
 * server's version would record agreement to wording nobody read.
 */
export type AnalyticsConsentUpdateResult =
  | { status: "recorded"; decision: AnalyticsConsentResponse }
  | { status: "policy_version_stale"; currentVersion?: string };

/**
 * #1771: the copy of their own data a signed-in person can take away with them.
 *
 * Deliberately not routed through `apiRequest`: the response is a streamed
 * file rather than a JSON payload we want to buffer through `text()` and
 * parse, and it is downloaded rather than read. It also cannot be a plain
 * `<a href>`, because an anchor cannot carry the bearer token the endpoint
 * requires — hence fetch here and an object URL at the call site.
 */
export type PersonalDataExportResult =
  | { status: "ready"; blob: Blob; filename: string }
  /**
   * Distinct from a failure: the export worked, recently enough that the
   * server is asking this person to wait. Callers must say that rather than
   * "something went wrong", which would read as data loss.
   */
  | { status: "rate_limited" };

/**
 * #1771: the request to delete an account and the person behind it.
 *
 * The four calls are deliberately asymmetric. Scheduling a deletion costs a
 * fresh passkey signature over a message only the server writes; cancelling
 * one costs nothing beyond being signed in. Putting friction in front of the
 * stop button would be a trap rather than a safeguard — the person using it
 * is either undoing their own mistake or undoing someone else's.
 */
export type AccountClosureRequest = {
  id: string;
  requestedAt: string;
  /** When the deletion actually runs if nobody stops it. */
  dueAt: string;
  status: string;
};

/**
 * The step-up challenge.
 *
 * `message` is composed by the server and must reach the signer verbatim. The
 * server verifies the signature against its own reconstruction of the text, so
 * a client that writes, trims, or decorates the message can only produce a
 * signature the server will reject — and a client that writes its own message
 * could also ask someone to sign words other than the ones being enforced.
 */
export type AccountClosureChallenge = {
  address: string;
  message: string;
  nonce: string;
};

/**
 * A refused signature and a wrong account are two different things to say to a
 * person, so — as with a stale analytics policy version — they are outcomes
 * rather than one generic thrown error. "That signature did not check out, try
 * again" invites a retry that can work; "that is not this account's address"
 * does not, and saying the first when we mean the second sends someone round a
 * loop that cannot end.
 */
export type AccountClosureRequestResult =
  | { status: "scheduled"; request: AccountClosureRequest }
  /** The signature did not verify, or its challenge was already spent. */
  | { status: "signature_rejected" }
  /** The address signed for is not one this session's account owns. */
  | { status: "wrong_account" };

// ============ Email notices (#2169) ============

export type ContactEmailStatus = "none" | "pending" | "confirmed" | "disabled";

export type ContactEmailDisabledReason = "hard_bounce" | "complaint";

export type ContactEmailCategory = {
  category: PlatformNoticeCategory;
  /** Always emailed to a confirmed address; cannot be turned off. */
  required: boolean;
  /** `required` or not opted out. */
  enabled: boolean;
};

/** The signed-in person's optional notice address (`/me/contact-email`). */
export type ContactEmailState = {
  /** Email is configured on this deployment. */
  available: boolean;
  address: string | null;
  status: ContactEmailStatus;
  disabledReason: ContactEmailDisabledReason | null;
  confirmationSentAt: string | null;
  categories: ContactEmailCategory[];
};

// ============ Account suspension and closure (#2147) ============

export type AccountStatusValue = "active" | "suspended" | "closed";

export type AccountStatusReason = "terms_violation" | "fraud" | "abuse" | "rights_infringement" | "other";

/** The signed-in person's own account state (`GET /account/status`). */
export type OwnAccountStatus = {
  status: AccountStatusValue;
  reason: AccountStatusReason | null;
  until: string | null;
  changedAt: string | null;
  erasureScheduledFor?: string | null;
};

/** An operator's view of one account (`/admin/accounts/:userId/*`). */
export type AdminAccountStatus = {
  userId: string;
  walletAddress: string | null;
  status: AccountStatusValue;
  effectiveStatus: AccountStatusValue;
  reason: AccountStatusReason | null;
  until: string | null;
  changedAt: string | null;
  changedBy: string | null;
  erasureScheduledFor: string | null;
};
