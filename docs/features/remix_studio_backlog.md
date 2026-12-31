---
title: "Remix Studio Backlog"
status: in-progress
owner: "@akoita"
---

# Remix Studio Backlog

## Goal

Deliver a rights-aware, AI-assisted remix workflow that demonstrates Resonate's
core differentiation: licensed creation, attribution, payment, and provenance in
one product surface.

Remix and contributor credentials are scoped in
[Remix And Contributor Credential Boundaries](../rfc/remix-contributor-credential-boundaries.md).
The first credential path is off-chain, publication-scoped attribution proof
after Remix Studio/catalog publication and rights approval; License NFT /
lineage integration comes later, and a standalone community-only contributor
token is explicitly out of scope.

## Workstream A: Product And Policy Foundation

### A1. Define artist opt-in settings — shipped (#1169)

- Add artist-level remix consent for eligibility.
- Support `allowed` and `disabled` states.
- Keep per-stem `StemNftMint.remixable` as the existing affirmative consent.
- Keep voice/likeness consent separate from stem remix consent.

Acceptance:

- Backend can answer whether a track or stem is artist-opted-in for remixing.
- Existing artists keep current eligibility by default: `allowed` is the
  migration default, and per-stem `remixable` still gates source access.
- Artist-level `disabled` is a global revocation override enforced by
  `REMIX_POLICY_VERSION` `2026-06-11.v3` with deny reason
  `artist_remix_disabled`.
- Existing private drafts are not deleted and remain editable, but generation
  re-checks eligibility and is denied while disabled.
- Manual approval states remain deferred.

### A2. Implement remix eligibility service — shipped (#892)

- Check source rights route.
- Check source content status.
- Check `StemNftMint.remixable` when present.
- Check artist/source opt-in.
- Check user license or purchase state.
- Return explainable allow/deny reasons.

Acceptance:

- `GET /remix/eligibility` returns `allowed`, required license, allowed actions,
  and user-facing denial reasons.
- Unit tests cover blocked, quarantined, limited, standard, and trusted routes.

### A3. Define AI derivative policy versioning — partially shipped (#892/#893)

`REMIX_POLICY_VERSION` exists; eligibility responses, remix policy events, and
`RemixProject.policyVersion` record it. Generation metadata recording remains
for workstream D.

- Add policy version constant.
- Include policy version in generation metadata and remix events.
- Record policy context before provider execution.

Acceptance:

- Every generated remix draft can be traced to the policy version used when it
  was created.

## Workstream B: Durable Remix Projects

### B1. Replace in-memory remix records with Prisma models — shipped (#893)

- Add `RemixProject`.
- Add `RemixProjectStem`.
- Link projects to source track, source stems, creator, license/purchase, and
  generation job metadata.

Acceptance:

- Remix projects survive backend restarts.
- Tests prove project creation, retrieval, and edit persistence.

### B2. Add remix project API — shipped (#893)

- `POST /remix/projects`.
- `GET /remix/projects/:id`.
- `PATCH /remix/projects/:id`.
- Authenticated user ownership checks.

Acceptance:

- A user can create and edit a private remix project for an eligible source.
- Users cannot read or edit another user's private project.

### B3. Add remix lifecycle events — partially shipped (#892/#893)

- Emit `remix.project_created`.
- Emit `remix.policy_rejected` for blocked attempts.
- Extend event taxonomy and analytics ingestion.

Acceptance:

- Events are typed and covered by tests.
- Analytics can measure remix CTA -> project conversion.

## Workstream C: Remix Studio Frontend

### C1. Add release and stem Remix CTAs — shipped (#894)

- Show CTA only when eligibility endpoint returns a supported path.
- If license is missing, route to remix license purchase.
- If blocked, show concise reason in disabled state.

Acceptance:

- Release page and stem/listing surfaces show correct CTA states.
- Frontend tests cover allowed, license-required, and blocked states.

### C2. Build `/remix/studio/:projectId` — shipped (#895)

