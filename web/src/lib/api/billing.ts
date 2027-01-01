import { ApiRequestError, formatApiErrorMessage } from "../../shared/api/request";
import { invalidateStoredAuthSession } from "../authSession";
import type { BillingCurrency } from "../billingCurrency";
import type {
  BillingInterval,
  BillingReconciliationReport,
  ContractWithdrawalView,
  CreditPackId,
  EntitlementGrant,
  EntitlementGrantSource,
  WithdrawableContract,
  WithdrawalState,
  BillingReconciliationSection,
  BillingState,
  CreditTopUpState,
} from "../../shared/api/types";
import { API_BASE, apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

// ============ Billing reconciliation report (#2497) ============

/** Operator/admin: the whole report for one UTC month (`YYYY-MM`). Opening it is audit-logged. */
export function getBillingReconciliation(token: string, month: string) {
  return apiRequest<BillingReconciliationReport>(
    `/admin/billing/reconciliation/${encodeURIComponent(month)}`,
    { cache: "no-store" },
    token,
  );
}

/**
 * Operator/admin: one section of the report as CSV, fetched with the bearer
 * token (a plain link cannot send it) and returned as a Blob to download.
 */
export async function downloadBillingReconciliationCsv(
  token: string,
  month: string,
  section: BillingReconciliationSection,
): Promise<Blob> {
  const query = `format=csv&section=${encodeURIComponent(section)}`;
  const response = await fetch(
    `${API_BASE}/admin/billing/reconciliation/${encodeURIComponent(month)}?${query}`,
    { cache: "no-store", headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    let errorDetail = "";
    try {
      errorDetail = await response.text();
    } catch {
      // ignore
    }
    if (response.status === 401) invalidateStoredAuthSession();
    let details: unknown;
    try { details = JSON.parse(errorDetail); } catch { details = undefined; }
    throw new ApiRequestError(
      formatApiErrorMessage(response.status, response.statusText, errorDetail),
      response.status,
      details,
    );
  }
  return response.blob();
}

export function listEntitlementGrants(token: string, userId: string) {
  return apiRequest<EntitlementGrant[]>(
    `/admin/entitlements/grants?userId=${encodeURIComponent(userId)}`,
    { cache: "no-store" },
    token,
  );
}

/** Admins only, with a step-up proof (#2173): `403 step_up_required` without one. */
export function createEntitlementGrant(
  token: string,
  input: { userId: string; validUntil?: string | null; source?: EntitlementGrantSource; reason: string },
  stepUpProof?: string,
) {
  return apiRequest<EntitlementGrant>(
    "/admin/entitlements/grants",
    { method: "POST", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

/** Admins only, with a step-up proof. The grant is kept, marked revoked. */
export function revokeEntitlementGrant(token: string, grantId: string, stepUpProof?: string) {
  return apiRequest<EntitlementGrant>(
    `/admin/entitlements/grants/${encodeURIComponent(grantId)}`,
    { method: "DELETE", headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

// ============ Artist Pro subscription (#2407, Stripe test mode) ============

export function getBillingState(token: string) {
  return apiRequest<BillingState>("/billing/subscription", { cache: "no-store" }, token);
}

/**
 * Start a Stripe Checkout for Artist Pro. The server records the immediate-start
 * consent before it creates the session; the app then redirects to `url`.
 * 409 `contact_email_required` without a confirmed contact email; 503
 * `billing_unavailable` when subscriptions are not set up on this server.
 */
export function startSubscriptionCheckout(
  token: string,
  input: {
    interval: BillingInterval;
    acknowledgedImmediateStart: true;
    textVersion: string;
    /** The currency the person was shown. 409 `currency_unavailable` if the server does not offer it. */
    currency?: BillingCurrency;
  },
) {
  return apiRequest<{ url: string }>(
    "/billing/subscription/checkout",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** The Stripe Customer Portal: card, cancellation and invoices. */
export function openBillingPortal(token: string) {
  return apiRequest<{ url: string }>("/billing/portal", { method: "POST" }, token);
}

export function getWithdrawalState(token: string) {
  return apiRequest<WithdrawalState>("/billing/withdrawals", { cache: "no-store" }, token);
}

export function submitWithdrawal(
  token: string,
  input: { contract: WithdrawableContract["contract"]; subjectId: string; name: string },
) {
  return apiRequest<ContractWithdrawalView>(
    "/billing/withdrawals",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function getCreditTopUpState(token: string) {
  return apiRequest<CreditTopUpState>("/billing/credits", { cache: "no-store" }, token);
}

/**
 * Start a Stripe Checkout for a credit pack. The server records the delivery
 * choice before it creates the session and takes the price from its own
 * catalogue; the app then redirects to `url`. 409 `contact_email_required`
 * without a confirmed contact email; 503 `billing_unavailable` when buying
 * credits is not set up on this server.
 */
export function startCreditCheckout(
  token: string,
  input: {
    packId: CreditPackId;
    /** The currency the person was shown. 409 `currency_unavailable` if the server does not offer it. */
    currency?: BillingCurrency;
    consent: { choice: "deliver_now" | "wait"; acknowledgedWaiver: boolean; textVersion: string };
  },
) {
  return apiRequest<{ url: string }>(
    "/billing/credits/checkout",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Ask for held credits now, which ends the right to withdraw from that purchase. */
export function deliverHeldCreditsNow(
  token: string,
  purchaseId: string,
  input: { acknowledgedWaiver: true; textVersion: string },
) {
  return apiRequest<CreditTopUpState>(
    `/billing/credits/purchases/${encodeURIComponent(purchaseId)}/deliver-now`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}
