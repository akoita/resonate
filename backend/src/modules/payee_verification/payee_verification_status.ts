/**
 * Maps a provider account to the four statuses Resonate keeps (#2895). Pure,
 * so the mapping is unit-tested without the provider.
 */

export const PAYEE_VERIFICATION_STATUSES = ["pending", "verified", "needs_more", "refused"] as const;
export type PayeeVerificationStatus = (typeof PAYEE_VERIFICATION_STATUSES)[number];

/** The fields of a Stripe Connect account this mapping reads. */
export interface ConnectAccountSnapshot {
  details_submitted?: boolean | null;
  capabilities?: { transfers?: string | null } | null;
  requirements?: {
    currently_due?: string[] | null;
    past_due?: string[] | null;
    disabled_reason?: string | null;
  } | null;
}

export function deriveStripeConnectStatus(account: ConnectAccountSnapshot): PayeeVerificationStatus {
  const requirements = account.requirements ?? {};
  const disabledReason = requirements.disabled_reason ?? "";
  if (disabledReason.startsWith("rejected")) return "refused";

  const due = [...(requirements.currently_due ?? []), ...(requirements.past_due ?? [])];
  const transfersActive = account.capabilities?.transfers === "active";
  if (account.details_submitted && transfersActive && due.length === 0 && !disabledReason) return "verified";

  // Submitted but the provider wants more (or has paused the account): the
  // person has something to do. Not submitted yet: still in onboarding.
  if (account.details_submitted && (due.length > 0 || disabledReason)) return "needs_more";
  return "pending";
}
