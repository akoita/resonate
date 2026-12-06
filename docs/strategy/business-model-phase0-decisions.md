---
title: "Business Model v2 — Phase-0 Decisions (ADR-BM-1…6)"
status: accepted
owner: "@akoita"
created: "2026-07-04"
related:
  - docs/strategy/business-model-review-2026-07.md
  - docs/rfc/business-model.md
---

# Business Model v2 — Phase-0 Decisions

Six ADR-style decisions that convert the [business-model review](business-model-review-2026-07.md)
into committed, canonical numbers. Each section is written to be filed as its
own GitHub issue (ready-to-file `gh` commands at the bottom), plus one epic
that tracks them all.

Decision status legend: **proposed** → accepted when the corresponding issue
is closed with a decision comment; the accepted numbers must then be
reconciled into `docs/rfc/business-model.md` as the single canonical source.

---

## ADR-BM-1 — Shows campaign platform fee

> **Status: ACCEPTED — 2026-07-04, confirmed by @akoita.** Canonical fee
> reconciled into `docs/rfc/business-model.md` (Layer 4). Implementation
> tracked in [#1330](https://github.com/akoita/resonate/issues/1330)
> (blocking for the #1271 production go-live).

- **Decision (accepted):** 6% platform fee, charged **only on successfully
  funded campaigns**, deducted at release time (not at pledge time). Failed or
  cancelled campaigns refund 100% of pledges — the refund-first promise stays
  intact.
- **Why:** Kickstarter's 5% + payment processing is the accepted market rate
  for success-fee crowdfunding; Shows is Resonate's closest-to-PMF real-money
  feature; success-only fees align platform incentives with artists and fans.
- **Implementation constraint:** the fee parameter (basis points +
  fee-recipient address) must land in `ShowCampaignEscrow` **before** the
  gated production deploy (#1271). A fee added after deployment is a custody-
  contract migration; added now it is a constructor argument. Follow the full
  contract test ladder (unit/fuzz/invariant/formal) for the fee-accounting
  paths — funds-conservation invariants must include the fee sink.
- **Consequences:** first live revenue line; campaign pages must display the
  fee honestly ("6% platform fee on funded campaigns") per the honest-cost
  display convention.

## ADR-BM-2 — Marketplace take-rate alignment

> **Status: ACCEPTED — 2026-07-04, confirmed by @akoita. On-chain 10% take
> SHIPPED.** Canonical rate reconciled into `docs/rfc/business-model.md`
> (Layer 3). `StemMarketplaceV2` now carries `MAX_PROTOCOL_FEE = 1500` (15% cap)
> and the staging Base Sepolia marketplace is **deployed at 10% (`protocolFeeBps
> = 1000`)** since 2026-07-05 — the 10% marketplace take is collected on-chain
> today. The only deferred item is collecting a differentiated **15% on the
> on-chain path for x402 *personal*** micro-purchases (see below); tracked under
> the contract-upgrade path [#1300](https://github.com/akoita/resonate/issues/1300).

- **Decision (accepted):** platform take is **10%** on marketplace sales
  (stems, downloads, collectibles, remix/commercial licenses) and **15%** on
  x402 micro-purchases (personal tier). **Status:** the 15% fee cap and the 10%
  default shipped in `StemMarketplaceV2` and are deployed on staging (the old
  "0.5% default / 5% cap / pending #1300" framing is superseded). The contract
  holds a **single global protocol rate** (10%); the 15% personal take is
  applied **off-chain in x402 facilitator mode** (`x402.config.ts`,
  `personal.feeBps = 1500`). Collecting 15% for personal on the *on-chain
  contract-settlement* path would need a per-tier/caller-supplied fee — a
  custody-contract change disproportionate to the ~$0.0025 delta on $0.05
  micro-purchases — so it is **deliberately deferred to #1300**.
- **Why:** the RFC already documents 10–15% (Bandcamp charges 10–15%,
  BeatStars free tier ~30%); the 0.5% on-chain default contradicts it and
  forfeits ~20x revenue at any GMV. Artist share remains 85–90% after
  royalties — still the headline pitch.
- **Consequences:** one canonical fee table in `docs/rfc/business-model.md`;
  `StemMarketplaceV2` config, x402 defaults (`x402.config.ts`), and
  stem-pricing fallbacks all reference the same numbers; changelog + honest
  fee display in buy modals.

## ADR-BM-3 — AI generation credits (metered billing)

> **Status: ACCEPTED — 2026-07-05, confirmed by @akoita.** License dependency
> resolved (#1193: GO; Stability commercial **registration required before
> billing** — see RFC D2). Implementation tracked in
> [#1334](https://github.com/akoita/resonate/issues/1334). Canonical pricing
> reconciled into `docs/rfc/business-model.md`.

- **Decision (accepted):** bill AI generation (Lyria, Stable Audio 3 remix
  drafts, stem-plus-AI rendering) via **prepaid generation credits** at
  cost + 30–50% margin. Baseline: internal cost ~$0.06/30s → sell at
  ~$0.10/30s equivalent. A small monthly credit allowance is bundled into the
  future Artist Pro tier; overage is pay-as-you-go from the wallet.
- **Why:** GPU inference is the platform's largest variable cost and currently
  billed to no one; Splice/LANDR prove creators pay metered/subscription
  pricing for tools; honest cost display is already implemented — billing is
  the missing half.
- **Dependencies:** resolve the Stable Audio 3 / Gemma T5 PUP license question
  (docs/rfc/stable-audio-3-license-review.md) before charging money for SA3
  outputs; keep the cost/latency adopt-gate (#1193, #1206).
- **Consequences:** Remix Studio E2+ paths gate on credit balance; generation
  events already flow to analytics — add credit-consumption events; free spike
  allowances stay possible via promo credits, never via unmetered access.

## ADR-BM-4 — Payout doctrine & red lines

> **Status: ACCEPTED — 2026-07-05, confirmed by @akoita.** Doctrine reconciled
> into `docs/rfc/business-model.md`; the compliance rule already ships in
> CLAUDE.md "💰 Business Model Conformance" and the start/finish-issue
> workflows. Tracking [#1335](https://github.com/akoita/resonate/issues/1335)
> closes with the reconciliation PR.

- **Decision (accepted):** platform-wide payout doctrine:
  1. Artist receives **85%+ of every transaction** (after on-chain royalties
     to other creators), settled in USDC, visible on-chain.
  2. No recoupment, no pool, no minimum-stream thresholds.
  3. Listener-side payouts are **pre-funded and user-centric only** (money
     flows from an identified funded wallet to the artists that wallet's owner
     actually consumed/bought). **Never subsidize payouts from platform funds**
     (no free-tier payouts, no listener rewards) — the pre-funded model is
     structurally fraud-proof precisely because there is no pool to drain.
  4. **No royalty-yield products for fans.** Selling fans a share of future
     income is a security (Howey); Shows pledges remain conditional purchases
     with refunds; punchline drops and collectibles carry utility (access,
     credits, holder benefits), never income rights.
- **Why:** see review §2.3–2.4 — every crypto royalty-share platform died or
  re-papered under securities regulation; pro-rata pools are the fraud vector
  (Deezer: ~85% of AI-track streams fraudulent; ~10% of global streams
  fraudulent per Beatdapp).
- **Consequences:** doctrine paragraph added to `docs/rfc/business-model.md`;
  any future feature proposal touching payouts must state compliance with
  these four rules in its RFC.

## ADR-BM-5 — Monetization identity policy (human verification & AI labeling)

> **Status: ACCEPTED — 2026-07-05, confirmed by @akoita.** Implementation
> tracked in [#1336](https://github.com/akoita/resonate/issues/1336)
> (payout-gating spec) under the AI Music Integrity epic #1164; AUP groundwork
> already shipped (`docs/compliance/ai_generation_acceptable_use.md`).

- **Decision (accepted):**
  1. Upload stays open at current trust-ladder friction; **payout eligibility
     requires verified-human status** (proof-of-control today per
     rights-verification RFC; optional proof-of-personhood integration later).
  2. AI involvement is **declared and labeled** end to end: keep
     `ai_generated` release typing, align metadata with the **DDEX
     AI-disclosure standard**, show listener-facing labels.
  3. Fully-AI content gets a **distinct monetization policy**: excluded from
     human-artist promotional surfaces and, since the 2026-12-05 amendment
     below, **never paid** (it can no longer be sold on the marketplace).
     The original 2026-07 wording allowed marketplace sales with disclosure.
  4. Distributors are never required; the trusted-source fast path remains
     optional.
- **Why:** 44% of daily uploads industry-wide are now fully AI-generated
  (Deezer, Apr 2026); no DSP has deployed C2PA/proof-of-personhood yet — open
  differentiation window for "verified human artists, honestly labeled AI."
- **Consequences:** feeds the AI Music Integrity epic (#1164); verification
  states already exist (`approved_with_limits`, `rights_verified`) — wire
  payout gating to them.

### ADR-BM-5 amendment — Fully AI-generated music is never paid (2026-12-05)

> **Status: ACCEPTED — 2026-12-05, decided by @akoita** after major platforms
> moved to ban fully AI-generated tracks or cut them out of payouts. Revenue
> lines (2) Artist Pro + generation credits and (3) marketplace take-rate.
> This amendment replaces item 3 above where the two differ.

- **Decision (accepted):**
  1. **Generated music is a hobby, not a competitor.** Music generated from a
     prompt (a track marked *Fully AI-generated*, `aiDisclosureLevel = ALL`)
     never earns anyone money on Resonate: it cannot be minted or listed for
     sale, sold to an agent, or licensed for a fee, and it will never receive
     a listener payout (Listener Pro) or a share of any pool. This holds
     whoever made it, artist or listener.
  2. **It stays welcome, labeled and free.** People can make it, keep it, play
     it, share it and publish it with its label. It is still excluded from
     human-artist promotional surfaces (recommendations, AI DJ picks,
     Trending, Top Artists). Resonate does not ban it or delete it.
  3. **Resonate earns from the tools, never from the generated music.** AI
     tools are open to listeners and artists. Resonate charges for the tool
     (generation credits, ADR-BM-3, and the creator tier that bundles them),
     the way a studio charges for studio time. The platform takes no cut of
     plays or sales of generated music, because there are none.
  4. **Human work made with AI still earns.** *AI-assisted* work
     (`PARTLY`: a human recording or remix where AI helped with a part) is
     monetizable under the usual rules (ADR-BM-4, ADR-BM-5 items 1-2). A
     remix built on licensed human stems pays its source artist (ADR-LD-1).
     A prompt-only remix with no source audio is *Fully AI-generated* and
     earns nothing.
  5. **Artists can earn from licences of their own work.** An artist may sell
     remix or AI-use licences of their human-made work (ADR-LD-2, ADR-LD-3),
     including to people who then use AI on it. The money goes to the human
     whose work was used; the generated result itself still earns nothing.
- **Why:** artists first. Resonate cannot defend human craft while paying for
  music made with one prompt, and generated tracks are a known fraud vector
  in streaming payouts. Keeping generation as a paid tool (not a paid
  catalog) lets music lovers enjoy AI creation without making it compete
  with artists for money or attention.
- **Consequences:** marketplace minting and agent stem purchases refuse
  fully AI-generated tracks with the stable code `fully_ai_not_paid`. Upload,
  `/create`, the User Guide, the agent rules and the feature pages say so.
  Listener access to generation tools and the creator tier price are tracked
  as follow-up work. Feature page:
  [`docs/features/ai_music_integrity.md`](../features/ai_music_integrity.md).

## ADR-BM-6 — Revenue-line sequencing & billing stack

> **Status: ACCEPTED — 2026-07-05, confirmed by @akoita.** "What to Build
> Next" in `docs/rfc/business-model.md` re-sequenced accordingly; issue
> priorities were already aligned in the 2026-07 triage. Tracking
> [#1337](https://github.com/akoita/resonate/issues/1337) closes with the
> reconciliation PR.

- **Decision (accepted):** activation order is **(1) Shows fee → (2) Artist
  Pro + generation credits → (3) marketplace take-rate (same release as 2) →
  (4) Listener Pro ($9.99/mo incl. ~$5 wallet pre-fund) → (5) B2B/agent
  licensing.** Subscription billing v1 is **Stripe** (fiat); on-chain
  subscriptions are explicitly deferred. Listener Pro launch gate: ~500–1,000
  genuine WAU in wedge communities.
- **Why:** solo-founder bandwidth; lines 1–2 have proven comps and no
  cold-start dependency; line 4 needs community density; line 5 has the
  longest sales cycle. Kill criteria per phase are in the review §4.
- **Consequences:** roadmap docs and issue priorities re-sequenced to match
  (see issue triage 2026-07); "What to Build Next" table in
  `docs/rfc/business-model.md` updated.

---

## Filed issues (2026-07-04)

All tracking issues are now filed:

| Decision | Issue | Status |
| --- | --- | --- |
| Epic | [#1332](https://github.com/akoita/resonate/issues/1332) | open |
| ADR-BM-1 — Shows campaign fee | [#1330](https://github.com/akoita/resonate/issues/1330) | **accepted** (6%, success-only); blocking #1271 |
| ADR-BM-2 — Marketplace take-rate | [#1333](https://github.com/akoita/resonate/issues/1333) | **accepted** (10% / 15% micro); on-chain 10% **shipped** (deployed 2026-07-05); on-chain 15%-personal deferred to [#1300](https://github.com/akoita/resonate/issues/1300) |
| ADR-BM-3 — Generation credits | [#1334](https://github.com/akoita/resonate/issues/1334) | **accepted** (2026-07-05); implementation open — Stability registration precedes billing |
| ADR-BM-4 — Payout doctrine | [#1335](https://github.com/akoita/resonate/issues/1335) | **accepted** (2026-07-05); closes with reconciliation |
| ADR-BM-5 — Identity policy | [#1336](https://github.com/akoita/resonate/issues/1336) | **accepted** (2026-07-05); payout-gating implementation open under #1164 |
| ADR-BM-6 — Sequencing & billing | [#1337](https://github.com/akoita/resonate/issues/1337) | **accepted** (2026-07-05); closes with reconciliation |

## Original ready-to-file commands (historical)

The commands below were used to seed the issues above and are kept for
reference:

```bash
cd <repo-root>

gh issue create --title "Epic: Business Model v2 — Phase-0 monetization decisions & activation" \
  --body "Tracks ADR-BM-1…6 from docs/strategy/business-model-phase0-decisions.md and the review docs/strategy/business-model-review-2026-07.md. Deliverables: decided fee numbers reconciled into docs/rfc/business-model.md; Shows fee param before prod deploy; generation-credit billing; payout doctrine; identity policy; sequencing." \
  --label "epic,product,roadmap"

gh issue create --title "ADR-BM-1: Shows campaign platform fee (6% success-only) — fee param in ShowCampaignEscrow before prod deploy" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-1. Blocking for #1271 go-live. Requires full contract test ladder incl. funds-conservation invariants with fee sink." \
  --label "product,contracts,payments,P0"

gh issue create --title "ADR-BM-2: Marketplace take-rate alignment (10% / 15% micro) — raise StemMarketplaceV2 default from 0.5%" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-2. Reconcile RFC ↔ StemMarketplaceV2 ↔ x402.config.ts into one canonical fee table." \
  --label "product,contracts,payments,P1"

gh issue create --title "ADR-BM-3: AI generation credits — metered billing at cost + margin" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-3. Depends on Stable Audio 3 / Gemma license resolution (#1193). Gates Remix Studio GPU paths behind credits." \
  --label "product,AI,payments,P1"

gh issue create --title "ADR-BM-4: Payout doctrine & red lines (85%+ artist, user-centric pre-funded, no yield products)" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-4. Adds doctrine to docs/rfc/business-model.md; all payout-touching RFCs must state compliance." \
  --label "product,payments,security"

gh issue create --title "ADR-BM-5: Monetization identity policy — human verification for payouts, DDEX AI labeling" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-5. Feeds #1164 (AI Music Integrity). Wires payout gating to existing verification states." \
  --label "product,AI,content-protection"

gh issue create --title "ADR-BM-6: Revenue-line sequencing & billing stack (Stripe v1)" \
  --body "Decision + rationale: docs/strategy/business-model-phase0-decisions.md §ADR-BM-6. Re-sequences roadmap and issue priorities; updates business-model RFC 'What to Build Next'." \
  --label "product,roadmap"
```
