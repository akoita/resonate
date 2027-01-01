---
title: "Legal Surface"
status: partial
owner: "@akoita"
issue: 1769
---

# Legal Surface

Resonate provides public, signed-out Terms, Privacy, Refund and Legal notice (`/imprint`) routes.
The pages are generated from the reviewed templates in `docs/legal/`; the web
application does not carry a second copy of their text. It leaves out what speaks
to the operator: the template note, the **⚖** notes and the closing questions for
legal review.

## Deployment boundary

This public repository contains only templates, placeholder names, rendering
code and fail-closed validation. Operator identity, registration, office,
contact, jurisdiction and hosting values are deployment-specific. The reference
deployment supplies them from private `resonate-iac` configuration during the
frontend build.

The canonical application origin remains technical configuration for links and
metadata. Legal copy does not render it, so provider-generated hostnames and
other deployment topology are not exposed as visible document content.

A normal development build renders conspicuous bracketed placeholders so an
open-source adopter can work on the UI without impersonating an operator. A
deployable build sets `LEGAL_PUBLISH_MODE=required`; any missing value, invalid
payment-asset configuration or unresolved placeholder fails the build.

The templates and operator values exist only where the site is built, while
pages render per request in the reader's language. `next.config.js` therefore
puts both into the build (`web/src/lib/build/legalBuildInputs.cjs`), and the
running server needs neither `docs/legal/` nor the variables. CI starts the
built server without them and opens each page
(`web/scripts/check-legal-pages.mjs`). After editing a template in local
development, restart `npm run dev`.

## User surfaces

- `/terms`, `/privacy`, `/refunds` and `/imprint` are public pages, readable signed out.
- `/report` is the public notice channel for takedown requests that the Terms
  name (section 10, #2664). It is linked from the global footer and the legal
  pages' navigation. See
  [Rights Verification Workflow](rights_verification_workflow.md#report-form-and-counter-notices-2664).
- The global footer links all four pages for signed-in and signed-out visitors.
  `/imprint` is labelled "Legal notice", so it is not confused with "Contact
  support" next to it.
  When `NEXT_PUBLIC_SHOWCASE_URL` is set, it also links "About Resonate" (the
  public showcase site) and "What's new" (its features page), opening in a new tab.
- The sign-up surface links Terms, Privacy and Refunds before account creation.
- Privacy states the analytics envelope, consent gate, retention periods,
  export and erasure controls, and the permanent blockchain limit.
  It describes the email address as the usual way to sign up, and what else the
  address is used for.
- Refunds record the existing escrow behavior, including full refunds before
  any release, proportional refunds after a deposit release, fee-free refund
  amounts, and conditional gas sponsorship.

## Remaining gates

The feature stays `partial` until the private deployment configuration in
`resonate-iac#226` is applied and the owner approves each resolved document.
The legal classification review in #1774 and digital-content withdrawal flow in
#1776 remain explicit launch risks; this work does not decide either question.

Vision-neutral infrastructure (`vision:keep`). No ADR-BM-6 revenue line, fee,
split, price or payout behavior changes.
