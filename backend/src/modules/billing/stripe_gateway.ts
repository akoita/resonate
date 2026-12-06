/**
 * The only place the Stripe SDK is used (#2407). Everything else talks to the
 * narrow {@link StripeGateway} interface, so tests inject a fake and never call
 * Stripe.
 *
 * The API version is pinned here, explicitly: an account default or an SDK
 * upgrade never changes the shape of the objects the webhook handler reads.
 * Upgrading it is a reviewed change (re-read the subscription and invoice
 * fields in `subscription_state.ts`).
 */

import Stripe from "stripe";
import type { BillingConfig } from "./billing_config";

/** Pinned Stripe API version (matches the `stripe@23.0.0` SDK types). */
export const STRIPE_API_VERSION = "2026-09-30.endive" as const;

/** Nest injection token for the gateway (null when billing is unavailable). */
export const STRIPE_GATEWAY = Symbol("STRIPE_GATEWAY");

export type StripeEvent = Stripe.Event;
export type StripeSubscription = Stripe.Subscription;
export type StripeInvoice = Stripe.Invoice;
export type StripeCheckoutSession = Stripe.Checkout.Session;
export type StripeCharge = Stripe.Charge;
export type StripeDisputeObject = Stripe.Dispute;

export interface StripeGateway {
  createCustomer(
    params: { email: string; metadata: Record<string, string> },
    idempotencyKey: string,
  ): Promise<{ id: string }>;
  createCheckoutSession(
    params: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ): Promise<{ id: string; url: string | null }>;
  createPortalSession(params: { customer: string; return_url: string }): Promise<{ url: string }>;
  retrieveSubscription(id: string): Promise<StripeSubscription>;
  /**
   * Cancel now, with no proration credit and no final invoice (#2430). Only
   * called for a subscription that is not already canceled.
   */
  cancelSubscription(id: string, idempotencyKey: string): Promise<StripeSubscription>;
  /**
   * Pause or resume collection, or set `cancel_at_period_end` (#2430). Setting
   * a state is idempotent, so no idempotency key: a reused key would replay an
   * earlier, opposite answer.
   */
  updateSubscription(
    id: string,
    params: Pick<Stripe.SubscriptionUpdateParams, "pause_collection" | "cancel_at_period_end">,
  ): Promise<StripeSubscription>;
  /**
   * Refund all of a payment intent, or `amountCents` of it (#2594 withdrawal,
   * #2595 closure). The idempotency key makes a retry return the same refund.
   */
  createRefund(
    params: { paymentIntentId: string; amountCents?: number; metadata: Record<string, string> },
    idempotencyKey: string,
  ): Promise<{ id: string; status: string | null }>;
  /** The payment intent that paid an invoice, or null when none did. */
  findPaymentIntentForInvoice(invoiceId: string): Promise<string | null>;
  /**
   * The invoice a payment intent paid, or null when it paid none (#2596: a
   * card dispute names only the payment intent).
   */
  findInvoiceIdForPaymentIntent(paymentIntentId: string): Promise<string | null>;
  /** Update the customer's billing email (#2430). */
  updateCustomerEmail(id: string, email: string): Promise<void>;
  /** Verifies the `Stripe-Signature` header over the raw body; throws when it does not match. */
  constructEvent(rawBody: Buffer, signature: string, secret: string): StripeEvent;
}

