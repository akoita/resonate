import type { BillingCurrency } from "../../billingCurrency";
import type { BILLING_RECONCILIATION_SECTIONS } from "../constants";
import type { PurchaseConsentWording } from "./marketplace";
import type { UsagePlan } from "./generation";

export type BillingPurchaseRow = {
  creditTopUpId: string;
  accountId: string;
  stripeCheckoutSessionId: string;
  stripePaymentIntentId: string | null;
  packId: string;
  currency: string;
  priceCents: number;
  amountTotalCents: number | null;
  creditsCents: number;
  delivery: string;
  paidAt: string;
  creditedAt: string | null;
  creditedInMonthCents: number;
  currentStatus: string;
};

export type BillingRefundRow = {
  refundId: string;
  creditTopUpId: string;
  accountId: string;
  stripePaymentIntentId: string | null;
  currency: string;
  amountCents: number;
  withdrawnCreditsCents: number;
  reversedCents: number;
  spentNotReversedCents: number;
  heldReductionCents: number;
  statusBefore: string;
  refundedAt: string;
  backfilled: boolean;
};

/** One card dispute (chargeback) reported by Stripe (#2596). */
export type BillingDisputeRow = {
  disputeId: string;
  stripeDisputeId: string;
  stripePaymentIntentId: string | null;
  /** "credit_topup", "subscription_invoice" (Artist Pro), or "other" for any other payment. */
  kind: string;
  creditTopUpId: string | null;
  /** The Artist Pro invoice the disputed payment paid (#2596). */
  stripeInvoiceId?: string | null;
  accountId: string | null;
  currency: string;
  amountCents: number;
  reason: string | null;
  withdrawnCents: number;
  feeCents: number;
  reinstatedCents: number;
  disputedCreditsCents: number;
  heldCreditsCents: number;
  releasedCreditsCents: number;
  statusBefore: string | null;
  openedAt: string;
  closedAt: string | null;
  fundsReinstatedAt: string | null;
  /** "inquiry", "open", "won" or "lost"; can still change after the month. */
  currentStatus: string;
};

export type BillingInvoiceRow = {
  stripeInvoiceId: string;
  subscriptionId: string;
  accountId: string;
  stripeSubscriptionId: string;
  currency: string;
  amountPaidCents: number;
  amountExcludingTaxCents: number | null;
  billingReason: string | null;
  interval: string;
  periodStart: string;
  periodEnd: string;
  paidAt: string;
};

export type BillingLabelledTotal = { label: string; count: number; cents: number };

export type BillingCountCents = { count: number; cents: number };

export type BillingChargedTotals = {
  count: number;
  priceCents: number;
  chargedCents: number;
  chargedUnknownCount: number;
};

export type BillingCurrencyControlTotals = {
  currency: string;
  creditPackPurchases: BillingChargedTotals;
  creditPackRefunds: { count: number; amountCents: number };
  needsReview: BillingChargedTotals;
  subscriptionInvoices: { count: number; amountPaidCents: number };
  /** Disputes opened in the month: money taken back by Stripe and its dispute fees (#2596). */
  disputesOpened: { count: number; withdrawnCents: number; feeCents: number };
  /** Disputes whose funds came back in the month. */
  disputesReinstated: { count: number; amountCents: number };
  netCollectedCents: number;
};

/** The monthly billing reconciliation report (`GET /admin/billing/reconciliation/:month`). */
export type BillingReconciliationReport = {
  reportVersion: string;
  month: string;
  periodStart: string;
  periodEnd: string;
  /** False while the month is still running: totals can still change. */
  complete: boolean;
  generatedAt: string;
  creditPacks: {
    purchases: BillingPurchaseRow[];
    refunds: BillingRefundRow[];
    needsReview: BillingPurchaseRow[];
  };
  disputes: BillingDisputeRow[];
  heldPurchases: {
    unit: "credit_cents";
    openingCents: number;
    purchasedCents: number;
    creditedCents: number;
    refundWithdrawnCents: number;
    disputeWithdrawnCents: number;
    closingCents: number;
    computedClosingCents: number;
    balanced: boolean;
  };
  creditBalance: {
    unit: "credit_cents";
    openingCents: number;
    grants: BillingLabelledTotal[];
    topUpGrantsCents: number;
    freeGrantsCents: number;
    spends: BillingCountCents;
    spendsByReason: BillingLabelledTotal[];
    jobRefunds: BillingCountCents;
    jobRefundsByReason: BillingLabelledTotal[];
    topUpRefundReversals: BillingCountCents;
    /** Credits paused for open card disputes, and paused credits given back (#2596). */
    disputeHolds: BillingCountCents;
    disputeReleases: BillingCountCents;
    unclassified: { count: number };
    closingCents: number;
    computedClosingCents: number;
    balanced: boolean;
  };
  allowance: {
    unit: "credit_cents";
    note: string;
    grantedCount: number;
    grantedCents: number;
    usedCents: number;
    returnedCents: number;
    lapsedCents: number;
  };
  subscriptionInvoices: BillingInvoiceRow[];
  controlTotals: BillingCurrencyControlTotals[];
  integrity: {
    ledgerBalanceNowCents: number;
    accountsBalanceNowCents: number;
    matches: boolean;
  };
};

// ============ Admin Pro grants (#2406) ============

export type EntitlementGrantSource = "operator_grant" | "promo";

export type EntitlementGrantStatus = "active" | "scheduled" | "expired" | "revoked";

