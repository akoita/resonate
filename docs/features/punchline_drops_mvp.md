---
title: "Phase 1: Punchline Drops MVP"
status: in-progress
owner: "@akoita"
depends_on:
  - artist_upload_flow_mvp
  - licensing_pricing_model
  - rights-verification-strategy
---

# Phase 1: Punchline Drops MVP

> **Status:** `in-progress`. The backend (Sprint 7, #479–#482, #485) and the
> artist UI (#483–#484) are shipped — an artist can build + publish a drop and
> fans can discover, play, and collect moments — free or paid — right on release pages (#486) and browse everything they own in the Library's Moments tab (#487). Paid collecting is live on the x402 personal rail (#1462); analytics (#489) shipped too. The [Implementation Status](#implementation-status-sprint-7) section
> below is the practical, current-state reference for what works today and how
> to exercise it. The rest of this page is the product design/RFC intent that
> the slices implement toward.

## Implementation Status (Sprint 7)

**Naming (operator decision 2026-07-11):** the umbrella product is **"Drops"**;
**"Punchline"** is the first drop *kind*, shown as a per-drop chip in the UI.
Surfaces (home shelf #1479, collect module, builder, hero buttons) use the
umbrella name so new kinds (#1476: Crescendo, Hook, Solo…) need no renaming;
internal code keeps the `Punchline*` names (no churn). The brand name itself
may be revisited later.

Drops let an artist turn a track's golden moments into scarce, non-commercial
fan collectibles — starting with the Punchline kind (vocal-stem punchlines).
This section tracks what is actually built.

### Slice status

| Slice | Issue | Status | What it shipped |
| --- | --- | --- | --- |
| Persistence models | [#479](https://github.com/akoita/resonate/issues/479) | ✅ done | `PunchlineDrop` / `PunchlineMoment` / `PunchlineCollectible` / `PunchlineUnlock` Prisma models. |
| Eligibility + rights gate | [#480](https://github.com/akoita/resonate/issues/480) | ✅ done | `checkEligibility(trackId)` — explainable allow/deny on ownership, published release, vocals stem, content safety, and rights route. |
| Clip extraction | [#481](https://github.com/akoita/resonate/issues/481) | ✅ done | Server-side ffmpeg trim + re-encode of a `[startMs,endMs)` range from the `vocals` stem into a stored MP3. |
| Draft + publish APIs | [#482](https://github.com/akoita/resonate/issues/482) | ✅ done | Owner-scoped draft lifecycle, moment validation, and publish (re-gate → extract clips → persist → event). This slice. |
| Vocal clip selection + preview UI | [#483](https://github.com/akoita/resonate/issues/483) | ✅ done | Owner-only release-page panel: pick a vocals-stem track, see explainable eligibility, drag a `[startMs,endMs]` clip range, and preview exactly that range in-browser. Eligibility now also returns the server's `clipBoundsMs` so the client never hardcodes them. |
| Artist drop builder | [#484](https://github.com/akoita/resonate/issues/484) | ✅ done | Full drop builder on the release page: create/resume a draft, moment editor (clip range + title/lyric/artwork/edition/price) with a live collectible-card preview, publish behind a review dialog with the verbatim non-commercial rights warning. Owner draft resume via `GET /punchline/me/track-drops`. |
| Purchase + ownership grant | [#485](https://github.com/akoita/resonate/issues/485) | ✅ done | Race-safe collect endpoint: DB-enforced edition scarcity + one-per-fan cap, `owned` grant with payment provenance, sold-out handling, set-completion unlock hook + events, queryable inventory API. Free moments grant via `free_claim`; priced moments now settle on the x402 rail ([#1462](https://github.com/akoita/resonate/issues/1462)). |
| Paid moment collects (x402 rail) | [#1462](https://github.com/akoita/resonate/issues/1462) | ✅ done | Generalized the x402 personal rail beyond stems so priced moments charge for real. Artist-set band $3.00–$9.99 per edition since #3144 ($0.50–$9.99 before; free still allowed and now the default), settled in USDC at the existing 15% personal take (`personal.feeBps=1500`, artist ≥85% per ADR-BM-4). Public quote endpoint, JWT smart-account collect that verifies the on-chain USDC transfer then grants the edition **and** records the `X402Settlement` in one transaction, idempotent on txHash. A verified payment that can't be fulfilled (sold out / already owned) is recorded `refund_due` and returns `paid_but_unfulfilled` — **automatic refunds are out of scope**; the settlement row is the operator's reconciliation record. **Delivery consent ([#1776](purchase_consent.md)):** a paid collect is delivered at once only against the immediate-delivery consent recorded at checkout; otherwise the edition is allocated as `pending` (scarcity secured, payment settled) and joins the collection, set progress and any set reward 14 days after the purchase. |
| Earned moments + free by default | [#3144](https://github.com/akoita/resonate/issues/3144) | ✅ done | A free moment can be reserved for fans who listened to the track, listened to the whole release, or backed one of the artist's Shows. New moments are free by default; the paid band floor is $3.00. See "Earned moments" below. |
| Artist view of moment holders | [#3146](https://github.com/akoita/resonate/issues/3146) | ✅ done | A published drop shows its artist how many fans hold each moment and how they got it. A fan is named only when they already show their collection on a public profile. See "Who holds a drop's moments" below. |
| Track-page "collect moments" module | [#486](https://github.com/akoita/resonate/issues/486) | ✅ done | Fan-facing "Collect moments" section on the release page: lyric-first collectible cards with clip playback, live "N of M left"/sold-out scarcity, per-set progress, and the Collect CTA. Free moments collect end-to-end; priced moments show their price and check out with the Resonate passkey wallet on the x402 rail ([#1462](https://github.com/akoita/resonate/issues/1462)); signed-out visitors get a working sign-in CTA. |
| Collector inventory view | [#487](https://github.com/akoita/resonate/issues/487) | ✅ done | "🎤 Moments" tab in the Library: owned moments grouped by drop with set progress ("you own N of M" / "Set complete"), edition number, acquisition date, clip playback, and a link back to the release. Deep-linkable via `/library?tab=moments`. |
| Complete-set unlock rewards | [#488](https://github.com/akoita/resonate/issues/488) | ✅ done | Artist attaches an optional set bonus (bonus vocal clip + note, extracted at publish with the #481 primitive); completing the set grants it **exactly once** (DB-unique `PunchlineUnlockGrant`), emits `punchline.unlock_granted`, and reveals it in the collect module + Moments tab. Reward content is gated: public payloads carry existence only. |
| Clip delivery from private storage | [#2661](https://github.com/akoita/resonate/issues/2661) | ✅ done | Clips are served by `GET /punchline/moments/:momentId/clip` and `GET /punchline/unlocks/:unlockId/clip`, with the access rules in [Audio delivery](audio_delivery.md). Responses carry the route in `clipAssetUri`, never the storage address. |
| Analytics events + artist metrics | [#489](https://github.com/akoita/resonate/issues/489) | ✅ done | Full funnel instrumentation: the 4 domain events registered + bridged into the analytics fact store, 4 client funnel events (`drop_viewed` → `preview_played` → `collect_started` → `collect_completed`) through the product-analytics rail, and an owner metrics endpoint + builder strip (views/previews/collected/conversion/sets completed, per drop and per moment). |
| Home "Drops" shelf | [#1479](https://github.com/akoita/resonate/issues/1479) | ✅ done | First-class Home discovery surface: public `GET /punchline/featured` ranks published drops by a deterministic momentum heuristic (sold-out excluded → 7-day collect activity from `PunchlineCollectible.acquiredAt` → scarcity urgency → `publishedAt` desc, ≤2 drops per artist). The shelf (umbrella-named "Drops", per-card kind chip) reuses the living collectible card + a context footer (artist · track · scarcity · price) and deep-links to `/release/[id]?focus=moments`, which scroll-pulses the collect module. Renders nothing when no collectable drops exist. Emits `punchline.drop_viewed` with `source: "home"` for Home-vs-release funnel comparison. |
| Full Drops browse gallery | [#1510](https://github.com/akoita/resonate/issues/1510) | ✅ done | Public `/drops` collection gallery with momentum-ranked cards, URL-shareable kind/genre/price/availability filters (Tuner-style link chips that apply instantly, reset to page 1, and work without JavaScript), 24-item paging, explicit empty/error/loading states, and sold-out visibility. Each gallery card can preview its selected moment in place without navigation, while the rest of the card deep-links to the release collect module. Sidebar, Home, and release collect-module links expose it. Browse impressions emit `punchline.drop_viewed`; successful gallery previews emit `punchline.preview_played`; both use `source: "drops_browse"`. |
| Golden Moments: source layers (slice 1) | [#1476](https://github.com/akoita/resonate/issues/1476) | 🟡 partial | A moment's source is any allowed layer: the `vocals` stem (default), another separated stem (`drums`, `bass`, `guitar`, `piano`, `other`), or the full mix (`full`, the track's stored `original`/`master` row). The allowlist is `PUNCHLINE_SOURCE_LAYERS`. Eligibility returns `availableSourceLayers`, `allowedSourceLayers` and `clipBoundsMsByLayer`; a missing layer is `no_source_stem` naming the layer (replaces `no_vocals_stem`; the web reads both). Full-mix moments are capped at 10 s (`PUNCHLINE_FULL_MIX_CLIP_MAX_MS`) against 15 s for a stem. The builder has a **Source** picker. |
| Golden Moments: kinds (slice 2) | [#1476](https://github.com/akoita/resonate/issues/1476) | ✅ done | `PunchlineMoment.momentKind` (`punchline` default, `crescendo`, `hook`, `solo`; never "drop", which names the collection). The artist picks it in the builder (**Kind of moment**); a new moment defaults from the release genre (rap → Punchline, orchestral/cinematic → Crescendo, rock/jazz/blues → Solo, otherwise Hook), returned as `defaultMomentKind` by eligibility. The collectible card shows the kind chip and carries `data-kind` on the collect module, Drops gallery, permalink and editor preview. Presentation only: rights class, prices and fees are unchanged. |
| Golden Moments: kind and source everywhere | [#2522](https://github.com/akoita/resonate/issues/2522) | ✅ done | `GET /punchline/me/collectibles` and public profile `ownedMoments` carry `momentKind` and `sourceStemType`, so the Library Moments tab and profile showcase cards show the right kind chip. The moment text field reads **Lyric** for a vocal moment and **Caption** for another stem or the full mix (stored as `lyricText` either way). The set bonus is cut from the layer most of the set's moments use (ties go to vocals, then the earliest moment); the layer is recorded as `rewardMetadata.sourceStemType`, the builder's set-bonus editor previews and bounds that same layer (so an instrumental drop gets a bonus editor too), and a failure names it (a full-mix bonus has the 10 s cap). |
| Golden Moments: suggested ranges (slice 3) | [#1476](https://github.com/akoita/resonate/issues/1476) | ✅ done | Owner-only `GET /punchline/drops/:dropId/suggested-ranges?sourceLayer=` (20/min). The server decodes the chosen layer once with ffmpeg (8 kHz mono), builds a 250 ms RMS loudness envelope and caches it per stem and asset in memory (200 scans per instance). `suggestMomentRanges` ranks up to 3 non-overlapping ranges by mean loudness plus half of the rise over the stretch before (a **lift**, ≥3 dB) or plain loudness (a **peak**), about 8 s long in whole bars, inside the layer's clip bounds, with the start snapped to the #1184 beat grid (`tempoBpm`, `firstBeatSec`) when measured. The moment editor shows them as chips above the selection summary; a click sets the range. Suggestions only: nothing is saved and the artist adjusts freely. |
| Moments open rooms and benefits | [#3131](https://github.com/akoita/resonate/issues/3131) | ✅ done | A collected moment is a key in the community benefits engine: a `moment` eligibility policy (`artistId`, optional `dropId`, `requirement` `any` or `complete_set`). Only `owned` collectibles of a published or archived drop count; `pending` and `revoked` do not, and a revoked moment closes the room again. The default artist holder room accepts moment collectors next to stem holders and holder roles (existing rooms updated by a data migration). Artists pick **Moment collectors** as the audience of a benefit rule in the artist Community tab. The collect module tells a collector that their moment opens the artist's holder room, when the artist has an active one. Drops surfaces show the plain label "Non-commercial collectible" instead of the `NON_COMMERCIAL_COLLECTIBLE` code. |
| Owned-moments profile showcase (slice 1) | [#1477](https://github.com/akoita/resonate/issues/1477) | 🟡 partial | Public listener profile (`/community/profile/[userId]`) surfaces a collector's newest owned moments (≤12, newest-first) as living collectible cards with edition line, credited artist, acquired date, and a `/release/[id]?focus=moments` link. Strictly behind the existing `showOwnedItems` community-visibility opt-in and the `public` profile gate: consent off → field absent + `owned_items_hidden` redaction; non-public profile → 404. The public shape carries **no wallet and no payment provenance** (`paymentRail`/`pricePaidCents`/`paymentRef` excluded). Slice 2 (shareable moment cards / share buttons) is pending. |

Epic: [#490](https://github.com/akoita/resonate/issues/490). Sprint plan:
[Vision Sprint 7 — Punchline Drops](../sprints/2026-07-10-vision-sprint-7-punchline-drops.md).

### Rights posture

Every drop and moment is minted under a single, deliberately restrictive rights
class: `NON_COMMERCIAL_COLLECTIBLE`. The UI-safe summary rendered verbatim on a
collectible card is:

> Personal collectible for playback and profile display only — no commercial
> use, no remix or sampling rights, and no transfer of copyright or master
> ownership.

Only verified/trusted catalogs are eligible (the gate defers to the shared
upload-rights routing engine). A collectible is **utility, not yield** — it
grants access and display, never income or a revenue share (ADR-BM-4).
Ownership is an off-chain DB grant by design in Phase 1; the staged path to
optional on-chain claims (ERC-1155 editions) and its hard triggers are recorded
in [#1467](https://github.com/akoita/resonate/issues/1467). The
artist keeps 85%+ of every transaction. Paid collects settle on the x402
personal rail at the 15% personal take (`personal.feeBps=1500`), wired in
[#1462](https://github.com/akoita/resonate/issues/1462); free moments carry no
fee.

### Backend API surface (implemented)

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/punchline/eligibility?trackId=` | JWT | Explainable allow/deny for creating a drop on a track (#480). Response also carries `clipBoundsMs: { minMs, maxMs }` — the server-resolved, env-tunable clip-length bounds the selection UI reads so it never hardcodes them (#483). |
| `GET` | `/punchline/drops` | Public | Momentum-ranked browse feed (#1510). Query: `page` (default 1), `limit` (default 24, max 48), `kind=all|punchline`, exact `genre`, `price=all|free|paid`, and `availability=available|sold_out|all`. Returns page metadata and genre facets for the server-rendered `/drops` gallery. |
| `POST` | `/punchline/drops` | JWT (owner) | Create a draft drop on an owned, eligible track. |
| `PATCH` | `/punchline/drops/:dropId` | JWT (owner) | Update a draft drop's title/description. |
| `POST` | `/punchline/drops/:dropId/moments` | JWT (owner) | Add a collectible moment to a draft. |
| `PATCH` | `/punchline/drops/:dropId/moments/:momentId` | JWT (owner) | Edit a moment on a draft. |
| `DELETE` | `/punchline/drops/:dropId/moments/:momentId` | JWT (owner) | Remove a moment from a draft. |
| `POST` | `/punchline/drops/:dropId/publish` | JWT (owner) | Re-run the gate, extract each clip, persist, emit the event. |
| `GET` | `/punchline/me/track-drops?trackId=` | JWT (owner) | The caller's drops on a track, any status, newest first — powers the builder's draft resume + published summaries (#484). |
| `POST` | `/punchline/moments/:momentId/collect` | JWT | Collect one edition of a **free** published moment (#485, `free_claim`). Priced moments are rejected here with `payment_required` and must use the paid checkout below. Codes: `moment_not_found`, `drop_not_published`, `sold_out`, `already_collected`, `payment_required`, `collect_failed`. |
| `GET` | `/punchline/moments/:momentId/collect/quote` | Public | x402 quote for a priced moment (#1462): USD amount, 15% personal-take breakdown, USDC asset, payout address, amount in token units, editions remaining. Honest 4xx: `moment_not_found`, `drop_not_published`, `free_moment`, `sold_out`. |
| `POST` | `/punchline/moments/:momentId/collect/smart-account` | JWT | Paid collect (#1462): body `{ txHash, payer, payerSignature?, collectorWallet? }`. The payment must belong to the signed-in buyer (payer is one of their addresses, or `payerSignature` is the paying account's EIP-712 `PaymentBinding`); otherwise `payer_not_linked` (403), checked before the replay lookup. Verifies the on-chain USDC transfer to the payout address, then grants the edition **and** records the `X402Settlement` in one transaction; idempotent on `txHash`. Codes: `payment_verification_failed` (402), `paid_but_unfulfilled` (409, verified but sold out / already owned — support refund), `payment_redeemed_elsewhere`, `payments_unavailable`, plus the shared collect codes. |
| `GET` | `/punchline/me/collectibles` | JWT | The caller's owned collectibles with moment/drop/track context — the inventory read (#485/#487). |
| `PUT` | `/punchline/drops/:dropId/unlock` | JWT (owner, draft) | Create/replace the drop's single `complete_set` bonus: clip range (same bounds as moments) + optional note ≤500 chars (#488). |
| `DELETE` | `/punchline/drops/:dropId/unlock` | JWT (owner, draft) | Remove the set bonus. |
| `GET` | `/punchline/me/unlocks` | JWT | The caller's granted set rewards, revealed, with drop/track context (#488). |
| `GET` | `/punchline/me/drops/:dropId/metrics` | JWT (owner) | Funnel metrics for one drop (#489): views → previews → collect starts (analytics facts) joined with collected editions + set completions (DB truth), per drop and per moment; server-computed conversion. |
| `GET` | `/punchline/moments/:momentId/public` | Public | Single-moment share payload for the permalink + OG card (#1477): moment card fields (masked client-side), credited artist, and drop/track/release context. Published-drop moments only; anything else 404s. |
| `GET` | `/punchline/collectibles/:collectibleId/public` | Public | Edition-pride share (#1477): the moment card **plus** `{ editionNumber, collectorDisplayName, acquiredAt }`, but only when the collector opted in (public community profile **and** `showOwnedItems`). Otherwise 404, indistinguishable from not-found. Never returns wallet or payment provenance. |
| `GET` | `/punchline/drops/:dropId` | Optional JWT | Drop detail; published drops are public, drafts only for the owner. |
| `GET` | `/punchline/tracks/:trackId/drops` | Public | Published drops for a track (`{ items, meta:{count,limit} }`). |

Ownership/eligibility rules enforced server-side: only the track's artist can
create; only draft drops can be mutated; create **and** publish both run the
#480 gate; moment ranges are validated against the same clip-length bounds the
extractor enforces (so publish can't fail on a range the draft accepted); at
most 20 moments per drop.

### Public share surfaces (#1477 slice 2)

Every published moment has a public permalink at `/moments/[momentId]` — a
server component that renders the same collectible card (lyric masked exactly
like the in-app cards), the credited artist · track footer, editions-left +
price, the rights label, and a **Collect this moment** CTA to
`/release/[id]?focus=moments`. `generateMetadata` sets the title/description and
the sibling `opengraph-image.tsx` route renders a 1200×630 branded OG card
(`next/og` `ImageResponse`, the repo's first) with a seeded-hue gradient, the
masked lyric as slogan-scale poster text, a serial chip, the artist · track
line, the `RESONATE · DROPS` wordmark, and the rights label. `metadataBase`
(from `NEXT_PUBLIC_SITE_URL`) makes the image URL absolute for crawlers.

`?c=<collectibleId>` upgrades the page to the edition-pride view
(“№ N of M — collected by <name>”) when the consent-gated collectible endpoint
returns 200; it silently falls back to the plain moment view on 404. **Share**
buttons on the Library Moments tab (edition link) and the release collect
module's owned state (plain link) use the Web Share sheet with a clipboard
fallback and emit `punchline.moment_shared`; the shared link's
`drop_viewed(source:"share")` closes the #489 funnel loop. The masked-lyric,
OG-ingredient, and share helpers live in `web/src/lib/momentShare.ts` (unit
tested), and the OG image never broadcasts a socially-weighted word the in-app
card masks.

### Tailored collectible shares (#1917, parent #1915)

Collectible and drop details stay out of the player's "Now playing" listening
share (`web/src/lib/listeningShare.ts`, regression-tested in
`listeningShare.test.ts`). Instead, every collect surface offers a tailored
share built by `web/src/lib/collectibleShare.ts`:

| Surface | Share | Trigger | Link |
| --- | --- | --- | --- |
| Release collect module, after a free or paid collect (including a held paid edition) | **Share edition №N** (prominent) + X post | `after_collect` | `/moments/[id]?c=<collectibleId>` (edition-pride view, consent-gated) |
| Release collect module, a moment the viewer already owns | **Share** + X post | `after_collect` | same, when the viewer's edition is known |
| Library Moments tab (`/library?tab=moments`) | **Share** + X post | `after_collect` | `/moments/[id]?c=<collectibleId>` |
| Release collect module, each drop (any visitor) | **Share this drop** + X post | `drop_page` | `/release/[id]?focus=moments` |
| Public moment permalink `/moments/[id]` (any visitor) | **Share this moment** + X post | `drop_page` | `/moments/[id]` (never the collector's edition) |

The `/drops` gallery has no collect action (cards open the release's collect
section), so it has no share of its own.

Copy rules (unit-tested in `collectibleShare.test.ts`): collectibles are
utility, not yield, so no investment, value, appreciation, royalty, or income
wording (ADR-BM-4). "The artist keeps at least 85% of the sale" appears only
for a paid collect, and "…of each sale" on a drop share only while paid
editions are still available; free claims never carry it. Drop shares state
the price honestly ("Free to collect while editions last.", "$2.00 an
edition.", "Editions from $1.50.", mixed free/paid, or "Every edition has been
collected." with no invitation). After-collect copy names the fan's edition
number (a held paid edition reads "is reserved for me"). Every lyric runs
through `maskSensitiveLyric`, X posts fit the 280 budget with links counted as
23, Reddit titles fit 300. Every link carries `utm_source=<channel>`,
`utm_medium=share|social`, and `utm_campaign=collectible_share`.

### Artist UI (so far)

The first artist-facing surface ships on the release page (#483). When the
signed-in owner views their own release, a **Punchline Drops** panel appears for
any track that has a processed source layer: a stem or the full mix (#1476;
before that, only a `vocals` stem):

- pick a track (auto-selected when only one qualifies), which runs the #480
  eligibility check and renders it explainably — the rights summary plus the
  clip selector when eligible, or the human-readable `reasons[]` list when not;
- select a `[startMs, endMs]` range on a draggable timeline over the vocals
  stem (pointer + touch + keyboard-accessible `role="slider"` handles), with
  live, human-phrased validation that mirrors the backend clip-length bounds so
  any accepted range is publishable;
- preview **exactly** that range in the browser — one `HTMLAudioElement` seeked
  to the selection, using the existing unauthenticated stem-preview endpoint
  (`GET /catalog/stems/:stemId/preview`, which decrypts server-side and supports
  Range seeking); no new backend preview endpoint was added.

The **drop builder** (#484) completes the flow in the same panel. From the
eligibility overview the artist creates a drop (or resumes the newest draft —
drafts survive reloads via the owner-scoped `GET /punchline/me/track-drops`):

- drop title/description with an explicit Save;
- a **Source** picker (#1476) above the moment editor when the track has more
  than one source: Vocals (default when present), any other stem, or Full mix.
  The timeline, preview and bounds follow the chosen layer; the moment stores
  it as `sourceStemType` and the moment list names non-vocals sources;
- a **Kind of moment** picker (#1476): Punchline, Crescendo, Hook or Solo,
  defaulted from the release genre; the card and the moment list show it;
- **suggested ranges** (#1476 slice 3) as chips under the clip selector: the
  loudest stretches and lifts of the chosen layer, snapped to the beat grid;
- a **moment editor** composing the #483 clip selector per moment plus title
  and lyric, or caption for a non-vocal source (#2522; live character
  counters), optional artwork URL (http(s)/ipfs, live
  thumbnail), edition size ("Limited edition" is the only MVP edition model),
  and a price entered in dollars and stored as integer cents (`0` renders
  "Free to claim"; no suggested price — canonical pricing is a pending operator
  decision);
- a live **collectible-card preview** rendered from the editor fields (artwork,
  lyric, duration badge, edition, price, rights chip) — what fans will see;
- a moment list with edit/remove (ConfirmDialog-confirmed) while the drop is a
  draft;
- **Publish** behind a review dialog (a purpose-built modal following
  ConfirmDialog styling): moment count, total editions, per-moment one-liners,
  the **verbatim `NON_COMMERCIAL_COLLECTIBLE` rights warning**, an honest note
  that set-unlock rewards arrive later (#488), and an "Extracting clips…"
  loading state. Failures (re-gate `track_not_eligible` reasons, per-moment
  clip-extraction errors) surface inline and the drop stays an editable draft.

All builder validation mirrors the backend limits exactly (shared helpers in
`punchlineDropHelpers.ts`), so anything the UI accepts is publishable.

### Environment variables

| Var | Default | Purpose |
| --- | --- | --- |
| `PUNCHLINE_CLIP_MIN_MS` | `2000` | Minimum moment/clip length. |
| `PUNCHLINE_CLIP_MAX_MS` | `15000` | Maximum moment/clip length for a stem moment (keeps a collectible a punchline, not a song). |
| `PUNCHLINE_FULL_MIX_CLIP_MAX_MS` | `10000` | Maximum length of a full-mix moment (#1476). Never above `PUNCHLINE_CLIP_MAX_MS`; ignored if at or below the minimum. |
| `PUNCHLINE_SOURCE_LAYERS` | all: `vocals,drums,bass,guitar,piano,other,full` | Comma-separated allowlist of moment source layers (#1476). Unknown names are dropped; a list that keeps nothing falls back to `vocals`. |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3001` | Absolute public origin; sets Next `metadataBase` so the moment OG image URL resolves for crawlers, and the server-side base for shareable moment permalinks (#1477). |

### Events

- `punchline.drop_published` (v1) — emitted on publish with
  `{ dropId, trackId, artistId, momentCount, totalEditions }` (identifiers +
  aggregate counts only; no lyrics, artwork, clip bytes, or pricing). The full
  product-analytics taxonomy is #489.
- `punchline.moment_collected` (v1) — emitted on every successful collect with
  identifiers, the edition number, and payment provenance
  (`pricePaidCents`, `paymentRail`) — real amounts for paid collects (#1462).
- `x402.purchase` / `x402.purchase_failed` (v1) — the shared x402 rail events,
  generalized in #1462 with optional `resourceKind`/`momentId` so a paid moment
  emits `purchase` on grant and `purchase_failed` (`refund_due`) when a verified
  payment can't be fulfilled. Stems are unchanged.
- `punchline.set_completed` (v1) — emitted when a collector now owns every
  moment in a drop.
- `punchline.unlock_granted` (v1) — the complete-set reward was granted (#488),
  exactly once per collector per unlock (DB-enforced); identifiers only, never
  the reward content.
- All four domain events are registered in the analytics taxonomy and bridged
  into the fact store (#489). Client funnel events `punchline.drop_viewed`,
  `punchline.preview_played`, `punchline.collect_started`, and
  `punchline.collect_completed` flow through the product-analytics rail
  (allowlisted + declared; pseudonymous tier); the `punchline` event family is
  registered in the warehouse export matrix. The share event
  `punchline.moment_shared` `{ momentId, dropId, context, method, trigger }`
  (#1477 slice 2; #1917 adds `trigger` = `after_collect` | `drop_page`,
  `context` = `inventory` | `collect_module` | `drop_share` | `permalink`,
  `method` = `web_share` | `clipboard` | `x`, and `momentId: null` for a
  drop-level share) is declared, allowlisted, and covered by the shared fixture on both the TS
  warehouse and Python dataflow sides.

### Services, code, and tests

- Services: `backend/src/modules/punchline/punchline-eligibility.service.ts`,
  `punchline-clip.service.ts`, `punchline-drop.service.ts`,
  `punchline-collect.service.ts` (#485: race-safe edition allocation, free_claim
  rail, set-completion hook; #1462: transactional paid allocation + settlement),
  `punchline-x402.service.ts` (#1462: quote + smart-account verify + settle,
  reusing the x402 config/asset/verification primitives in
  `backend/src/modules/x402/x402.smart-account.ts`).
- Controller: `backend/src/modules/punchline/punchline.controller.ts`.
- Event: `backend/src/events/event_types.ts` (`PunchlineDropPublishedEvent`,
  and the widened `X402Purchase*Event` types).
- Artist UI (#483 + #484): `web/src/components/punchline/` —
  `PunchlineDropsPanel.tsx` (release-page owner panel + view state machine),
  `PunchlineDropBuilder.tsx` (draft builder), `PunchlineMomentEditor.tsx`,
  `PunchlineCollectibleCard.tsx` (live preview + published card),
  `PunchlinePublishReviewDialog.tsx` (publish review + rights warning),
  `PunchlineClipSelector.tsx` (reusable clip selector + preview),
  `punchlineDropHelpers.ts` (pure validation/price/view helpers),
  `PunchlineCollectModule.tsx` + `punchlineCollectHelpers.ts` (#486 fan module),
  `PunchlineInventory.tsx` (#487 Library Moments tab),
  `web/src/styles/punchline.css`; punchline API client in `web/src/lib/api.ts`;
  wired into `web/src/app/release/[id]/page.tsx`. User Guide article
  `punchline-drops` in `web/src/lib/help/content.ts`.
- Browse UI (#1510): `web/src/app/drops/` and `web/src/components/drops/` —
  server-rendered gallery/filter/paging states, a small client impression island,
  and the shared discovery card consumed by both `/drops` and Home. Route styles
  live in `web/src/styles/drops.css`; the filter deck reuses the Home v3 Tuner
  chip language (`.ng-filter-deck` in `web/src/styles/home-v3.css`).
- Tests: `backend/src/tests/punchline-eligibility.integration.spec.ts`,
  `punchline-clip.integration.spec.ts`, `punchline-drops.integration.spec.ts`,
  `punchline-collect.integration.spec.ts` (#485: incl. a concurrent-collect race
  proving editions can never oversell),
  `punchline-collect-paid.integration.spec.ts` (#1462: verified paid collect
  grants + records settlement, quote shapes, txHash replay idempotency,
  post-payment race → `refund_due` + honest error, price-band validation);
  frontend `web/src/components/punchline/PunchlineClipSelector.test.tsx`,
  `PunchlineDropsPanel.test.tsx`, and `punchlineDropHelpers.test.tsx`.
  Browse coverage lives in `web/src/components/drops/DropsBrowse.test.tsx` and
  shared Home behavior in `web/src/components/home/DropsShelf.test.tsx`.
  Run backend: `npm run test:integration -- --testPathPattern='punchline'`
  (the publish/clip render cases require ffmpeg on PATH; CI installs it for the
  backend-integration job). Run frontend: `npx vitest run src/components/punchline`.

### Business-model note

Revenue line (3) marketplace take-rate. Phase per ADR-BM-6: MVP/experiment.
Canonical fee/split numbers live in `docs/rfc/business-model.md`. Paid moment
collects (#1462) settle on the **x402 personal rail** in facilitator mode at the
existing **15% personal take** (`personal.feeBps=1500`) — no new fee class — so
the artist keeps **≥85%** of every sale (ADR-BM-4). Collectible pricing is an
artist-set band of **$3.00–$9.99 per edition** (free is the default), enforced
server-side (`punchline-drop.service.ts`) and mirrored in the builder. The
floor was $0.50 before #3144; a moment published under the earlier band keeps
its price, and a draft priced under the floor cannot be published.

### Earned moments (#3144)

A free moment can be reserved for fans who earned it. The artist picks the
moment's claim rule in the builder while the drop is a draft:

| `claimRule` | Who can claim |
| --- | --- |
| `open` (default) | Any signed-in fan |
| `track_listeners` | A counted play of the drop's track |
| `release_listeners` | A counted play of every track on the release |
| `show_supporters` | A confirmed pledge on one of the artist's Shows |

- Only a free moment can be reserved (`earned_moment_must_be_free`): an earned
  moment is never sold, so it carries no fee and no payout.
- One counted play is enough and more plays earn nothing more. A play started
  by an outside assistant does not count.
- The free claim (`POST /punchline/moments/:momentId/collect`) answers
  `not_earned` with a plain reason. `GET /punchline/moments/:momentId/claim-status`
  (JWT) returns `{ claimRule, earned }` so the collect module can say how to
  earn the moment, or that the fan already did.
- A stored rule the server does not know stays closed.
- Edition size still applies, so a reserved moment with 100 editions goes to
  the first 100 fans who earned and claimed it.

Test: `backend/src/tests/punchline-earned-moments.integration.spec.ts`.
Not built yet: card payment with pay-what-you-want. Moments cannot be resold
or transferred.

### Who holds a drop's moments (#3146)

Owner-only `GET /punchline/me/drops/:dropId/holders`, shown under the
performance numbers of a published drop in the builder
(`PunchlineDropHolders.tsx`).

- Per drop: distinct collectors and complete sets.
- Per moment: owned editions, editions still held for delivery, free claims
  and paid collects.
- A fan is named (display name, edition number, link to their public profile)
  only when their community profile is `public` **and** `showOwnedItems` is
  on, the same two switches that already show the collection on that profile.
  At most 24 names per moment.
- Every other holder is counted, never named. The payload carries no wallet,
  payment reference, price paid per fan, or id of a private holder.

The fan-facing side already exists: a public community profile shows owned
moments and artist collector badges, both opt-in (#1477, #1106).

Test: `backend/src/tests/punchline-holders.integration.spec.ts`,
`web/src/components/punchline/PunchlineDropHolders.test.tsx`.

A verified payment that cannot be fulfilled (moment sold out / already owned in
the race window) fails closed: no edition is granted and the settlement is
recorded `refund_due`. Refunds are still sent **manually** — Resonate never
auto-moves funds here — but that debt is no longer terminal or invisible (#1506).
Operators reconcile it through:

- an operator/admin-only surface — `GET /admin/x402-refunds` lists outstanding
  `refund_due` settlements (payer, amount, moment, age); `POST
  /admin/x402-refunds/:id/mark-refunded` records the refund tx hash and flips the
  row to `refunded` (immutable receipt untouched);
- a watchdog that publishes the aggregate `x402.refund_due_stale` domain event
  when a `refund_due` row ages past `X402_REFUND_DUE_ALERT_AFTER_HOURS` (default
  `2`), fanned out to `OPERATOR_ADDRESSES` / `ADMIN_ADDRESSES` via the in-app
  NotificationBell;
- the step-by-step [x402 refund runbook](../operations/x402_refund_due_runbook.md).

## Goal

Ship an MVP that lets artists create scarce, artist-approved collectible moments from a track's vocal stem, then sell those moments to fans with clear non-commercial rights and optional holder perks.

The core product thesis is:

> **A punchline is not just a stem excerpt. It is a collectible cultural moment.**

This feature should strengthen Resonate's existing position as a stem-native platform rather than create a separate product category.

> [!NOTE]
> Rights handling for punchline clips must follow [Rights Verification & Copyright Enforcement Strategy](../rfc/rights-verification-strategy.md). The MVP should initially support artist-uploaded or otherwise verified catalogs only. Famous legacy catalogs, estates, or label-controlled works should be out of scope unless the rightsholder is verified.

## Why This Fits Resonate

Resonate already has the right primitives:

- full-track discovery,
- generated stems from Demucs,
- artist-owned catalog pages,
- licensing and collectible infrastructure,
- marketplace and payment rails.

Punchline Drops add a fan-facing monetization layer on top of the existing stem pipeline:

```text
Track upload → stem separation → vocal stem excerpts → collectible moments → fan ownership → unlocks / upgrades
```

For rap, spoken word, and bar-heavy genres, this creates a product fans already understand emotionally:

- owning a legendary line,
- collecting a full verse set,
- unlocking rare content from an artist they support,
- signaling taste and early fandom.

## Product Definition

### Working Name

`Punchline Drops`

Alternative names for testing:

- `Collectible Moments`
- `Bar Drops`
- `Legendary Lines`

### What Is Being Sold

A Punchline Drop is a short clip, usually 5-15 seconds, extracted from an artist-approved vocal stem and packaged with metadata that makes it collectible.

Each collectible moment should include:

- short audio clip sourced from the vocal stem,
- title or moment name,
- lyric text or subtitle,
- artwork or lyric-card visual,
- artist note explaining the significance of the line,
- edition and pricing metadata,
- optional holder benefits.

### What The Buyer Gets

Default MVP rights:

- personal collection and playback,
- profile display and social showcasing,
- access to holder rewards and gated experiences,
- no commercial rights,
- no remix rights,
- no copyright ownership transfer.

This should be framed as a collectible membership-style asset, not as a default commercial license.

## MVP Scope

### In Scope

1. Artists can create collectible moments from the vocal stem of an uploaded track.
2. Artists can publish moments with a title, lyric text, artwork, edition size, and price.
3. Fans can preview, collect, and display owned moments.
4. Artists can attach simple perks to ownership.
5. Collectors can complete sets to unlock a bonus reward.

### Out Of Scope

- automatic AI detection of "best punchlines",
- catalog ingestion from unverified third-party legacy catalogs,
- commercial licensing add-ons,
- auctions,
- advanced secondary market mechanics,
- derivative-rights negotiation,
- AI-generated imitations of famous artists,
- support for non-vocal moment extraction in v1.

## User Stories

### Artist

- As an artist, I want to select iconic vocal moments from my own track so I can monetize fan excitement around specific bars.
- As an artist, I want to add context and perks to each moment so fans feel they are collecting meaning, not just buying audio.
- As an artist, I want to see which moments convert best so I can plan future drops.

### Collector

- As a fan, I want to collect the most memorable line from a song I love so I can show support and signal fandom.
- As a fan, I want rarity and unlocks to make the collectible feel valuable.
- As a fan, I want to complete a set of moments to unlock something larger.

### Platform

- As Resonate, we want a fan product that monetizes stems without forcing every purchase into a creator-license workflow.
- As Resonate, we want to increase revenue per track and deepen artist-fan retention.

## Artist Flow

1. Artist uploads a track and waits for stem separation to complete.
2. Artist opens a new `Create Punchline Drop` flow from the track page.
3. System loads the `vocals` stem waveform.
4. Artist selects one or more clip ranges.
5. Artist enters:
   - title,
   - lyric text,
   - artist note,
   - artwork,
   - edition size,
   - price,
   - optional unlock rule.
6. Artist previews the collectible card.
7. Artist publishes the drop.

## Collector Flow

1. Fan lands on a track page.
2. Fan sees a `Collect Moments` section beneath playback and stem preview.
3. Fan previews a collectible clip and reads the lyric-card/story.
4. Fan purchases or mints the collectible.
5. Owned moments appear on the collector profile.
6. If the collector completes a set, the unlock reward is granted.

## Value Design

The collectible becomes valuable when all four of these are present:

| Value Layer | MVP Expression |
| --- | --- |
| Scarcity | Limited edition count or open edition with time cap |
| Status | Profile badge, ownership display, visible owner count |
| Story | Artist annotation explaining why the line matters |
| Utility | Holder-only perk or set completion unlock |

Without at least one of `story` or `utility`, the moment risks feeling like a clipped file instead of a premium fan object.

## Suggested Drop Types

| Type | Description | Example |
| --- | --- | --- |
| Common | Open or high-supply edition | Hook line, ad-lib, fan-favorite quote |
| Rare | Limited edition | Best line in verse 2, live-show staple lyric |
| Legendary | Very low supply / 1 of 1 | Signature bar tied to artist identity |
| Set Unlock | Reward for owning all moments in a release | Full vocal stem, alt take, unreleased freestyle |

## Pricing Strategy

Initial pricing should be simple and artist-guided.

Suggested ranges:

- common: 5-15 EUR equivalent,
- rare: 25-100 EUR equivalent,
- legendary: 250+ EUR equivalent or reserve-based,
- set unlock: not sold directly; earned through collection.

Revenue policy for MVP:

- primary sale fee: 10% platform fee,
- optional secondary fee later: 2.5-5%.

## Rights & Legal Guardrails

### Default Rights Posture

Punchline Drops should map to a new fan-collectible rights class that is more restrictive than Remix or Commercial usage.

Recommended MVP terms:

- non-exclusive,
- non-transferable or platform-transferable only,
- personal use only,
- no download right unless explicitly enabled,
- no public performance right,
- no remix or sampling right,
- no sublicensing,
- no implied ownership of copyright or master rights.

### Catalog Restrictions

MVP should only allow Punchline Drops when one of the following is true:

- uploader is the verified artist or rights holder,
- uploader is a trusted source account,
- uploader passed the platform's higher-confidence review path.

The MVP should explicitly block or defer:

- impersonation-prone catalogs,
- major legacy artists without rightsholder verification,
- exact-match quarantined uploads,
- unresolved disputes.

## Acceptance Criteria

- Artists can create a collectible moment from the `vocals` stem only.
- Artists can publish at least one moment per track with edition size and price.
- Fans can preview and collect published moments from the track page.
- Owned moments render on a collector profile page or wallet inventory view.
- Artists can configure one simple unlock rule: `collect all moments from this drop`.
- The system clearly labels the collectible as non-commercial.
- Quarantined, disputed, or unverified tracks cannot create Punchline Drops.

## Data Model

Suggested backend entities for MVP:

### `PunchlineDrop`

- `id`
- `trackId`
- `artistId`
- `title`
- `description`
- `status` (`draft`, `published`, `archived`)
- `coverImageUri`
- `unlockType` (`none`, `complete_set`)
- `unlockPayload`
- `createdAt`
- `publishedAt`

### `PunchlineMoment`

- `id`
- `dropId`
- `trackId`
- `stemType` (`vocals`)
- `startMs`
- `endMs`
- `title`
- `lyricText`
- `artistNote`
- `audioClipUri`
- `waveformPreviewUri` optional
- `editionType` (`open`, `limited`, `legendary`)
- `maxSupply`
- `priceAmount`
- `priceCurrency`
- `sortOrder`

### `PunchlineCollectible`

- `id`
- `momentId`
- `tokenId` optional for on-chain representation
- `ownerAddress`
- `acquiredAt`
- `transactionRef`
- `benefitsGranted`

### `PunchlineUnlock`

- `id`
- `dropId`
- `unlockType`
- `rewardType` (`audio`, `presale`, `discord_role`, `merch_access`)
- `rewardPayload`

## API Surface

Suggested REST endpoints:

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/punchline-drops` | Create draft drop |
| POST | `/api/punchline-drops/:id/moments` | Add moment to draft |
| PATCH | `/api/punchline-drops/:id` | Update drop metadata |
| POST | `/api/punchline-drops/:id/publish` | Publish drop |
| GET | `/api/punchline-drops/track/:trackId` | List published drops for a track |
| GET | `/api/punchline-drops/:id` | Get drop detail |
| POST | `/api/punchline-moments/:id/collect` | Purchase / mint collectible |
| GET | `/api/punchline-collectibles/me` | Collector inventory |
| GET | `/api/punchline-drops/:id/analytics` | Artist performance stats |

### Service Rules

- only track owners can create draft drops,
- only published tracks with an available `vocals` stem are eligible,
- rights-verification state must be checked before publish,
- the collect endpoint must evaluate unlock completion after purchase.

## Frontend Scope

### Artist UI

- track page button: `Create Punchline Drop`
- clip selection modal for the vocal stem waveform
- draft builder for title, lyric text, price, edition, note, and perk
- publish confirmation with rights warning

### Fan UI

- `Collect Moments` section on the track page
- collectible cards with lyric-first presentation
- detail modal or page for preview and purchase
- collector inventory section on profile
- set completion progress indicator

### Design Notes

The UI should feel closer to collectible culture than utility software:

- lyric-card visual treatment,
- clear rarity labels,
- artist story front and center,
- completion framing for sets,
- mobile-friendly browsing and sharing.

## Smart Contract Options

MVP can ship with a backend-first ownership record if that reduces delivery time, but the preferred path is to reuse existing collectible primitives where feasible.

Two implementation paths:

### Path A: Backend-first MVP

- store collectible ownership in the application database,
- process payments through existing marketplace/payment infrastructure where possible,
- defer fully portable tokenization until usage is validated.

### Path B: On-chain collectible MVP

- mint a dedicated ERC-1155 token per punchline moment edition,
- treat ownership as wallet-native from day one,
- use contract metadata to point to lyric-card and clip assets.

Recommendation:

Start with **Path A** if speed is the priority, then migrate to `ERC-1155` once demand is proven and legal/UX framing is stable.

## Storage & Media Pipeline

Clip generation should reuse the existing post-separation asset pipeline:

1. source track is uploaded,
2. Demucs generates the `vocals` stem,
3. publishable clip ranges are extracted from the vocal stem,
4. clip audio is stored in the configured storage provider,
5. artwork and metadata are linked to the collectible record.

Operational limits for MVP:

- max clip length: 15 seconds,
- only MP3 output in MVP,
- one source stem type: `vocals`,
- server-side clipping to ensure consistency and anti-tampering.

## Analytics

Artist analytics for MVP:

- track listeners → moment viewers,
- moment preview plays,
- conversion rate per moment,
- total primary sales,
- completion rate for set unlocks,
- top collectors by purchase count.

These metrics should be sufficient to answer whether the feature creates:

- higher revenue per track,
- better artist retention,
- stronger collector repeat behavior.

## Marketing Strategy

Initial launch market:

- independent rap artists,
- bar-centric hip-hop communities,
- artists with strong Discord/X/Telegram fan clusters,
- scenes where identity and quotables matter.

Launch message:

> **Own the line everybody rewinds.**

Recommended launch motions:

- release-day punchline drop paired with a new single,
- fan vote on which bar becomes collectible next,
- complete-the-verse campaigns,
- collector leaderboard for early supporters,
- holder-only unlock for next release presale.

## Risks

| Risk | Why It Matters | Mitigation |
| --- | --- | --- |
| Weak perceived value | Audio clip alone may feel trivial | Require story and/or perk metadata at publish time |
| Rights risk | Misuse on disputed or legacy catalogs | Restrict MVP to verified catalogs and approved sources |
| UX complexity | Too many options could overwhelm artists | Limit edition and unlock settings in v1 |
| Low liquidity | Fans may not care about resale early | Optimize for fandom and access, not speculation |
| Brand confusion | Users may mistake collectible for license | Use explicit non-commercial rights language everywhere |

## Open Questions

- Should collectors be allowed to download the clip, or only stream it in-app?
- Should the first MVP support fiat checkout, wallet checkout, or both?
- Should set completion unlock the full vocal stem, or is that too close to creator licensing?
- Should moments be shareable publicly as preview cards without exposing full collectible utility?
- Should artist notes be optional, or required to preserve quality?

## Recommendation

Build Punchline Drops as a **fan collectible layer on top of stem infrastructure**, not as a new licensing product.

The best MVP is:

- vocal moments only,
- artist-curated only,
- verified catalogs only,
- simple primary sales only,
- utility and story included by design.

That gives Resonate a differentiated collector feature without diluting the platform's deeper licensing strategy.
