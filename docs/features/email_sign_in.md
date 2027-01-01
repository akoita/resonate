---
title: "Email and Google sign-in: a code or Google instead of a passkey"
status: in-progress
owner: "@akoita"
issue: 2876
---

# Email and Google sign-in

Issue [#2876](https://github.com/akoita/resonate/issues/2876), part of Vision
Sprint 68. Vision-neutral infrastructure/quality (ADR-BM-6): no fee, split,
payout or price changes.

## What ships now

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
- The provider session is shorter than Resonate's own. Publishing, protecting a
  release before minting and turning on the agent wallet therefore ask for the
  account through `openAccount()` (`AuthProvider`): a live session signs without
  a prompt, an ended one opens **Confirm it's you** over the page (a new code,
  or Google) and the action goes on, so a filled-in form is never lost. An
  address that opens another account is refused and its session ended.
- `login()` only opens the sign-in window and returns nothing. An action of
  someone who is already signed in must use `openAccount()`.
- The server side is unchanged: sign-in is proven with the same signed message
  and the same account checks as a passkey sign-in.

## The sign-in window

Sign in and Create account open one window with email first. A passkey is
offered below it and the device's passkey list opens only when the person
chooses it. Any screen that asks for a sign-in follows the same rule: a browser
that has signed in with a passkey before goes straight to that passkey; any
other browser gets the window. The window also says what to do about a lost
passkey, and leads a person without an invitation code to the waiting list.

Right under the title, the window says "New to Resonate? Create account" when
it was opened to sign in, and "Already have an account? Sign in" when it was
opened to create one. The link switches the wording, the passkey choice and
the waiting-list line without closing the window (`onIntent`), so a newcomer
who pressed Sign in does not have to go back and find the other button.

A new account always starts with an email address (or Google where it is on).
The window offers a passkey only to sign in to an account that already has
one: a passkey alone depends on the device's own passkey service, which some
devices lack, and cannot be replaced once every device holding it is gone.
Where email sign-in is not available at all (no wallet provider configured, or
`NEXT_PUBLIC_EMAIL_SIGN_IN=false`), Create account still makes a passkey
account, since it is then the only way in.

## The sign-in address is the notice address

An account opened with an emailed code uses that address for required notices
(terms, account, purchases) without a second confirmation email (#2920).

- The browser never tells the server the address. After sign-in it hands over
  one read request it has already authorised with its provider session; the
  server sends that request to the provider, for its own project only, and
  takes the address from the answer.
- It only fills an empty slot. An address the person set, changed or removed a
  bounce from is left alone, and an address confirmed on another account stays
  there (#2881). An address the person removed stays removed: `User.contactEmailRemovedAt`
  records the choice until they set an address themselves.
- Optional categories start off; the person turns them on in Settings → Email
  notices, and can remove the address there.
- An account that existed before this gets its address at its next email
  sign-in.
- The admin user record shows the email on file and how the person signs in.

Needs `ZERODEV_PROJECT_ID` on the backend; without it nothing changes.

## Continue with Google

**Continue with Google** sits at the top of the same window, above the email
form. One button serves sign-in and sign-up, like email.

- The click opens a small Google window. Resonate asks the wallet provider for
  Google's sign-in address and opens it only if it is Google's own page and
  carries the fingerprint of the new session key this browser just made: the
  provider cannot swap in a key of its own.
- Google sends the window back to `/oauth-return.html`, a static page that
  loads nothing but a few lines telling the Resonate tab it is back (same-site
  channel; the tab also reads the window's address) and closing itself. A
  random attempt id in the return address ties it to the tab that asked, so
  two tabs signing in at once never take each other's return. The
  tab finishes sign-in with the provider; the key stays with the provider, as
  for email.
- From there it is the email path: the same smart account kind, the same
  sign-in message and server checks, the same invitation step for a new account
  ("Your Google account is confirmed…"), and the Google address becomes the
  notice address when the provider reports it.
- While the Google window is open the sign-in window says so and offers Cancel.
  Cancel holds even if Google has already come back: the provider session it
  opened is ended again and nothing signs in.
  A closed Google window is not taken as a refusal, because some browsers lose
  sight of a window that visited Google's pages.
- Settings → Sign-in methods describes a Google account as such. The browser
  remembers that Google was used last and offers "Continue with Google" first.

**One email, one account.** An email code and a Google account are separate
ways in at the provider, so the same address could reach two different
accounts. When an email or Google sign-in would create a new account, the
browser sends the same provider read as above with the sign-in; if the
provider's address is already confirmed on an account, the server answers
`email_has_account` before any invitation is spent and the window tells the
person to sign in the way they created their account. With no provider setup or
no answer, sign-up goes on as before.

Google needs the return page allowed in the provider project (dashboard,
Wallets tab, Google redirect URL) and stays hidden until it is turned on:
`NEXT_PUBLIC_GOOGLE_SIGN_IN=true` for a deployment, or `?preview=google-sign-in`
for one browser (`?preview=google-off` hides it again).

## How it is switched on

On wherever the hosted wallet is configured (`NEXT_PUBLIC_ZERODEV_PROJECT_ID`).
`NEXT_PUBLIC_EMAIL_SIGN_IN=false` turns it off and restores the passkey-only
buttons; `true` forces it on. A browser can override either way with
`?preview=email-sign-in` or `?preview=off`. See
[environment](../deployment/environment.md).

## Not yet

| Gap | Tracking |
| --- | --- |
| Google sign-in on by default (after the first real run on staging) | #2876 |
| Apple sign-in (the provider has none) | #2876 |
| Quick checkout for email accounts (they use the standard checkout) | #2876 |
| Key export, and email as a second method on a passkey account | #2877, #2878 |
| Spending caps for single-method accounts | #2879 |
| Cross-device walk-through (Windows, macOS, iOS, Android). The User Guide article `sign-in-and-lost-device` shipped; the script is in [sign_in_walkthrough.md](sign_in_walkthrough.md) | #2880 |

Settings → Sign-in methods does not list the email method yet (#2877).

## Code

- `web/src/lib/hostedWallet.ts`: send and check the code, restore, sign out.
- `web/src/lib/hostedKernelAccount.ts`: the smart account for that signer, the
  preview switch, the remembered sign-in method.
- `web/src/components/auth/EmailSignInDialog.tsx`: the three steps.
- `web/src/components/auth/AuthProvider.tsx`: `emailSendCode`, `emailVerify`,
  `emailFinish`.

## Several accounts in one browser

Sign in always opens the window, never the device's passkey prompt directly.
When the browser remembers an account, the window offers it first ("Continue
with your passkey" or "Continue as k•••@example.org") and keeps "Use another
account" under it: the email form and "Sign in with another passkey", which
shows the device's whole list. "Forget this account on this browser" removes
the hint. The browser keeps only public hints (`web/src/lib/rememberedAccount.ts`):
the method used last, the passkey account's address and the email address
typed. None of them signs in.