/** One grant of the Pro plan, as an admin sees it (`/admin/entitlements/grants`). */
export type EntitlementGrant = {
  id: string;
  userId: string;
  plan: "pro";
  source: EntitlementGrantSource;
  validFrom: string;
  validUntil: string | null;
  /** The admin's internal note; never shown to the person or written into the audit log. */
  reason: string | null;
  createdByUserId: string;
  createdAt: string;
  revokedAt: string | null;
  revokedByUserId: string | null;
  status: EntitlementGrantStatus;
};

export type BillingInterval = "month" | "year";

export type BillingSubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "incomplete"
  | "incomplete_expired"
  | "unpaid"
  | "paused";

/** The subscription start wording, served by the backend (versioned, for legal review). */
export type SubscriptionConsentWording = {
  version: string;
  reviewStatus: string;
  heading: string;
  intro: string;
  /** Automatic-renewal terms with `{price}` and `{interval}` to fill (#2597). Absent from older servers. */
  renewal?: string;
  acknowledgement: string;
  cancellation: string;
  confirmation: string;
};

// ============ Withdrawal from contract (#2594) ============

/** Every label of the withdrawal function, served by the server so an operator can localise them. */
export type WithdrawalLabels = {
  version: string;
  entryButton: string;
  sectionTitle: string;
  sectionIntro: string;
  formTitle: string;
  nameLabel: string;
  contractLabel: string;
  confirmationLabel: string;
  confirmationToEmail: string;
  confirmationToNotices: string;
  continueButton: string;
  cancelButton: string;
  confirmButton: string;
  doneTitle: string;
  doneBody: string;
  refundArtistPro: string;
  refundCreditPack: string;
  fallback: string;
};

export type WithdrawableContract = {
  contract: "artist_pro" | "credit_topup";
  subjectId: string;
  label: string;
  boughtAt: string;
  rightEndsAt: string;
  currency: string;
  paidCents: number;
  refundCents: number;
};

export type ContractWithdrawalView = {
  id: string;
  contract: string;
  label: string;
  withdrawnAt: string;
  currency: string;
  refundCents: number;
  refundStatus: "pending" | "refunded" | "failed" | "not_needed" | string;
};

export type WithdrawalState = {
  labels: WithdrawalLabels;
  confirmationEmail: string | null;
  contracts: WithdrawableContract[];
  withdrawals: ContractWithdrawalView[];
};

// ============ Credit packs (#1422, Stripe test mode) ============

export type CreditPackId = "credits_5" | "credits_10" | "credits_25";

export type CreditPurchaseStatus = "held" | "credited" | "refunded" | "needs_review";

export type CreditPurchase = {
  id: string;
  packId: string;
  /** Already in the purchase's currency, for example "€10 credit pack". */
  label: string;
  /** The amount paid, in cents of `currency`. */
  priceCents: number;
  /** "usd" or "eur". */
  currency: string;
  creditsCents: number;
  delivery: "deliver_now" | "wait" | string;
  status: CreditPurchaseStatus | string;
  heldUntil: string | null;
  creditedAt: string | null;
  creditedCents: number;
  refundedCreditsCents: number;
  reversedCents: number;
  /** The payment reference, also on the Stripe receipt. */
  receiptRef: string | null;
  checkoutSessionId: string;
  paidAt: string;
  /** A card dispute on this payment (#2596): open while the bank decides, lost when it refunded the buyer. */
  dispute?: { status: "open" | "lost"; pausedCents: number } | null;
};

export type BillingReconciliationSection = (typeof BILLING_RECONCILIATION_SECTIONS)[number];

export type BillingState = {
  /** Whether subscribing works on this server. */
  available: boolean;
  /** The currencies checkout offers: `["usd"]` until the server enables EUR (#2496). */
  currencies: BillingCurrency[];
  /** Artist Pro prices in cents, per interval and currency. Display only. */
  prices: Record<BillingInterval, Record<BillingCurrency, number>>;
  /** True while only Stripe test keys are accepted: no real card is charged. */
  testMode: boolean;
  contactEmailConfirmed: boolean;
  /** A billing account exists, so Manage billing can open. */
  hasBillingAccount: boolean;
  plan: { plan: "free" | "pro"; source?: UsagePlan["source"]; validUntil?: string };
  subscription: {
    status: BillingSubscriptionStatus;
    interval: BillingInterval;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    pastDueSince: string | null;
    graceEndsAt: string | null;
    /** #2596: a card dispute pauses Pro until then; null when none. */
    disputeHoldUntil?: string | null;
  } | null;
  consent: SubscriptionConsentWording;
};

export type CreditPack = {
  id: CreditPackId;
  /** The price in cents, per currency. EUR prices include VAT; USD prices are before tax. */
  prices: Record<BillingCurrency, number>;
  /** Generation credits the pack buys, in USD cents. */
  creditsCents: number;
  isDefault: boolean;
};

export type CreditTopUpState = {
  /** Whether buying credits works on this server. */
  available: boolean;
  /** True while only Stripe test keys are accepted: no real card is charged. */
  testMode: boolean;
  contactEmailConfirmed: boolean;
  /** The currencies checkout offers: `["usd"]` until the server enables EUR (#2496). */
  currencies: BillingCurrency[];
  packs: CreditPack[];
  defaultPackId: CreditPackId;
  /** Credits bought and held for the 14-day withdrawal period. */
  heldCents: number;
  purchases: CreditPurchase[];
  /** The delivery wording (#1776), served by the backend. */
  consent: PurchaseConsentWording;
};
