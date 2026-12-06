---
title: "Payee verification (Get paid)"
status: partial
owner: "@akoita"
audiences: ["artists", "operators", "backend/frontend developers"]
issue: "https://github.com/akoita/resonate/issues/2895"
---

# Payee verification (Get paid)

Before an account can earn money on Resonate, a payment provider (Stripe
Connect) checks who the person is: legal name, identity document, tax
details. Resonate never receives those details. It keeps only the provider's
account id, the status, the country the person chose and the dates.

Listeners who only listen are never asked.

- **Revenue line / phase (ADR-BM-6):** vision-neutral trust infrastructure
  protecting revenue lines (1) Shows and (3) marketplace. No fee, split or
  price change; the 85%+ artist share (ADR-BM-4) is untouched.
- **Status:** `partial`. Shipped: the stored status, Stripe Connect test-mode
  onboarding, the connected-account webhook, the fifth payout eligibility rule
  and Settings → Get paid. Remaining work is listed below.

## How it works

1. Settings → **Get paid** shows the status. A person who hasn't started picks
   the country they live in (the provider fixes it) and presses **Start
   identity check**.
2. `POST /payee-verification/onboarding` creates one Stripe Express connected
   account per person (idempotency key `payee-account-<userId>-<country>`) with the
   `transfers` capability requested, and returns a provider-hosted onboarding
   link. A second call resumes the same account.
3. The provider sends the person back to `/settings?section=get-paid`.
   `GET /payee-verification/me` re-reads a pending or needs-more account from
   the provider, so the page is right even without a webhook.
4. `POST /payee-verification/stripe/webhook` (connected-account events,
   `STRIPE_CONNECT_WEBHOOK_SECRET`) re-reads the account on `account.updated`.
   It always fetches the account rather than trusting the event body, so
   out-of-order events can't regress the status.

| Status | Meaning (from the provider account) |
| --- | --- |
| `pending` | Onboarding not submitted yet, or transfers not active yet |
| `verified` | Submitted, `transfers` active, nothing currently or past due |
| `needs_more` | Submitted, but the provider wants more (or paused the account) |
| `refused` | The provider rejected the account (`disabled_reason` `rejected.*`) |

## The payout rule

With `PAYEE_VERIFICATION_MODE=required` (always when `BILLING_LIVE_MODE=true`)
the [payout eligibility gate](payout_eligibility.md) adds the reason
`identity_verification_required` until the status is `verified`. The gate runs
where an artist binds themselves as a Shows beneficiary and where a stem is
minted for sale. On-chain sales pay the artist at the moment of sale, so the
check has to come **before** selling, not before a payout. It applies whatever
the payment method, wallet-only artists included.

With the mode `off` (the default on test deployments) the rule is left out and
Settings → Get paid says the check isn't required yet.

## Code

- `backend/src/modules/payee_verification/` (config, status mapping, service,
  controllers, module); `PayeeVerification` model and migration
  `20261206030000_payee_verification`.
- Connect gateway: `createStripeConnectGateway` in
  `backend/src/modules/billing/stripe_gateway.ts`.
- Rule: `backend/src/modules/rights/payout-eligibility.policy.ts`,
  `backend/src/modules/trust/payout-eligibility.service.ts`.
- Web: `web/src/components/settings/GetPaidPanel.tsx`,
  `web/src/lib/payeeVerification.ts`, link from
  `web/src/components/payments/PayoutEligibilityNotice.tsx`.
- Tests: `payee_verification_status.spec.ts`,
  `payee_verification.controller.http.spec.ts`,
  `payee_verification.integration.spec.ts`,
  `payout-eligibility.policy.spec.ts`, `GetPaidPanel.test.tsx`,
  `PayoutEligibilityNotice.test.tsx`.
- Privacy: export and erasure manifests list `PayeeVerification` (exported;
  deleted on erasure).

## Remaining work

- Screening payout wallet addresses against public sanctions lists when they
  are set or changed.
- Gating the other "start selling" seams (a price on a paid collect, licensing
  requests) once those are switched on.
- Card earnings paid out to the artist's bank through the provider, and
  split payees (band members, managers) each with their own check.
- Removing the operator-designated beneficiary bypass before real money.
- Deployment: Stripe Connect enabled on the Stripe account, the connected-account
  webhook endpoint and the two variables in the deployment configuration
  (tracked in `resonate-iac`).
