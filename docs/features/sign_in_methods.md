---
title: "Sign-in methods: see how the account signs in"
status: partial
owner: "@akoita"
issue: 2877
---

# Sign-in methods

Issue [#2877](https://github.com/akoita/resonate/issues/2877), part of Vision
Sprint 68. Vision-neutral infrastructure/quality (ADR-BM-6): no fee, split,
payout or price changes.

## What ships now

- **Settings → Sign-in methods** (`/settings?section=sign-in`) lists the
  passkeys recorded for the account, with the date each was added and the last
  sign-in that proved it.
- The page says plainly that the passkey is the only way into the account, that
  a lost passkey cannot be recovered, and that the notice email is not a way to
  sign in. It links to Settings → Email notices.
- An account opened with an emailed code is described as that: the code is the
  way in, the mailbox must be kept secure, and nothing mentions a passkey. The
  wallet page's Security card follows the same rule. The browser knows which
  method opened the session; the server does not record it.
- Any other account with no recorded passkey gets a short explanation instead
  of an empty list.

- **Add email sign-in** (shown while the passkey is the only method, where
  email sign-in is on): the person proves an email address with a code, then
  their passkey approves once. From then on a code sent to that address opens
  the same account, at the same address, so a lost passkey no longer loses the
  account. The page then lists "Email code" and replaces the single-method
  warning.
- One email, one account: an address that already signs in to its own account,
  or is already a method of another account, is refused before the passkey is
  asked for anything.

## How adding an email works

- The email signer is the key the wallet provider holds for that address (see
  [Email sign-in](email_sign_in.md)); Resonate never holds it.
- The browser sends one transaction from the person's smart account to itself,
  signed by the passkey: Kernel `installModule` with the ECDSA validator and the
  signer as its owner, allowed to call `execute`
  (`web/src/lib/addEmailSignIn.ts`). The account pays its own network fee.
- `POST /me/sign-in-methods/email/check` runs every refusal that needs no chain
  read; `POST /me/sign-in-methods/email` records the method only after the
  validator's storage on chain shows that signer for the caller's own account
  (`EmailSignInSignerService`, table `EmailSignInSigner`).
- Sign-in: after the code, the browser asks the public
  `POST /auth/email-signer/lookup` which account the signer was added to and
  signs in to that address with the email signer. The lookup grants nothing:
  `/auth/verify` proves the signature against the account as for any sign-in.
- The second method is a full second key: it can sign in and pay. Limits and a
  waiting period for changes are tracked in #2878 and #2879 and come before
  real money.

## How it works

- `GET /me/sign-in-methods` (signed-in) returns
  `{ passkeys: [{ id, addedAt, lastUsedAt }], emails: [{ id, addedAt }] }`
  from `PasskeyIdentity` and `EmailSignInSigner`. It never
  returns key material. `lastUsedAt` is the record's last update, which each
  passkey sign-in refreshes.
- Web: `SignInMethodsPanel.tsx` (presentational `SignInMethodsView` plus the
  loader), wired into `web/src/app/settings/page.tsx`.
- Tests: `auth.integration.spec.ts`, `email_sign_in_signer.integration.spec.ts`,
  `SignInMethodsPanel.test.tsx`, `AddEmailSignIn.test.tsx`,
  `addEmailSignIn.test.ts`.

## User Guide

`/help/sign-in-and-lost-device` (#2880) explains the ways in, the sign-in
window, several accounts on one browser, adding email sign-in and what to do
after losing a device. Screenshots come from the sign-in capture pass
(`CAPTURE_SIGN_IN=true`, see [user_manual.md](user_manual.md)).

## Not yet (tracked in #2877 and the sprint plan)

- Removing or replacing the email method, and renaming a passkey. Removal
  comes with the waiting period for changes (#2878).
- Quick checkout when signed in with email (standard checkout works).
- Showing which device holds a passkey.

Related: the sign-in prompt asks for the passkey used last (#2875), and asks
once: the browser keeps that passkey's public key (nothing secret) next to its
id, so signing in again or approving a wallet action after a reload needs only
the signature prompt. The first sign-in in a browser still asks twice (find the
passkey, then sign). The server checks every signature against the account
itself, whatever the browser remembered. See the
[sprint plan](../sprints/2026-12-05-vision-sprint-68-sign-in-and-get-back-in.md).
