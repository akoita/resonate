---
title: "Email sign-in: a code instead of a passkey"
status: in-progress
owner: "@akoita"
issue: 2876
---

# Email sign-in

Issue [#2876](https://github.com/akoita/resonate/issues/2876), part of Vision
Sprint 68. Vision-neutral infrastructure/quality (ADR-BM-6): no fee, split,
payout or price changes.

## What ships now (preview)

- **Continue with email** under the Sign in / Create account buttons. The
  person types their address, receives a 6-digit code and types it in. One
  form serves sign-in and sign-up: the same address always opens the same
  account, and the server decides whether the account is new.
- During the invitation-only preview a new account is asked for its invitation
  code as a last step, without a second email. A code that came with an
  invitation link is used automatically.
- The account is the same kind of smart account as a passkey account. Its key
  is created and held by the wallet provider in secure hardware and signs only
  for a person who proved the email address. Resonate never sees or stores the
  key.
- After a page reload the account comes back from the provider session without
  a prompt. When that session has ended, wallet actions ask the person to sign
  in again. Sign-out ends the provider session.
- The server side is unchanged: sign-in is proven with the same signed message
  and the same account checks as a passkey sign-in.

## How it is switched on

Hidden by default. `NEXT_PUBLIC_EMAIL_SIGN_IN=true` shows it to everyone;
without it, a browser opts in by opening any page with
`?preview=email-sign-in` (`?preview=off` leaves). See
[environment](../deployment/environment.md).

## Not yet

| Gap | Tracking |
| --- | --- |
| Recording the proven address as the account's confirmed email | #2876 |
| Google sign-in | #2876 |
| Quick checkout for email accounts (they use the standard checkout) | #2876 |
| Key export, and email as a second method on a passkey account | #2877, #2878 |
| Spending caps for single-method accounts | #2879 |
| User Guide article and walk-through, once it is on for everyone | #2880 |

Settings → Sign-in methods does not list the email method yet (#2877).

## Code

- `web/src/lib/hostedWallet.ts`: send and check the code, restore, sign out.
- `web/src/lib/hostedKernelAccount.ts`: the smart account for that signer, the
  preview switch, the remembered sign-in method.
- `web/src/components/auth/EmailSignInDialog.tsx`: the three steps.
- `web/src/components/auth/AuthProvider.tsx`: `emailSendCode`, `emailVerify`,
  `emailFinish`.