Solo is preview-only local state until the audio preview foundation (C3)
exists; mute and gain persist through the project API.

- Source track header.
- Rights and attribution badge.
- Stem list with mute, solo, and gain controls.
- Remix mode selector.
- Prompt box for AI variation/extension.
- Draft status panel.

Acceptance:

- A user can open a project, adjust stem settings, and persist edits.
- Layout works on desktop and mobile without overlapping controls.

### C3. Add audio preview foundation — shipped (#1165)

- Reuses existing public stem preview endpoints for source-stem arrangement
  playback.
- Adds Web Audio based stem gain/mute/solo preview in the studio.
- Adds owner-scoped generated draft playback through
  `GET /remix/projects/:id/draft-audio`.
- Keeps full-quality download gated by license/export policy.

Acceptance:

- Users can preview the source stem arrangement in the studio.
- Preview does not grant unauthorized export/download rights.

## Workstream D: AI Remix Generation

### D1. Add `RemixGenerationProvider` interface — shipped (#896)

Stub provider bound by default, gated by `REMIX_GENERATION_ENABLED`; D2/D3
add the first real provider and queue-backed jobs.

- Abstract provider calls behind a backend service.
- Include source IDs, policy context, license info, prompt, and constraints.
- Return provider job ID and cost metadata.

Acceptance:

- Remix Studio is not coupled directly to a single AI provider.
- Provider calls are mockable in unit and integration tests.

### D2. Add first AI draft provider — shipped (#1162)

Lyria-backed provider (`LyriaRemixGenerationProvider`) selected via
`REMIX_GENERATION_PROVIDER_KIND=lyria`, prompt-based variation/extension
only (stem_mix needs audio conditioning — deferred), synchronous in D2 with
output stored through the storage provider; studio Generate button included.

- Reuse the existing generation stack where appropriate.
- Support prompt-based variation or extension as the first shippable mode.
- Store provider, prompt, job, cost, and output metadata.

Acceptance:

- A user can generate an AI-assisted draft from an eligible remix project.
- Provider errors are normalized and visible in project state.

### D3. Queue remix generation jobs — shipped (#1167)

- BullMQ-backed background processing for remix draft generation.
- `POST /remix/projects/:id/generate` validates/rate-limits/claims a pending
  job and returns immediately.
- Worker emits generation started/completed/failed lifecycle events and records
  terminal `generationMetadata.status`.
- Duplicate active jobs for the same project are blocked by a conditional
  project update. Explicit `retry=true` replaces completed/failed jobs;
  legacy `force=true` is accepted only as a compatibility alias.

Acceptance:

- Long-running generation does not block the request/response path.
- Retry behavior is explicit and tested.

### D4. Productize deterministic render quality — shipped (#1210)

- Applies one versioned loudness/headroom policy to deterministic and layered
  final renders while preserving relative stem gains.
- Records the complete source arrangement and exact final-render settings in
  generation metadata.
- Mixes source stems and the generated `stem_plus_ai` layer in one ffmpeg
  graph, avoiding an intermediate MP3 and double lossy encoding.
- Distinguishes unavailable stored audio from retryable storage failures with
  safe user-facing errors.
- Keeps encrypted stems fail-closed with actionable copy; authenticated
  decrypt-for-render support is tracked in #1214.

Acceptance:

- Common multi-stem arrangements render with normalized headroom and no
  obvious clipping.
- A completed draft records enough arrangement and policy data to reproduce
  or audit its final render.
- Zero-AI and layered drafts share the same final-render policy.
- Fade, trim, loop, effects, and release-grade mastering remain follow-ups,
  not implicit claims of this slice.

## Workstream E: Publish, Lineage, And Receipts

### E1. Save generated draft output

- Store output URI and metadata.
- Attach attribution.
- Mark project status as `draft_ready`.

Acceptance:

- Generated output can be previewed later from the same project.
- Source lineage is visible in project data.

### E2. Publish inside Resonate — shipped (#1196)

