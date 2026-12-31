# Resonate Business Model Analysis

> **Goal:** Define how full audio tracks and stems coexist commercially on Resonate, producing a model that is original, defensible, and valuable to all user personas.

## Executive Positioning

Resonate is an AI-native music platform, not another streaming app. It uses AI,
agent interfaces, and blockchain rails as product primitives for new experiences
in and around music: creation, listening, remixing, licensing, agent commerce,
fan coordination, live demand, programmable rights, and machine-to-machine
catalog access.

Stems and escrow-backed fan campaigns are first proof points, not the whole
company. The same foundation also supports agentic commerce, MCP tools,
x402-native checkout, machine-readable receipts, quoted discovery and
purchase flows, programmable royalties, and future music experiences that do not
fit the shape of a traditional streaming product. AI agents become a new class
of buyer, able to discover catalog, quote usage, pay in stablecoin, and receive
machine-readable receipts without accounts or dashboards.

The platform combines four connected loops:

- **Creation** — artists generate or upload tracks and split them into stems.
- **Discovery** — listeners and agents discover catalog through the app, API,
  and MCP surfaces.
- **Commerce** — licenses, collectibles, access, and other music-native assets
  can sell through stablecoin-native marketplace and x402 flows.
- **Demand formation** — fan-funded escrow campaigns turn city-level show demand
  into a money-backed signal before artists take production risk.

---

## 1. The Core Tension

Resonate has two distinct assets:

| Asset          | Nature                                                                 | Analogy         |
| -------------- | ---------------------------------------------------------------------- | --------------- |
| **Full Track** | The finished song — what listeners consume                             | The movie       |
| **Stems**      | The isolated components (vocals, drums, bass…) — what creators license | The raw footage |

The question: **Does Resonate try to be a streaming service AND a stem marketplace at the same time?** If so, how do you avoid being a mediocre version of both?

### The Trap to Avoid

Streaming economics are brutal: ~$0.003/stream, requiring billions of plays to produce meaningful artist revenue. Competing head-on with the large streaming services on full-track streaming is a losing game for a new entrant — they have catalog dominance, recommendation engines, and network effects that are essentially unbeatable.

**The insight: Resonate should NOT compete with the large streaming services on streaming. Full tracks should serve a different strategic purpose.**

---

## 2. Competitive Landscape

| Platform type                | Full Tracks         | Stems                     | AI/Agent         | Web3               | Business Model                                |
| ---------------------------- | ------------------- | ------------------------- | ---------------- | ------------------ | --------------------------------------------- |
| **Large streaming services** | ✅ 100M+ catalog     | ❌ (spatial audio at most) | Basic recs       | ❌                  | Monthly subscription                          |
| **Web3 streaming services**  | ✅ Indie catalog     | ❌                         | ❌                | ✅ (own token)      | Free streaming + tipping                      |
| **Sample libraries**         | ❌                   | ✅ Samples/loops           | ❌                | ❌                  | Subscription with credits                     |
| **Beat marketplaces**        | ❌                   | ✅ Beats/instrumentals     | ❌                | ❌                  | Marketplace (per-license)                     |
| **Stem NFT stores**          | ❌                   | ✅ Full stems              | ❌                | ✅ (NFTs)           | Per-stem purchase                             |
| **AI music generators**      | AI-generated        | ❌                         | ✅ Generative     | ❌                  | Subscription                                  |
| **Resonate**                 | ✅ (source material) | ✅ (AI-separated)          | ✅ (taste engine) | ✅ (ERC-1155, 4337) | Pro + licensing + escrow-backed fan campaigns |

### Key Gap in the Market

Nobody combines **listening** (the discovery moment) with **licensing** (the commercial transaction) in one flow. On every competing platform, these are entirely separate activities on separate platforms. A DJ discovers a track on a streaming service, then goes to a beat marketplace or contacts the artist's label to license it. This friction is the opportunity.

---

## 3. Recommended Model: "Listen → Signal → License"

### The Thesis

> **Full tracks are the storefront. Stems, campaigns, agent tools, and programmable rights are early primitives. The broader product is a new generation of music app.**

The full track is how users _discover_ music on Resonate. Stems are an early
asset type that people and agents can buy, license, remix, or automate around.
Campaigns are an early fan coordination primitive. MCP and x402 make the catalog
addressable by software agents. The platform's unique value is collapsing
discovery, commerce, rights, fan demand, and agent access into one AI-assisted
music app.

Resonate Shows adds a second, highly legible fan-commerce wedge:

> **Fans bring the show. Artists get a booking signal backed by money, not likes.**

