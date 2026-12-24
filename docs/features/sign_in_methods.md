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

## Replace or remove the email on a passkey account

- **Use another email / Remove email sign-in** (Settings → Sign-in methods,
  in a session opened with the passkey, after a confirmation): the passkey
  approves one transaction, Kernel `uninstallValidation` of the ECDSA
  validator (`emailSignerRemoveData` in `web/src/lib/addEmailSignIn.ts`), and
  the email code stops opening the account. Replacing then opens the add form
  for the new address, which the passkey approves as before. A lost mailbox is
  replaced this way.
- `DELETE /me/sign-in-methods/email` forgets the method only after the
  validator's storage on chain no longer shows a recorded signer
  (`still_installed` otherwise); a chain that cannot be read leaves it listed.
  It is audited as `auth.sign_in_method_removed` and sends the removal notice.
- An email signer the chain shows but the list does not (an earlier try that
  stopped half way) is removed by the passkey before a new email is installed,
  so it cannot stay a hidden way in.
- A session opened with the emailed code is told to sign in with the passkey
  to change the email. The email validator is the root key of accounts created
  with email, which Kernel refuses to uninstall, so this only removes a second
  key.
- Tests: `email_sign_in_signer.integration.spec.ts`, `addEmailSignIn.test.ts`,
  `ManageEmailSignIn.test.tsx`, `SignInMethodsPanel.test.tsx`.

## A passkey on an account created with email

- **Add a passkey** (Settings → Sign-in methods, in a session opened with the
  emailed code): the device saves a new passkey, the email key approves one
  transaction that installs it on the account, and the device asks for the
  passkey once more to confirm it works. From then on "Sign in with a
  passkey" opens the same account, at the same address, so losing the mailbox
  no longer loses the account. The page lists "Email code" and "Passkey".
- **Remove the passkey** (same place, after a confirmation): the email key
  approves one transaction and the passkey stops opening the account. This is
  how a passkey on a lost device is replaced: sign in with the code, remove it,
  add a new one.
- One passkey, one account: a passkey that already opens its own account, or
  is already a method of another account, is refused. An account holds one
  added passkey at a time.
- How it works: the passkey is installed as a second key with the wallet
  provider's current passkey validator (Kernel `installModule`, allowed to call
  `execute`; removal is `uninstallValidation`), built in
  `web/src/lib/addedPasskey.ts`. The account pays its own network fee, and the
  first such transaction also deploys the account.
  `POST /me/sign-in-methods/passkey/check` runs before the device saves
  anything; `POST /me/sign-in-methods/passkey` records the passkey only after
  the validator's storage on chain shows it on the caller's own account, the
  account's main key is an email signer, and the new passkey has signed a
  short confirmation through the account (so a public key copied from the
  chain cannot be recorded by someone who does not hold the passkey); `DELETE
  /me/sign-in-methods/passkey` forgets it only after the chain shows it gone
  (`AddedPasskeyService`, table `PasskeySignInSigner`).
- Sign-in: after the device returns the passkey, the browser asks the public
  `POST /auth/passkey-signer/lookup` whether it was added to an account and, if
  so, signs in to that address with the passkey as the account's second key.
  The lookup grants nothing: `/auth/verify` proves the signature against the
  account (ERC-1271) as for any sign-in. A failed lookup stops the sign-in
  rather than treating the passkey as a new account.
- `GET /me/sign-in-methods` lists it under `addedPasskeys: [{ id, addedAt }]`.
- Checked on the test network with `experiments/second-signer-spike/passkey_on_email.ts`:
  add, sign in, pay with the passkey alone, remove, refused afterwards.
- Tests: `added_passkey.integration.spec.ts`, `addedPasskey.test.ts`,
  `AddPasskeySignIn.test.tsx`, `SignInMethodsPanel.test.tsx`.
- Not yet: quick checkout in a session opened with an added passkey (standard
  checkout works), and the admin user record does not count an added passkey.

## A notice for every change (#2878)

Adding or removing an email sign-in or a passkey sends the person a
service notice: in the app and, as a required category, to their confirmed
email address (`NoticeService.notifySignInMethodChange`, see
[Platform notices](platform_notices.md)). It says what changed and what to do
if they did not do it, and carries nothing about the key, the address or the
device. A notice that cannot be sent never undoes the change. The waiting
period and the cancel option of #2878 are not built yet. ZeroDev's
`TimelockPolicy` was tried for them on a local chain: it delays a second key
by 48 hours with a cancel from the root key, but it needs Kernel v4 and
EntryPoint v0.9, and root changes stay instant. See
[the trial](../../experiments/timelock-policy-trial/README.md).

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

- Renaming a passkey (#2875).
- The waiting period and cancel option for changes (#2878). Until then a
  removal applies as soon as the chain shows it, with a notice.
- Quick checkout when signed in with email (standard checkout works).
- Showing which device holds a passkey.

Related: the sign-in prompt asks for the passkey used last (#2875), and asks
once: the browser keeps that passkey's public key (nothing secret) next to its
id, so signing in again or approving a wallet action after a reload needs only
the signature prompt. The first sign-in in a browser still asks twice (find the
passkey, then sign). The server checks every signature against the account
itself, whatever the browser remembered. See the
[sprint plan](../sprints/2026-12-05-vision-sprint-68-sign-in-and-get-back-in.md).