- Create a catalog derivative or remix release when allowed. ✅ `type: "remix"`
  release via `POST /remix/projects/:id/publish`.
- Attach source track/stem IDs. ✅ Track lineage metadata carries source
  track/release/stem IDs, remix project ID, provider, mode, `grounding`,
  AI-disclosure flag, and policy version.
- Surface attribution on release detail. ✅ Release page renders
  `Remix of "<track>" by <artist>`, a source-release link, and the
  AI-provenance label.
- Create publication-scoped attribution proof for opted-in public
  remixer/contributor recognition. ⏳ Deferred — tracked via the
  [remix/contributor credential boundaries RFC](../rfc/remix-contributor-credential-boundaries.md);
  this slice persists the lineage data only.

Acceptance:

- Published remix appears in catalog with source attribution. ✅
- Publication is blocked when license terms do not allow it. ✅ Eligibility is
  re-checked server-side at publish time and `allowedActions.publish_resonate`
  is enforced; consent flips and quarantines between draft and publish block it.
- Public credential proof is not created for private drafts, unpublished
  projects, disputed works, or rights-blocked sources. ✅ No credential proof is
  minted in this slice (deferred to E3 / the credential RFC).

### E3. Prepare License NFT and ancestry integration

- Map remix project fields to future License NFT metadata.
- Map published remix source stems to `AncestryTracker`.
- Prepare recursive royalty split inputs.
- Keep contributor credential protocol work tied to License NFT / lineage
  surfaces rather than a standalone community token.

Acceptance:

- The MVP data model contains enough information to mint license/lineage records
  later without reprocessing old projects.

### E4. Extend x402/MCP surfaces for remix tier

- Support remix-tier x402 purchase and receipt flows.
- Expose remixable catalog metadata to MCP/OpenAPI.
- Make receipts include license type and source-rights context.

Acceptance:

- Agents can discover remixable stems, quote remix rights, pay, and receive a
  machine-readable proof path.

## Workstream F: Artist And Operator Controls

### F1. Artist remix settings UI

- Release-level remix opt-in.
- AI-assisted remix opt-in.
- Export policy.
- Monetization policy placeholder.

Acceptance:

- Artists can choose which releases are remixable.
- Changes affect eligibility results immediately for new projects.

### F2. Artist remix analytics

- Track remix CTA clicks.
- Track remix license purchases.
- Track generated drafts and published remixes.
- Track revenue from derivative use.

Acceptance:

- Artist dashboard can show derivative engagement and revenue.

### F3. Operator review support

- Add remix project/source context to dispute review.
- Show source rights route, license proof, provider metadata, and output URI.

Acceptance:

- Operators can audit a published remix without manual database spelunking.

## Workstream G: Licensed Remix Readiness (proposed 2026-11)

Proposed by the [Licensed Derivatives Review](../strategy/licensed-derivatives-2026-11.md)
and its decisions [ADR-LD-1…8](../strategy/licensed-derivatives-decisions.md)
(status: proposed). The phased plan with candidate issues is the
[licensed remix readiness roadmap](../roadmap/2026-11-licensed-remix-readiness.md).
Nothing below is filed or scheduled until the owner accepts the decisions.

### G0. Fix what is wrong (no new decision needed)

