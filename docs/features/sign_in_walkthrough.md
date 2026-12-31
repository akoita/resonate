---
title: "Sign-in walk-through across devices"
status: in-progress
owner: "@akoita"
issue: 2880
---

# Sign-in walk-through across devices

Issue [#2880](https://github.com/akoita/resonate/issues/2880), part of Vision
Sprint 68. Vision-neutral infrastructure/quality (ADR-BM-6): no fee, split,
payout or price changes.

The User Guide half shipped: `/help/sign-in-and-lost-device`. This page is the
script for the other half, a run by a person on real devices before accounts
open to others. Nothing here can run in a cloud session: it needs real
authenticators and password managers.

## Devices

Run each scenario on at least: Windows (Chrome or Edge, Windows Hello),
macOS (Safari, iCloud Keychain), iOS (Safari) and Android (Chrome, Google
Password Manager). Use a fresh browser profile for "new person".

## Scenarios

| # | Scenario | Steps | Pass when |
| --- | --- | --- | --- |
| 1 | New person, email | Create account → address → code → invitation code | Signed in; Settings → Email notices shows the address confirmed; no notices banner |
| 2 | New person, no passkey offered | Create account | The window asks for an email address only; nothing offers to create an account with a passkey |
| 3 | Returning, same browser | Sign out → Sign in | Window offers the last account first; one prompt (passkey) or one code (email) |
| 4 | Second device, email | Other device → Sign in → same address → code | Same account address as on the first device |
| 5 | Second device, synced passkey | Other device on the same password manager → Sign in with a passkey | Same account; first sign-in in that browser asks twice, later once |
| 6 | Second device, phone passkey | Computer without the passkey → Sign in with a passkey → scan the code with the phone | Same account |
| 7 | Two accounts, one browser | Sign in as A (passkey), sign out, Use another account as B (email) | Each opens its own account; the window then offers B first |
| 8 | Add email to a passkey account | Settings → Sign-in methods → Add email sign-in → code → approve | Page lists Email code; email sign-in on another browser opens the same account |
| 9 | Lost device, passkey and email | Fresh profile, no passkey → Sign in with the added email | Same account, wallet balance unchanged |
| 10 | Lost device, passkey only, not synced | Fresh profile, no passkey | Guide and the window's note say plainly it can't be recovered yet; nothing suggests otherwise |
| 11 | Shared computer | Sign out → Forget this account on this browser | Window no longer offers that account |

Record per device: pass/fail, number of OS prompts, any wording that confused.
File each failure as its own issue linked from #2880.

## Not covered yet

Replacing a lost passkey and removing a way in (#2878), Google sign-in
(#2876) and signing out other devices: add scenarios when they ship.