/** The real gateway, over the official SDK. Only built when billing is available. */
export function createStripeGateway(config: BillingConfig): StripeGateway | null {
  if (!config.isAvailable()) return null;
  const stripe = new Stripe(config.secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "resonate" },
  });
  return {
    async createCustomer(params, idempotencyKey) {
      const customer = await stripe.customers.create(params, { idempotencyKey });
      return { id: customer.id };
    },
    async createCheckoutSession(params, idempotencyKey) {
      const session = await stripe.checkout.sessions.create(params, { idempotencyKey });
      return { id: session.id, url: session.url };
    },
    async createPortalSession(params) {
      const session = await stripe.billingPortal.sessions.create(params);
      return { url: session.url };
    },
    retrieveSubscription(id) {
      return stripe.subscriptions.retrieve(id);
    },
    cancelSubscription(id, idempotencyKey) {
      return stripe.subscriptions.cancel(id, { prorate: false, invoice_now: false }, { idempotencyKey });
    },
    updateSubscription(id, params) {
      return stripe.subscriptions.update(id, params);
    },
    async createRefund(params, idempotencyKey) {
      const refund = await stripe.refunds.create(
        {
          payment_intent: params.paymentIntentId,
          ...(params.amountCents !== undefined ? { amount: params.amountCents } : {}),
          reason: "requested_by_customer",
          metadata: params.metadata,
        },
        { idempotencyKey },
      );
      return { id: refund.id, status: refund.status };
    },
    async findPaymentIntentForInvoice(invoiceId) {
      const page = await stripe.invoicePayments.list({ invoice: invoiceId, status: "paid", limit: 1 });
      const intent = page.data[0]?.payment?.payment_intent;
      return typeof intent === "string" ? intent : intent?.id ?? null;
    },
    async findInvoiceIdForPaymentIntent(paymentIntentId) {
      const page = await stripe.invoicePayments.list({
        payment: { type: "payment_intent", payment_intent: paymentIntentId },
        limit: 1,
      });
      const invoice = page.data[0]?.invoice;
      return typeof invoice === "string" ? invoice : invoice?.id ?? null;
    },
    async updateCustomerEmail(id, email) {
      await stripe.customers.update(id, { email });
    },
    constructEvent(rawBody, signature, secret) {
      return stripe.webhooks.constructEvent(rawBody, signature, secret);
    },
  };
}

/**
 * #2895: the narrow slice of Stripe Connect that payee verification needs.
 * Kept apart from {@link StripeGateway} because it works with only a secret
 * key (no Artist Pro prices), and so a payee check never depends on billing
 * being configured.
 */
export type StripeConnectAccount = Stripe.Account;

export interface StripeConnectGateway {
  /** A connected account whose onboarding collects identity and tax details. */
  createAccount(
    params: { country: string; metadata: Record<string, string> },
    idempotencyKey: string,
  ): Promise<{ id: string }>;
  retrieveAccount(id: string): Promise<StripeConnectAccount>;
  /** A short-lived link to the provider-hosted onboarding form. */
  createOnboardingLink(params: { account: string; refreshUrl: string; returnUrl: string }): Promise<{ url: string }>;
  /** Verifies the `Stripe-Signature` header over the raw body; throws when it does not match. */
  constructEvent(rawBody: Buffer, signature: string, secret: string): StripeEvent;
}

/** The real Connect gateway, or null without a key. Callers decide whether a live key is allowed. */
export function createStripeConnectGateway(secretKey: string): StripeConnectGateway | null {
  if (!secretKey) return null;
  const stripe = new Stripe(secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "resonate" },
  });
  return {
    async createAccount(params, idempotencyKey) {
      const account = await stripe.accounts.create(
        {
          type: "express",
          country: params.country,
          capabilities: { transfers: { requested: true } },
          metadata: params.metadata,
        },
        { idempotencyKey },
      );
      return { id: account.id };
    },
    retrieveAccount(id) {
      return stripe.accounts.retrieve(id);
    },
    async createOnboardingLink(params) {
      const link = await stripe.accountLinks.create({
        account: params.account,
        refresh_url: params.refreshUrl,
        return_url: params.returnUrl,
        type: "account_onboarding",
        collection_options: { fields: "eventually_due" },
      });
      return { url: link.url };
    },
    constructEvent(rawBody, signature, secret) {
      return stripe.webhooks.constructEvent(rawBody, signature, secret);
    },
  };
}
