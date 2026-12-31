---
title: "Resonate Shows"
status: partial
owner: "@akoita"
---

# Resonate Shows

## Status

`partial`

The fan-funded campaign loop supports discovery, artist-approved immutable
terms, on-chain pledges, reconciled receipts and refunds. Production launch
acceptance remains tracked in [#1583](https://github.com/akoita/resonate/issues/1583);
deployment evidence and platform wiring belong in `resonate-iac`. Artists and
operators can create and manage campaigns, confirm booking and fulfillment,
and run the off-chain dispute workflow. Funded never means released: payout
stays gated by artist authority, booking/fulfillment evidence and the on-chain
dispute window.

## Release context on a draft

A Scene Scout suggestion can attach its catalog release to a Shows draft.
The optional `sourceReleaseId` survives saving and later draft edits. The
backend validates that the release is ready or published, is not withdrawn,
and has canonical main or primary credit for the selected artist. An omitted
field preserves the existing association on update; explicit `null` clears it.
The editor clears the association when the selected artist is not credited on
the release.

This reference provides context for the show; it does not grant artist
authority, change approved financial terms or determine payouts. It also does
not locate backers. Release-linked pledge demand uses only a city the backer
chose to declare in the pledge panel (optional, shown only while product
analytics consent is granted, never prefilled from the campaign city), tracked in
[#1968](https://github.com/akoita/resonate/issues/1968).

Validate this flow with `shows_source_release.integration.spec.ts`, the Shows
helper/form tests and `web/tests/scene-scout.spec.ts`.

## Reaching the draft editor

The campaign detail page shows a "Draft" bar with an **Edit draft** action on a
`draft` campaign to viewers who may manage it: the campaign's artist owner or
manager, or an admin/operator (#2130). Visibility comes from the authenticated
managed read (`GET /shows/campaigns/:id/manage`) succeeding, not from a JWT role
(#2128); anonymous visitors and signed-in non-owners never see the action, and
non-draft campaigns never issue the managed read. The editor at
`/shows/:slug/edit` runs the same check and shows "You can't edit this draft"
instead of a form whose save would be refused.

The public read `GET /shows/campaigns/:slug` resolves a slug first and then the
internal campaign id, so `/shows/<id>` and `/shows/<id>/edit` redirect to the
canonical slug URL instead of returning 404. Validate with the
`shows.service.integration.spec.ts` id-or-slug case and the
`CampaignDraftOwnerBar`, `CampaignDraftEditGate`, edit-page and `lib/shows`
Vitest suites.

## Campaign surfaces

Surfaces: home campaign hero, `/shows`, `/shows/create`, `/shows/:slug/edit`,
and the campaign detail page (for example `/shows/sennarin-paris`). The web app
reads the backend Shows API as the source of truth and keeps seeded sample data
only as a local/offline fallback: the campaign list falls back to it only when
the API cannot be reached, never when the API answers with an empty list
(#1869). With no campaign open for pledges, the home hero is the music
instead (#3026): one Play button starts a short set from the public catalog,
signed out included, and `/shows` shows an empty state with a Create campaign
link; while campaigns load, the home hero is a neutral skeleton in the same
frame.

Contract explorer links follow each
campaign's recorded chain, using its configured explorer when available and
otherwise the chain's standard explorer. Blockscout links open the contract
view for verified source code, transactions, and events. Campaigns without a
linked on-chain escrow show no explorer action and cannot accept pledges.

The campaign trust model and fund-release
policy are defined in
[Show Campaign Trust And Escrow Policy](../rfc/show-campaign-trust-escrow.md);
show attendance credential boundaries are defined in
[Show Attendance Credential Boundaries](../rfc/show-attendance-credential-boundaries.md)
(off-chain, opt-in, event-scoped badges, while city-scene membership and private
attendance history stay off-chain).

**Before production (real-user) go-live (not feature gaps):**

- record the explicit owner GO and complete the application-wide launch package
  in [#1583](https://github.com/akoita/resonate/issues/1583);
- deploy and promote the production `ShowCampaignEscrow` proxy into production config and
  wire each campaign's `contractCampaignId` (a deploy-time step). The operator
  activation panel now removes the copy-paste from this step (#1390): the escrow
  input is prefilled from the platform-configured escrow for the campaign's
  chain, and a "Find on-chain campaign" button discovers the `contractCampaignId`
  by matching the draft's deterministic terms — see the operator controls below;
- optionally gate or remove the seeded `CAMPAIGNS[]` web fallback for production
  builds. Since #1869 it only stands in when the Shows API is unreachable (list
  reads) or a slug is not found (detail reads); an empty campaign list is shown
  as empty.

Campaign creators can now attach a promotional visual set to draft campaigns:
a full-width hero image for the public campaign page, a preview/card image for
compact campaign listings, and additional gallery visuals that form the
campaign's visual story on the detail page. The draft editor lets campaign
teams add, replace, delete, and reorder gallery visuals before activation. When
a compact preview is not supplied, the UI reuses the hero or gallery visual
with a safe crop. Explorer cards try each source in turn (declared image, then
the card and hero visual endpoints), including images that failed before the
page became interactive, and only when none loads show a typographic city
poster shared with the Home live-events rail — never a broken image.

Each hero, card, or gallery visual carries a server-owned artwork revision.
Replacement increments that revision in the same database update that points
the campaign at the new storage object, and public clients include it in the
canonical `/shows/campaigns/:id/visuals/:visualRef/v:revision` path. Reordering
and metadata-only edits do not change image identity. Legacy unversioned visual
routes remain readable for rollback and older clients.

Campaign detail pages use a conversion-first layout (#1365, #1373, #1383):
the page opens with a clean full-width visual banner (title, date/venue on
the image), then a lede row pairs the campaign copy panel (tagline, funding
progress, a compact funded/backers/deadline/target signal grid, escrow trust
line with explorer link) with the **live pledge module** — the real tier
picker, wallet pledge button, and success-only fee notice — so a fan can
pledge without scrolling at all and the copy panel stays as dense as the
pledge card is tall. Campaign story, artist context
(portrait beside full-width flowing text), gallery, why-this-matters,
how-it-works, and community content fill the main column while locked terms
and trust state stay in a sticky right rail; the detail page and the `/shows`
explorer share the same page width. On mobile, a bottom pledge bar keeps
funding progress and a shortcut to the hero pledge card available while
scrolling. Long `Title: Subtitle` campaign names render as a two-part
headline, unusually long venue targets are clamped with the full text
preserved in browser hover text, and long campaign pitches are expanded into a
dedicated pitch section below the lede row. Operator controls remain
admin/operator-only and sit at the bottom of the detail page in a collapsed
lifecycle panel.

The repository also ships five media-rich, repeatable sample concepts:
SennaRin in Paris, Felicia Farerre in Dublin, Leona Lewis in Lagos, Aya
Nakamura in Montréal, and Tiken Jah Fakoly in Brooklyn (#1873). Each combines a source-grounded artist biography with
fictional campaign copy, modest original campaign artwork, and locally stored
openly licensed media. Real artist photography is included only when its reuse
license is documented. The UI labels these records as samples and does not
claim artist endorsement, a venue hold, or a live escrow deployment.

By default these sample campaigns seed at the honest `provisional_campaign`
level with no artist authority and no escrow link — they are demand-signal
concepts, not live escrow campaigns, so the public trust badge reads
"Provisional" and pledging stays gated (#1355). The seed accepts optional,
off-by-default escrow linking: given `SHOW_CAMPAIGN_ESCROW_ADDRESS` plus a
per-slug `SAMPLE_SHOWS_ESCROW_LINKS` JSON map (`contractCampaignId` +
`beneficiaryAddress`), the mapped fixtures are promoted to artist-authorized
`active_escrow_campaign` records linked to that escrow so hydration can
reconcile fee/terms from the contract. Unmapped slugs stay provisional.

The backend indexer can reconcile more than one escrow on the same chain during
a contract replacement. The current escrow remains the default for newly
activated campaigns, while a backend-only `address:deploymentBlock` target list
keeps legacy campaign events and refund claims live until that escrow is fully
drained. Each address has an independent cursor, fee snapshot, and database-backed
lease. The lease uses the database clock plus an owner id and monotonically
increasing epoch to fence both reconciliation and cursor writes. That lets backend
instances divide targets safely; after a crash, a new instance can take over an
expired target without allowing the previous epoch to resume writing (#1567).

## Who It Is For

- Listeners who want to bring an artist to their city.
- Artists and teams who need credible demand before committing tour budget.
- Promoters, venues, and agents who need more than likes or comments before
  holding a date.

## Value

Resonate Shows is one early expression of Resonate's broader thesis: AI,
agent-native interfaces, and blockchain rails should unlock better music
experiences, not just add crypto checkout to a streaming app. In this case, the
new experience is fan coordination with programmable escrow. Other expressions
already include agentic commerce, MCP catalog access, x402 checkout, and
machine-readable receipts. Shows turns soft fandom into an economic booking
signal:

> **Fans bring the show. Artists get a booking signal backed by money, not likes.**

Fans coordinate around an artist, city, deadline, and threshold. Funds are
intended to sit in smart-contract escrow until the campaign clears or fails.
Funding success is not payout success: a funded campaign proves demand, then
release depends on artist authority, booking confirmation, fulfillment evidence,
and the campaign's published release policy. If it misses, the refund-first
design protects fans from vague donation risk.

## External Market Evidence

On May 17, 2026,
[NANO-ナノ-OFFICIAL](https://x.com/nanonano_me/status/2055828277185687878)
published a public English-language post to international Japanese music fans
describing why more Japanese artists do not do overseas shows: the cost and risk
of selling enough tickets abroad, especially without major label or agency
support. Public X metadata observed at review time identified the account as a
Tokyo-based musician account with roughly 172k followers, so this is a
directional market signal from a meaningful artist account rather than an
abstract product assumption.

The post maps directly to Shows:

- artists may want to tour but cannot justify losing money;
- overseas fans exist but are hard to aggregate into credible demand;
- follows, comments, streams, and shares help but remain soft signals;
- fans need a concrete action that proves intent before a show is booked.

Treat the follower count as time-sensitive and refresh it before investor, press,
or launch material. The durable insight is the demand-risk problem, not the exact
count.

On May 21, 2026, Spotify announced Reserved, a Premium fan ticket-access feature
that uses signals such as listening history, sharing, and location to reserve
limited concert tickets for eligible fans. That announcement validates the
broader live-fandom opportunity, but it targets access after a show already
exists. Shows should differentiate upstream: fans help create the booking signal
before the artist, venue, or promoter takes production risk.

Positioning:

> Spotify rewards super-fans with access to existing tours. Resonate lets fans
> create the demand signal that gets the show booked.

## How It Works

1. A campaign defines an artist, city, venue target, deadline, funding goal, and
   minimum fan threshold.
2. Public demand signals can be fan-proposed, but full escrow activation
   requires a certified artist-authorized beneficiary.
3. Fans join active escrow campaigns through pledge tiers that represent intent.
4. Campaign progress is public: amount raised, percentage funded, backer count,
   days left, and threshold.
5. When the threshold clears, the artist receives a credible booking signal.
6. When booking and fulfillment rules are satisfied, funds can be released under
   the campaign's published policy.
7. When the threshold misses, the intended production flow refunds pledges
   automatically.

## Artist Authority & Immutable Terms (MVP)

Resonate Shows is deliberately two-sided: **demand is open, money is gated.**
Anyone authenticated can propose a public demand signal and explore interest
with almost no friction — that openness is the point, and a signal is never
represented as an escrow campaign or a promise of payout. But before a campaign
can hold real pledges, it has to clear an **artist authority** gate so funds
can't be routed to an impersonator. The authority model encodes the inclusion
vs. scam-prevention tradeoff: low-friction for demand, deliberately strict for
custody.

**Campaign levels** (`ShowCampaignLevel`): `signal` → `provisional_campaign` →
`active_escrow_campaign`. Only an `active_escrow_campaign` with approved
authority and a bound beneficiary can be activated.

**Authority is an operator decision.** Authority status
(`ShowArtistAuthorityStatus`) moves `none` → `artist_acknowledged` (the artist
signs the terms and binds a beneficiary via `request-authority`) →
`artist_authorized` / `trusted_source_authorized` (granted by an operator after
review). The API enforces this on **every** write path: neither
`request-authority` nor campaign **create** will accept a self-issued authorized
status from a non-operator. Without that guard a self-serve artist could create
a campaign already marked `artist_authorized` against their own payout wallet and
self-activate it, bypassing review entirely — so create rejects it the same way
the request endpoint does. Activation additionally requires an approved status
plus a bound `beneficiaryAddress`/`beneficiaryType`.

**Operator panel guidance (#1363).** The lifecycle panel now explains its own
gates inline so an operator does not have to reverse-engineer the state machine.
The Activation fields carry help text pointing to the create-show-campaign ops
workflow (Actions → Smart Contract Deployment → create-show-campaign, whose run
log prints the `CAMPAIGN_ID`) and the **Find on-chain campaign** button, linking
the [operations runbook](../smart-contracts/operations-runbook.md). Every
lifecycle button (Approve authority, Activate, Confirm booking, Confirm
fulfillment, Cancel, Raise dispute) shows its unlock condition in a `title`
tooltip while disabled. This is guidance only — no behavior or gate changed.

**Deadline & dispute-window validation (#1356).** Create and edit mirror the
`ShowCampaignEscrow.createCampaign` bounds so a draft can never carry terms the
chain would revert on at activation:

- the funding `deadline` must be in the future (`> now`);
- when a `bookingDeadline` is set it must be **strictly after** the funding
  deadline (the contract reverts `InvalidDeadline` when
  `bookingDeadline <= deadline`);
- `disputeWindowSeconds` must be within `[3600, 7776000]` (1 hour to 90 days —
  the contract's `MIN_DISPUTE_WINDOW`/`MAX_DISPUTE_WINDOW`).

These run in the shared `assertContractValidTerms` helper wired into
`createDraftCampaign`, `updateDraftCampaign`, and `approveAuthority`, and each
violation returns HTTP 400 naming the offending field. The create/edit form also
mirrors the rule client-side (inline errors on the funding/booking deadline
fields) as a UX shortcut — the backend stays the source of truth.

Because approval **locks** the terms, `approveAuthority` re-validates the
**currently persisted** deadline/dispute values before granting authorized
status. A draft created before this validation existed (an invalid legacy
record) cannot be approved: the operator gets a 400 directing them to edit the
draft's deadlines first, so the platform never locks terms the escrow would
reject at activation.

**Approved terms are immutable.** The moment authority is approved (or an
operator stands a campaign up already authorized), the campaign's fan-risk terms
are snapshotted into a tamper-evident hash (`ShowCampaign.approvedTermsHash`,
with the full snapshot in `metadata.approvedTerms`). The locked terms are: goal
amount, deadline, booking deadline, minimum backers, currency, payment
asset/network, beneficiary address/type, deposit-release bps, release policy,
dispute window, and each tier's financial terms. While the lock is set:

- `updateDraftCampaign` refuses any edit that would change a locked term — the
  update endpoint is a full replace, so an unchanged save re-sends identical
  terms and is allowed (you can still edit pitch copy, visuals, and other
  non-risk fields); changing goal, deadline, beneficiary, or release terms is
  rejected.
- `activateCampaign` re-verifies the live terms still hash to the approved
  value, as defense in depth against any out-of-band write that bypasses the
  update path.

**Amendment / emergency path.** To change approved terms an operator **revokes**
authority (`revoke-authority`, also the emergency stop), which clears the
snapshot and reopens editing; the campaign then goes back through
request → re-approve, which re-snapshots the new terms. `reject` and `expire`
clear the snapshot the same way. Every transition — requested, approved,
rejected, revoked, expired, and the beneficiary it bound — writes a
`ShowCampaignEvent`, and the approval event records the `approvedTermsHash`, so
"what exactly did the artist approve" is auditable after the fact.

This is also the **correction path for a mistake in locked terms** (e.g. a bad
deadline discovered after approval, with zero backers and no on-chain link):
revoke authority → edit the deadlines → request → re-approve. There are no
silent edits — the fix leaves a visible revoke → edit → re-approve event trail.
The operator panel surfaces a hint pointing operators to this path when a
campaign is authorized with zero backers.

## Evidence, Disputes & Release Authority (MVP)

Booking and fulfillment confirmation are evidence-gated: an operator/admin must
attach a booking evidence bundle to confirm booking, and a fulfillment evidence
bundle to confirm fulfillment (#950). Final release is gated by the `ShowCampaignEscrow` contract, which time-locks
`releaseFunds` until `fulfilledAt + disputeWindowSeconds`. The backend
complements this by blocking **fulfillment progress** while a dispute is open
(an open dispute can't advance a campaign to `fulfilled`). It does **not** block
the on-chain release itself — release is operator-triggered and time-locked — so
if `FundsReleased` is observed while an off-chain dispute is still open, the
#948 indexer records the release (chain is authoritative) and emits a
`shows.campaign_reconciliation_mismatch` ops alert. Enforcing release-blocking
on-chain (an actual on-chain dispute state) is a tracked follow-up.

**MVP authority model.** Disputes are off-chain and operator-driven: an
operator/admin can open a dispute (between booking confirmation and the close of
the post-fulfillment dispute window) and resolve it with an audited outcome
(`upheld` / `rejected` / `inconclusive`). Every dispute action writes a
`ShowCampaignEvent`. Fans see a redacted `disputeStatus` and the dispute-window
close time, but never operator notes, dispute reasons, or initiator identity.
Pause/cancel/reject/release remain operator/admin actions; the contract owner /
configured confirmer is the on-chain release authority.

**Future path.** Fan-initiated disputes (with backer-stake rules), evidence
submission by both parties, and decentralized resolution (a jury/DAO or an
oracle attestation feeding an on-chain dispute state) are deliberately deferred;
the current contract exposes only a time-based window, so richer dispute
settlement is a later protocol slice rather than MVP scope.

## "I would come" interest mode (#2668)

A campaign has a `mode`: `pledge` (default) or `interest`. Interest mode is a
demand signal that works while pledging is switched off: no payment, escrow or
contract call, and the fan-facing copy never says "pledge" or "back".

- Fans: `GET /shows/campaigns/:id/interest` (public; the caller's own
  declaration when signed in), `PUT` (declare or update: optional city the fan
  types, optional `notifyWhenOpen`), `DELETE` (withdraw). One `ShowInterest`
  row per account per campaign (unique `campaignId, userId`); withdrawing
  deletes it. Declarations are accepted only in interest mode, before the
  deadline, and while the campaign is not cancelled, refunded or released.
- Artist and operators: `GET /shows/campaigns/:id/interest/summary` (same
  ownership check as the managed read) returns the total, the notify count and
  counts by city. A city below the minimum group (`DISCOVERY_MIN_AUDIENCE`,
  default 3, the Scene Scout rule) is folded into `otherCount`; names are grouped
  case- and accent-insensitively.
- `POST /shows/campaigns/:id/mode`: `interest` only for a draft with no pledges;
  `pledge` only when `showsPledging` is on. Moving to pledge sends one `service`
  notice (dedupe key `show_interest_open:<campaignId>`) to everyone who asked
  to be told. A pledge intent on an interest campaign is refused.
- Web: the campaign page shows `ShowInterestPanel` in place of the pledge rail,
  hides the funding stats, trust panel and mobile pledge bar, and the owner sees
  `ShowInterestOwnerPanel` (counts by city, Ask who would come, Open pledges).
- Privacy: `ShowInterest` is exported by `userId` and deleted on erasure.
- Artist analytics (#2686): the dashboard (`GET /analytics/artist/:id/v1`)
  carries `showInterest` with one entry per interest-mode campaign (newest
  ten), built by the same `summarizeInterest` as the campaign summary
  (`show-interest-summary.ts`), so both always agree. The web dashboard shows
  them under "Who would come"; the block is absent when the artist has no
  interest campaign. Tests: `analytics_show_interest.integration.spec.ts`,
  `ArtistAnalyticsDashboard.test.tsx`.

## Current UI Surfaces

| Surface | Status | Notes |
| --- | --- | --- |
| Home campaign hero | implemented | Featured campaign card links into the Shows route. While campaigns load the hero is a neutral skeleton in the same frame (no text, rail, or actions); when no campaign is open for pledges the hero plays music (`HomePlayHero`, #3026) — never sample campaigns (#1869). An open campaign keeps the hero, with Play beside its own actions. The set (`web/src/lib/firstListen.ts`) takes one song per release, new artists first, never fully AI-generated ones, and starts one release further each day. |
| `/shows` | implemented | Campaign explorer reads the backend Shows API and falls back to five researched sample concepts only when the API is unreachable (local/offline demos); a successful empty list renders an honest empty state with a Create campaign link (#1869). The public default list hides refund/terminal campaigns, while admin/operator users get a status filter for Default, All, Active, Funded, Cancelled, Refunds, and Released views. Uploaded campaign preview visuals appear on campaign cards when available (a typographic city poster otherwise), with non-actionable status badges when terminal/refund campaigns are shown. The intro counts campaigns and fans backing them, and leaves out a count of zero. |
| `/shows/create` | implemented | Authenticated artists, admins, and operators can create draft escrow campaigns with campaign terms, evidence references, pledge tiers, a hero visual, a compact preview visual, and an ordered gallery visual set. Active escrow campaign drafts must select a declared catalog artist credit with at least one ready or published release, so the public subject matches the public catalog Artists view instead of the uploader profile. The public campaign title is the fan-facing identity used on cards, heroes, breadcrumbs, and new campaign slugs; for normal artists, platform artist identity and beneficiary wallet are still derived from the artist profile for authority and payout safety. Operators select from catalog artist credits and still need review-gated authority before activation. Creating a campaign already marked `artist_authorized`/`trusted_source_authorized` is operator-only (#946) — a non-operator self-issuing an authorized status is rejected the same way `request-authority` rejects it. |
| `/shows/:slug/edit` | implemented | Reached from the campaign page's owner-only **Edit draft** action; a campaign's internal id redirects to the slug URL (#2130). Draft campaigns can be edited before activation, including public campaign title/copy, hero/preview visuals, gallery add/replace/delete/reorder controls, campaign terms, authority evidence reference, beneficiary wallet, payment token, and pledge tiers. Once artist authority is approved, the critical fan-risk terms are locked (#946): edits that change goal, deadline, beneficiary, deposit-release %, release policy, dispute window, booking deadline, or tier financials are refused until an operator revokes authority; non-risk fields (copy, visuals) stay editable. |
| `/shows/sennarin-paris` | implemented | Detail page reads the backend Shows API by slug with seeded fallback, shows funding progress, signal tiers, and how-it-works copy, and uses the uploaded hero visual, gallery mosaic, expanded campaign pitch, dense-title treatment, and campaign image metadata for large social previews when available. Linked escrows expose a chain-aware contract explorer action; configured Blockscout links open the contract tab for verified source, transactions, and events, while campaigns without a linked escrow omit the action. A trust/terms panel (#949) shows the campaign trust state (demand signal / provisional / artist-authorized escrow / authority-revoked / refund-available / cancelled), an artist-authority + masked-beneficiary summary (no sensitive evidence ids), and the immutable terms a fan reads before signing (goal, deadline, minimum backers, payment asset/network, deposit-release %, dispute window, booking deadline, refund policy), with honest copy that funding never guarantees a ticket. The pledge panel renders the full pledge lifecycle state (`pledgeStateLabel`), and gates the pledge form on `campaignPledgeAvailability` (#949): when the campaign isn't open for pledging it shows an honest empty state instead of a live form — awaiting artist authority, not authorized (revoked/rejected/expired), open demand signal (no escrow), or terminal/refund — while still surfacing the refund action for existing backers. Before the wallet signature, a pre-sign confirmation dialog (#1240, `pledgeConfirmSummary` + the shared `ConfirmDialog`) recaps the selected tier amount and the fan-risk terms (payment asset/network, deposit-on-booking %, refund policy, dispute window) with honest no-guaranteed-ticket copy; cancelling aborts before any intent is created. When the locked terms carry a non-zero deposit-release bps, a refund disclosure (#2150, `refundDisclosure`) states in plain words that a cancellation after the deposit release refunds only what is left — about `100% − deposit%` of the pledge, since the escrow releases the deposit once and `claimRefund` pays a pro-rata share of `totalPledged − totalReleased`. It appears in the trust panel, above the pledge button, and in the pre-sign confirmation; 0% campaigns show no reduction wording. Fan-facing copy is in plain words for newcomers (no contract, escrow-path or wallet-signature jargon): trust badges read Fan request, Awaiting artist approval, Artist approved and Artist approval withdrawn; the explorer link reads Check it on the public ledger; the pledge card is titled Back this show and its button names the amount. Terms the campaign has not set are left out of the trust panel instead of showing a dash, dates read as `14 Dec 2026`, the three How it works steps sit in one row or one column (never two plus an orphan), the hero gives the campaign copy the full row while the pledge card has nothing to show, a gallery image that fails to load leaves the wall, and the phone Pledge bar follows the `showsPledging` switch. |
| Escrow contract | implemented | `ShowCampaignEscrow.sol` now exists with threshold, refund, booking, fulfillment, and release-gating unit/fuzz/invariant/formal coverage. Deployment now emits JSON, `.remote.env`, and ABI handoffs; production activation still needs the promoted escrow address plus per-campaign `contractCampaignId` wiring. |
| Escrow event indexer | implemented | `ShowsEscrowIndexerService` (#948, #1567) polls `ShowCampaignEscrow` logs (gated by `ENABLE_SHOWS_ESCROW_INDEXER`), records them idempotently in `ShowCampaignEscrowEvent` (unique `(txHash, logIndex)`), advances a per-chain `ShowEscrowIndexerState` cursor with reorg jump-back (its `eth_getLogs` window shrinks to a provider's range limit instead of retrying an oversized range, #2218), and reconciles campaign status/accounting (`onChainStatus`, `raisedAmountUnits`, `uniqueBackerCount`, `totalRefundedUnits`, `totalReleasedUnits`) plus pledge status from on-chain truth. A per-chain/address database lease uses the database clock, owner id, expiry, and monotonically increasing epoch to divide targets across instances and fence stale reconciliation/cursor writes. Activation/link also hydrates the linked campaign directly from `campaigns`, `campaignFees`, and `campaignStatus`, and operators can retry that snapshot through `POST /shows/campaigns/:id/resync-chain` if an event-order gap or RPC outage leaves a campaign stale. Drift (no bound campaign, or an on-chain pledge with no backend intent) emits `shows.campaign_reconciliation_mismatch`. |
| Reconciliation-mismatch alerting | implemented | Every detected drift (#1271) fans out three ways: (1) a structured app-event log line (`jsonPayload.event="shows.campaign_reconciliation_mismatch"`, `service="resonate-backend"`) that the `resonate-iac` log-based metric parses into a Cloud Monitoring email alert; (2) a durable, queryable analytics fact via the domain-event bridge; (3) the operator read endpoint `GET /shows/operator/reconciliation-mismatches` (admin/operator, filters `contractCampaignId`/`sinceMinutes`/`limit`, newest first) so on-call can inspect drifts without tailing Cloud Logging. Operators can idempotently acknowledge a chain/escrow/campaign triple proven to be known-foreign through `POST /shows/operator/reconciliation-mismatches/:contractCampaignId/acknowledge` and revoke it through `DELETE .../:contractCampaignId/acknowledgement`; historical facts remain visible with acknowledgement metadata, while suppression applies only to future no-backend-campaign-bound alerts for that exact identity—never pledge, dispute, or duplicate-binding drift. The [staging reconciliation drill](staging_reconciliation_drill.md) (`.github/workflows/staging-reconciliation-drill.yml`, `workflow_dispatch`) provokes a genuine on-chain-pledge-without-intent drift on staging, asserts the endpoint surfaces it, completes cleanup, and only then acknowledges its burned campaign — preserving the end-to-end proof without leaving permanent alert noise. Response procedure: [operations runbook](../smart-contracts/operations-runbook.md). |
| Pledge flow | implemented | Backend pledge intent, transaction submission, refund confirmation, and authenticated receipt reads are implemented. The detail page lets connected fans select a tier, create a receipt-ready pledge intent, execute the ERC-20 approval plus escrow pledge through the smart account, and attach the mined transaction to the backend receipt. A pledge intent's `walletAddress` must match the caller's own registered wallet (#1221), so a backer's on-chain pledge cannot be attributed to another account. **A wallet user's pledge reaches `confirmed` only from the indexed on-chain `Pledged` event (#948), never from a client-submitted claim; operators retain a manual confirm/fail override.** Fans see their latest campaign pledge and claim refunds when the campaign/pledge is refund-available and linked contract call data exists. While product analytics consent is granted, the pledge panel also offers an optional, initially empty "Your city" field (city plus two-letter country code, #1968) that is sent as a user-declared city on the pledge intent; it is omitted when blank or when consent is not granted. When a refund disclosure was shown (#2150), the intent also sends `metadata: { refundDisclosureShown: true, refundDisclosureDepositReleaseBps }`, which the backend keeps as client metadata on the `pledge_intent_created` audit event; it is client-reported, not proof of reading. |
| Artist ↔ campaign navigation | implemented | The campaign detail page links to the artist ("Listen to <artist> on Resonate") — the artist profile when the campaign carries an `artistId`, otherwise the catalog credit page — and the "Meet the artist" heading links there too. Public artist profiles and release pages show a banner for up to two of the artist's still-actionable campaigns (`ArtistCampaignLink`, matched by artist profile id, falling back to an exact artist-name match only when either side has no id). |
| Campaign sharing | implemented | (#1916, parent #1915) The campaign page's pledge card ends with a **Share this campaign** row (native share sheet, X, Facebook, Reddit, copy link; `CampaignShare`). Right after a confirmed pledge the success state swaps it for a tailored "Share this campaign. Your pledge amount stays private." prompt, and right after a fan joins the city-demand room (the fan-side demand signal) the city card offers a "Bring more fans" prompt. Copy comes from `web/src/lib/campaignShare.ts` (pure, unit-tested) and depends on the trigger (`page`, `after_signal`, `after_pledge`) and the campaign's share state: open campaigns are "backed" with public progress (percent funded, days left once mounted); demand signals and campaigns not yet open ask fans to add their signal; funded campaigns say they reached the goal; cancelled, failed, refund, released or past-deadline campaigns get neutral "Fans rallied for…" copy with no call to back them. Any copy that says the fan pledged also says "If the show isn't booked, everyone is refunded automatically." The copy never claims a guaranteed show or ticket and never includes the pledge amount, tier, receipt or wallet (the helper only reads public campaign fields). X text stays within 280 characters with each link counted as 23 (shared `xPostLength`/`truncate` from `listeningShare.ts`); Reddit titles stay within 300. Links open the public campaign page with `utm_campaign=show_campaign_share`, `utm_source=<channel>` and `utm_medium=social|share`; the page's social card already uses the campaign card or hero visual. Each completed share records `shows.campaign_shared` with `{ campaignId, channel, trigger }` only (subject `show_campaign`); the backend rejects unknown channels/triggers or a non-id-shaped campaign id and drops every other field. Revenue line: ADR-BM-6 line (1) Shows fee, activation phase (campaign reach toward the success threshold); no fee change. |
| Campaign community | implemented | Shows detail pages expose a connected campaign-community panel. Any authenticated fan can join the open campaign-owned `show_city_demand` room to signal coarse city interest without pledging. Confirmed backers can join the private `show_campaign_supporter` room, the campaign artist owner or an admin/operator can post `campaign_update` messages (the community response carries an ownership-derived `canPostCampaignUpdates` viewer flag that drives the composer, #2128), supporters can post room messages, and confirmed or released pledge support derives private supporter badges/roles. Public profiles can show campaign support only through listener `showCampaignSupport` opt-in. Refund-only, refunded, failed, and cancelled support no longer grants private supporter room access or public campaign-support display. Compact `community.show_city_interest_joined`, `community.campaign_room_joined`, `community.campaign_update_viewed`, `community.badge_granted`, `community.role_granted`, and `community.message_created` analytics connect community activity to campaign state without message bodies, raw location, or wallet holdings. |
| Attendance credentials | planned | [#1098](https://github.com/akoita/resonate/issues/1098) defines the boundary before implementation: no NFT-backed attendance credential yet; start with off-chain opt-in attendance badges backed by confirmed attendance, fulfilled ticket/pledge state, guest-list confirmation, or operator grant. Public display and partner verification must not expose raw location source, ticket price, pledge amount, wallet address, private room membership, city-scene cohort membership, refund/dispute/moderation state, or raw eligibility rules. |
| Campaign backend | implemented | Prisma models exist for campaign, tier, pledge, trust, authority, release, lifecycle-event, and promotional visual state. Public read routes, visual reads, signal creation, draft escrow campaign creation/update, draft visual upload, draft visual replacement/deletion/reordering, authority request/approval/rejection/revocation/expiry, activation, pledge intent, pledge confirmation, "my pledges", cancellation, booking confirmation, fulfillment confirmation, operator chain re-sync, and operator on-chain campaign discovery (`POST /shows/campaigns/:id/discover-onchain`, #1390) APIs are implemented. Escrow authorization is operator-gated and the artist-approved terms are immutable (#946): authorized authority statuses are rejected from non-operator create/request paths, and on approval the fan-risk terms are snapshotted into `approvedTermsHash` (full snapshot in `metadata.approvedTerms`) so `updateDraftCampaign` refuses silent term changes and `activateCampaign` re-verifies the live terms before activating; revoke/reject/expire clear the snapshot to reopen editing. Public campaign reads (`GET /shows/campaigns`, `GET /shows/campaigns/:slug`, which also accepts the internal campaign id, #2130) go through a whitelist DTO (#949) that exposes trust state, immutable terms (goal, deadline, min backers, payment asset/network, release policy, deposit-release bps, dispute window, booking deadline), beneficiary summary, and on-chain reconciliation totals, while withholding sensitive authority evidence/credential references, internal storage URIs, ops notes, indexer cursors, and the raw lifecycle-event log. `GET /shows/campaigns` defaults to actionable discovery states, accepts a single validated `status`, and accepts validated `scope=all` for operator overview links that need every lifecycle state. An authenticated operator/admin or the owning artist can additionally read the operator-scoped managed view (`GET /shows/campaigns/:id/manage`, #949), which returns the public fields plus the withheld authority credential/evidence ids and the full dispute list so the operator panel can prefill inputs and act on disputes. Artist-side routes (managed read, draft create/update, visual changes, authority request, activation, cancellation, and campaign updates) require sign-in and authorize in the service by artist-profile ownership or catalog management, or by the admin/operator role; there is no `artist` JWT role, so artists use these routes with an ordinary signed-in session (#2128). Booking and fulfillment confirmation now require an evidence bundle reference (#950), and an off-chain dispute workflow (`POST /shows/campaigns/:id/dispute`, `PATCH .../dispute/:disputeId/resolve`) records `ShowCampaignDispute` rows; an open dispute blocks fulfillment progress toward final release, and the public DTO surfaces a fan-visible `disputeStatus` + `disputeWindowClosesAt` without leaking operator notes, dispute reasons, or initiator identity. |
| Operator controls | implemented | Admin/operator users can manage campaign lifecycle from the campaign detail page: approve artist authority, bind beneficiary data, activate with escrow contract IDs, re-sync a linked campaign directly from chain, cancel to refunds, confirm booking, and confirm fulfillment. Activation ergonomics (#1390): the escrow contract field is prefilled from the platform-configured escrow for the campaign's chain (`getAddresses(chainId).showCampaignEscrow`; the input stays editable and never prefills a zero address, so activation stays gated when no escrow is configured), and a "Find on-chain campaign" button (`POST /shows/campaigns/:id/discover-onchain`, operator-only, read-only) scans the configured escrow newest-first and matches the draft's on-chain-deterministic terms — beneficiary, payment token, goal amount, minimum backers, funding deadline epoch, and booking deadline epoch (never the arbitrary artistIdHash/authorityHash) — filling `contractAddress` + `contractCampaignId` on a single match, offering a pick-list on multiple, and keeping manual entry when there are none. The panel reads the operator-scoped managed view (#949, `GET /shows/campaigns/:id/manage`) so it can prefill the authority credential/evidence references the public DTO withholds and load the campaign's dispute history. Operators can also raise an off-chain dispute in the booking → release window and resolve it with an audited outcome (#950); resolution is recorded but never itself moves funds (release stays gated by the on-chain time-lock). Amending approved terms is a deliberate revoke → edit → re-approve flow (revocation is also the documented emergency stop), since approved terms are locked (#946). Artist owners reach the draft editor from the campaign page's **Edit draft** action (#2130); the rest of artist-owned campaign management remains a follow-up UI. |
| Unclaimed-refund reminders | implemented | (#2149) A scheduled job (`backend/src/scripts/run_refund_reminders.ts`, `node dist/scripts/run_refund_reminders.js [--dry-run] [--limit N]`) finds backers whose refund is claimable but unclaimed and sends them an in-app `refund` platform notice (#2146) naming the campaign, the claimable amount and that refunds carry no fee, linking to the campaign page where the claim button lives. A refund is claimed per backer per campaign (`claimRefund` clears the whole pledged balance), so the unit is a (campaign, backer wallet) pair; it is a candidate only while none of that backer's pledges on a refund-open campaign (`refund_available` or `cancelled`) is `refunded`, and the escrow's `refundable(campaignId, backer)` view is read on-chain before every notice (zero sends nothing, which also covers indexer lag). Cadence: refunds-open time + 0, 7 and 30 days (`REFUND_REMINDER_STEP_DAYS`); a run sends at most one notice per backer (the latest due step) keyed `refund_reminder:<oldest open pledge id>:<step>`, so reruns are idempotent and the backer is not reminded after day 30. Refunds-open time is `ShowCampaign.refundAvailableAt`, falling back to `cancelledAt`, then `updatedAt`. A run checks at most 200 backers, oldest first (`--limit`); the rest wait for the next run. Backers with no user account (address only) are resolved through their registered wallet, else skipped and counted. Each run logs one `shows.refund_reminders.run` line with counts only (scanned, refundable, reminded, skipped by reason, failed); `--dry-run` reads the chain and logs the counts without sending; exit code 1 when any check or notice failed. The schedule is deployment configuration (resonate-iac#282), not part of the application. Operators see the totals at `GET /shows/operator/unclaimed-refunds` (admin/operator only, database state, no RPC) in a section of the campaign operator panel for refund-open campaigns and on `/admin/unclaimed-refunds` across all campaigns: backers, unclaimed total (pledged units, an upper bound after an early deposit release), age since refunds opened and the last reminder step sent. Revenue line: Shows (Line 1) backer protection; no fee, split or payout change. |

## Sample Data Workflow

The sample package lives under `backend/fixtures/show-campaigns/`, with typed
content and creation logic in `backend/src/fixtures/show_campaigns.ts`. Asset
provenance, licenses, source links, and the non-sensual visual standard are
recorded beside the media and must be preserved when assets change.

```bash
cd backend
npm run fixtures:shows -- --dry-run
npm run fixtures:shows
```

On a **deployed** environment the seeded hero/gallery images are served from
storage and only refresh when the seed re-runs — deploying backend code alone
does not update them. Re-run the seed after any backend deploy that changes Show
fixtures: see [seeding the sample Show campaigns](../deployment/seed-sample-shows.md)
(`make seed-shows`, or `make seed-shows-remote` for a one-off Cloud Run Job).

The command validates every asset, uploads through the configured
`STORAGE_PROVIDER`, and upserts stable artists, campaigns, tiers, and visuals.
Re-running it refreshes future dates and replaces only fixture-owned children.
Shared environments require `ALLOW_SAMPLE_SHOW_FIXTURES=true` explicitly.

**Artist linkage — one page per artist.** The seed never creates a second
artist page next to the one the catalog already has:

- exactly one real (non-fixture) profile whose own name matches and that is
  credited main/primary (non-ambiguous) on, or uploaded, a ready/published
  release → the sample campaign links to that profile;
- the name appears on ready/published releases only as a credit or primary
  artist (no single profile, or credits pointing at another profile such as the
  uploader) → the campaign has no `artistId` and links to the catalog artist
  page for that name, which also shows the campaign banner;
- the catalog does not have the artist → only then is a
  `profileType: "fixture"` stand-in profile created.

The seed never writes fixture copy, portrait or links onto a real profile, and
removes stand-in profiles left by earlier seeds when nothing depends on them.
Opening a profile's Community tab auto-creates its default `artist_public` /
`artist_holder` rooms, so those are cleared with the stand-in — but only while
untouched (no members, messages or moderation reports); any real activity, and
every other cascading relation, keeps the stand-in in place. As a last line,
`/artist/<id>` for an empty `fixture` profile redirects to the artist's
canonical page (single real profile, else the catalog credit page) whenever the
catalog has the artist, so a stand-in URL never renders a duplicate page. The sample "Meet the artist" bio,
portrait and links live in the campaign's fixture metadata
(`metadata.artistPresentation`); the public campaign DTO uses them only for
fixture campaigns and only where the linked profile has no value of its own.

## Production Beta Requirements

These production surfaces are built and validated on test/staging (see
[Status](#status) for the remaining deploy-time operational follow-ups before
production go-live):

- campaign data loads from backend APIs rather than seeded client data;
- fan-proposed demand signals can be created through the backend API without
  implying artist approval;
- draft escrow campaigns and pledge tiers can be created and edited from the
  web app before activation, active escrow campaign subjects must be declared
  catalog artist credits with ready/published catalog content, artist-owned
  drafts derive identity and payout fields from the platform artist profile,
  promotional visual sets can be uploaded and managed for campaign pages,
  compact previews, and campaign detail galleries,
  authority evidence can be reviewed, rejected, revoked, expired, or approved,
  and only artist-authorized campaigns can activate;
- fans can select a tier, create a pledge intent, submit an on-chain ERC-20
  approval plus escrow pledge through the smart account, confirm the mined
  transaction, and receive a durable backend receipt;
- campaign progress is backed by persisted pledge records reconciled to on-chain
  events rather than client-submitted progress data;
- failed or cancelled campaigns expose refunds and record refund receipts after
  the connected wallet claims from escrow;
- funded campaigns do not release automatically;
- cleared and booking-confirmed campaigns expose booking, fulfillment, dispute,
  and release state;
- admins/operators can advance the campaign lifecycle from the detail page;
- artists, admins, and operators can create draft campaigns; full artist-owned
  editing remains a follow-up.

The core fan incentive should be ticket credit or priority allocation, not a
donation. The fan-facing promise is:

> Pledge now. If the campaign clears, your pledge becomes ticket credit or
> priority access. If it misses, you are refunded.

## Verification

- `web/tests/shows.spec.ts` covers the home hero, sidebar Shows nav, `/shows`
  explorer, and `/shows/sennarin-paris` detail page against the real API:
  `web/tests/global-setup.ts` loads the sample show fixtures
  (`npm run fixtures:shows`) after the Prisma seed. It also covers the honest
  empty home hero when the API returns no campaigns (#1869).
- `web/src/lib/shows.test.ts`, `web/src/components/home/HomeHeroEmpty.test.tsx`,
  and `web/src/app/shows/page.test.tsx` cover the list fallback (unreachable
  API only), the home hero skeleton/empty states, and the `/shows` empty state.
- `web/src/lib/shows.ts` defines the current seeded campaign model and the
  planned async shape for a future backend API.
- `web/src/styles/shows.css` scopes the Shows presentation layer.
- `backend/src/tests/shows_campaign_models.integration.spec.ts` verifies the
  campaign, tier, pledge, and lifecycle-event data model against Testcontainer
  Postgres.
- `backend/src/tests/shows.service.integration.spec.ts` verifies the public
  signal, draft campaign, artist-authority, activation, pledge receipt,
  campaign visual set upload/read path, cancellation, booking confirmation,
  fulfillment confirmation, and listing API service behavior against
  Testcontainer Postgres.
- `backend/src/tests/show_campaign_fixtures.spec.ts` verifies fixture identity,
  source coverage, and committed media completeness.
- `backend/src/tests/show_campaign_fixtures.integration.spec.ts` verifies
  repeatable fixture creation and isolation from unrelated campaigns.
- `contracts/test/unit/ShowCampaignEscrow.t.sol` verifies campaign creation,
  pledging, funded-without-release behavior, missed-deadline refunds, missed
  booking refunds, booking/fulfillment confirmation, optional deposit release,
  final release, and pause behavior.
- `contracts/scripts/write-show-campaign-escrow-handoff.sh` converts the
  Foundry deployment broadcast into reviewed app/deploy handoff files for the
  Shows escrow address and ABI.

## Product Notes

Shows should stay focused on demand formation rather than ticketing alone. The
same escrow-backed campaign primitive can later validate:

- tour stops;
- listening parties;
- merch or vinyl drops;
- fan-funded live sessions;
- remix contests;
- city-specific collector rewards.

The strategic wedge is international niche demand: passionate, distributed fan
bases that are visible in social feeds but hard for artists to convert into
production-safe booking decisions.

For the production implementation plan, including API shape, contract scope,
delivery slices, issue breakdown, and verification, see
[Resonate Shows Production Plan](resonate_shows_production_plan.md).

## Analytics And Warehouse Notes

`shows.campaign_shared` (#1916) is a client-emitted product event for a fan
sharing a campaign: campaign id, channel enum
(`x|facebook|reddit|native|copy`) and trigger enum
(`page|after_signal|after_pledge`) only — no amount, tier, wallet, or
location (not even the campaign city). Arrivals carry
`utm_campaign=show_campaign_share`.

Visual uploads are campaign-presentation metadata, not demand signals. The
Shows service records `shows.campaign_visuals_updated` with campaign identity,
target geo, `visualAction`, `visualSlots`, and gallery count only. Raw image
bytes, storage paths, captions, credits, and public image URLs are intentionally
excluded from product analytics payloads and warehouse facts. Future campaign
dimension exports may include boolean visual availability flags, sanitized
public image URL fields, or visual-count fields if reporting needs them, but
pledge/demand facts should continue to key on campaign, artist, geo, tier,
amount, and lifecycle state rather than visual assets.
