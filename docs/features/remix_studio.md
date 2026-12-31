---
title: "Remix Studio"
status: partial
owner: "@akoita"
---

# Remix Studio

## Status

`partial`

The backend P0 slices are implemented
([#892](https://github.com/akoita/resonate/issues/892),
[#893](https://github.com/akoita/resonate/issues/893)): an explainable remix
eligibility policy surface and durable, owner-scoped remix project records with
authenticated APIs. Remix CTAs are live on release tracks and stem detail
pages ([#894](https://github.com/akoita/resonate/issues/894)), and
`/remix/studio/[projectId]` is now an editable studio
([#895](https://github.com/akoita/resonate/issues/895)): source attribution
and rights badge, stem mute/solo/gain controls, remix mode selector, prompt
box, draft status panel, persisted saves, and honest unavailable
publish/export states. The `RemixGenerationProvider` boundary and
`POST /remix/projects/:id/generate` are wired
([#896](https://github.com/akoita/resonate/issues/896)). The first real
provider with a studio Generate button (backlog D2) and the audio preview
foundation (C3) are shipped: users can preview the source-stem arrangement and
play generated draft output inside the owner-scoped studio. Artist remix
consent controls (backlog A1) are shipped: artists can globally disable remix
access while preserving existing private drafts. Queue-backed jobs (D3) are
shipped: long-running provider calls run in BullMQ, the studio polls pending
jobs, and retries are explicit. Stem-mix rendering (#1189) is shipped: the
arranged stems render server-side into a real draft with no AI involved.
In-Resonate publishing (backlog E2,
[#1196](https://github.com/akoita/resonate/issues/1196)) is shipped: an owner
can publish a completed draft as a catalog remix release via
`POST /remix/projects/:id/publish`. Publishing re-checks eligibility
server-side at publish time (a consent flip or quarantine between draft and
publish blocks it) and enforces the policy's `allowedActions.publish_resonate`;
it creates a `type: "remix"` release with one track carrying machine-readable
lineage (source track/release/stem IDs, remix project ID, provider, mode,
`grounding`, AI-disclosure flag, policy version), records the published release
on the project, and locks the project against further edits/generation. The
release page renders the source attribution and the honest AI-provenance label.
Export/download ([#1323](https://github.com/akoita/resonate/issues/1307)) is
shipped and **commercial-license-gated**: an owner can download a completed
draft via `POST /remix/projects/:id/export` only when they hold a **commercial**
license on the selected source stems (the tier that grants off-platform/
monetized use; Personal ⊂ Remix ⊂ Commercial). Export re-checks eligibility
server-side and enforces the policy's `allowedActions.export` on top of
`allowed`, mirroring publish. Since #3133 the Commercial tier is no longer
sold (business use and release outside Resonate are by request to the artist,
see [Licence requests](license_requests.md)): people who hold it keep export,
and for everyone else the locked Export audio button opens the "ask the
artist" form. Export stays locked until the "Release anywhere" level (#3136). License-NFT/ancestry minting (E3) remains planned;
the MVP epic is [#891](https://github.com/akoita/resonate/issues/891).

The **creation→commerce bridge** ([#1413](https://github.com/akoita/resonate/issues/1413))
closes the **create → own → sell** loop: a published remix's `master` stem can be
minted and listed on the existing marketplace as an ownership product, growing
artist take-home (the sprint's north star). No new contract is required — the
StemNFT contract already treats remixes as first-class (`parentIds`, `remixable`,
per-token EIP-2981 royalties) and the standard mint-and-list pipeline is generic
over any authorized stem. Three things make it rights-clean and usable:

- **Sell-rights gate.** Minting a remix master for sale requires the eligibility
  engine's `export` action (a **commercial** license on every source stem, or
  owning the source artist) — enforced at **mint authorization**
  (`code: "remix_sell_rights_required"`), closing the prior gap where only the
  rights *route* was checked. Selling a remix built from remix-tier-only licenses
  is refused.
- **The bridge CTA.** The studio's published banner shows a rights-gated
  **"List this remix for sale"** action (enabled only when the project's
  `commerce.sellable` is true; an honest disabled state names the reason
  otherwise — no dead button). It deep-links to the release page's **NFT
  Marketplace** section, which runs the existing **Protect Release** (on-chain
  attestation) → **Mint & List** flow. Attestation is the load-bearing
  prerequisite (the mint authorizer requires an on-chain ContentProtection
  attestation); attest-only is sufficient to list, since an unstaked release has
  an uncapped listing-price cap.
- **Royalties.** The remix master mints with the standard single EIP-2981
  receiver = the **remix creator**. Recursive royalty flow-through to the
  original source artist(s) — the "recursive remix royalties" vision — is
  **deferred to E3 (License-NFT / ancestry, RFC #310)** because multi-parent
  splits need a splits contract that is not yet built; tracked on
  [#891](https://github.com/akoita/resonate/issues/891).

The legacy in-memory remix module remains only as the deprecated
`POST /remix/create` compatibility shim and is slated for removal with the
frontend slices.

Remix and contributor credential boundaries are documented in
[Remix And Contributor Credential Boundaries](../rfc/remix-contributor-credential-boundaries.md).
Contributor recognition should start as off-chain, publication-scoped
attribution proof tied to Remix Studio, catalog publication, license state, and
artist/rightsholder approval. A standalone community-only contributor token is
not part of the plan.

## Audience

- Listeners and fans who want to create remixes from eligible tracks.
- Producers who want licensed source stems and AI-assisted draft generation.
- Artists who want controlled fan-remix participation.
- Backend, frontend, protocol, and agent developers building remix, licensing,
  generation, and payment flows.

## Value

Remix Studio turns Resonate's "listening becomes licensing" thesis into a
creative workflow. Users can remix only when the source work, artist policy, and
license state allow it. Artists get consent, attribution, compensation, and
lineage instead of untracked off-platform derivative use.

The product is intentionally narrower than "AI covers of any song." The first
version should focus on rights-gated stem remixes and AI-assisted draft
generation. Voice/likeness covers are a later feature that require explicit
consent and legal review.

## Planned User Flow

1. Open an eligible release, track, or stem.
2. Select `Remix`.
3. Buy or prove a remix license if required.
4. Open Remix Studio.
5. Select stems, remix mode, and prompt constraints.
6. Generate or edit a draft.
7. Save the private draft.
8. Publish inside Resonate only if the license terms allow it.
9. Export only if the license explicitly grants export rights.

## Implemented Surfaces

All implemented routes are JWT-authenticated; creator identity always comes
from the JWT, never the request body.

- Web: **Play and Studio views** (Vision Sprint 69,
  [#2944](https://github.com/akoita/resonate/issues/2944)). One remix, two
  views, switched under the title; the choice is remembered per device
  (`resonate.remixStudio.view`), Play by default unless Pro mode is already
  on, and a published remix always opens in Studio. Play
  (`RemixPlayView`, `web/src/lib/remixPlay.ts`) shows one mix waveform with
  a moving playhead, vibe cards that audition for 5 s on hover (while
  playing) or keyboard focus and stick on click, a suggested first vibe from
  the measured tempo on a remix with no effects yet (the first Play applies
  it), Describe it, Render mix and the Drafts panel. Auditions never save.
- Web: **Mood pad** ([#2945](https://github.com/akoita/resonate/issues/2945)).
  X is Chill ↔ Hype, Y is Dark ↔ Bright; one gesture sets master speed
  (0.85–1.15×), tone, warmth, space and the drum stems' level (−6 to +4 dB),
  autosaved like any edit. Keyboard: arrows (each step moves speed by 0.02),
  Home to centre. The pad reads its position back from speed and tone.
- Web: **Surprise me** ([#2946](https://github.com/akoita/resonate/issues/2946)).
  One roll applies a vibe (never the last one), sometimes an enabled song
  shape, and sometimes a preset beat at −6 dB when the song has a beat grid,
  in one edit. The last eight rolls are listed for this visit.
- Web: **Hold to hear the original**
  ([#2947](https://github.com/akoita/resonate/issues/2947)). Press and hold
  the button (Play transport, and above the lanes in Studio) or hold O:
  the transport switches to the original full mix at the same position and
  back on release (or window blur). Offered only when the session has the
  full-mix reference stem.
- Web: **Describe it applies live**
  ([#2948](https://github.com/akoita/resonate/issues/2948)). Try it applies
  the words at once; each change is a chip whose × reverts only that change
  (`revertDescribeChange`; a stem keeps its moved blocks while the song shape
  is still changed), and Undo all restores the edits from before. The
  separate Preview changes step is gone.
- Web: **Quieter Session header**
  ([#2949](https://github.com/akoita/resonate/issues/2949)). Preview notes
  and shortcuts sit behind "About the preview"; a stem row drops its type
  line when the name already says it; Effects and All on / All off chips show
  on row hover or focus (always on touch screens, and an open or active
  Effects chip always shows).
- Web: **Phone Play view** ([#2950](https://github.com/akoita/resonate/issues/2950)).
  Under 640 px the vibe cards become a snapping strip, the mood pad takes the
  full width, and Play, Hold for original and Surprise sit in a bar stuck to
  the bottom of the screen.

- API: `GET /remix/eligibility?trackId=...&stemIds=a,b` — explainable
  allow/deny response with `allowed`, `requiredLicense`, `allowedActions`,
  structured `reasons` (`source_blocked`, `source_quarantined`,
  `source_removed`, `source_under_monitoring`, `source_rights_unknown`,
  `source_not_opted_in`, `artist_remix_disabled`, `stem_not_remixable`,
  `license_required`),
  `policyVersion`, per-stem remixability/license state. Designed for the three
  CTA states: enabled, license required, disabled with reason.
- API: `GET /artists/:id/settings` and `PATCH /artists/:id/settings` —
  owner-only artist settings reads/updates. The authenticated user's artist
  profile is resolved server-side; the client cannot select a different artist
  by body payload.
- API: `POST /remix/projects` — eligibility-gated durable project creation;
  policy denials return 403 with the full eligibility payload.
- API: `GET /remix/projects` — owner-scoped project list.
- API: `GET /remix/projects/:id` — owner-only read (403 non-owner, 404 missing).
- API: `PATCH /remix/projects/:id` — owner-only edits for title, prompt,
  `draft`/`archived` status, per-stem role/gain/mute/arrangement controls,
  and the variation AI target (#1882): `aiTarget` is
  `{ kind: "whole" | "add_layer" | "replace_stem", stemId }` or `null`
  (= whole track). A `stemId` is allowed only for `replace_stem`, must be
  a project stem, and may be null while no stem is picked yet;
  `{ kind: "whole" }` is stored as null. Project reads return `aiTarget`.
  `POST /remix/projects/:id/generate` falls back to the saved target when
  the request carries no `stemTransform` in variation mode (`add_layer`, or
  `replace_stem` with a stem; a stem-less `replace_stem` returns 400 "Pick the
  stem to replace first"). The derived transform runs through the same
  validation as an explicit one, and an explicit `stemTransform` always wins.
- API (deprecated): `POST /remix/create` and `GET /remix/:remixId` — legacy
  in-memory experiment kept for compatibility until #894+.
- Data: `RemixProject` and `RemixProjectStem` Prisma models with creator,
  source track, stems, license context, prompt, mode, generation metadata,
  attribution, and export-policy placeholders.
- Events: `remix.project_created` (carries the source release's `artistId`
  for artist-cockpit attribution, #1121), `remix.policy_rejected`,
  `remix.license_required`, `remix.published`, `remix.exported` (#1323;
  successful commercial-gated export), and `artist.remix_consent_updated`
  (governed analytics bridge mappings included; the artist-consent bridge
  payload explicitly includes `artistId`).
- Product analytics (#1143), allow-listed in `POST /analytics/product/event`
  and emitted from the web client with compact id/state payloads only (no
  titles, prompts, or free-text reasons):
  - `remix.cta_impression` — RemixCta resolves a visible state; payload
    `trackId`, `stemIds`, `state` (`remix` | `license_required` | `blocked` |
    `signed_out`), `variant`, and `licensePathAvailable` for
    license-required states. Deduplicated per source + state per mount.
  - `remix.cta_clicked` — same payload plus `outcome`
    (`studio_opened` | `license_purchase` | `marketplace` | `login`).
  - `remix.studio_opened` — studio editor mount; `projectId`,
    `sourceTrackId`, `stemCount`, `mode`.
  - `remix.studio_saved` — successful project PATCH; `projectId`, `mode`.
    Since #1879 the studio autosaves, so this fires once per debounced
    autosave (roughly per editing pause), not per explicit Save click.
  - `remix.published` — successful in-Resonate publish; `projectId`,
    `releaseId`, `mode`.
  - `remix.published_shared` (#1915) — the owner shared a published remix
    from the "Published on Resonate" panel; `releaseId`, `projectId`,
    `channel` (x/facebook/reddit/native/copy), `trigger=after_publish`.
  - `remix.studio_action_unavailable` — click on a gated publish control or a
    locked export control; `projectId`, `action`, stable `reasonCode`
    (publish gates: `publish_needs_completed_draft` | `publish_dirty` |
    `publish_eligibility_loading` | `publish_not_allowed`; export gates:
    `export_needs_completed_draft` | `export_dirty` |
    `export_eligibility_loading` | `export_rights_required`).
  - Limitation: the product-analytics endpoint is authenticated, so
    `signed_out` CTA states are only recorded once the user has a session
    elsewhere in the app; fully anonymous impressions are not captured.
- Policy inputs: track/release rights route, track content status,
  `StemNftMint.remixable`, conservative source opt-in hook, and remix license
  proof from `StemPurchase` (`licenseType = remix`) or listing-backed
  `X402Settlement` rows matched to the caller's wallet.

- UI (#894): per-track Remix CTA on the release detail page
  (`web/src/components/remix/RemixCta.tsx`) and a Remix Studio card on
  `/stem/[tokenId]`. CTA states come exclusively from the eligibility API:
  enabled (opens the most recent matching draft or creates one), license
  required (routes to the marketplace remix tier), disabled with the policy
  reason rendered keyboard-accessible via `aria-disabled`, or a sign-in
  prompt for signed-out users. The license-required path is satisfiable
  in-app since #1141: sellers can list remix-tier licenses from the stem
  page and batch mint-and-list flows, and buying one flips the CTA to
  enabled.
- Honest draft provenance labels (#1181/#1207/#1209): the studio draft panel states,
  per draft, exactly what of the source audio shaped it — rendered drafts
  "contain the source audio itself", stem-plus-AI drafts say the licensed stems
  stay in the draft with AI-generated layers mixed on top, audio-conditioned
  drafts say the AI draft was conditioned on stem audio while staying
  draft-quality, feature-conditioned drafts name the measured tempo/key and
  state the model "does not hear the source audio", and prompt-only drafts say
  they are "not derived from the source audio".
  Legacy drafts without grounding metadata show no claim rather than a
  guessed one. Remix CTA copy was reviewed and makes no AI-derivation
  claims ("Remix" refers to the licensed remix workflow).
- Feature-conditioned prompts (#1182 slice 3): prompted-mode generation
  derives tempo/key hints from the unmuted source stems' measured features
  (#1184) — highest-confidence beat track and key estimate win; muted stems
  are excluded. Explicit user constraints always take precedence; derived
  hints fill the gaps and the Lyria prompt says they were measured from the
  source stems. Every generation now records honest `grounding` provenance
  in `generationMetadata` (#1181/#1207/#1209): `stem_audio` (rendered from
  the licensed stems), `stem_plus_ai` (licensed stem backbone plus generated
  layers), `audio_conditioned` (AI provider conditioned on arranged stem
  audio), `feature_conditioned` (prompt guided by measured tempo/key), or
  `prompt_only` (nothing from the source audio shaped the output, e.g. stems
  ingested before #1184 carry no features yet).
- Stem mix rendering (#1189, slice 2 of #1182): `stem_mix` projects render
  the saved arrangement (per-stem gain/mute) into one MP3 server-side with
  ffmpeg — zero AI, zero vendor cost, so the render path sits outside the
  `REMIX_GENERATION_ENABLED` master gate (which gates paid generation). It
  reuses the queue-backed generation pipeline end to end: same enqueue
  endpoint, metadata lifecycle, stale-retry escape, draft-audio stream, and
  studio polling, recorded as provider `stem-mix-render` with
  `estimatedCostUsd: 0`. The studio Generate button becomes "Render mix" in
  stem-mix mode (no prompt required; unsaved edits still block so the render
  matches what was saved). The output draft literally contains the licensed
  stem audio — the first stem-grounded draft and the artifact publish/export
  (backlog E/F) will consume. The #1210 quality foundation applies the
  versioned `remix-render-policy/v1` after preserving relative per-stem gains:
  -14 LUFS target, 11 LU loudness range, -1.5 dBTP ceiling, stereo 48 kHz MP3
  at 320 kbps. Completed drafts persist the complete arrangement and render
  settings in `sourceArrangement` and `renderMetadata`, so the final artifact
  is reproducible and auditable. `stem_plus_ai` now renders source stems and
  the generated layer in one ffmpeg graph, avoiding an intermediate MP3 and a
  second lossy encode. Encrypted source stems now render
  ([#1214](https://github.com/akoita/resonate/issues/1214)): the generation
  worker re-verifies project ownership and current eligibility, then the shared
  mixer decrypts each authorized encrypted stem in memory through a strict
  fail-closed boundary (`EncryptionService.decryptForRender`) into its unique,
  unconditionally-cleaned temp dir. Plaintext is never cached, uploaded, logged,
  or returned individually, and ciphertext is never passed to ffmpeg or a
  provider. See [Encrypted Stem Rendering](#encrypted-stem-rendering-1214) below
  for the key-access, audit, and revocation details.
- Stem audio feature extraction (#1184, slice 1 of #1182): the demucs
  worker measures tempo (BPM + bounded confidence heuristic), beat anchors
  (`beatCount`, `firstBeatSec`), key (Krumhansl chroma template matching),
  RMS energy, and onset density per separated stem (`workers/demucs/
  audio_features.py`, librosa, schema `stem-audio-features/v1`). Features
  ride the `stems`-sibling `stemFeatures` map on Pub/Sub results and the
  legacy HTTP response, are sanitized at the backend boundary (schema check,
  BPM clamped to 30-300, malformed payloads dropped with a warning), persist
  on `Stem.audioFeatures` (nullable JSON), and are exposed on remix project
  stem reads. A `POST /analyze` worker endpoint (same inbound auth posture
  as `/separate`: deployment-level protection) supports backfill and
  isolated testing. Extraction failure for one stem never fails separation.
  Stems separated before this slice are backfillable: admin-only
  `POST /admin/stems/backfill-audio-features` (batch-bounded `limit`,
  re-run until `remaining` is 0) sends stored stem audio to the worker's
  `/analyze`, or in job mode dispatches an analysis-only message (#2013),
  and persists sanitized features — after which their next
  generation upgrades from `prompt_only` to `feature_conditioned`
  grounding. Encrypted stems are excluded. Chords/structure are v2.
- UI (#1175): the Library → Stems tab is a real entry point for owned
  stems — stem titles link to `/stem/[tokenId]` (with a matching "View stem
  page" row action), and each row renders the eligibility-backed `RemixCta`
  chip (stem-scoped, license-required state hidden since the stem page is
  the buy surface). The collection API (`GET /api/metadata/collection/:address`)
  exposes the source `trackId` to drive it. Unminted stems render without a
  link.
- UI (#2042): Library → Stems knows the license each stem is held under. The
  collection API returns `licenseType` (best standard tier across the
  wallet's purchases of the stem) and `holding` (`purchased` / `listed`).
  Remix and Commercial holders get the `RemixCta` chip without the hidden
  license state (eligibility still decides); Personal holders get it with
  the license-required label **Upgrade to Remix license** (new
  `licenseRequiredLabel` prop), which opens the stem page to buy the Remix
  tier; listed-only stems keep the #1175 behaviour. When the holder owns two
  or more remix-ready stems of the same source track, a strip above the list
  shows one **Remix N stems together** action per track: a `RemixCta`
  (new `remixLabel` prop) scoped to all those stem ids, so a single
  eligibility check opens (or reuses) one Studio session holding every stem.
  The buy modal's success state offers **Open in Remix Studio** for
  Remix/Commercial purchases through `launchRemixStudio`; a refusal right
  after purchase (indexer lag) shows a "still being confirmed" note instead
  of failing silently.
- Artist-owner access (#1174, policy `2026-06-12.v4`): the user who owns the
  source artist profile counts as remix-licensed for their own material — no
  self-purchase required, so owners see `Remix` instead of `Get remix
  license`. Ownership satisfies **only** the license requirement: content
  status, rights route, per-mint remixability, and the artist's own disabled
  consent still deny. The eligibility response and `remix.project_created`
  events carry `creatorOwner` so cockpit demand signals exclude artists
  remixing themselves.
- Eligibility policy v3 (#1145/#1169, superseded by v4 above): track-default requests
  (the release-page CTA, no stem filter) are a **partial allowance** — one
  licensed stem enables the track, non-remixable mints are excluded rather
  than blocking, and the created draft contains only licensed remixable
  stems. Explicit stem selections (project creation, generation, stem-scoped
  CTAs) still require every selected stem to be licensed and remixable.
  Artist-level `disabled` remix consent is a global revocation override and
  denies all source selections with `artist_remix_disabled`.
- Remix access surface (#1145): `/stem/[tokenId]` is the polished asset page
  — type-themed hero with artwork, attribution, audio preview, an action
  rail with Buy/Remix/List, and a license-tiers panel; reachable from
  marketplace card titles and release-page minted-stem chips.
- Per-tier purchase (#1304): each **listed** tier in the license-tiers panel
  carries a **Buy** button that opens the buy modal pre-set to that tier's
  listing, so a non-owner can buy the **Remix** (or Commercial) license
  directly — the remix-tier purchase then flips eligibility and unlocks the
  studio, and a **commercial**-tier purchase additionally unlocks export/
  download (#1323). Buy buttons are hidden for a seller viewing their own
  listing. The
  artist already chooses the tier when listing (`ListStemModal` →
  `LicenseTypeSelector`); the backend listing/purchase/eligibility wiring was
  already complete, so this was the final frontend gap. Catalog
  metadata fetches use the canonical `API_BASE` (a prior undocumented
  `NEXT_PUBLIC_BACKEND_URL` dependency silently removed the Remix card on
  deployed environments).
- UI (#895): `/remix/studio/[projectId]` — editable studio
  (`web/src/components/remix/RemixStudioEditor.tsx`): inline title editing,
  source attribution linking to the release, rights badge derived from the
  source rights route/content status, stem rows with persisted mute/gain and
  preview-only solo, remix mode selector (stem mix / variation / extension),
  prompt box for the prompted modes, draft status panel with an explicit
  no-generation-yet note, explicit Save with dirty tracking, and
  `aria-disabled` publish/export actions with honest license explanations.
- API (#895): project reads include a public `source` summary (track/release
  titles, artist credit, rights route, content status) and per-stem catalog
  `type`/`title`; `PATCH /remix/projects/:id` accepts validated `mode`
  updates.
- Full-session hydration (#1312, P0 of epic #1311): project creation
  auto-adds every **individually eligible** sibling stem of the source track —
  explicit selection unmuted, hydrated siblings muted; non-remixable mints,
  unlicensed stems, and full-mix `original`/`master` types are never
  volunteered — so a stem-page entry opens a full desk instead of a
  one-channel session. Draft reads include `availableStems` (the source
  track's remaining stems with per-stem license/remixable state and minted
  `tokenId`), rendered as the studio's "Also on this track" panel: licensed
  siblings join via `PATCH /remix/projects/:id` `addStemIds` (strict per-stem
  eligibility re-check; published projects stay locked), unlicensed ones link
  to `/stem/[tokenId]` for the remix-tier purchase (#1141/#1306). Measured
  tempo/key from `audioFeatures` (#1184) is shown once per project (see the
  studio audio correctness bullet below; this replaced the per-stem chips of
  #1318), and the stems panel explains that hydrated
  siblings start muted. The stem-scoped
  Remix CTA reuses any draft **containing** the requested stems (containment,
  not exact-set, so hydrated supersets don't mint duplicate projects). The
  `remix.project_created` event still carries the explicit selection only.
  Tests: `backend/src/tests/remix-session-hydration.integration.spec.ts`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`.
- Section-grid arrangement (#1314, P1 of epic #1311): the studio gains an
  **Arrangement** grid — stems switch on/off per section, which is what makes
  the mix change over time. Sections are **8 bars**, derived deterministically
  from the stems' measured features (#1184): highest-confidence tempo +
  first-beat anchor; tracks without a measured tempo fall back to honest
  **16-second time sections**; nothing gridworthy → no grid. The derivation is
  served on project reads (`sectionGrid`) so the studio, PATCH validation, and
  the render worker share one source of truth. Per-stem masks persist in the
  existing `RemixProjectStem.arrangement` JSON (`remix-stem-arrangement/v1`;
  `null` = always on, no migration). Renders gate each stem with a generated
  ffmpeg volume envelope (~50 ms edge fades) inside the same graph — uniform
  across `stem_mix`, the `stem_plus_ai` stem bed, and the audio-conditioned
  conditioning mix; a fully-active stem renders byte-identically to before,
  and an all-off mask counts as muted. The WebAudio preview schedules the same
  spans on a dedicated per-stem section gain node (cell edits apply on the
  next preview start). Masks authored against a stale grid fail open to
  fully-active rather than gating at wrong boundaries.
  Tests: `backend/src/tests/remix-arrangement.spec.ts`,
  `backend/src/tests/remix-arrangement.integration.spec.ts`,
  `web/src/lib/remixArrangement.test.ts`.
- Per-stem AI transforms (#1316, P2 of epic #1311): variation-mode generation
  gains an **AI target** — *whole track* (unchanged default), *add a layer*
  (one new additive part conditioned on the full arrangement), or *replace a
  stem* (an isolated role-scoped part conditioned on the **bed** — every stem
  except the target — so the generated layer takes the target's place instead
  of doubling it). `POST /remix/projects/:id/generate` accepts
  `stemTransform { kind: replace_stem | add_layer, stemId? }`, strictly
  validated (variation only; target must be a project stem; replacing the only
  unmuted stem is rejected — the bed cannot be empty). The transform's honest
  lead instruction replaces the generic variation framing in the Lyria and
  audio-conditioned prompts while measured tempo/key hints still apply; the
  bed drives provider conditioning, the layered render, and the decrypt
  authorization set; arrangement gating (#1314) applies to the bed unchanged.
  Grounding is untouched (`stem_plus_ai` for the layered path,
  `audio_conditioned` for conditioned regeneration); `generationMetadata` and
  publish lineage record the transform (kind + stem id/label), and the studio
  Draft panel describes it plainly ("AI drums replacement…", "New AI layer…").
  Tests: `backend/src/tests/remix-stem-transform.spec.ts`,
  `backend/src/tests/remix-stem-transform.integration.spec.ts`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`.
- Draft versions, honest cost, preview honesty (#1320, P3 of epic #1311):
  regenerating no longer orphans the previous draft — the completed output is
  archived into `generationMetadata.previousDrafts` (newest first, capped at
  3, no schema change; stored outputs are never deleted so archived URIs stay
  streamable, and the history survives failed regenerations).
  `GET /remix/projects/:id/draft-audio?jobId=` streams an archived version
  (owner-scoped, 404 for unknown ids); the studio Draft panel lists versions
  with play controls for A/B listening (switching versions mid-play swaps the
  transport). Recorded `estimatedCostUsd` now renders on the completed status
  line, next to Regenerate ("Last run ~$0.12"), and on each archived version —
  recorded numbers only, no pre-spend guesses; $0 stem-mix renders stay
  unlabelled. The stems panel states the preview-vs-render loudness gap
  ("unmastered … final renders are loudness-normalized"). Publish still uses
  the current draft only; archived versions never publish.
  Tests: `backend/src/tests/remix-draft-versions.spec.ts`,
  `backend/src/tests/remix-draft-versions.integration.spec.ts`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`.
- Studio audio correctness (phase 0 of the studio ergonomics pass):
  - **Full-mix reference, not a channel.** A track-default entry (the
    release-page Remix button) used to add the full-mix `original`/`master`
    stem unmuted next to the separated stems, which doubled every part in
    previews and renders. Project creation now stores full-mix stems **muted**
    whenever the selection also has separated stems. A lone full mix (a track
    with no separated stems) stays a normal unmuted channel. The studio treats
    such a full-mix stem as a **reference**: it is hidden from the mixer and
    arrangement rows while muted, and a "Compare with original" toggle plays it
    alone at unity for A/B listening. Legacy projects that still have it
    unmuted show a doubling warning with a one-click "Use as reference only"
    fix, saved through the normal Save flow. The fix is never applied silently.
  - **One musical summary.** Per-stem tempo/key chips contradicted each other
    (a vocal tempo artifact next to the grid tempo, a "key" on drums). The
    header now shows one project-level chip: the section-grid tempo (bar grids
    only) and a confidence-weighted key vote that excludes drums and
    percussion.
  - **Preview master bus.** The WebAudio preview now runs through a limiter
    with a small level meter that flags limiting, so summing many stems no
    longer clips. Final renders still use the loudness policy above.
  - **Cached preview audio.** Stems are downloaded and decoded once per studio
    session and reused on every Play; a failed load retries on the next Play.
  - **One audio source at a time.** Starting a studio preview or draft pauses
    the site player, and starting the site player stops studio audio.
  Tests: `backend/src/tests/remix-session-hydration.integration.spec.ts`,
  `web/src/lib/remixAudioPreview.test.ts`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`.
- Session lanes and transport (phase 1 of the studio ergonomics pass,
  [#1879](https://github.com/akoita/resonate/issues/1879)): the separate
  Stems list and Arrangement grid merged into one **Session** view with one
  row per stem. Each row has a channel strip (mute, solo, gain) and a
  time-proportional lane: a waveform drawn from the decoded preview audio,
  with the section cells on top. Cells toggle by click or drag-to-paint, and
  each row has all-on/all-off. Column labels are bar numbers (a short first
  section reads "Pickup") for bar grids and `m:ss` for time grids.
  - **Transport.** A sticky transport replaces the separate preview and
    draft players. It has play/stop, a moving playhead and clock, click-to-seek,
    and loop-a-section (click a column header). A source switch picks the
    live **Arrangement**, the current **Draft** (or an archived version from
    the draft panel), or the untouched **Original** reference. Mixer and cell
    edits apply to the running preview immediately; section envelopes are
    re-scheduled from the playhead.
  - **Preload.** Stems are downloaded and decoded when the studio opens, so
    waveforms appear and the first Play starts without a wait.
  - **Autosave.** Edits save automatically about a second after the last
    change, and the Save button is gone. Edits made during a save are kept and
    saved next. A failed save shows a Retry control and pauses autosave until
    the next edit. Leaving the page with unsaved edits asks for confirmation.
    Generate, Publish and Export wait out the brief "Saving your latest
    changes…" state instead of asking the user to save.
    `remix.studio_saved` now fires per successful autosave.
  - **Keyboard.** Space plays/stops, M/S mute/solo the focused row, Esc
    clears the loop.
  Tests: `web/src/lib/remixAudioPreview.test.ts`,
  `web/src/lib/remixWaveform.test.ts`,
  `web/src/components/remix/useRemixTransport.test.ts`,
  `web/src/components/remix/RemixSessionLanes.test.tsx`,
  `web/src/components/remix/RemixTransportBar.test.tsx`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`,
  `web/tests/remix-studio.authenticated.spec.ts` (Playwright, mocked API).
- Create panel and draft cards (phase 2 of the studio ergonomics pass,
  #1879): the Remix mode, Draft status, and Save/Publish/Export footer
  sections are replaced by a two-column layout. On wide screens the left
  column holds the Session with **Drafts** directly under it, and the right
  column holds **Create** as a compact sticky panel capped at the viewport
  height. Small screens stack Session, then Create, then Drafts.
  - **Create** has a two-way switch.
    - **Mix stems** is the free `stem_mix` render. It offers one-click
      arrangements that rewrite mutes and section masks (autosaved):
      Acapella, Instrumental, Drums & bass, and Breakdown → drop. Each is shown
      only when the session has the stems it needs, and full-mix references
      are always kept muted.
    - **Add AI** is one flat list of intents that replaces the mode selector
      plus the AI-target selector: Reimagine the track (variation, whole), Add
      a new part (variation, add layer), Replace a stem (variation, replace;
      with a stem picker), and Extend the track (extension). It carries the
      prompt presets and prompt, a one-row credit meter showing the balance
      and the existing price ("$0.10 per 30 s"; no pre-spend estimate; the
      empty note says AI drafts need credits and never implies Mix stems
      does), and the provider attribution badge. Each intent is one compact
      line, and only the selected intent's description is shown.
    - One primary button keeps the existing gating and labels.
  - **Drafts** has a current-draft card and compact version cards.
    - The current-draft card shows its status (queued / failed with retry via
      Create / completed / no output) and a short provenance chip. The chips
      are "Your stems only", "Your stems + AI layer", "AI · heard your stems",
      "AI · tempo/key matched" and "AI · prompt only", with the full honest
      grounding text under "How this draft was made".
    - The card also shows the transform note, the recorded cost, the
      completion time, a mini waveform, and play.
    - Publish and Export live on the current draft, with the same gating and
      locked-click analytics.
    - Version cards show the same waveform, provenance and play, for A/B.
    - Job IDs and the policy version are no longer shown to users. They stay
      in generation metadata and publish lineage.
  - Draft waveforms are decoded from the draft audio. The current draft loads
    when the studio opens; archived versions load on their first play. One
    download serves both playback and the waveform.
  The chosen AI intent, including the stem to replace, is saved with the
  project (#1882), so a project reopens on the intent it was left on.
  Tests: `web/src/lib/remixIntent.test.ts`, `web/src/lib/remixRecipes.test.ts`,
  `web/src/components/remix/RemixCreatePanel.test.tsx`,
  `web/src/components/remix/RemixDraftsPanel.test.tsx`,
  `web/src/components/remix/RemixStudioEditor.test.tsx`,
  `web/tests/remix-studio.authenticated.spec.ts`.
- Studio effects and vibe starters (#1897, slice S1 of epic
  [#1896](https://github.com/akoita/resonate/issues/1896) "Remix Studio for
  everyone"). The target user is a passionate listener with no
  sound-engineering skills, so the controls change the real stems
  deterministically instead of generating new audio.
  - **Recipe.** A versioned effects recipe (`remix-fx/v1`, stored as
    `RemixProject.effects`; null = untouched) holds a master section (speed
    0.75–1.25 varispeed, space, tone, warmth) and per-stem sections (space,
    echo, tone).
    - `PATCH /remix/projects/:id` validates it (bounds, project stems only),
      rounds values to 2 decimals, omits defaults, and stores an all-default
      recipe as null.
    - Project reads return it.
  - **One DSP contract, two engines.** Both the ffmpeg render and the
    WebAudio preview run the same signal order and math.
    - Per stem: varispeed → gain → section gate (in output time) →
      tone filter → 4-tap tempo-synced echo → dry plus a send to one shared
      reverb bus.
    - Master: tone → `tanh` warmth → the loudness policy.
    - The reverb is a deterministic, code-generated impulse response
      (seeded noise with a 60 dB decay over 2.8 s), so it has no licensing and
      is reproducible.
    - A committed parity fixture
      (`backend/src/modules/remix/remix-fx-v1.parity.json`) holds both
      implementations to the same numbers.
    - With no effects, the render graph is byte-identical to before.
  - **Speed is varispeed.** Pitch follows speed, which is the authentic
    "slowed + reverb" / "sped up" sound. Keep-pitch tempo and key shift are
    S1b (#1898).
  - **Controls.**
    - Create → Mix stems gains a **Vibe** section: one-click starters
      (Slowed + reverb, Sped up, Lo-fi, Dreamy, Club, and No effects to reset) and four
      plain-language master sliders (Speed, Space, Tone, Warmth).
    - Each stem row has an **Effects** toggle (labelled "FX" until #1905)
      for its own Space / Echo / Tone.
    - A vibe sets visible values the user can tweak.
    - Everything previews live and autosaves.
  - **Provenance.** Effects are not AI, so renders keep `stem_audio`
    grounding. `renderMetadata` and publish lineage record the recipe and
    `remix-fx-dsp/v1`.
- Structure blocks (#1899, slice S2 of epic #1896). Users can repeat, remove
  and reorder sections of the song, and fade any block in or out, to make an
  extended mix, a short edit, or a version that returns to a favourite part.
  - **Recipe.** `remix-structure/v1` is stored as `RemixProject.structure`
    (null = original order). It is an ordered list of the source grid's
    sections (1–96 blocks) with optional `fadeIn` / `fadeOut`.
    - The identity order without fades normalises to null.
    - Project reads return the structure and the derived `timeline`
      segments, so the client and server share one derivation, like
      `sectionGrid`.
  - **Masks are per block.** Stem on/off masks are indexed by timeline block,
    so toggling one copy of a repeated section doesn't change the other.
    - With no structure, blocks are the sections, so existing masks keep
      their meaning.
    - Structure edits carry their mask columns with them (repeat copies,
      remove drops, move moves) in the same PATCH.
    - The server validates mask length against the block count.
  - **Click-free joins.**
    - A 10 ms join fade applies only where the audio jumps: a
      non-consecutive section, a mid-song start, or an early end.
    - Consecutive blocks join seamlessly.
    - User fades apply to the whole mix across the block. A fade-out on the
      last block holds silence, so the reverb tail doesn't return.
  - **Same contract, two engines.**
    - The render compiles the structure per stem in source time (trim,
      concat and join fades) before the S1 effects chain, and applies the
      master fades before loudness.
    - The preview schedules one buffer source per block, so there are no
      audio copies.
    - The transport, lanes and loop run in timeline time.
    - A parity fixture
      (`backend/src/modules/remix/remix-structure-v1.parity.json`) holds both
      engines to the same timeline, join fades, gate intervals and fade
      ramps (`remix-structure-v2.parity.json` adds build-ups, #1908).
    - With no structure, the render graph is byte-identical.
  - **Controls.**
    - Each block header has a menu: Repeat, Remove, Move earlier, Move later,
      Fade in, Fade out, Build-up. Clicking a header still loops that block.
    - Create → Mix stems adds one-click **Structure** options: Original
      length; **Extended mix** (drops the pickup, doubles the first full
      section and the last section, fades out); **Short edit** (about the
      first 60 %, fades out).
  - **Limits.** A structure can make the song at most twice as long as the
    original, up to 15 minutes.
    - The PATCH returns 400 past that.
    - The studio disables Repeat / Extended mix with the reason before the
      limit is reached.
    - A stored over-limit structure renders in the original order.
    - Renders use one ffmpeg input per block, which keeps memory bounded
      (the single-decode split held pending blocks in memory).
  - **Build-ups (#1908).** Any block can carry `buildUp: true`
    (`remix-structure/v2`): across the block the whole mix runs through a
    high-pass whose cutoff rises exponentially from 30 Hz to 1.5 kHz, times a
    gain rising linearly from −6 dB to 0 dB; at the next block (the drop) the
    filter is switched out.
    - **Versions.** v2 only adds the field. A structure without build-ups
      still normalises (and is recorded) as `remix-structure/v1`, so existing
      recipes, timelines and render graphs are byte-identical. Stored v1 rows
      read unchanged. Renders with build-ups record
      `structureVersion: remix-structure-dsp/v2`.
    - **Where.** On the master sum after the user fades, before master
      tone/warmth/loudness, in output time. Build-up edges snap to a 1 ms
      output-time grid in both engines.
    - **Preview.** A dry gain plus one `BiquadFilterNode` highpass (Q 1/√2)
      → wet gain. Inside a build-up the frequency ramps with
      `exponentialRampToValueAtTime` and the wet gain ramps linearly; the
      dry path returns at the drop. While looping, the stage is bypassed (as
      are the fades).
    - **Render.** ffmpeg has no time-varying biquad, so the stage runs at
      48-sample (1 ms) frames: `asplit` → dry `volume` mask, and wet
      `asendcmd` → `highpass@bu` (RBJ, direct form I) → `volume` gain.
      `asendcmd` steps the cutoff through 48 equal steps per build-up (each
      at its midpoint value) and resets it at the drop.
    - **Measured parity.** `remix-structure-buildup.spec.ts` runs the ffmpeg
      stage on pink noise and compares it with a per-sample model of the
      WebAudio graph (50 ms RMS windows). On ffmpeg 6.1: inside sweeps ≤ 0.2
      dB, mean ≤ 0.02 dB; the window at a drop (where the cutoff jumps back
      and the filter rings) ≤ 1.3 dB. The test asserts 0.5 / 0.05 / 2.0 dB.
      The math (timeline, ramps, snapped spans, sweep steps, normalisation)
      is pinned to 1e-9 by `remix-structure-v2.parity.json`, read by both the
      backend and web tests.
    - **Limits.** At most 24 build-ups per structure (bounds the render's
      command list); the PATCH returns 400 past that and the studio disables
      the menu entry with the reason.
    - **Controls.** The block menu has a checkable **Build-up** entry; a
      block with one shows ↗ in its header.
  - **Provenance.** Stays `stem_audio`. `renderMetadata` and publish lineage
    record the structure.
- "Describe it" (#1900, slice S3 of epic #1896). At the top of Create → Mix
  stems, the user types plain words (e.g. "slower and dreamy, no drums,
  longer"). The studio proposes visible changes to the existing controls as a
  diff ("Speed 1.00× → 0.85×", "Drums → muted", "Song shape → Extended mix"),
  and only **Apply** changes anything. Applied edits autosave, and a one-step
  **Undo** restores the previous state.
  - **Deterministic and client-side.** v1 uses a phrase parser
    (`web/src/lib/remixDescribe.ts`). It covers tempo, space, tone, warmth,
    vibes, part-specific echo/mute/solo, instrumental/acapella and song
    shape, with intensity ("a bit", "very") and negation.
  - **Free, instant and private.** There is no model call and no credits,
    and the text never leaves the browser. Unknown words are reported
    honestly, with examples.
  - **Reuses the S1/S2 building blocks.** Results go through the same
    effects, structure and arrangement helpers, so the length cap applies,
    missing stems are reported, and full-mix reference stems are never
    touched.
  - **Wider vocabulary, part volume and honest limits (#3148).** The box is
    labelled "Say how it should sound" and states what it changes. The parser
    also reads mood words that map onto the controls ("heavy", "calm",
    "energetic", "sad", "epic", "underwater"), the same vocabulary in French
    (accent-insensitive), and part volume ("more bass", "quieter drums",
    "too much bass": ±2/4/6 dB inside the −24…+6 dB range, as a removable
    "Bass volume" chip). An ask no control can do (a style, an instrument, a
    key change) gets a plain sentence instead of "not understood", unknown
    words are named, and a row of idea chips under the box applies an
    example at once. `remixDescribe.test.ts` checks that every chip label
    and the placeholder parse fully in every catalog.
  - **Optional model reading (#3148, #1907).** Off by default
    (`REMIX_DESCRIBE_STRATEGY`, see
    [environment](../deployment/environment.md)). When on, a sentence the
    device left partly unread is sent to `POST /remix/describe`
    (`remix-describe-reader.ts`), where a model reads it into the parser's
    own directives. The answer is untrusted: the server keeps allowed values
    whose quoted phrase is really in the sentence, the studio
    (`remixDescribeAssist.ts`) checks again and keeps only directives for
    words its own parser did not read, and the result goes through the same
    `planToEdits`. The model cannot generate audio or exceed a control's
    range, and a missing key, timeout, budget limit or bad answer leaves the
    on-device result as it is. `GET /remix/describe` tells the studio which
    reader is active, and the line under the box says so ("Understood on
    your device: nothing is sent" or "A sentence your device can't fully
    read is sent to an AI model to be read. Nothing is kept."). The sentence is
    never stored or logged. Whether this stays included or becomes metered
    is the open ADR-BM-6 decision in #1907; as built it is free and capped
    per listener per day.
- Beat maker (#1902, slice S5 of epic #1896). Anyone can add a drum beat
  that locks to the song's tempo, with no samples to license.
  - **Recipe.** `remix-beat/v1` is stored as `RemixProject.beat` (null = no
    beat): a kit (Punchy, 808, Lo-fi), a 1-bar 16-step pattern for kick,
    snare, clap, hat and open hat, swing ("Groove"), a level, per-block
    on/off, and a persisted mute. A muted beat is left out of the render, as
    stem mutes are, so the preview and the render agree.
    - A beat needs a bar grid (measured tempo). Otherwise the studio says so
      plainly.
  - **Synthesized in code.** Every drum is generated by deterministic math:
    - kick: a pitch-dropping sine
    - snare: a sine body plus filtered seeded noise
    - clap: noise bursts
    - hats: high-passed noise

    No audio samples are shipped, so there is nothing to license, and the
    preview and render produce the same sound. A parity fixture
    (`backend/src/modules/remix/remix-beat-v1.parity.json`) holds both
    engines to the same one-shots, hit list and track samples.
  - **Timing.**
    - Bars are anchored at each timeline block, so the beat follows the
      structure (S2).
    - Pickup blocks get no beat.
    - Swing delays the off-beat sixteenths.
    - The beat track follows the Speed control like the stems.
  - **Render.** The beat is rendered to one PCM track over the timeline and
    mixed as one extra input: varispeed → level → master effects and
    loudness. It sends to the reverb at the master Space level. With no beat,
    the render graph is byte-identical.
  - **Controls.**
    - A **Beat** lane appears in the Session: level, mute/solo and per-block
      cells.
    - Create → Mix stems → **Add a beat** has presets (Four on the floor, Boom
      bap, Trap, Breakbeat, Half-time), a kit picker, a 5×16 step grid, a
      Groove slider, and Remove beat.
  - **Provenance.**
    - A synthesized beat is neither AI nor source audio, so grounding stays
      `stem_audio`.
    - `renderMetadata.addedParts: ["beat"]` and the recipe are recorded in
      lineage.
    - The draft chip reads "Your stems + your beat".
- Studio polish (#1910, requested by the owner).
  - **Listening volume.** The transport has a Volume slider and mute for
    this device only.
    - It sets the preview's final output gain and the draft player's
      volume, live.
    - It is remembered in the viewer's browser and is never part of the remix
      or the render, which stays loudness-normalised.
  - **Reset to original.** A confirmed action in the Session header clears
    effects, song shape, the beat, and every separated stem's mute, level and
    section changes. Full-mix reference stems stay reference-only, and drafts
    are kept. It autosaves.
  - **Delete draft versions.**
    `DELETE /remix/projects/:id/drafts/:jobId` (owner only; 409 once
    published, and 409 `generation_in_progress` while a generation runs)
    removes an archived version.
    - The current draft can't be deleted; regenerate instead.
    - The entry is removed under a row lock, so concurrent deletes are safe.
      Regeneration re-reads the version list under the same lock, so a
      deleted version never reappears.
    - The stored audio is then deleted best-effort, only when no other
      version, the current draft or the published release uses it. The
      published release has its own catalog copy.
    - Archived outputs therefore persist until the owner deletes the version.
    - The Drafts panel offers a confirmed Delete on each previous version.
- Keep-pitch tempo and key shift (#1898, slice S1b of epic #1896). PR 1
  shipped the engine, the recipe and the server render; PR 2 ships the
  preview workers and the "Keep original pitch" / "Key" controls.
  - **Engine.** Signalsmith Stretch (MIT; `signalsmith-stretch@1.3.2`'s
    WASM) is vendored as `backend/assets/wasm/` and
    `web/public/wasm/signalsmith-stretch-1.3.2.wasm`. Its sha256 is asserted
    at load, and the licence text is in `NOTICE`.
    - Our loader seeds the engine deterministically, and an offline or
      streaming driver (pinned 4096-sample chunks) produces
      **byte-identical** output in Node and in the browser.
    - A parity fixture (`backend/src/modules/remix/remix-stretch-v1.parity.json`)
      holds the golden sha256 values.
    - The npm AudioWorklet node isn't used, because it isn't
      sample-comparable.
  - **Recipe `remix-fx/v2`.** Master gains `keepPitch` and `semitones`
    (−6..6); v1 recipes still read.
    - Stems are first stretched with tempo = keepPitch ? speed : 1 and the
      key shift.
    - Varispeed then runs at rate = keepPitch ? 1 : speed.
    - Output-time gating, echo and fades are unchanged.
    - With keep-pitch, the beat is synthesized at the new tempo and is never
      transposed.
    - Varispeed-only and no-effects renders stay byte-identical.
  - **Render.** Each stem is decoded and stretched in a bounded worker pool,
    streaming, into a 16-bit dithered temp WAV that replaces the stem input.
    Structure seeks scale by 1/tempo.
    - `renderMetadata` and the publish lineage record the engine, the WASM
      sha256, the tempo and the key.
    - Where the temp directory is memory-backed (as on serverless
      containers), a 4 × 4-minute keep-pitch render peaks near 300 MB of
      temp files; container memory sizing belongs to the deployment
      configuration.
  - **Preview.** The browser stretches each stem with the same driver in a
    small pool of module Web Workers (`web/src/lib/remixStretchPool.ts`, at
    most two, one per spare core), so the page and audio stay responsive.
    - Each job gets a fresh engine, as the render does, and short stems use
      the render's zero-pad/trim rule.
    - Only the current plan's stretched stems are kept; changing the tempo
      or key cancels the previous jobs and drops their buffers. The full-mix
      reference is not stretched (it never plays in the arrangement).
    - The stretched stems play at the varispeed rate with the timeline
      untouched: source offsets, loops and block seeks move to stretched
      time (÷ tempo), and the 10 ms join fades are measured in the stretched
      file, as in the render. With keep-pitch the beat is synthesized in
      output time and plays at rate 1.
    - While stems are being prepared (debounced 400 ms after a change, with
      a percentage in the panel), the preview plays the varispeed fallback
      (correct timing, pitch pending) and restarts at the same position once
      ready. A failed preparation says so and offers Try again; the render
      is unaffected.
  - **Controls.** Under Speed: a "Keep original pitch" switch (always
    available; at speed 1 it has nothing to change yet) and a Key stepper
    (−6..+6, "Original key", "+2 (higher)", "−3 (lower)"). Vibes, "No
    effects" and Describe it keep both fields; "Reset to original" clears
    them.
- AI parts (#1901, slice S4 of epic #1896). PR 1 shipped the backend, PR 2
  the render and preview placement with lineage and AI disclosure for drafts
  with parts, and PR 3 the studio UI ("Add a part", the takes tray,
  audition, part lanes), the User Guide section and the end-to-end flow,
  with whole-track generation moved under "Experimental".
  - **Idea.** "Add an AI part": pick one role (drums, bass, keys, pad,
    strings, guitar), 4 or 8 bars and optional style words. The studio
    generates takes (3 by default, 1–4), each locked to the song, the user
    auditions them and places the chosen take on blocks as a lane.
  - **Money.** ADR-BM-6 line (2), AI generation credits. Each take is one
    30 s model generation, charged at the canonical
    `GENERATION_PRICE_CENTS_PER_30S` from `docs/rfc/business-model.md`; there
    is no new price. The quote is takes × that price (3 × 10¢ at the
    default). ADR-BM-4 is unaffected.
    - The request answers 402 (and creates nothing) when the balance is
      below the quote.
    - Each take is debited exactly once, in the worker, when it is claimed
      (ledger reason `remix_part`, job id = the take id); a reclaimed claim
      finds the existing debit instead of charging again.
    - Every failure after the debit (provider, conform, storage, a stale
      claim swept after the generation stale window, a superseded result)
      refunds it (`remix_part_failed_refund`, idempotent per take). A
      worker-time shortfall fails the take uncharged.
  - **API.** Owner-only, identity from the JWT.
    - `POST /remix/projects/:id/parts/generate` `{ role, bars, style?,
      takes? }` → 202 `{ batchId, quoteCents, perTakeCents, takes }`. Refusals
      happen before any work: 400 `invalid_input` / `parts_unsupported` /
      `part_too_long` (N bars don't fit one 30 s clip at this tempo), 402,
      403 eligibility, 409 `no_tempo_grid` / `take_limit_reached` /
      `project_published`, 422 `prompt_rejected` (style words are screened
      like draft prompts), 429 (a batch counts as `takes` generations), 503
      `provider_disabled`. One BullMQ job per take, `generate-remix-part-take`,
      on the existing `remix-generation` queue.
    - `GET /remix/projects/:id/parts/takes/:takeId/audio` streams a completed
      take's FLAC with range support.
    - `DELETE /remix/projects/:id/parts/takes/:takeId` removes a take and its
      audio; 409 `take_in_use` when a part names it, 409 `take_processing`
      while it generates.
    - `GET /remix/projects/:id` returns `parts` and `partTakes` (newest first,
      at most 24). Takes carry no storage URI and are always labelled
      `aiGenerated: true`.
  - **Data.** `RemixPartTake` rows (status, seed, style, prompt version,
    provider/model, grounding, cost, conform, safe error code). At most 24
    per project: a new batch evicts the oldest completed/failed takes that no
    part names (and their audio), or answers 409 when it can't.
    `RemixProject.parts` holds `remix-parts/v1` `{ schemaVersion, parts: [{
    id, role, takeId, gainDb?, muted?, blocks? }] }`: at most 4 parts, ids
    `[a-z0-9-]{1,32}`, each take a completed take of the project with the same
    role (checked under the project row lock), `blocks` with the beat's rules.
    PATCH is strict (400); reads are tolerant (invalid parts are dropped, a
    stale block list plays everywhere).
  - **Prompt.** `remix-part-prompt/v1`, server-side: "{role descriptor},
    solo {role}, isolated instrument, {style}, {bpm} BPM, {key}, loopable,
    instrumental, no vocals" plus role-specific exclusions; the key is
    omitted for drums. Style words are trimmed, whitespace-collapsed, stripped
    of control/format characters and capped at 80 characters; they are only
    ever a prompt fragment. The seed is stored per take.
  - **Providers.** An optional `createPartClip` capability: Lyria (one 30 s
    generation, Lyria 2 on Vertex) and a deterministic stub (a synthesized
    clip at the tempo ± a seeded 1–3 % drift, never near zero, so the
    conform always has measurable work).
    The audio-conditioned provider answers `parts_unsupported`.
  - **Conform** (`remix-part-conform/v1`, `remix-part-conform.ts`),
    deterministic and run in a worker thread: decode to 48 kHz stereo;
    spectral-flux onset envelope (hop 512) scored against beat combs at
    ratios 0.90–1.10 of B, B/2 and 2B (low confidence keeps r = 1); beat phase
    and downbeat (the strongest of the first four beats from 0.25 s); cut N
    bars and stretch them with the #1898 Signalsmith engine to exactly
    N × 4 × 60 / B seconds; for pitched roles a chroma + Krumhansl-Schmuckler
    key shifted onto the song's key set by −6..+5 semitones (a relative
    major/minor needs none; skipped with a recorded reason when either key is
    not confident); a 3 ms fade-in and an equal-power 10 ms pre-roll
    crossfade into the tail; 16-bit FLAC (not mp3, whose encoder delay breaks
    loops). The parameters are stored on the take.
  - **Provenance.** Takes are `feature_conditioned` (the prompt is
    conditioned on the measured tempo and key and the result is conformed)
    and AI-generated.
  - **Placement** (`remix-parts-dsp/v1`, PR 2). Both engines place a part
    with `partPlacementSpans` (backend `remix-parts.ts`, web
    `lib/remixParts.ts`), pinned by the committed fixture
    `remix-parts-v1.parity.json` (8 cases: plain, reordered/repeated/removed
    and off blocks, a pickup, truncation, 4 and 8 bars at 120/93/100 BPM):
    one span per timeline block that is on for the part and is not a pickup
    block (the beat's rule); in a span the take's loop restarts at phase 0
    and repeats to the block's end; a span that is not a whole number of
    loops (within 1e-6 s) gets a 10 ms fade-out ending at the block end.
    The loop length is `bars × 240 / bpm`.
  - **Render.** At render time the worker reads `parts` tolerantly against
    the resolved timeline. Every unmuted part whose take is a COMPLETED take
    of the same project and role is mixed; the others are recorded in
    `renderMetadata.partsSkipped` with `take_missing` (no such take in this
    project, or another role) or `take_not_ready` — never an error. Parts
    are part of the arrangement: they are mixed in the stem mix, the Lyria
    layered render and the audio-conditioned conditioning mix
    (`conditioningParts`). Each take's FLAC is fetched through the storage
    provider into the render's temp dir, decoded to 48 kHz stereo, laid out
    on the timeline and streamed to a float WAV (memory: one loop plus a 1 s
    chunk), then mixed like an AI layer: its lane gain (stem gain rules), no
    section gating, no per-stem effects, a `master.space` reverb send, and
    the varispeed rate. With a tempo/key stage (#1898) parts are stretched
    like stems with a per-input plan: pitched parts take the tempo and key,
    drum parts the tempo only (skipped when that is the identity); the beat
    stays out of the stretch stage. Renders without parts are unchanged
    byte for byte.
  - **Lineage and disclosure.** `renderMetadata.parts` lists `{ partId,
    role, takeId, provider, model, promptVersion, conformVersion, bars,
    gainDb }` with `partsDspVersion`, and `addedParts` includes `"ai_part"`.
    A draft whose render mixed at least one part is AI-assisted: a
    `stem_audio` draft becomes `stem_plus_ai` with `aiGenerated: true` (so
    the drafts panel shows the AI chip), even in `stem_mix` mode. Publishing
    carries `parts` / `conditioningParts` into the release lineage and
    declares AI at least PARTLY with the `instruments` facet. Rendering a
    draft with parts is free: the takes were already paid for, and a
    `stem_mix` render is never debited.
  - **Preview.** The studio plays the saved parts: take audio is fetched
    from the owner-only route and decoded on demand (an LRU of 8 takes per
    engine); each span is one looping buffer source started at the span's
    time from loop phase 0 (mid-loop when play starts inside it) and stopped
    at its end, with the 10 ms fade-out where flagged; part gain → the
    master (fade) chain plus the reverb send; live level/mute/solo on lane
    ids `remix-part:{partId}`; silent while the original plays; a timeline
    loop cycles the part's audio over that loop. With tempo/key the part
    takes are stretched in the worker pool with their own plans and count
    toward readiness like stems (varispeed fallback until ready).
  - **Studio UI** (PR 3, `RemixPartsSection.tsx`, `RemixCreatePanel.tsx`,
    `RemixSessionLanes.tsx`, `RemixStudioEditor.tsx`).
    - **Create → Add AI** opens on "Add a part" (AI-labelled) without
      changing the saved mode: the free "Render mix" renders the parts. An
      instrument radiogroup (Drums, Bass, Keys, Pad, Strings, Guitar), a
      4 / 8 bars radiogroup (8 bars disabled with the reason when they don't
      fit one 30 s take at the song's tempo, mirroring `part_too_long`), an
      optional Style input (80 characters, with a counter), and the money
      line "3 takes · 30¢ · you have 70¢" computed as 3 × the
      `priceCentsPer30s` of `GET /credits/balance` before anything is spent.
    - **"Generate 3 takes"** is aria-disabled with a plain reason when the
      remix is published, the site can't make parts (a sticky
      `parts_unsupported` / `provider_disabled` answer), there is no tempo
      grid (the form is replaced by the note, no dead button), the bars
      don't fit, a take is still generating, the balance is loading, or the
      balance is short (with the existing "Request credits" action, #1885).
      Refusals (`part_too_long`, `no_tempo_grid`, `take_limit_reached`,
      `prompt_rejected`, 402, 403, 429, 503) are mapped to plain text.
    - **Takes tray** for the selected instrument: batches newest first,
      "Take 1/2/3" cards with Generating… (indeterminate bar), Ready (mini
      waveform) or "Didn't work, credit refunded" / "not charged" plus the
      safe error code in plain words, an aria-live summary, and an
      AI badge per take. The studio polls `GET /remix/projects/:id` at the
      draft cadence (4 s) while any take is pending or processing.
    - **Audition** pre-decodes the take (the engine's take LRU) and plays the
      arrangement with it as a temporary part on every eligible block, in
      place of the lane it would replace (at that lane's level), from the
      current position; the transport shows "Auditioning Take 2 · AI Bass"
      with a one-click way back. It is never saved; stopping, switching the
      preview source or using a take ends it.
    - **Use this take** adds a lane (the role, the take, every block on) or
      swaps the take of the lane whose "Try other takes" opened the tray
      (else the instrument's existing lane); "In use" when that lane already
      plays it; disabled with the reason at 4 parts. Takes are deleted from
      the tray (confirmed) unless a saved or edited lane uses them or they
      are still generating, each with the reason.
    - **Part lanes** follow the beat lane: "AI Bass" with an AI badge, the
      take ("Take 2 · 4 bars"), mute (saved), solo (preview only), level,
      block cells painted like the beat's with pickup blocks inert and
      explained, "Try other takes" and a confirmed Remove; the waveform is
      the take's loop tiled over the spans it plays. The parts are part of
      the edit state (`ProjectEdits.parts`), autosaved as the whole
      `remix-parts/v1` recipe; a structure edit moves every part's blocks
      with the beat's rule in the same update; "Reset to original" clears
      the parts (the takes stay).
    - **Experimental: change the whole track** is a disclosure under "Add a
      part" holding the previous intents (reimagine, add a layer to the
      whole track — renamed from "Add a new part" to avoid confusion —,
      replace a stem, extend) with their prompt, credit meter and Generate
      button, unchanged; a saved whole-track intent opens it selected.
  - **Deferred** (tracked on #1901): Demucs isolation of a take if
    prompt-only isolation leaks, more roles, an audio-conditioned part
    provider, and a separate "AI part" line in Usage & Billing (debits use the
    existing `remix_draft` meter kind with reason `remix_part`).
- Pro mode, S6a (#1903, the first slice of S6 in epic #1896). S6 is
  **partial**: S6a ships the Pro switch, the entitlement seam and per-stem EQ
  and pan, and S6b (below) the per-stem punch compressor; the remaining
  slices (S6c grid correction, S6d cue and loop points with a DJ export, S6e
  automation lanes, S6f stem export and mashups) are listed on #1903.
  - **Money.** Vision-neutral today: Pro is free for everyone and has no
    price. The entitlement seam (`remix.pro`,
    `backend/src/modules/remix/remix-entitlements.ts`, policy
    `remix-pro-policy/v1`, rule "everyone") is ready for ADR-BM-6 line (2),
    but any price must land in `docs/rfc/business-model.md` first. ADR-BM-4
    is unaffected.
  - **Entitlement.** Every project response carries
    `entitlements.pro = { allowed, reason, policyVersion }`; the studio shows
    the Pro switch only when `allowed`. A PATCH `effects` that SETS a Pro
    field (a new or changed value) is refused with 403 `pro_required` when
    the policy denies it. Keeping or removing saved Pro values never needs
    the entitlement, and saved Pro fields always render: an entitlement never
    silently changes stored audio.
  - **Recipe `remix-fx/v3`.** Per stem: `eqLow` / `eqMid` / `eqHigh` (dB,
    −12..12, step 0.5) and `pan` (−1..1, step 0.01), omitted at 0. v1 and v2
    recipes read and normalize to v3 with the same values. The server rejects
    out-of-range or non-numeric values with 400 and rounds to the step; the
    client clamps and rounds. The v1 mapping keeps `remix-fx-dsp/v1`; the new
    mapping is `remix-fx-pro-dsp/v1`, recorded as
    `renderMetadata.effectsProDspVersion` (and in the conditioning and
    publish lineage) whenever the recipe carries a Pro field. Lineage stays
    `stem_audio`: Pro effects are deterministic DSP, not AI.
  - **DSP.** Audio EQ Cookbook biquads exactly as the Web Audio
    BiquadFilterNode defines them: a low shelf at 200 Hz (S = 1), a peaking
    band at 1 kHz (linear Q 0.7071) and a high shelf at 4 kHz (S = 1). Pan is
    the StereoPannerNode equal-power law for a stereo input; mono stems are
    up-mixed to stereo at unity first (preview: a 2-channel "speakers"
    GainNode; render: an explicit `pan=stereo|c0=c0|c1=c0` after an ffprobe
    channel probe of panned stems only). The render uses ffmpeg
    `lowshelf`/`equalizer`/`highshelf` (`t=s:w=1` / `t=q:w=0.7071`) and a
    `pan=stereo|c0=a*c0+b*c1|c1=c*c0+d*c1` matrix with '=' (no
    renormalization). Chain per source stem, in both engines: (varispeed) →
    gain → EQ low → mid → high → pan → section gate → tone → echo → sends;
    each Pro stage is inserted only when non-default, so renders and previews
    without Pro fields are byte-identical. AI layers, the beat and AI parts
    get no Pro stages. `remix-fx-pro-v1.parity.json` pins the coefficients
    (8 gains × 3 bands at 48 and 44.1 kHz) and the pan gains for both
    engines within 1e-12; an ffmpeg test measures the render's magnitude at
    50 Hz–12 kHz against the analytic response (within 0.1 dB; measured
    ≤ 0.001 dB).
  - **Preview.** EQ gains and pan update live ("applied"). A band or pan
    turned on while playing needs a node that the running graph does not
    have, so it asks the transport to restart once, like effects appearing
    on a preview started without any.
  - **UI.** A "Pro" switch in the Session header ("Show engineer tools:
    per-stem EQ and pan"), off by default, remembered per device, never
    changing the recipe. With Pro on, a stem's Effects row adds a Pro strip: Low
    200 Hz, Mid 1 kHz, High 4 kHz (dB readouts) and Pan ("L 30" / "C" /
    "R 30"); double-click resets a slider to 0; edits autosave through the
    effects PATCH. With Pro off, a stem with Pro settings shows a "Pro"
    badge ("Pro EQ/pan active — turn on Pro to edit"). Vibes keep the Pro
    fields; "No effects" removes them with every other effect (Key and Keep
    original pitch stay); "Reset to original" clears everything. The User
    Guide has a "Pro mode" section.
- Pro mode, S6b (#1903): a per-stem "Punch" compressor. **Partial** like the
  rest of S6 (see S6a above for what remains).
  - **Money.** Same seam as S6a: `punch` is a Pro field, so setting it needs
    `remix.pro` (free for everyone, no price; ADR-BM-6 line (2) seam only,
    any price lands in `docs/rfc/business-model.md` first).
  - **Recipe `remix-fx/v4`.** Per stem: `punch` 0..1 (step 0.01), omitted
    at 0. v1, v2 and v3 recipes read and normalize to v4 with the same
    values; the server rejects out-of-range values with 400. The mapping is
    `remix-fx-dyn-dsp/v1`, recorded as `renderMetadata.effectsDynDspVersion`
    (and in the conditioning and publish lineage) whenever a stem has a punch.
    Lineage stays `stem_audio`.
  - **DSP.** `punchCompressor(p)`: threshold −10 − 20p dB, ratio 1.5 + 4.5p,
    attack 15 − 10p ms, release 150 ms, makeup 6p dB, knee √8 (about 9 dB),
    with RMS detection, linked channels (average) and downward mode; every
    value is rounded to 6 decimals, the precision the render graph prints.
    The render runs ffmpeg `acompressor` with every option spelled out. The
    preview runs a faithful port of ffmpeg's compressor
    (`remix-punch-compressor.ts`, mirrored in
    `web/src/lib/remixPunchCompressor.ts`) inside an AudioWorklet
    (`web/public/worklets/remix-punch-compressor.js`). Chain per source stem,
    in both engines: (varispeed) → gain → EQ → pan → punch → section gate →
    tone → echo → sends; the stage exists only when punch is above 0, so
    recipes without it render and preview exactly as before.
  - **Parity.** `remix-fx-dyn-v1.parity.json` pins the mapping and live
    ffmpeg output (double precision) for a deterministic signal: three punch
    amounts at 48 kHz, one at 44.1 kHz and a mono case. The backend port and
    both web implementations (the TypeScript core and the worklet, run in
    128-frame quanta) replay it within 1e-9 (measured ~1e-16). An
    ffmpeg-gated backend test compares the port with a live ffmpeg run and
    the render's own per-stem chain with the port (within 1e-6, float32 I/O).
    The fixture records the ffmpeg build it came from; regenerating it
    (`UPDATE_REMIX_FX_DYN_FIXTURE=1`) needs a new DSP version.
  - **Preview.** The worklet module loads once per audio context, only when a
    recipe has a punch. Punch changes apply live (the envelope carries on); a
    punch turned on while playing restarts the preview once. Where the
    browser has no AudioWorklet, the preview bypasses the punch, the strip
    says "This browser can't preview Punch; your render still applies it.",
    and edits never loop restarts. The preview processes in float32 and from
    the play position, so it is a faithful preview rather than a
    sample-identical one; the render is the reference.
  - **UI.** A "Punch" slider (Off / 40%) closes the Pro strip; the Pro switch
    tooltip and the badge now name punch. The User Guide's Pro mode section
    explains it.
- Pro mode, S6c (#2539, part of #1903): grid correction. **Partial** like the
  rest of S6 (S6d cue/loop points with a DJ export, S6e automation, S6f stem
  export and mashups remain on #1903).
  - **Money.** Same seam as S6a: setting a grid override needs `remix.pro`
    (free for everyone, no price; ADR-BM-6 line (2) seam only). Resetting to
    the measured grid never needs the entitlement.
  - **Recipe `remix-grid-override/v1`.** `RemixProject.gridOverride` (JSONB,
    nullable): `{ schemaVersion, tempoBpm 30..300, firstBeatSec 0..120 }`,
    rounded to 3 decimals, set or cleared (`null`) through `PATCH
    /remix/projects/:id`; out-of-range values return 400. The measured stem
    analysis is never changed.
  - **One grid.** `deriveSectionGrid(stems, override)` is the single place
    the override applies, so sections, structure validation, the beat, AI part
    placement and conform, and the render all use the same grid. The served
    `sectionGrid` gains `firstBeatSec`, `overridden` and `measured {bpm,
    firstBeatSec}`. The beat and AI parts now start bar 1 at the first
    downbeat (`firstBeatSec mod bar`), in the render and in the preview;
    `remix-grid-override-v1.parity.json` pins taps → override → grid → beat
    hits → part spans, and the backend and web suites both replay it.
  - **UI.** With Pro on, a Grid panel under the Session: tempo field, Tap
    tempo (median of at least 4 taps, rounded to 0.1 BPM), first-downbeat
    nudges (±1 beat, ±10 ms), Apply grid, Use measured, and a warning that a
    new tempo can change the sections. It is disabled with unsaved edits and
    after publish. The User Guide's Pro section explains it.
- Pro mode, S6d (#2540, part of #1903): cue and loop points and a DJ
  extended export. **Partial** like the rest of S6 (S6e automation lanes and
  S6f stem export and mashups remain on #1903).
  - **Money.** Same seam as S6a: setting cues and the DJ export need
    `remix.pro` (free for everyone, no price; ADR-BM-6 line (2) seam only).
    The DJ export is an export, so it also needs the `export` action (a
    commercial license on the source stems), re-checked at export time.
  - **Recipe `remix-cues/v1`.** `RemixProject.cues` (JSONB, nullable):
    `{ schemaVersion, intro, outro }`, each `{ startBar, bars, repeats }` or
    null. `startBar` is an index into the timeline's downbeats (0..2000),
    `bars` one of 1, 2, 4, 8, 16, 32, `repeats` 1..8; the intro must end at or
    before the outro starts. Set or cleared through `PATCH
    /remix/projects/:id`; bad input is a 400. Clearing never needs Pro.
  - **Bars.** `timelineDownbeats(grid, segments)` places every downbeat of
    the (structured) timeline exactly like the beat maker's bars
    (`beatBarPhase`), so cues follow the S6c grid correction.
    `remix-cues-v1.parity.json` pins the downbeats, loop spans, export plan
    and sidecar; the backend and web suites both replay it.
  - **Draft grid.** A stem_mix render records `generationMetadata.draftGrid`
    (`remix-draft-grid/v1`: downbeats and timeline end in draft seconds,
    tempo × speed). The project response carries `djExport { available,
    reason }` (`no_draft`, `no_cues`, `no_draft_grid` for older drafts,
    `cues_outside_draft` when the arrangement changed).
  - **Export.** `POST /remix/projects/:id/export` with `{ "variant":
    "dj_extended" }` returns `<title>-DJ-Extended.zip`: the MP3 (320 kb/s,
    48 kHz) and `<title>-DJ-Extended.cues.json` (`resonate-dj-cues/v1`:
    tempo, every downbeat, and the cues Mix in, Intro loop, Outro loop, Mix
    out, in seconds and frames). Each loop is played `repeats` more times
    right after itself (`remix-dj-export/v1`), so the pickup and the ending
    stay and every inserted span is whole bars; joins are 20 ms linear
    crossfades centred on the bar line. ffmpeg decodes one input per piece,
    so memory stays flat. A real-ffmpeg test finds every bar of the export
    within 1 ms of the sidecar. rekordbox and Serato import of the sidecar
    is checked by hand later (#2121).
  - **UI.** With Pro on, a Cues panel under the Grid panel: per loop an
    on/off switch (suggests the first or last 8 bars), start bar, length,
    extra plays, Loop / Stop loop in the preview (the transport says
    "Looping the intro"), Save cues, and Export DJ version with the reason
    it is unavailable. In a rearranged song the engine loops one block
    natively; a cue loop across blocks is looped by the transport, which
    restarts at the loop start (`engineLoopsNatively`). The User Guide's
    Pro section explains it.
- Pro mode, S6e (#2541, part of #1903): automation lanes. **Partial** like
  the rest of S6 (S6f stem export and mashups remains on #1903; the mashup
  design is [RFC: Remix mashups](../rfc/remix-mashups.md), #2552).
  - **Money.** Vision-neutral infrastructure on the same seam as S6a:
    setting lanes needs `remix.pro` (free for everyone, no price; ADR-BM-6
    line (2) seam only). Clearing them never needs the entitlement.
  - **Recipe `remix-automation/v1`.** `RemixProject.automation` (JSONB,
    nullable): `{ schemaVersion, stems: { <stemId>: { level?, filter? } } }`,
    each lane a list of `{ bar, value }` points on whole bars of the
    timeline's downbeats (0..2000, one point per bar, at most 32 per lane and
    48 filter points in the whole project). Level is −24..+6 dB in 0.5 dB
    steps; the filter is one DJ knob −1..1 in 0.01 steps (below 0 a
    low-pass closes 20 kHz → 200 Hz, above 0 a high-pass opens 20 Hz →
    2 kHz). Set or cleared through `PATCH /remix/projects/:id`; unknown stems
    and out-of-range values are a 400.
  - **Curves.** Values move in a straight line from point to point and hold
    before the first and after the last; level is linear in dB, the knob
    linear, so the cutoff sweeps exponentially. Points sit on
    `timelineDownbeats`, so lanes follow the S6c grid correction and the
    song shape; a point on a bar the timeline no longer has is dropped.
  - **Render (`remix-automation-dsp/v1`).** Per stem, after the Pro stages
    and before the section gate, in output time (timeline ÷ speed): a
    per-frame `volume` expression for the level and an `asendcmd`-stepped
    low-pass and high-pass (8 steps a second, at most 24 per segment) for
    the filter. Automation alone forces the effects graph. The draft's
    `renderMetadata` records `automationDspVersion` and
    `automationStemIds`. `remix-automation-v1.parity.json` pins point times,
    sampled values, cutoffs and render steps; the backend and web suites both
    replay it, and a real-ffmpeg test measures the level and the filter cut.
  - **Preview.** Per stem with lanes, a level gain → low-pass → high-pass
    after the Pro stage, scheduled from the play offset with exponential
    ramps (exactly the lane's curve; filter ramps are split where the knob
    crosses 0). The preview plays the lanes being edited, before they are
    saved; a change restarts the arrangement at the same position, and a
    loop with lanes is looped by the transport (restart at the loop start).
  - **UI.** With Pro on, an Automation panel under the Grid panel: pick a
    stem and Level or Filter, see the lane as a line across the song, Add
    point at the playhead's bar, set each point's bar and value, Remove or
    Clear lane, then Save automation or Undo changes. "Reset to original"
    leaves the lanes alone; clear them in the panel. The User Guide's Pro
    section explains it.
  - **Drawing on the lane (#2551, Sprint 52).** The lane is editable in
    place: click an empty spot to add a point on the nearest bar, drag a
    point to move it (snapped to whole bars and the lane's step, committed
    once on release), double-click or Delete to remove it. Each point is a
    keyboard slider: arrows move it a bar or a step (Shift for ten steps).
    The list stays for exact values.
- Pro mode, S6f-1 (#2550, part of #1903, Sprint 52): stem export.
  **Partial** like the rest of S6 (mashups are designed in
  [RFC: Remix mashups](../rfc/remix-mashups.md) and wait on the owner).
  - **Money.** Vision-neutral creator tooling on the ADR-BM-6 line (2)
    `remix.pro` seam (free for everyone, no price). Export keeps the
    commercial-license gate; no fee, split or payout changes.
  - **Render.** `POST /remix/projects/:id/generate` takes
    `renderStems: true` (Mix stems drafts only, 400 `stems_need_stem_mix`
    otherwise; 403 `pro_required` with `fields: ["renderStems"]` without
    Pro). The worker writes stems only when the owner can download them
    right now (Pro plus the `export` action); otherwise the draft renders
    without them and records `stemsSkipped` (`export_not_allowed` or
    `pro_required`). The same ffmpeg pass splits each layer (source stem,
    beat, AI part) after its own chain: gate, speed/key, gain, Pro
    EQ/pan/punch, automation, tone, echo. The tap is before the space
    reverb send and every master stage, so the stems sum to the dry
    pre-master mix. Each tap is summed with a silenced copy of the mix,
    so every stem starts at 0 and has the mix's length
    (`remix-stems-dsp/v1`). Files are 24-bit FLAC, 48 kHz stereo, stored
    one at a time (`remix-stem-<project>-<job>-NN-label.flac`) and recorded
    in `generationMetadata.stems` (`resonate-stems/v1`). A failed render
    removes the stems it stored; deleting a draft version deletes its
    stems.
  - **Export.** `POST /remix/projects/:id/export` with
    `{ "variant": "stems" }` re-checks eligibility, needs `export` and Pro,
    and answers 409 `stems_export_no_stems` for a draft without stems. The
    zip (`<title>-Stems.zip`) is streamed with chunked encoding, one stem
    in memory at a time, so it never hits the 32 MiB buffered-response
    limit. It holds `stems.json` (the manifest: files, kinds, labels, the
    draft's tempo and downbeats, lineage; no storage URIs) and the FLAC
    files. `remix.exported` carries `variant: "stems"`.
    `GET /remix/projects/:id` returns `stemsExport { available, reason }`
    (`no_draft`, `no_stems`).
  - **UI.** With Pro on, "Also render stems" sits above Render mix
    (it starts as the last render asked for), and the draft card offers
    "Export stems" next to Export audio, with its reason when locked. The
    User Guide's "Pro mode: export stems" section explains it.
  - **Tests.** `remix-stems.spec.ts` covers the graph, names, manifest,
    the streamed zip writer and the renderer's uploads, plus a real-ffmpeg
    render checking format, alignment and per-layer gain;
    `remix-stems.integration.spec.ts` covers the gates, storage, the
    streamed zip and version deletes; an E2E covers the option and the
    download.
- Pro mode, S6f-3a (#2558, part of #1903, Sprint 53): mashups backend.
  **Partial**: the render conform is #2559 and the studio is #2560, so
  B's stems still play unconformed until #2559 lands. Design and the owner's
  decisions: [RFC: Remix mashups](../rfc/remix-mashups.md).
  - **Money.** Line 2 (Remix Studio Pro) creator tooling behind the
    `remix.pro` seam (free for everyone, no price). It adds no fee, split or
    payout. Each source artist is paid through the licences the creator
    holds on that source (D3). A sold master keeps its single EIP-2981
    receiver, the creator.
  - **Model.** `RemixProject.secondarySourceTrackId` (nullable; source A
    stays `sourceTrackId` and leads, D4) and `RemixProject.mashup`
    (`remix-mashup/v1`: `secondary { tempoRatio, semitones, offsetBars,
    firstBeatSec? }`). `tempoRatio` must be in 0.75–1.33 (D5);
    `semitones` is a whole number from −6 to 6; `offsetBars` is from 0 to
    2000.
  - **Edits.** `PATCH /remix/projects/:id` takes `secondarySourceTrackId`
    and `mashup`:
    - Setting or changing B needs Pro (403 `pro_required`, `fields:
      ["mashup"]`) and the right to remix B, checked track-default. A
      denial names B in each reason.
    - Changing B or removing it (null) also removes the old B's stems and
      its recipe. Removing never needs Pro.
    - `addStemIds` accepts stems of A or B, each checked against its own
      source. Stems of any other track get a 400.
    - A recipe without B gets a 400.
  - **Rights.** Every rights-relevant check uses
    `RemixEligibilityService.checkSourcesEligibility`: creating a draft or
    part take (request time and in the worker), publish, export, the sell
    read and mint authorization (`remix_sell_rights_required`).
    - Each source is evaluated on its own route, content status, artist
      consent (D2: existing `remixConsent`), mint flags and licences.
    - An action is allowed only when both sources allow it, so a
      Remix-tier B allows a draft and publishing but not export or sale.
    - Reasons carry `sourceTrackId` and `sourceRole` (`lead` or
      `secondary`), and `eligibility.sources` lists each source's decision.
    - Single-source projects take exactly the old path.
  - **Grid.** The section grid, structure, beat, parts and the render's
    grid come from A's stems only, so B's tempo never moves them.
  - **Reads and lineage.** `GET /remix/projects/:id` returns
    `secondarySource` (title, artist, release, route, status), `mashup`,
    `sourceTrackId` on each stem, and B's addable stems in `availableStems`
    (tagged by source). A published mashup credits both sources
    (`Mashup of "A" by X and "B" by Y`). Its track lineage adds
    `secondarySourceTrackId`, `sources[]` (role, track, release, artist and
    stem ids) and the recipe.
  - **Tests.** `remix-mashup.spec.ts` covers the recipe.
    `remix-mashup.integration.spec.ts` covers, on real Postgres:
    - B added, tagged and offered
    - a denial naming B
    - a third track refused
    - a Remix-tier B allowing a draft but not export or sale
    - B's revoked consent or quarantine blocking a render
    - the recipe range and Pro gate
    - removing B
- Pro mode, S6f-3b (#2559, part of #1903, Sprint 53): mashups render and
  preview conform. The studio controls followed in S6f-3c (#2560).
  - **Plan.** `mashupConformPlan` (backend `remix-mashup.ts`, web
    `remixMashup.ts`, both pinned by `remix-mashup-v1.parity.json`) puts B's
    first downbeat on A's bar `offsetBars`. The bar comes from A's downbeats
    on the unstructured timeline, the same bars the cues and the beat use.
    B's first downbeat is the recipe's `firstBeatSec`, else its most
    confident measured one, else 0. The result is `{ tempo, semitones,
    shiftSec, endSec }` in A's source time (`endSec` is A's length). It is
    skipped, with B played as it is, when A has no bar grid
    (`no_lead_grid`) or the offset is past A's last bar
    (`offset_past_end`).
  - **Render (`remix-mashup-dsp/v1`).** The worker gives each B stem its
    `conform`. The mixer runs these steps before the master stage:
    - stretches the stem by B's ratio and key (the pinned Signalsmith
      engine)
    - delays it (`adelay` in samples) or trims it (`atrim`), in whole
      samples at 48 kHz
    - cuts it at A's end

    From there B is an A-time stem. The master's tempo and key, structure,
    gates, automation and stem taps all apply unchanged. `renderMetadata`
    records `mashup`, `mashupDspVersion` and either `mashupConform` or
    `mashupSkipped`. The publish lineage copies them from the render, not
    from the live project.
  - **Preview.** `useRemixTransport` takes `conforms` (by stem id) and
    hands them to the engine (`setConforms`). The engine conforms B's
    decoded buffer the same way (stretch pool, `shiftConformedChannels`),
    so the preview's master stretch, structure and gates treat it like an
    A stem. Changing a conform drops that stem's buffers and waveform.
  - **Stem export.** B's stem files are labelled with B's track title.
    The `resonate-stems/v1` manifest's lineage adds
    `secondarySourceTrackId` and `secondarySourceReleaseId`.
  - **CPU (D1 go/no-go): go.** In Node, on one 2.8 GHz Xeon core, the
    pinned WASM (byte-identical to the browser's) stretches a 60 s stereo
    48 kHz stem in 1.5–2.2 s (27–41× realtime, key shift included). A
    3.5-minute B stem costs about 6–8 s once, in the preview's two-worker
    pool, each time its conform changes. Playback costs what any added stem
    costs (one more buffer source), because B is prepared ahead and never
    processed per frame.
  - **Tests.**
    - `remix-mashup-render.spec.ts` covers the plan, the parity fixture,
      the stage and shift args, and a real-ffmpeg check that B's beats land
      on A's beats within 12 ms, with and without a master keep-pitch tempo,
      and are cut at A's end.
    - `remix-mashup.integration.spec.ts` checks that the worker hands B's
      stems their conform and records it.
    - `remixMashup.test.ts` replays the fixture and checks the shift.
    - `remixAudioPreview.test.ts` covers the engine's conform and
      invalidation.
- Pro mode, S6f-3c (#2560, part of #1903, Sprint 53): the mashups studio.
  With this slice, two-track mashups work end to end.
  - **Picker.** `GET /remix/projects/:id/mashup-candidates?q=` (owner, draft
    only) lists public, clean, ready tracks other than A whose track, release
    or artist name matches. Each is checked track-default for this user and
    only tracks the user may remix are returned (at most 20 of 60 scanned).
    Each carries its measured tempo and key and its `allowedActions`, so the
    picker says "export needs a commercial license" up front.
  - **Mashup panel** (`RemixMashupPanel.tsx`, Pro). "Add a second track"
    searches the candidates. Picking one attaches B with a first recipe from
    the measured features (`initialMashup`):
    - the tempo ratio (`suggestTempoRatio`, B × ratio = A), tried at half or
      double time when the direct ratio is outside 0.75–1.33; a pair still
      out of range shows "too far apart in tempo to match"
    - the key shift (`suggestKeyShift`), compared through the relative major
      and kept within −6..6
    - offset bar 0
    The controls then edit the ratio, key shift, the bar of A where B starts
    and B's first downbeat (empty = measured), and Apply saves the recipe.
    "Remove track B" takes B's stems and recipe along. When the plan is
    skipped the panel says why (no bar grid on A, or an offset past A's end).
  - **Session.** B's stems are tagged "· B" in the lanes, automation and
    Replace menus. "Also on these tracks" names each stem's track. A's tempo
    and key summary counts A's stems only. The preview gets the conforms of
    B's stems (`previewConforms`), so it plays B as the render does.
  - **Rights copy.** The studio's eligibility probe sends
    `secondaryTrackId` (`GET /remix/eligibility` then checks each stem
    against its own track). Export names the track that blocks ("Track B
    needs a commercial license to export."), and so does the panel, from a
    track-default probe of B. A failed attach shows the denial with its
    source ("Track B: …").
  - **Credits.** The publish confirmation reads "Mashup of "A" by X and "B"
    by Y". The release's `remix` provenance gains `sources[]` (role, track,
    release, title, artist) from the publish lineage. The release page links
    both source releases. The release sits under the remixer's own artist
    profile, so search and artist pages never show it as either source
    artist's release.
  - **Tests.**
    - `remix-mashup.integration.spec.ts` covers the candidates (rights, A
      excluded, an unlicensed track hidden, `current`) and a publish that
      sits under the remixer with both sources on the release.
    - `remix.controller.http.spec.ts` covers the two routes.
    - `remixMashup.test.ts` covers the suggestions, the key and the preview
      conforms.
    - `RemixMashupPanel.test.tsx` and `RemixStudioEditor.test.tsx` cover the
      panel, the draft parsing and the rights copy.
    - The `remix-studio.authenticated.spec.ts` E2E adds a second track,
      conforms it, plays it, renders and removes it.
  - **User Guide.** "Pro mode: mashups of two tracks", with
    `remix-studio-mashup.png`.
  - **Not in this slice.** More than two sources, mapping B's sections onto
    A's structure, warp markers, a per-artist "allow mashups" switch (D2) and
    royalty flow-through (E3) stay out, as the RFC says.
- API: token metadata (`GET /api/metadata/:chainId/:tokenId`) now includes
  catalog `stem_id`/`track_id`/`release_id` properties so token-keyed surfaces
  can resolve eligibility.

- API (#896/#1167, shipped behind config): `POST /remix/projects/:id/generate` —
  owner-only, re-runs eligibility before generating, requires a prompt for
  prompted modes (and strips prompts for stem mix), **screens the prompt for
  safety (#1343)** before any queue or credit debit, checks constraint bounds
  before enqueue, rejects duplicate active jobs, and returns immediately with
  `generationMetadata.status = pending`. Prompt-safety: the self-hosted
  generation path has no vendor filter, so `PromptModerationService` rejects
  unambiguous PUP-2–4 violations (illegal/malicious incl. safety-bypass,
  voice-impersonation of a real person, sexually explicit, and zero-tolerance
  minor-sexualization) with HTTP 422 `prompt_rejected` + a `remix.policy_rejected`
  event; precision-first so legitimate (even edgy) music prompts pass. Explicit `retry=true` replaces a
  completed or failed job; legacy `force=true` is still accepted as a
  compatibility alias and should not be used by new clients. The BullMQ worker
  calls the configured provider and records terminal `completed` or `failed`
  metadata on the project. Events emitted from the backend lifecycle are
  `remix.generation_started`, `remix.generation_completed`, and
  `remix.generation_failed`, all carrying the generation job id. Provider
  failures are normalized into the project metadata using the existing
  `provider_disabled`/`provider_unavailable`/`invalid_input`/
  `provider_rejected` codes. The default binding is a stub provider gated by
  `REMIX_GENERATION_ENABLED` (see `docs/deployment/environment.md`); the
  input's policy context types `voiceLikenessAllowed` as literal `false`.
- API (#1165): `GET /remix/projects/:id/draft-audio` — owner-scoped,
  JWT-authenticated stream for generated draft playback. The endpoint reads
  `generationMetadata.output.outputUri` through the storage provider and
  returns 404 when no playable draft exists. It does not expose raw storage
  URIs or create a download/export path.
- API (#1196, backlog E2): `POST /remix/projects/:id/publish` — owner-only,
  publishes a completed draft as a catalog remix release. Re-runs
  `checkEligibility` at publish time (consent flips and quarantines between
  draft and publish block it) and enforces `allowedActions.publish_resonate`
  on top of `allowed`; only completed drafts publish (409 otherwise).
  Publishing is conflict-safe — a conditional `status='draft'` claim plus a
  unique `publishedReleaseId` make a double publish unable to create two
  releases. The created `type: "remix"` release has one track whose audio is a
  catalog-owned copy of the draft output (served by existing catalog
  streaming, no new raw-URI surface), with lineage metadata: source
  track/release/stem IDs, remix project ID, provider, mode, `grounding`,
  `aiGenerated` (`grounding !== "stem_audio"`, #1164), and policy version.
  Published projects reject PATCH edits and generation while staying readable.
  Emits `remix.published` (artistId-attributed for the cockpit, #1121;
  bridge-whitelisted in the same change). The "Published on Resonate" panel
  offers **Share your remix** (#1915; publish had no share before): X,
  Facebook, Reddit, the native share sheet and copy link, with copy from
  `web/src/lib/fanActionShare.ts` ("I just published "<remix>", my remix of
  "<track>" by <artist>, on Resonate.") linking the remix release with
  `utm_campaign=remix_share`. No money claim is made; X posts fit 280
  characters with links counted as 23. `GET /remix/releases/...` is served
  by the catalog; `getRelease` returns a focused `remix` provenance summary
  for `type: "remix"` releases.
- API (#1323, backlog E export slice): `POST /remix/projects/:id/export` —
  owner-only, downloads a completed draft's final render as an attachment
  (`Content-Disposition: attachment`, sanitized filename derived from the
  project title, `.mp3`/`.wav` per the draft mime). Re-runs `checkEligibility`
  at export time (consent flips and quarantines block it) and enforces
  `allowedActions.export` on top of `allowed` (`403 export_not_allowed`
  otherwise); only completed drafts export (`409 draft_not_completed`). Export
  requires a **commercial** license on the source stems — proven server-side by
  a `StemPurchase` (`licenseType = commercial`) or listing-backed
  `X402Settlement` row matched to the caller's wallet, or by owning the source
  artist profile (#1174). Policy version bumped to `2026-07-03.v6`
  (`RemixStemPolicyInput.exportLicensed` → `allowedActions.export`). The render
  bytes reuse the existing draft-audio decrypt/read path (no new raw-URI
  surface). Emits `remix.exported` (artistId-less; carries projectId, creator,
  source, mode, grounding, aiGenerated, policy version; bridge-whitelisted for
  analytics).

- Generation provider (#1162/#1209, backlog D2): `LyriaRemixGenerationProvider`
  reuses the catalog Lyria stack behind the provider boundary, selected via
  `REMIX_GENERATION_PROVIDER_KIND=lyria` with `REMIX_GENERATION_ENABLED` as
  the master gate. Prompt-based variation/extension only — stem_mix is
  rejected with `invalid_input` (it is rendered by the stem-mix path). For
  prompted modes, Lyria output is treated as one additive generated layer and
  the final draft is rendered by mixing that layer over the saved source-stem
  arrangement (`grounding: stem_plus_ai`, provider
  `stem-plus-ai-layered-render`). `generationMetadata` keeps both the final
  render output and `generatedLayers` metadata for the layer provider/job,
  prompt, constraints, URI, MIME type, SynthID, seed, and sample rate. Endpoint
  constraints are bounds-checked (duration ∈ {30,60,120,180}, bpm 40–220, key
  pattern) before any provider work. The studio Draft status panel has a
  Generate/Regenerate button for prompted modes with honest disabled reasons
  and, since #1165, playback for stored draft output. Since #1167, the Draft
  status panel shows queued job state, polls until terminal state, displays
  normalized failure copy, and only exposes the play control once a completed
  job records output metadata.
- Prompt presets (#1177): curated, mode-specific chips above the prompt box
  (variation: Lo-fi chill / Club remix / Darker / Acoustic; extension:
  Build a drop / Add a bridge / Outro). Clicking fills the editable
  textarea with the full preset text — transparent templates, never hidden
  prompt augmentation; hidden in stem_mix like the prompt itself.
- UI (#1165): the studio Stems panel has a Web Audio preview transport that
  fetches existing public stem preview streams, starts the arrangement in sync,
  and applies persisted gain/mute plus preview-only solo live while editing.
  The Draft status panel can play generated AI draft audio through the
  owner-scoped `draft-audio` endpoint when provider metadata contains output.
- UI (#1169): `/settings` has an Artist / Remix Studio consent control for
  artist profiles. The copy states the server policy consequence directly:
  disabling blocks new remix projects and generation, does not delete existing
  private drafts, and keeps existing drafts editable.
- User Guide audio examples (#1943): the Remix Studio guide plays short
  before/after clips (Slowed + reverb, echo on the vocals only, Short edit, an
  added bass part) rendered through this page's own render graph from a
  project-generated demo song, so the examples cannot drift from the studio.
  The bass example uses the stub part generator and says so in the guide.
  Generation and provenance: `docs/features/user_manual.md` (Audio examples).
- Render watermarking (#2573, slice 2 of #2566; scheme from the #2572 spike,
  `docs/rfc/remix-watermarking.md`): when `REMIX_WATERMARK_KEY` is set, every
  final draft (stem_mix and the Lyria layered render) gets an opaque random
  128-bit token embedded with audiowmark 0.6.5 at strength 15 on the PCM mix,
  before the one MP3 encode. The same token goes into each rendered stem FLAC
  (#2550), and the DJ extended export (#2540) re-renders the marked master, so
  it carries the mark too. Render metadata records `watermark` (`embedded` with
  scheme, version, strength and key id, or `none` with `no_key` /
  `embed_failed`), never the token. The worker writes an admin-only
  `RemixRenderWatermark` row: token, project, generation and render job ids,
  owner, source track(s), stems with their licence basis and purchase ids,
  policy version, scheme and key id. Free on every tier. A watermark failure
  ships a render with no generated audio unwatermarked; a render that
  contains generated audio fails instead (#2602, below). On account erasure
  the row is kept and the owner pseudonymised (owner decision, 2026-11-04).
  Detection is the next item (#2575). The backend image carries the
  audiowmark binary, built from the pinned release and checked by the
  `Backend Image Smoke` workflow whenever `backend/Dockerfile` changes; the
  key secret and its wiring are the deploy half, resonate-iac#333.
- Watermark detection (#2575, slice 3 of #2566): an admin uploads a clip at
  `/admin/remix-mark-check` (`POST /admin/remix-watermark/detections`,
  multipart `clip`, up to 50 MB; the first 10 minutes are searched). The
  check is a `RemixWatermarkDetection` row and a background run in the
  backend process: ffmpeg decodes the clip (local file only, audio
  containers only), then `audiowmark get` runs with the active key and the
  retired key (`REMIX_WATERMARK_RETIRED_KEY` + `REMIX_WATERMARK_RETIRED_KEY_ID`),
  plain first and with `--detect-speed` if nothing matched. If that finds
  nothing either, an inverse search (#2614) undoes a guessed change with
  ffmpeg's `rubberband` filter on the first 120 seconds and decodes again with
  `--detect-speed`. A pitch guess shifts the pitch back; a tempo guess shifts
  the pitch up by the tempo ratio, which turns a keep-pitch tempo change into
  a plain speed change that the speed search undoes exactly. That widens each
  guess (about ±0.2 semitone, ±1.5 % tempo), so a grid of 26 tries covers
  any pitch shift from about 0.15 to 3.2 semitones in thirds of a semitone
  and any tempo change up to about 10 % in 2.5 % steps, whole semitones and
  small tempo changes first, stopping at the first match. A match found this
  way records the grid point (`shiftKind`, `shiftAmount`); the admin page
  says "about". The search has 10 minutes per configured key (a whole search
  takes about 6); running out is `failed` /
  `search_timeout`, never "no match". A clip changed in pitch and tempo
  separately at once is not recovered. Only a decoded
  payload equal to a stored token, decoded with the key that render was
  embedded with, is a match; the decoder prints candidates on unmarked
  audio too. `GET /admin/remix-watermark/detections/:id` returns the status
  (`pending`, `processing`, `matched`, `no_match`, `failed`), and for a
  match the token row without the token: project, generation and render job
  ids, owner account id, source track(s), stems with licence basis, key
  slot, stage, and audiowmark's own sync quality and decode error figures.
  The clip is deleted after the run; the row keeps its SHA-256 and size.
  `POST /admin/remix-watermark/detections/:id/evidence` attaches a match to
  a dispute, release or track as a `remix_watermark_match` evidence item
  (`ops`, `system_generated`), carrying the render reference and figures but
  neither the token nor the owner id. That kind cannot be submitted through
  the evidence routes. Every result, the evidence item and the User Guide
  say that a match shows which render the audio came from, not who uploaded
  it elsewhere, and that it is read with the licence record and the
  project's `remix.exported` events. All four routes are admin only and
  audited (`remix_watermark.detect_started`, `.detect_viewed`,
  `.evidence_attached`). An operator script,
  `npm run remix:watermark-false-positives -- --catalog <n>` (or `--list
  <file>`, `--depth plain|speed|full`), runs the same detector over catalog
  full mixes that are not remix releases and reports any payload equal to a
  stored token; it reads only and exits 1 on a hit (#2614). Not yet: the
  RFC's fine pitch/tempo grid, and the result of that run on 1,000+ catalog
  tracks, which needs an environment with the catalog and the key.
- Watermark disclosure (#2574, slice 4 of #2566): when the current draft's
  render metadata says `watermark.status: "embedded"`, the Drafts panel shows
  a note above Publish and Export: the draft carries an inaudible mark, every
  export and the published track keep it, and it identifies the project and
  its licence, not the person (`WATERMARK_DISCLOSURE` in
  `RemixDraftsPanel.tsx`, with a link to the Remix guide). An unmarked draft
  shows nothing, so the studio never claims a mark that is not there. The
  same statement is in the licence templates (Render Mark Clause,
  `docs/rfc/license-legal-templates.md`), the privacy policy template (what
  the mark record holds and that it is kept, pseudonymised, after erasure)
  and the Remix guide ("Drafts and versions", "Rights, publishing, and
  selling"). `npx vitest run src/components/remix/RemixDraftsPanel.test.tsx`.
- Marking on every generated-audio output path (#2602). Generated audio must
  not leave Resonate without a machine-readable mark. Where a watermark key
  is configured:
  - A render that contains generated audio (a generated layer or an AI part)
    tries the embed twice, then **fails** with "could not be marked". A stem
    mix with no generated audio still ships unmarked on failure
    (`watermark: none, embed_failed`).
  - Drafts the `audio-conditioned` model returns whole are marked before they
    are stored (`StemAudioMixer.markGeneratedAudio`), recorded as
    `output.watermark`, with the same token row.
  - Export (audio, DJ extended, stems) and Publish refuse an AI draft that is
    not marked: `409 draft_unmarked`, "render or generate it again". This
    covers drafts made before a key was configured. A draft with no generated
    audio is never refused.
  - AI part takes carry `AI_GENERATED` and IPTC digital source type tags in
    the FLAC, and a marked master of a render with generated audio carries the
    same tags. Takes are not watermarked on their own: they are auditioned in
    the studio and leave only inside a marked render, and a second mark under
    the same key would weaken that one.
  - The DJ sidecar and the stems manifest carry an `ai` block (generated or
    not, grounding, how the audio is marked), so the disclosure does not rest
    on the watermark alone.
  - Publishing copies the draft bytes unchanged, so the published file keeps
    the draft's mark (`remix-publish.integration.spec.ts`).

  Without a key nothing is marked and nothing is refused. The inventory below
  is `GENERATED_AUDIO_OUTPUT_PATHS` in
  `backend/src/modules/remix/generated-audio-outputs.ts`;
  `remix-generated-audio-marking.spec.ts` fails when a storage write or an
  audio response in the remix or generation modules, or the streaming
  rendition service, is not listed, or a row is missing here. Listeners hear
  the streaming rendition (#2661), so the rendition writes the AI tags again
  for a track disclosed as AI-generated or AI-assisted; renditions made before
  that are made again once by the rendition sweep. The player bar shows the
  track's AI label next to the title on every page.

  | Path | What | Marking | How |
  | --- | --- | --- | --- |
  | `stem-mix-draft` | Mix stems draft (can hold AI parts) | `remix_mark_required` | Remix mark on the master. A render with an AI part fails if the mark cannot be embedded; a render with no generated audio ships unmarked on failure. |
  | `stem-mix-stems` | Stems rendered with a draft (can hold AI part stems) | `remix_mark_required` | The draft's token in every stem file. A stem that is an AI part fails the render if it cannot be marked. |
  | `layered-draft` | Stems plus a generated layer | `remix_mark_required` | Remix mark on the master; the render fails if the mark cannot be embedded. |
  | `audio-conditioned-draft` | Draft returned whole by the audio-conditioned model | `remix_mark_required` | Marked before it is stored (`markGeneratedAudio`); the draft fails if the mark cannot be embedded. |
  | `provider-draft` | Draft or layer returned whole by the Lyria provider | `provider_mark` | The provider embeds its own mark and the draft records `synthIdPresent`. Used as a layer, the finished mix is the layered draft above. |
  | `ai-part-take` | AI part take (one instrument, 4 or 8 bars) | `file_tags` | The FLAC carries `AI_GENERATED` and the IPTC digital source type tags. The owner auditions it in the studio; it leaves only inside a render, which carries the remix mark. |
  | `lyria4-pilot-accompaniment` | Private Lyria 4 pilot accompaniment take (owner-only) | `provider_mark` | Private owner-only pilot take recording provider mark (`synthIdPresent`), AI file-tag metadata, and source lineage; invalid or late outputs are quarantined and never leave the studio. |
  | `published-remix` | Published remix audio | `inherits_draft_mark` | A byte copy of the draft. Publishing an AI draft that is not marked is refused (`draft_unmarked`). |
  | `draft-export` | Export audio, DJ extended export and stems export | `inherits_draft_mark` | The draft's own bytes, a re-encode of them, or its marked stems. Exporting an AI draft that is not marked is refused (`draft_unmarked`). The DJ sidecar and the stems manifest carry the AI disclosure. |
  | `draft-playback` | Draft playback in the studio | `studio_playback` | Owner-only stream of a draft covered by the rows above; no download. |
  | `approval-preview` | Remix version the source artist is asked to approve | `studio_playback` | Stream to the source artist of the exact draft version they are asked to approve (#2682): the same bytes as draft playback, no download. |
  | `standalone-generation` | Track generated outside the remix studio | `provider_mark` | The provider embeds its own mark; a WAV also carries the AI tags in its INFO comment, and the track records `synthIdPresent` and its AI disclosure. The second storage write is the provider's continuation signature for later edits: it is not audio, is kept beside the track, and its location is stripped from what clients receive. |
  | `stream-rendition` | Streaming rendition listeners hear (published remixes and generated tracks included) | `rendition_retags` | A 192 kbit/s MP3 of the archive. The remix mark and provider marks are in the audio and survive the encode; the archive's tags are dropped and, for a track disclosed as AI, `AI_GENERATED` and the IPTC digital source type are written again (`.ai.mp3` renditions). |

  Open points for the legal check (owner decision 3 of Sprint 56): whether
  file tags are enough for an AI part take that is only auditioned in the
  studio, and whether a provider's own mark is enough for a draft the
  provider returns whole.

- See the song (Vision Sprint 70, epic #2590, in progress). The Create
  panel's Mix stems side is four cards, one open at a time (#2940): Vibe
  (the starters), Feel (speed, key, keep original pitch), Space & tone
  (space, tone, warmth) and Shape & beat (song length and shape, the beat
  maker, one-click arrangements). Each card header sums up what it changes
  in one line ("Slowed 0.85× · −1 key", or "Original"), and the tempo & key
  preview line sits under the cards. Describe it stays above the cards.
- Named sections (Vision Sprint 70, #2941). The Session's ruler names and
  colours each section (intro, verse, chorus, drop, bridge, outro) with a
  colour key under the stems. There is no structure detector yet, so
  `web/src/lib/remixSectionKinds.ts` guesses on the device from each
  section's loudness in the stems' waveforms (quiet edges are the intro and
  outro, the loudest sections the chorus, or the drop when the drums carry
  them without vocals, a quiet dip after the first chorus the bridge). A flat
  track stays plain "Section". The saved intro and outro cue loops win over
  the guess (the ruler then says "your outro cue"). The names wait until
  every stem's waveform has loaded. Waveforms are scaled to the loudest stem
  (so a quiet stem still looks quiet) and drawn bolder, and the
  ruler is a thin strip with a colour bar. No saved-project or render change.

- Undo and redo (Vision Sprint 70, #2942). Every mix edit (stems, effects,
  key and speed, song shape, beat, AI part lanes) is a named step in a
  session history (`web/src/components/remix/remixEditHistory.ts`), recorded
  from the edits themselves so no edit path needs to call it. Names come from
  the difference between two states ("Drums muted", "Lo-fi vibe", "Song
  shape"); consecutive steps with the same name merge, so a slider drag is
  one step; up to 100 steps, kept for the open session only. ↶ / ↷ in the
  Session header name the step, Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z or Ctrl+Y
  work outside text fields, and a History popover jumps to any step. Undo
  goes through the normal autosave; published remixes can't undo. Title and
  prompt keep their own text undo.

- Snapshots A to D (Vision Sprint 70, #2943). Four slots in the Session
  header keep whole mix states (`web/src/components/remix/remixSnapshots.ts`).
  An empty slot saves the current mix; a filled slot (or keys 1 to 4) recalls
  it without stopping playback; Save then a slot overwrites it, × clears it.
  The active slot is highlighted. A recall is one named history step
  ("Snapshot B"), so Undo takes it back. Snapshots are kept in this browser's
  local storage per project, not on the server; a stem removed since is left
  out of a recall, a stem added since keeps its settings.

## Planned Surfaces

- UI: marketplace listing card remix affordances beyond the existing
  `Remixable` badge (deliberately excluded from #894 to avoid per-card
  eligibility fan-out).
- API/UI: manual approval remix consent states remain deferred; the shipped
  A1 slice supports `allowed` and `disabled`.
- Protocol: License-NFT / AncestryTracker minting from published lineage (E3 —
  #1196 persists the lineage data only).
- Proposed 2026-11 (not scheduled): per-release and per-capability consent,
  an artist remix inbox, a source share with a visible split, originals-first
  discovery, a track-level "remix this song" licence with a one-tap Restyle,
  and a Play/Studio/Pro experience pass. See the
  [licensed remix readiness roadmap](../roadmap/2026-11-licensed-remix-readiness.md)
  and the [studio experience plan](../roadmap/2026-11-remix-studio-experience.md).

## Product Rules

- Source release must not be blocked or quarantined.
- Source route must allow marketplace/licensing use.
- Artist or rightsholder consent is two-layered: each stem still needs the
  existing `StemNftMint.remixable` affirmative consent, and the artist-level
  global setting defaults to `allowed`.
- Artist-level `disabled` consent is a global revocation override. While
  disabled, new remix projects and draft generation are denied server-side
  even when stems are otherwise remixable and licensed.
- Existing private drafts are not deleted when an artist disables remix access
  and can still be edited, but `generateDraft` re-runs eligibility and denies
  generation while disabled.
- User must own or purchase a valid remix license before AI generation.
- AI-generated derivatives follow the same royalty obligations as human remixes.
- Draft, publish, export, and monetize are separate rights.
- Artist voice/likeness is disabled until explicit consent exists.
- Public remixer/contributor credentials require publication, rights-safe
  attribution, and explicit profile/verifier display consent.
- Abuse limits (#1144): project creation and generation are throttled per
  user with sliding-window hourly ceilings (`REMIX_PROJECT_RATE_LIMIT`,
  default 20; `REMIX_GENERATION_RATE_LIMIT`, default 10) returning HTTP 429
  with an actionable message.
- Post-purchase settling (#1173): a wallet remix purchase is proven by the
  indexed `StemPurchase` row, which lags the transaction (minutes during
  indexer backfills). The stem page applies the purchase to its listings
  optimistically, polls eligibility on a backoff schedule (~8 minutes
  total), shows an honest "finalizing your remix access" notice, and never
  hides the remix CTA from an in-session purchaser.

## Verification

Implemented today:

- `backend/src/tests/remix-eligibility.policy.spec.ts` — pure policy unit
  tests for blocked, quarantined, dmca-removed, limited-monitoring, unknown,
  standard, trusted, opt-out, artist-disabled, non-remixable-mint,
  missing-license, and already-licensed cases (`npm run test`).
- `backend/src/tests/remix.integration.spec.ts` — Testcontainers Postgres
  coverage for eligibility against real rights/mint/purchase/x402 rows,
  default artist remix consent preserving existing eligibility,
  artist-disabled policy denial, durable project create/read/update, restart
  durability, ownership enforcement, generation re-check denial while artist
  remix consent is disabled, and policy denial events (`npm run
  test:integration`).
- `backend/src/tests/artist.integration.spec.ts` — Prisma-backed artist
  settings update plus `artist.remix_consent_updated` event emission.
- `backend/src/tests/artist.controller.http.spec.ts` — authenticated settings
  route contracts, route-scoped ownership, and 403 for another user's artist.
- `backend/src/tests/remix.controller.http.spec.ts` — HTTP contract: guards,
  routing, status codes, and JWT-not-body identity.
- `web/src/components/remix/RemixCta.test.tsx` — CTA state resolution,
  rendering for enabled, license-required, blocked (aria-disabled), hidden,
  and signed-out states, plus draft-reuse selection
  (`cd web && npx vitest run src/components/remix`).
- `web/src/components/remix/RemixStudioEditor.test.tsx` — minimal-patch
  building, gain clamping, rights badge derivation, editor rendering
  (attribution, stem controls, prompt gating by mode, unavailable publish and
  commercial-gated export with reasons), `describeExportAvailability` gating
  (#1323), honest grounding copy including `audio_conditioned`, and the page
  shell's signed-out/loading states.
- `backend/src/tests/remix-eligibility.policy.spec.ts` — includes v6 export
  cases (#1323): export granted for a commercial-licensed selection, withheld
  for a remix-only or partly-licensed explicit selection.
- `backend/src/tests/remix-export.integration.spec.ts` — Testcontainers
  Postgres coverage for `exportDraft` (#1323): commercial-license → 200 with a
  sanitized download filename and render bytes; remix-only → 403
  `export_not_allowed`; export-time consent-flip re-check; incomplete draft →
  409; non-owner → 403; `remix.exported` emission.

- `web/tests/remix-studio.authenticated.spec.ts` (#1879) — Playwright studio
  flow against a mocked remix API: lanes render channel stems only, a cell
  edit autosaves the arrangement PATCH, the transport plays through the real
  WebAudio engine with the level meter, a section loops and clears, and Space
  stops playback.

Remaining for later slices:

- provider-failure tests for normalized generation errors (#896).

### Audio-conditioned generation (#1182 slices 4–5) — spike result

The adopt-gate for true audio conditioning (#1193) is complete:

- **Gate 2 (license):** GO — see
  [Stable Audio 3 License Review](../rfc/stable-audio-3-license-review.md).
- **Gate 1 (quality):** **CONDITIONAL GO** — see
  [Stable Audio 3 Spike Findings](../rfc/stable-audio-3-spike-findings.md).
  Conditioning `stabilityai/stable-audio-3-medium` on a real stem **preserves
  source identity** and **steers on text** (recommended `steps=25`,
  `cfg_scale≈7`, `init_noise_level≈0.2`), but output is **draft-quality, not
  master-quality** (the *medium* model's autoencoder fidelity ceiling).

Status of slices 4–5: **partial — backend and honest product surface landed
behind default-off flags; environment enablement and fidelity follow-ups remain.**

- **Slice 4 (#1206, this slice):** the `audio-conditioned` provider
  (`REMIX_GENERATION_PROVIDER_KIND=audio-conditioned`) mixes the project's
  unmuted stems (shared `StemAudioMixer`, reused from stem-mix render so the
  encrypted-stem decrypt-for-render boundary is shared, #1214) and sends that
  audio + the prompt to a
  self-hosted Stable Audio 3 worker (`workers/stable-audio/`, scale-to-zero
  Cloud Run GPU). Defaults match the spike (`cfg≈7`, `init_noise_level≈0.2`,
  `steps=25`). Behind `REMIX_GENERATION_ENABLED`, default off — not yet
  user-visible. Because the inference worker scales to zero when idle, the
  first AI draft after an idle period can take about 4–5 minutes while the
  model loads; opening Remix Studio now pre-warms the worker, and subsequent
  drafts should usually return in seconds.
- **Slice 5 (#1207):** the honest `audio_conditioned` grounding kind is wired
  through generation metadata, publish provenance, analytics events, Remix
  Studio draft-status copy, and published remix release provenance. The label
  says the model was conditioned on stem audio while making clear the result is
  an AI draft at draft quality.
- **Slice 6 (#1209):** the stronger default AI-remix shape is `stem_plus_ai`:
  prompted Lyria output is recorded as an additive generated layer, then mixed
  over the arranged licensed stems with the shared ffmpeg mixer. The final
  draft keeps the source stem audio and carries generated-layer provenance,
  while still disclosing AI because generated layers are present.
- **Quality foundation (#1210):** deterministic and layered final renders use
  the same versioned loudness/headroom policy, persist full arrangement and
  render metadata, and normalize storage failures without exposing provider
  details. Fade, trim, loop, effects, and release-grade mastering remain
  explicitly out of scope. Encrypted rendering shipped in #1214 (see below).

- **Attribution gate (#1342):** the [Stability AI Community
  License](https://stability.ai/license) §IV(a) requires a hosted service that
  uses the Stable Audio materials to prominently display **"Powered by Stability
  AI"**, make the license available to users, and keep the required NOTICE text
  (see the repo [`NOTICE`](../../NOTICE) file). Because the trigger is the
  *active provider*, the eligibility response carries a `generationAttribution`
  object **only while `REMIX_GENERATION_PROVIDER_KIND=audio-conditioned`** and
  generation is enabled (source of truth:
  `getActiveRemixGenerationAttribution()`); the studio renders the badge and
  Community License link in the Draft-status panel when present, and shows
  nothing for Lyria / `stem_plus_ai`, which carry no such notice. This closes
  the license-review pre-launch obligation #1 and gates flipping the provider to
  `audio-conditioned` for real users. The remaining operator obligation is
  registering with Stability AI for commercial use (§III, license review §D2) —
  no code, tracked on #1342.

Keeps audio-conditioned Stable Audio full regeneration (#1206/#1207) as an
experimental draft-quality path and stem-mix renders (#1189) as the zero-AI
mode; release-grade claims stay deferred until the fidelity follow-ups
(for example, validating the best supported self-hosted model variant and the
stereo-output fix) are done. Stable Audio 3 Large is API-only, not a supported
`workers/stable-audio` model.

### Encrypted Stem Rendering (#1214)

Status: **implemented.** Deterministic `stem_mix`, `stem_plus_ai` layered, and
audio-conditioned renders can use eligible encrypted source stems without ever
exposing plaintext through persistent storage, public APIs, logs, or provider
error messages.

How it works:

- **Worker-time authorization.** `RemixProjectService.processGenerationJob`
  re-verifies project ownership and current remix eligibility
  (`RemixEligibilityService.checkEligibility`) immediately before any render
  path runs. The request-time check at enqueue is not trusted, because consent,
  quarantine, licensing, content status, and project state can change while a
  job is queued. A revoked, quarantined, consent-disabled, unlicensed, or
  rights-blocked source fails **before** any stem is decrypted.
- **Render grant.** When the re-check passes, the worker builds an in-process
  `StemRenderAuthorization` (`userId`, `remixProjectId`, the set of re-confirmed
  `authorizedStemIds`) and threads it through the renderers into the shared
  `StemAudioMixer`. The grant is built in the worker, never read from the queue
  payload, and never carries key material.
- **Strict decrypt boundary.** For each authorized encrypted stem the mixer
  calls `EncryptionService.decryptForRender`, which decrypts the loaded
  ciphertext **in memory only**. It never writes to the on-disk decrypted cache
  and never falls back to returning the raw buffer: a stem flagged
  `isEncrypted` with missing/invalid metadata, a missing internal key, denied
  access, or corrupt ciphertext fails closed, so ciphertext can never reach
  ffmpeg or a generation provider. Decrypted plaintext lives only in the mixer's
  unique OS temp dir, which is removed unconditionally in a `finally` block on
  every success and failure path. Individual decrypted stems are never uploaded.

Key access & deployment:

- Decryption reuses the existing AES provider's internal-service bypass
  (SBPR-004) under a narrowly named `remix-render-authorized` purpose. It
  requires `INTERNAL_SERVICE_KEY` to be set in **every** environment — there is
  no non-production fallback for this purpose (unlike marketplace preview). If
  `INTERNAL_SERVICE_KEY` is unset, encrypted renders fail closed.
- Required env vars (already used by encryption): `ENCRYPTION_SECRET` (or
  `JWT_SECRET` fallback) for AES key derivation, `INTERNAL_SERVICE_KEY` for the
  internal render grant. No new secret is introduced.
- Key rotation/revocation: AES keys derive per-content from
  `ENCRYPTION_SECRET` + the stem's `keyId`. Rotating `ENCRYPTION_SECRET`
  invalidates decryption of previously encrypted stems (they fail closed as
  `decryption_failed`), so rotate in lockstep with re-encryption. Revoking a
  source's remix rights (consent flip, quarantine, DMCA, license expiry) is
  enforced by the worker-time eligibility re-check and blocks decryption on the
  next render attempt.

Audit & incident response:

- Two compact security/audit domain events are emitted (not wired into product
  analytics): `remix.encrypted_render_authorized` (a render decrypted N
  encrypted stems for an owned, eligible project) and
  `remix.encrypted_render_denied` (a render with encrypted stems was rejected
  at the worker-time re-check). Both carry only project/creator/source IDs, the
  internal purpose, outcome, and encrypted-stem count — never stem bytes,
  encryption metadata, keys, storage URIs, prompts, or provider error bodies.
- On suspected key compromise: unset/rotate `INTERNAL_SERVICE_KEY` to disable
  all internal render decryption immediately (renders fail closed), then rotate
  `ENCRYPTION_SECRET` and re-encrypt affected stems. The audit events above
  bound the blast radius (which projects/sources decrypted encrypted stems and
  when).

Code & tests:

- `backend/src/modules/encryption/encryption.service.ts`
  (`decryptForRender`, `RenderDecryptionError`),
  `backend/src/modules/encryption/providers/aes_encryption_provider.ts`
  (`remix-render-authorized` purpose),
  `backend/src/modules/remix/stem-audio-mixer.ts` (decrypt boundary + cleanup),
  `backend/src/modules/remix/remix-project.service.ts` (worker-time re-check +
  audit events).
- Tests: `backend/src/tests/encryption-render-decrypt.spec.ts` (strict
  decryption unit tests incl. no-cache + fail-closed),
  `backend/src/tests/remix-stem-audio-mixer.integration.spec.ts` (authorization
  gate, decrypt failure mapping, mixed/muted arrangements, cleanup, ffmpeg-gated
  decrypt+mix e2e), `backend/src/tests/remix.integration.spec.ts` (worker-time
  denial never reaches the render/decrypt boundary).

## Lyria 4 Private Accompaniment Trial Gate (#2978)

- **Default-off pilot eligibility:** `Lyria4PilotEligibilityService` +
  `lyria4-pilot-eligibility.policy.ts` + `LyriaPilotSourceGrant` restrict the
  private Lyria 4 accompaniment trial to explicitly allowlisted internal
  instrumental fixtures with a non-revoked, version-specific `(trackId,
  sourceVersion, provider, operation)` grant (`LYRIA_4_PILOT_ENABLED` defaults
  `false`; `LYRIA_4_EXTERNAL_REQUESTS_ENABLED` defaults `false` and stays blocked
  while any requirement in `LYRIA_4_RESOLVED_REQUIREMENTS` is unresolved).
- **Strict denials:** Ordinary remix licenses and artist-wide defaults never
  authorize sending audio to Google. Missing/revoked consent, third-party
  material (`coverOrSamples` / `containsThirdParty`), vocals, speech,
  unverified/non-instrumental tracks, unapproved source versions, and
  unauthorized callers are denied before transfer across `enqueue`, `dispatch`,
  `completion`, `audition`, and `subsequent_edit`. Manual `stem_mix` creation
  remains available for artists declining AI.
- **Live external accompaniment adapter (default off, #2982):**
  `GeminiLyria4AccompanimentTransport` + `createLyria4AccompanimentTransportFromEnv`
  wire the stateless Gemini `v1beta` `generateContent` (`lyria-4`, `GOOGLE_AI_API_KEY`)
  path only when `LYRIA_4_PILOT_ENABLED=true`, `LYRIA_4_EXTERNAL_REQUESTS_ENABLED=true`,
  all 6 `LYRIA_4_RESOLVED_REQUIREMENTS` keys are resolved, and `GOOGLE_AI_API_KEY`
  is present; otherwise `RemixModule` stays on `SimulatedLyria4AccompanimentTransport`.
  Before external dispatch, `Lyria4AccompanimentJobService` extracts and minimizes
  only the selected `[startSeconds, startSeconds + durationSeconds]` instrumental window
  (`<= 30s`, `<= 10 MiB`) and treats live full-mix outputs as `full_stereo` (separate
  audition only).
- **Remaining pilot work:** Quality evaluation (#2982) stays open until the 12 internal cleared instrumental fixtures and provider clearance/spend sign-off are supplied for real-output benchmarking.
- **Consent withdrawal, disclosure & protections E2E verification (#2981):**
  `evaluateLyria4PilotDisclosure` in `backend/src/modules/catalog/ai-disclosure.policy.ts`
  enforces fail-closed disclosure (`ALL` held for review when only a reference upload,
  muted/token human layer, altered outer samples, or disputed origin exist; never
  auto-granting `PARTLY` from an upload alone; coordinating with #1164 and #2884).
  `RemixApprovalService.requestApproval` shares `assertNoKeptLyria4PilotTake` so kept
  pilot takes cannot be sent for artist sharing approval, published, exported, listed,
  purchased by agents, paid out, promoted, or counted in fan analytics while the original
  artist retains catalog visibility and earnings eligibility (`docs/rfc/lyria-4-private-trial-verification.md`).
- **Quoted asynchronous accompaniment job (#2979):**
  `Lyria4AccompanimentJobService`, `SimulatedLyria4AccompanimentTransport` (a
  separate adapter from `LyriaRemixGenerationProvider`, `StubRemixGenerationProvider`,
  and `AudioConditionedRemixGenerationProvider`), and `LyriaPilotAccompanimentJob`
  bind the input SHA-256, selected bar/time range, operation, provider, policy
  snapshot, and HMAC-signed user-approved quote (`POST /remix/projects/:id/lyria4/quote`,
  `POST /remix/projects/:id/lyria4/jobs`, `GET /remix/projects/:id/lyria4/jobs/:jobId`,
  `.../cancel`, `.../reconcile`, `.../audio`). Reuses `REMIX_GENERATION_QUEUE`
  with `attempts: 1`, rechecks permissions before dispatch and completion,
  quarantines late/invalid/revoked outputs, reconciles `uncertain_timeout`
  outcomes before allowing retry, prevents duplicate debits, refunds unused
  credits idempotently, preserves original source provenance and marking
  evidence, keeps raw prompts/secrets private, and restricts drafts strictly to
  their owner.
- **Remix Studio comparison, isolation, preservation & private gating (#2980):**
  `RemixLyria4PilotPanel`, `lyria4Comparison.ts`, and `lyria4-sample-preservation.ts`
  let authorized owners select an 8-bar section (reusing Vision Sprint 70's
  section grid), review the outgoing selection, provider, transport mode, and
  quoted cost before confirmation, inspect pending/denied/cancelled/failed states,
  compare level-matched A/B (`A · Untouched`, `B · With AI take`, `Solo · AI take`)
  with keyboard shortcuts (`A`, `B`, `S`, `K`, `D`, `Ctrl/Cmd+Z`), reopen/undo/discard
  saved takes without recharging (`GET /remix/projects/:id/lyria4/jobs`,
  `PATCH /remix/projects/:id/lyria4/jobs/:jobId/decision`), and verify bit-exact
  source sample preservation outside edit fades before mastering
  (`POST /remix/projects/:id/lyria4/jobs/:jobId/verify-preservation`). Only
  `isolated_part` candidates may be mixed over or kept in a private project;
  `full_stereo` and `leaky_candidate` outputs are restricted to separate
  audition only, and `publishProject` / `exportDraft` + Studio availability
  gates block publishing or exporting any project with a kept Lyria 4 pilot
  take (`lyria4_pilot_private_only`).
- **Quality evaluation rubric & blocked gate (#2982):**
  `evaluateLyria4PilotGate` (`backend/src/modules/remix/lyria4-pilot-evaluation.ts`)
  and `docs/rfc/lyria-4-pilot-evaluation.md` enforce the 12-instrumental x
  2-attempt (`$4.80` / `480¢` cap at `$0.10`/call) evaluation protocol against
  manual `stem_mix` edits and authorized engines, matched-level metrics
  (drift, bleed, unintended vocals, acceptance including `neither`, elapsed time,
  cost per accepted edit, undo/reopen), and hard stops (unauthorized transfer,
  double billing, source sample mutation, public exposure). **Status: blocked**
  under simulated-only responses until provider clearance, fixture permission,
  pricing reconfirmation, and spend approval are granted.
- **Tests:** `backend/src/tests/lyria4_pilot_eligibility.policy.spec.ts`,
  `backend/src/tests/lyria4_pilot_eligibility.integration.spec.ts`,
  `backend/src/tests/lyria4_accompaniment.adapter.spec.ts`,
  `backend/src/tests/lyria4_accompaniment.controller.http.spec.ts`,
  `backend/src/tests/lyria4_sample_preservation.spec.ts`,
  `backend/src/tests/lyria4_accompaniment_job.integration.spec.ts`,
  `backend/src/tests/lyria4_disclosure_and_protections.spec.ts`,
  `backend/src/tests/lyria4_pilot_protections_e2e.integration.spec.ts`,
  `backend/src/tests/lyria4_pilot_evaluation.spec.ts`,
  `web/src/lib/lyria4Comparison.test.ts`,
  `web/src/components/remix/RemixLyria4PilotPanel.test.tsx`.

## References

- RFC: [Remix Studio](../rfc/remix-studio.md)
- RFC: [Lyria 4 Private Trial Eligibility](../rfc/lyria-4-private-trial-eligibility.md)
- RFC: [AI Derivative Rights Policy](../rfc/ai-derivative-rights-policy.md)
- RFC: [Remix And Contributor Credential Boundaries](../rfc/remix-contributor-credential-boundaries.md)
- RFC: [Derived-Stem Separation Rights](../rfc/derived-stem-separation-rights.md)
  — policy gate for the on-demand separation slice of
  [#1311](https://github.com/akoita/resonate/issues/1311) (status: draft,
  awaiting owner sign-off; no separation code ships before acceptance)
- Backlog: [Remix Studio Backlog](remix_studio_backlog.md)
- Licensing: [Licensing Architecture](../rfc/licensing-architecture.md)
- Rights: [Rights Verification Strategy](../rfc/rights-verification-strategy.md)
- Generation: [AI Music Generation](ai_music_generation.md)
