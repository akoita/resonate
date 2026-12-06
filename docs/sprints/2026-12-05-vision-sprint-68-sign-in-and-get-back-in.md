# Vision Sprint 68: Sign in and get back in

**Status:** 🚧 In progress.
**Milestone:** [67](https://github.com/akoita/resonate/milestone/67).
**Goal:** A newcomer signs in the way they already know (Google, Apple or
email), a passkey makes the next sign-in one tap, and a person who loses a
device can get back into their account.

Vision-neutral infrastructure and quality (ADR-BM-6). No fee, split or payout
rule changes.

## Why this theme

- **One passkey is one point of failure.** An account with a single sign-in
  method cannot be recovered when that method is lost.
- **The system passkey prompt is hard to read.** Several passkeys for the app
  on one device show as identical entries.
- **The app holds no keys.** Extra sign-in methods come from an established
  sign-in provider and audited account modules, never from keys the app
  stores.

## Approved scope and order

| Order | Tier | Issue | Outcome |
| --- | --- | --- | --- |
| 1 | P0 | [#2874](https://github.com/akoita/resonate/issues/2874) | Placeholder recovery endpoints removed; wallet wording says only what the app does |
| 2 | P0 | [#2875](https://github.com/akoita/resonate/issues/2875) | Passkeys named after their account, last-used passkey asked first, no duplicates, no silent fallback |
| 3 | P0 | [#2881](https://github.com/akoita/resonate/issues/2881) | A confirmed email belongs to one account; emailed invitations are tied to their address |
| 4 | P0 | [#2876](https://github.com/akoita/resonate/issues/2876) | Sign in with Google, Apple or email; passkey as the fast second step |
| 5 | P1 | [#2877](https://github.com/akoita/resonate/issues/2877) | Sign-in methods page: see, add, rename, remove |
| 6 | P0 | [#2878](https://github.com/akoita/resonate/issues/2878) | Replace a lost passkey, with a waiting period, a notice and a cancel option |
| 7 | P1 | [#2879](https://github.com/akoita/resonate/issues/2879) | Wallet balance limits; two sign-in methods for artists with payouts |
| 8 | P1 | [#2880](https://github.com/akoita/resonate/issues/2880) | Sign-in help and a cross-device walk-through |

**Dependencies.** #2881 lands before #2876. #2878 builds on #2876 and
supersedes the approach in #354. #355 (fewer prompts) stays open.
