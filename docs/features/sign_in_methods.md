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
- An account with no recorded passkey gets a short explanation instead of an
  empty list.

## How it works

- `GET /me/sign-in-methods` (signed-in) returns
  `{ passkeys: [{ id, addedAt, lastUsedAt }] }` from `PasskeyIdentity`. It never
  returns key material. `lastUsedAt` is the record's last update, which each
  passkey sign-in refreshes.
- Web: `SignInMethodsPanel.tsx` (presentational `SignInMethodsView` plus the
  loader), wired into `web/src/app/settings/page.tsx`.
- Tests: `auth.integration.spec.ts`, `SignInMethodsPanel.test.tsx`.

## Not yet (tracked in #2877 and the sprint plan)

- Adding a second sign-in method, renaming and removing one. These depend on
  the additional sign-in methods (#2876) and the waiting period for changes
  (#2878).
- Showing which device holds a passkey.

Related: the sign-in prompt asks for the passkey used last (#2875), and asks
once: the browser keeps that passkey's public key (nothing secret) next to its
id, so signing in again or approving a wallet action after a reload needs only
the signature prompt. The first sign-in in a browser still asks twice (find the
passkey, then sign). The server checks every signature against the account
itself, whatever the browser remembered. See the
[sprint plan](../sprints/2026-12-05-vision-sprint-68-sign-in-and-get-back-in.md).
