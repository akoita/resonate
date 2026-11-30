/**
 * Constant lists the API types are built from, shared by every client. No
 * browser or framework imports; `web/src/lib/api.ts` re-exports them.
 */

/** Stem types an official package may carry (#1976); one file field per type. */
export const OFFICIAL_STEM_TYPES = ["vocals", "drums", "bass", "guitar", "piano", "other"] as const;

export const BILLING_RECONCILIATION_SECTIONS = [
  "purchases",
  "refunds",
  "disputes",
  "needs_review",
  "held_purchases",
  "credit_balance",
  "allowance",
  "subscription_invoices",
  "control_totals",
] as const;

export const LISTENING_STATS_WINDOWS = [7, 30, 90, 365] as const;