- ✅ Replace the hardcoded 70/20/10 `PayoutSplitPreview` with the canonical
  split (#2599).
- ✅ Private drafts must not block the source artist's release deletion
  (`release_has_remixes`, #2600).
- ✅ Cascade consent revocation, quarantine and withdrawal to published
  remixes (#2601; source holds, see `release_withdrawal.md`).
- ✅ Machine-readable marking on every output path (#2602; inventory in
  `remix_studio.md`) and the disclosure to creators (#2574). Still open:
  #2575 detection and the deploy half, resonate-iac#333, before 2026-12-02.

### G1. Consent per release and per capability (ADR-LD-2)

Supersedes the open parts of F1. Restyle, AI-assisted, vocal transformation,
publish, export and monetize; explicit choice at upload; mint follows the
release choice; one-time review for existing releases.

### G2. Artist remix inbox, notifications and approval (ADR-LD-5)

Supersedes the deferred manual-approval state. Notify on publish; list, feature,
hold and take down; optional approval; counter-notice path.

### G3. Source share and visible split (ADR-LD-1, ADR-LD-6)

Source share on derivative sales (off-chain ledger first, E3 later); split on
remix pages, checkout and publish; remix earnings in the dashboard (F2, #281).

### G4. Originals first in discovery (ADR-LD-4)

Popularity credit to the source, ranking guard, "Remixes" section on originals,
search grouping, lineage view (#280).

### G5. "Remix this song" licence and one-tap Restyle (ADR-LD-3, ADR-LD-8)

Track-level licence at an artist-set price with no stem mint required; Restyle
sheet on now-playing and cards on the full mix (#283); licence gate at save,
share, publish and export.

### G6. Disclosure in five categories (ADR-LD-7)

Vocals, instrumentation, composition, post-production and lyrics; one badge on
cards, player and release pages; "No AI used" for DSP-only work.

### G7. Rights of use per song (ADR-LD-9…12, accepted 2026-12-26)

Epic [#3132](https://github.com/akoita/resonate/issues/3132). Rights are sold
by use, per song, and the parts come with the right. This amends G5: the
track-level licence is the only remix licence and has four levels.

- Business use becomes a request; the Commercial tier leaves checkout (#3133).
  Built: see [Licence requests](license_requests.md). Export is paused for new
  buyers until Release anywhere (#3136).
- Machine-separated stems are not sold as downloads (#3134). Built: see
  [Official stems](official_stems.md#separated-parts-are-not-sold-as-files-3134).
  A separated stem keeps a Remix licence without a file until #3136.
- One pricing screen per song replaces the per-stem panel (#3135).
- Remix licence in four levels: Play, For me and my friends, Public on
  Resonate, Release anywhere (#3136).
- Official stem pack for personal use (#3137).
- Use licence priced by who uses it, quotes for advertising (#3138).
- Licence texts rewritten, with legal review (#3139).

## Workstream H: Studio Experience (proposed 2026-11)

Proposed by the [Remix Studio experience plan](../roadmap/2026-11-remix-studio-experience.md):
three depths of one project (Play, Studio, Pro). Headline items: a Play view
with a mood pad, "Surprise me" and hold-to-hear-original; a grouped Create
panel with a single live preview; a labelled, coloured arrangement with full
undo history; phone-first layouts; and for Pro a master bus with loudness
metering, clip editing, sidechain, a controller (MIDI) mode and DAW handoff.

## Suggested Issue Breakdown

| Priority | Issue |
| --- | --- |
| P0 | Add Remix Studio RFC and AI derivative rights policy. |
| P0 | Add remix eligibility service and policy tests. |
| P0 | Add durable RemixProject Prisma models and API. |
| P1 | Add release/stem Remix CTA and license-required flow. |
| P1 | Build Remix Studio page with stem controls and project persistence. |
| P1 | Add RemixGenerationProvider and first prompt-based draft provider. |
| P1 | Queue remix generation jobs and lifecycle events. |
| P2 | Add in-platform publish flow with attribution and lineage. |
| P2 | Extend x402/MCP to support remix-tier purchases and receipts. |
| P2 | Add artist remix settings and analytics. |
| P3 | Integrate LicenseRegistry, AncestryTracker, and recursive royalties. |
| P3 | Explore exportable licenses and off-platform publishing. |
| P3 | Explore cover and voice/likeness modes after explicit consent design. |

## Engineering Value

This backlog is a useful product and architecture track because it exercises
several areas that matter to Resonate's long-term platform:

- product strategy from live market signals;
- rights-sensitive domain modeling;
- explainable policy engines;
- event-driven lifecycle design;
- queue-backed AI job orchestration;
- provider abstraction;
- Web Audio frontend engineering;
- x402/MCP machine-commerce design;
- provenance, auditability, and analytics.