Where stem licensing answers "who wants to reuse this music?", escrow-backed
campaigns answer "where is there enough committed demand for the artist to act?"
The same listener base that discovers an artist can coordinate around a city,
threshold, deadline, and pledge tiers. If the signal clears, the artist has
evidence to start a booking conversation; if it misses, pledges refund
automatically instead of becoming a vague donation.

### External Market Signal: Japanese Music Touring Risk

On May 17, 2026, [NANO-ナノ-OFFICIAL](https://x.com/nanonano_me/status/2055828277185687878)
published a public English-language post to overseas Japanese music fans
explaining why more Japanese artists do not tour internationally. The stated
blocker was not lack of desire; it was the risk and cost of selling enough
tickets outside Japan, especially when only a small percentage of artists have
major label or agency support for international promotion.

At review time, public X metadata identified the account as a Tokyo-based
musician account with roughly 172k followers. Treat the follower count as
directional and refresh it before investor or press use, but the strategic
signal is durable: a popular niche artist articulated the exact job
escrow-backed campaigns serve.

Implications for Resonate:

- Soft engagement is insufficient. Follows, comments, saves, streams, and shares
  help artists, but they do not reliably de-risk a venue deposit, travel budget,
  or promoter conversation.
- Fans need a concrete action beyond "support more." A campaign can turn
  interest into pledge amount, city, deadline, backer count, and refund terms.
- Artists need demand evidence before committing. A funded campaign becomes a
  booking signal with economic weight, not a vanity metric.
- International niche scenes are an ideal beachhead. Japanese music fans outside
  Japan, anime music communities, diaspora scenes, underground rap, metal,
  Afrobeats, and electronic subcultures often have globally distributed demand
  that is passionate but hard to aggregate.

### Four Revenue Layers

```
┌────────────────────────────────────────────────────────────┐
│  LAYER 4: ESCROW-BACKED FAN CAMPAIGNS                      │
│  City/show/drop campaigns with pledge tiers, deadlines,     │
│  thresholds, refund logic, and artist booking signals       │
│  Revenue: Campaign fees + ticket/drop conversion            │
├────────────────────────────────────────────────────────────┤
│  LAYER 3: LICENCES BY USE, PER SONG                        │
│  Official stem pack / remix licence in levels / use        │
│  licence by buyer size, adverts by quote (see §5e)         │
│  ─── Upside when a remix travels or a business buys ───    │
│  Revenue: Transaction fees (10%, 15% on personal)          │
├────────────────────────────────────────────────────────────┤
│  LAYER 2: LISTENER SUBSCRIPTION ("Resonate Pro")           │
│  $9.99-14.99/mo — Session DJ, capped pay-per-play budget,  │
│  HiFi streaming, Sonic Radar journal, remix sandbox        │
│  Revenue: Recurring SaaS                                   │
├────────────────────────────────────────────────────────────┤
│  LAYER 1: FREE DISCOVERY TIER                              │
│  Free full-track streaming (ad-free, limited catalog)      │
│  ─── This is the hook ───                                  │
│  Revenue: None (acquisition cost)                          │
└────────────────────────────────────────────────────────────┘
```

---

## 4. Detailed Tier Breakdown

### Layer 1 — Free Discovery (the Hook)

| Feature                  | Details                                                     |
| ------------------------ | ----------------------------------------------------------- |
| **Full-track streaming** | Free, unlimited, no ads                                     |
| **Catalog**              | Artist-uploaded catalog (not competing with 100M-track catalogs) |
| **Stems**                | Hidden — user sees tracks, not stems                        |
| **Social**               | Follow artists, share tracks                                |
| **Playlists**            | Create and share playlists                                  |
| **Quality**              | Standard quality (128kbps)                                  |

**Why free?** Because the catalog is small (indie/emerging artists) and the goal is to bring people into the ecosystem. This is NOT a competitor to the large streaming services — it's a discovery tool for a curated niche, closer to an early independent-artist community than to a mass-market service.

**Artist incentive to upload here vs. a large streaming service?** On Resonate, their music is not just streamed — it's a _storefront_ for licenses. Every play can reach a DJ, producer or creator who licenses the track, and fans who fund a Show. Artists earn from licenses, Shows and direct support, not from a pooled stream share.

> [!IMPORTANT]
> Free streaming is a **marketing cost**, not a revenue center. It exists solely to funnel users toward Layer 2, Layer 3, and Layer 4.

### Layer 2 — Resonate Pro (the Engine)

> Reconciled 2026-09-30 with the accepted
> [Taste Engine decisions](../strategy/taste-engine-decisions.md) (ADR-TE-1…6).
> The AI DJ no longer buys or generates on its own, and stems are a
> professional asset, not a listener feature. No fee or price changes.

| Feature                 | Details                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| **Session DJ**          | Mixes full tracks into sessions by intent, on measured tempo, key and energy (ADR-TE-3)             |
| **Pay-per-play budget** | A capped budget the listener pre-funds; each play settles to the artist played (ADR-TE-1, ADR-BM-4) |
| **HiFi Streaming**      | Lossless quality (FLAC)                                                                             |
| **Sonic Radar**         | Discovery journal: what resonated, why, and one next action per artist (ADR-TE-5)                   |
| **Taste passport**      | See, edit, export and reset your taste profile (ADR-TE-5)                                           |
| **Remix Sandbox**       | Basic stem layering/preview tool (not a full DAW)                                                   |
| **Priority catalog**    | Early access to new releases                                                                        |
| **Unlimited playlists** | Create and share without a cap                                                                      |
| **Price**               | **$9.99/mo** (individual) / **$14.99/mo** (creator)                                                 |

**Why subscribe?** Sessions that follow your taste without an algorithm selling
the ranking (ADR-TE-2), and a budget that pays the artists you actually play,
per play, with a monthly statement of where the money went. The Session DJ
never spends beyond the cap the listener set and never buys rights or stems.
Stem preview and stem-level tools belong to the pro tiers (Crate Digger, Remix
Studio), per ADR-TE-3.

### Playback And Stem Access Policy

Resonate separates discovery playback from licensed stem access. Previewing stems should create the licensing moment; it should not silently grant download, export, remix, or commercial rights.

| Action | Free listener | Logged-in / Pro listener | Buyer / licensee | Owner / uploader |
| --- | --- | --- | --- | --- |
| Full-track stream | Yes | Yes | Yes | Yes |
| Stem preview / mixer playback | No or limited | Yes | Yes | Yes |
| Full-quality stem download | No | No | Yes | Yes |
| Remix / commercial use | No | No | License-dependent | Yes for owned work |
| Marketplace listing | No | No | N/A | Only when the rights route allows marketplace access |

Implementation rule: mixer playback should use the platform preview path, while full-quality stem decrypt/download stays gated by owner, explicit allowlist, or verified purchase/license flow.

Since 2026-12-26 (ADR-LD-9 and ADR-LD-11): rights are sold per song and by use (§5e, decided, not built). Only official stems are sold as downloads. Machine-separated parts serve the mixer, play-along and the studio and are not sold as files (built, #3134; no fee or price changes).

**Revenue split on micro-payments:**

| Recipient | Share |
| --------- | ----- |
| Artist    | 85%   |
| Platform  | 15%   |

> [!TIP]
> The $9.99/mo subscription partially pre-funds the agent wallet. For example, $5 of the subscription goes into the agent wallet as "streaming credits" (USDC). This means the artist gets paid per-play from actual funds, not from a pro-rata pool. **Artists earn from YOUR plays, not from a shared pot.** This is a massive differentiation point.

**AI generation credits (canonical — ADR-BM-3, accepted 2026-07-05):** AI
generation (Lyria, Stable Audio 3 remix drafts, stem-plus-AI rendering) is
billed via **prepaid generation credits at cost + 30–50% margin** — baseline
internal cost ~$0.06/30s → sell at ~$0.10/30s equivalent. A small monthly
credit allowance is bundled into the future Artist Pro tier; overage is
pay-as-you-go from the wallet. GPU-expensive paths gate on credit balance;
free allowances only via promo credits, never unmetered access.
**Prerequisite before billing SA3 generations:** commercial-use registration
with Stability AI (license review D2). Decision record:
`docs/strategy/business-model-phase0-decisions.md` §ADR-BM-3; implementation
[#1334](https://github.com/akoita/resonate/issues/1334).

**Canonical generation price (single source):** credits are denominated in USD
cents (integer money). The sell price is **`GENERATION_PRICE_CENTS_PER_30S`,
default `10`** = $0.10 per 30 seconds (internal cost baseline ~6¢ →
`generation.service.ts COST_PER_30_SECONDS = 0.06`; ~40% margin). Cost of a
generation = `ceil((durationSeconds / 30) × priceCents)` cents. This meter is a
cost+margin tool charge, entirely separate from the fan→artist transaction
split — the 85%+ artist share (ADR-BM-4) is untouched. **Free starter allowance
(single source):** new accounts are provisioned a one-time free tier on first
use, **`GENERATION_CREDITS_SIGNUP_STARTER_CENTS`, default `0` (disabled);
staging `100`** = $1.00 ≈ 5 min of generation. This is a customer-acquisition
free tier (the "free allowances only via promo credits, never unmetered access"
rule of ADR-BM-3 — it is a metered, finite, per-account grant, not unmetered
access) and it subsidises **no** fan→artist payout, so ADR-BM-4 red lines are
untouched. **Status (#1334):** the meter (debit / zero-balance block / refund +
analytics) is live on staging; beyond the starter, credits enter only via the
operator/promo grant path (`POST /credits/grant` or `make grant-credits`). Live
fiat top-up (Stripe) is the deferred production flip, gated on the SA3
commercial-use license review (#1193) — the license blocker gates *charging
money*, not the internal meter, so building the meter now is license-safe.

### Layer 2b — Artist Pro (canonical — accepted 2026-10-25)

Design and rationale: [`docs/rfc/artist-pro.md`](artist-pro.md) (#2385). This
is ADR-BM-6 line 2, Phase 2.

**Plan and price:**

- One creator plan for artists, producers and DJs.
- **$14.99/month**, with an annual option at 2 months free ($149.90/year).
- Prices include VAT in the EU and exclude it elsewhere (Stripe Tax): EU
  buyers pay **€14.99/month or €149.90/year, VAT included**; everyone else
  pays in USD with any tax added at checkout (#2496).

**What Pro adds:**

- Remix Studio Pro mode (`remix.pro`).
- Crate Digger beyond 3 saved crates, plus export and watch (`crate.pro`).
- The cockpit's demand cards (`cockpit.demand`).
- Priority rights review. This only changes queue order; it never skips a
  check.
- A monthly generation allowance (below).

**What stays free:** uploading, separating your own releases, listing, selling,
official stems, payouts, refunds, Shows, and Content Protection.

**Pro never buys exposure.**

**Generation allowance:**

- $3.00 a month at sell prices.
- It lives in its own ledger bucket and is spent before bought credits.
- It expires at the end of the billing period and is never refunded in cash.

**Buying credits:**

- Stripe for v1 (ADR-BM-6). USDC top-up follows on the same ledger.
- Packs: $5 (the minimum), $10 (the default) and $25; in the EU €5, €10 and
  €25 with VAT included. A pack buys credits equal to its price in either
  currency (€10 or $10 → $10.00 of credits); EU VAT comes out of the margin.
- Bought credits don't expire for at least 24 months.

**Billing rules:**

- A failed payment gets 7 days' grace, then the plan drops to free. Nothing is
  deleted.
- There is no trial; operator grants are used instead.

**Unchanged:** the marketplace take-rate, and the artist share of every
transaction (at least 85%, ADR-BM-4).

**Not in force until these gates clear:**

- the #1421 per-path pricing sign-off;
- legal review;
- VAT/OSS;
- deferred-revenue treatment;
- the Stripe account.

### Layer 3 — Licences by Use, per Song

*Revised 2026-12-26 (ADR-LD-9…12). This layer was first written as a "stem
licensing marketplace" with three prices per stem and was called the revenue
core. That framing is withdrawn: nobody buys music rights per stem, and
licensing is a small part of recorded-music income. The realistic reading is a
modest superfan and remix income, a real upside when a remix travels, and
business licences as occasional larger sales.*

A listener never buys a file. They buy the right to do something with a song,
and the parts come with the right. The artist opens and prices each right per
song. The canonical levels and bands are in §5e.

| Product | Buyer | Sold as | Platform Fee |
| ------- | ----- | ------- | ------------ |
| **Official stem pack** | Fans, learners, musicians, DJs at home | Per song or per release, personal use | 15% |
| **Remix licence** | Anyone who wants their own version | Per song, in levels: For me and my friends, Public on Resonate, Release anywhere | 15% on the personal level, 10% above |
| **Use licence** | Creators and small organisations | Per project, by audience or head count | 10% |
| **Use licence by quote** | Advertising, broadcast, film, games, larger organisations | A quote the artist accepts or refuses | 10% |

**Marketplace take-rate (canonical — ADR-BM-2, accepted 2026-07-04):** the
platform take is **10% on marketplace sales** (stems, downloads, collectibles,
remix/commercial licenses) and **15% on x402 personal micro-purchases**, as
shown in the table above. **Status: the 10% on-chain take is shipped.**
`StemMarketplaceV2` carries `MAX_PROTOCOL_FEE = 1500` (15% cap) and the staging
Base Sepolia marketplace is deployed at **10% (`protocolFeeBps = 1000`)** since
2026-07-05, collected on-chain in every `buy`; the wallet buy modal displays the
fee live from the on-chain rate. The contract holds a **single global protocol
rate** (10%), so the **15% on x402 *personal*** micro-purchases is applied
off-chain in x402 facilitator mode (`x402.config.ts`, `personal.feeBps = 1500`);
collecting that 15% on the on-chain contract-settlement path would need a
per-tier fee (a custody-contract change, marginal on $0.05 purchases) and is
**deferred to the contract-upgrade path
[#1300](https://github.com/akoita/resonate/issues/1300)**. The earlier "0.5%
default / 5% cap / pending upgrade" framing is superseded.

**Moment collects — Drops pricing (canonical — operator decision 2026-07-12,
[#1462](https://github.com/akoita/resonate/issues/1462)):** paid moment
collects are **artist-set within a platform band of $3.00–$9.99** per edition
(the floor was $0.50 until the operator decision of 2026-12-26,
[#3144](https://github.com/akoita/resonate/issues/3144); moments published
under the earlier band keep their price). **Free is the default**: a moment is
free unless the artist prices it, and a moment reserved for fans who earned it
(listeners, Show backers) is always free and pays nothing out. The drop
builder's price field maps to this band. Paid collects are settled on the **x402 personal rail at the 15% personal take** above —
one rate for all x402 personal micro-purchases, no new fee class. Artist
receives ≥85% per ADR-BM-4; collectibles stay utility-not-yield. Band changes
are operator decisions recorded here first. Decision record:
`docs/strategy/business-model-phase0-decisions.md` §ADR-BM-2; accepted decision:
[#1333](https://github.com/akoita/resonate/issues/1333).

**What makes this different from existing beat and sample marketplaces?**

1. **On-chain proof of licensing** — License NFTs (ERC-1155) serve as verifiable, immutable proof of rights. No more "I bought a license but lost the email."
2. **Recursive remix royalties** — When a remix gets remixed, the original artist still earns via the ancestry chain. This is not possible on any competing platform.
   *Status (2026-11-08): designed, not shipped. Today the source artist earns on the stem licence sale only; later sales of the remix pay the remixer. The source share on every derivative sale (ADR-LD-1, accepted 2026-11-08) is canonical in §5d and not yet built.*
3. **AI-assisted negotiation** — The agent can negotiate license terms within the buyer's budget. No more back-and-forth emails with labels.
4. **Stem-level granularity** — License just the vocals, just the drums, or any combination. Not possible on beat marketplaces (whole beat or nothing).
   *Revised 2026-12-26: licences are sold per song (ADR-LD-9). The parts stay usable one by one in the studio. A single-part sample licence may return later, priced as a share by amount used.*

### Layer 4 — Escrow-Backed Fan Campaigns (the Demand Signal)

Shows are the first campaign type. They let listeners prove city-level demand
before an artist takes booking risk.

| Campaign Element | Purpose |
| --- | --- |
| Artist + city | Makes demand local and actionable. |
| Deadline | Creates a real decision point for artist teams and venues. |
| Funding goal | Converts vague enthusiasm into production-relevant money. |
| Backer threshold | Prevents one whale from masquerading as broad local demand. |
| Pledge tiers | Gives fans understandable ways to signal intent. |
| Smart-contract escrow | Keeps funds conditional and refund-first. |
| Public campaign page | Gives artists, promoters, and fans a shared source of truth. |

**Campaign fee (canonical — ADR-BM-1, accepted 2026-07-04):** Resonate charges
a **6% platform fee, only on successfully funded campaigns**, deducted at
release time (never at pledge time). Failed or cancelled campaigns refund
**100%** of pledges — the refund-first promise stays intact. The fee must be
displayed honestly on campaign pages, and the fee parameter (basis points +
fee recipient) must be part of `ShowCampaignEscrow` **before** the production
deploy, with funds-conservation invariants covering the fee sink. Decision
record: `docs/strategy/business-model-phase0-decisions.md` §ADR-BM-1.

**Why this belongs in the business model:** every successful campaign creates
ticket/drop conversion opportunities, campaign fees, and stronger artist
retention. Every failed campaign still teaches the artist where demand is not yet
production-ready, while protecting fan trust through refunds.

The first beachhead is international niche music: artists with passionate global
fans but limited certainty around which cities can support a show. Japanese music
outside Japan is the clearest example surfaced by the NANO post, but the pattern
also applies to diaspora scenes, underground rap, metal, Afrobeats, electronic
subcultures, and creator-led communities.

---

## 5. How the Model Maps to Existing Infrastructure

The proposed model leverages what's already built:

| Model Component          | Existing Infrastructure                                       | Status            |
| ------------------------ | ------------------------------------------------------------- | ----------------- |
| Free streaming           | Player, Library, Playlists, Releases                          | ✅ Built          |
| AI DJ Agent              | Selector/Mixer/Negotiator services, Agent wallet, Sonic Radar | ✅ Built; refocus per ADR-TE-1…6 (Vision Sprint 28) |
| Stem preview in player   | Stem separation (Demucs), Mixer UI, stem toggles              | ✅ Built; a pro-tier tool per ADR-TE-3 |
| Agent wallet + budget    | ERC-4337, ZeroDev, session keys, budget caps                  | ✅ Built          |
| Shows web wedge          | Home hero, `/shows`, `/shows/sennarin-paris`, seeded campaigns | 🟡 Partial        |
| Stem marketplace         | StemNFT, StemMarketplaceV2, IndexerService                    | ✅ Built          |
| License types            | LicenseType enum, StemPricing model, pricing panel            | ✅ Built          |
| On-chain royalties       | EIP-2981, 0xSplits, RoyaltyPayment model                      | ✅ Built          |
| License NFTs             | LicenseRegistry contract interface                            | 📋 Designed (RFC) |
| Recursive royalties      | RoyaltySplitter, AncestryTracker interfaces                   | 📋 Designed (RFC) |
| Campaign contract/API    | Campaign-specific escrow, pledge flow, `/api/campaigns`       | ❌ Not started    |
| Subscription billing     | —                                                             | ❌ Not started    |
| Free tier access control | —                                                             | ❌ Not started    |

> [!NOTE]
> For the licensing/subscription model, the only net-new infrastructure needed is subscription billing (Stripe or on-chain subscription) and tier-based access gating. Shows adds a separate follow-up track: campaign-specific escrow, pledge settlement, campaign APIs, and artist/admin campaign creation.

---

## 5b. Payout Doctrine & Red Lines (canonical — ADR-BM-4, accepted 2026-07-05)

Platform-wide, non-negotiable rules for every payout-touching feature:

1. **Artist receives 85%+ of every transaction** (after on-chain royalties to
   other creators), settled in USDC, visible on-chain.
2. **No recoupment, no pool, no minimum-stream thresholds.**
3. **Listener-side payouts are pre-funded and user-centric only** — money
   flows from an identified funded wallet to the artists that wallet's owner
   actually consumed or bought. **Never subsidize payouts from platform
   funds** (no free-tier payouts, no listener rewards): with no pro-rata pool
   to drain, stream fraud is structurally unprofitable — keep it that way.
4. **No royalty-yield products for fans.** Selling fans a share of future
   income is a security (Howey). Shows pledges remain conditional purchases
   with refunds; drops and collectibles carry utility (access, credits,
   holder benefits), never income rights.

Any feature proposal touching payouts must state compliance with these four
rules (enforced via CLAUDE.md "Business Model Conformance" and the
start/finish-issue workflows). Decision record:
`docs/strategy/business-model-phase0-decisions.md` §ADR-BM-4.

## 5c. Monetization Identity Policy (canonical — ADR-BM-5, accepted 2026-07-05)

1. **Upload stays open** at the trust-ladder friction of the
   rights-verification RFC; **payout eligibility requires verified-human
   status** (proof-of-control today; optional proof-of-personhood later) —
   wire payout gating to the existing `approved_with_limits` /
   `rights_verified` states.
2. **AI involvement is declared and labeled end to end**: `ai_generated`
   release typing, metadata aligned with the DDEX AI-disclosure standard,
   listener-facing labels.
3. **Fully AI-generated music is never paid** (amended 2026-12-05). A track
   marked *Fully AI-generated* (`ALL`) cannot be minted, listed, sold to an
   agent or licensed for a fee, and never receives a listener payout. It
   stays playable, shareable and labeled, and is excluded from human-artist
   promotional surfaces. Resonate earns from AI **tools** (generation
   credits, §Layer 2b allowance), never from generated music. AI-assisted
   human work (`PARTLY`) earns as usual, and licences of an artist's own
   human-made work may be sold to people who use AI on it (§5d).
4. **Distributors are never required**; the trusted-source fast path stays
   optional.

Implementation lives under the AI Music Integrity epic (#1164; payout-gating
spec [#1336](https://github.com/akoita/resonate/issues/1336); AUP groundwork
in `docs/compliance/ai_generation_acceptable_use.md`). Decision record:
`docs/strategy/business-model-phase0-decisions.md` §ADR-BM-5.

---

## 5d. Derivative Source Share (canonical — ADR-LD-1, accepted 2026-11-08)

Every sale of a derivative (a remix licence, a remix master ownership product,
or an agent's remix purchase) pays a **source share** to the source artist(s):

1. The source share comes out of the creators' portion (the ≥85% of §5b),
   never out of the platform fee, and never lowers the creators' total below
   85%.
2. **Default: 50% of the creators' portion.** The source artist may set it
   between **30% and 70%** per release.
3. Mashups divide the source share between sources in proportion to the time
   each one is used, with a floor of 20% per source.
4. Derivatives of derivatives pay each ancestor with a diminishing share
   (#309). Until on-chain ancestry ships (backlog E3, #1431), the share is
   settled from an auditable off-chain ledger keyed on published lineage.
5. When Listener Pro launches, a listener's pre-funded spend on a derivative is
   split the same way, user-centric, with no pool (§5b rule 3).

Example: a $4.00 Remix-tier sale (10% fee) pays Resonate $0.40, the source
artist $1.80 and the remixer $1.80 at the default share.

**Status: decided, not built.** Decision record:
`docs/strategy/licensed-derivatives-decisions.md` §ADR-LD-1.

## 5e. Rights of Use per Song (canonical — ADR-LD-9…12, direction accepted 2026-12-26)

Rights are sold by use, per song. The artist opens each right and sets its
price. Platform defaults only pre-fill the artist's settings. The owner sets
them before each product ships, and this section lists them once they are
live. The fees are the existing ones (ADR-BM-2): 15% on personal-level
purchases, 10% on everything else, so creators keep at least 85% of every sale
(§5b).

| Product | Level or band | What it allows | Priced | Fee |
| --- | --- | --- | --- | --- |
| Official stem pack | Per song / per release | Download the official parts for personal use: listen, study, practise | One price per song, one per release | 15% |
| Remix licence | Play | A private preview of up to 60 seconds, nothing kept | Free | none |
| Remix licence | For me and my friends | Keep versions; unlisted link for a small circle, played on Resonate | One price per song | 15% |
| Remix licence | Public on Resonate | Publish under the original; sales carry the source share (§5d) | One price per song | 10% |
| Remix licence | Release anywhere, flat with a cap | Export and distribute outside Resonate | Flat fee per step of plays, then by agreement | 10% |
| Remix licence | Release anywhere, official remix | Same, with a revenue split agreed with the artist and carried by the remixer's distributor | Fee set by the artist, which can be zero | 10% of the fee |
| Use licence | Creator | One project on an individual's own channels, no sponsor or paid promotion | By audience, then a quote | 10% |
| Use licence | Small organisation | One project on unpaid web and social, internal use, events | By head count, with a reduced rate for non-profits | 10% |
| Use licence | Advertising, broadcast, distributed film, games and apps, larger organisations | As quoted | Quote only | 10% |

Rules:

1. A higher level includes the lower ones, and an upgrade costs the difference.
2. Release anywhere and the use licence are off unless the artist turns them
   on (ADR-LD-2).
3. There is no flat self-serve price for advertising or broadcast. Until the
   grid exists, business use is a request to the artist, not a checkout, for
   people and for agents (ADR-LD-12 §5).
4. Machine-separated parts are not sold as files (ADR-LD-11).
5. The per-play price on a stem and the three prices per stem are retired
   (ADR-LD-9). Licences already sold stay honoured.
6. A licence is a receipt tied to its buyer and is not resold.

**Status: direction decided, not built.** The per-stem panel, its templates and
the Personal / Remix / Commercial tiers in code remain until the work in
epic [#3132](https://github.com/akoita/resonate/issues/3132) replaces them. Decision record:
`docs/strategy/licensed-derivatives-decisions.md` §ADR-LD-9…12.

## 6. Why This Model Works (Strategic Analysis)

### For Artists

| Traditional Streaming            | Resonate                                             |
| -------------------------------- | ---------------------------------------------------- |
| $0.003/stream from a shared pool | Per-play micro-payment from the listener's wallet    |
| No control over licensing        | Open each right per song and set one price for it    |
| No remix revenue                 | Earn recursive royalties from all downstream remixes |
| Opaque payouts                   | On-chain, real-time revenue visibility               |

**Key message to artists:** "Your music isn't just streamed — it's a licensing storefront. Every play can reach the DJs, producers and creators who license music, and the fans who fund your Shows."

### For DJs / Producers

| Current Workflow                                                           | Resonate                                                  |
| -------------------------------------------------------------------------- | --------------------------------------------------------- |
| Discover on a streaming service → License on a beat marketplace → 2 platforms, days of friction | Discover → Preview stems → License in one click           |
| "I think I have a license somewhere in my email"                           | On-chain License NFT = permanent proof                    |
| License the whole beat or nothing                                          | One licence per song covers all its parts in the studio   |

### For Music Lovers

| Large streaming services             | Resonate Free                         | Resonate Pro                        |
| ------------------------------------ | ------------------------------------- | ----------------------------------- |
| 100M songs, passive listening        | Curated indie catalog, free streaming | Session DJ that learns your taste   |
| Algorithmic recommendations          | Manual discovery                      | Sonic Radar journal                 |
| Pro-rata pool follows global streams | No listener payouts                   | Your plays pay the artists you play |

### For the Platform (Unit Economics)

| Revenue Stream                   | Monthly Estimate (at 10K Pro users) |
| -------------------------------- | ----------------------------------- |
| Pro subscriptions (10K × $9.99)  | $99,900                             |
| Stem licensing fees (10% of GMV) | Variable — scales with catalog      |
| Commercial/Sync licensing (10%)  | High-value, low-volume              |

The subscription creates predictable recurring revenue. The marketplace creates high-margin transaction revenue. The two reinforce each other: more subscribers → more discovery → more licensing demand → more artists upload → better catalog → more subscribers.

---

## 7. What Makes This Original

No platform today combines these three elements:

```mermaid
graph LR
    A["🎵 Free Streaming<br/>(Discovery)"] --> B["🤖 AI Agent Curation<br/>(Engagement)"]
    B --> C["🎛️ Stem Licensing<br/>(Monetization)"]
    C --> D["🔗 On-Chain Proof<br/>(Trust)"]
    D --> A
```

1. **Large streaming services** have discovery but no stems and no licensing
2. **Sample and beat marketplaces** have stems and licensing but no discovery and no AI
3. **Web3 streaming services** have Web3 and streaming but no stems and no AI
4. **Resonate** is the only platform where you **hear a song → hear its parts → license the parts → get on-chain proof** — all in one flow, assisted by an AI agent

---

## 8. Risks and Mitigations

| Risk                                    | Severity  | Mitigation                                                                                                                                                                    |
| --------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Small catalog won't attract listeners   | 🔴 High   | Focus on a niche (electronic, hip-hop producers) where stem demand is highest. Quality over quantity.                                                                         |
| Artists won't upload if no listeners    | 🔴 High   | The licensing upside is the draw — position Resonate as a "stem distribution platform" first, not a streaming service. Artists upload here to sell stems, not to get streams. |
| Subscription price sensitivity          | 🟡 Medium | The agent wallet pre-funding model means $9.99 buys both the service AND streaming credits. Perceived value is higher than pure SaaS.                                         |
| Web3 complexity scares mainstream users | 🟡 Medium | Account abstraction (already built) hides all blockchain complexity. Users never see wallets, gas, or transactions.                                                           |
| Legal complexity of licensing           | 🟡 Medium | Legal template library (already designed in RFC) + on-chain enforcement reduces ambiguity.                                                                                    |

---

## 9. Recommended Naming & Positioning

| Tier      | Name                     | Tagline                               |
| --------- | ------------------------ | ------------------------------------- |
| Free      | **Resonate**             | "Hear the music. Find the artists."   |
| Pro       | **Resonate Pro**         | "Your taste. Your sessions. Your artists, paid." |
| Licensing | **Resonate Marketplace** | "License any stem, on-chain."         |

**Overall positioning:**

> **Resonate — The platform where listening becomes licensing.**

---

## 10. What to Build Next (re-sequenced — ADR-BM-6, accepted 2026-07-05)

Activation order per ADR-BM-6: **(1) Shows fee → (2) Artist Pro + generation
credits → (3) marketplace take-rate (same release as 2) → (4) Listener Pro →
(5) B2B/agent licensing.** Subscription billing v1 is **Stripe** (fiat);
on-chain subscriptions deferred. Status as of 2026-07-05 (fee custody #1330,
remix finish #1206, license gate #1193 all shipped):

| Priority | Item | Revenue line / purpose |
| -------- | --- | --- |
| **P0**   | Shows production go-live ([#1583](https://github.com/akoita/resonate/issues/1583), gated owner decision) + real campaign cohort | Line 1 live — first collected revenue |
| **P0**   | Generation-credit billing ([#1334](https://github.com/akoita/resonate/issues/1334); Stability registration first) | Line 2 opener — GPU becomes a margin line |
| ~~**P1**~~ ✅ | Marketplace take-rate — on-chain **10% shipped** (deployed 2026-07-05); on-chain 15%-personal deferred to [#1300](https://github.com/akoita/resonate/issues/1300) ([#1333](https://github.com/akoita/resonate/issues/1333)) | Line 3 — 10% collected on-chain today |
| **P1**   | Artist Pro subscription (Stripe v1) bundling credits + tools. Design accepted 2026-10-25 ([artist-pro.md](artist-pro.md)); slices #2406, #2407, #2408, #1422, #2409 | Line 2 |
| **P1**   | Remix real-user enablement gates (#1342 attribution, #1343 moderation, terms under #1164) | Lines 2/3 supply |
| **P2**   | Listener Pro + wallet pre-fund (launch gate: ~500–1,000 genuine WAU in wedge communities) | Line 4 |
| **P2**   | LicenseRegistry + recursive royalties (licensing roadmap Phases 2–3) | Line 5 / rights moat |
