---
title: "Lyria 4 Private Trial — Eligibility, Consent, Region, Retention, and Deletion Gate"
status: draft
issues:
  - "https://github.com/akoita/resonate/issues/2978"
related:
  - docs/rfc/lyria-3-5-evaluation.md
  - docs/rfc/stable-audio-3-license-review.md
  - docs/rfc/business-model.md
  - "https://github.com/akoita/resonate/issues/2977"
  - "https://github.com/akoita/resonate/issues/2979"
  - "https://github.com/akoita/resonate/issues/2980"
  - "https://github.com/akoita/resonate/issues/2981"
  - "https://github.com/akoita/resonate/issues/2982"
date: 2026-12-15
---

# Lyria 4 Private Trial — Eligibility, Consent, Region, Retention, and Deletion Gate

> **Status:** Draft policy gate (`LYRIA_4_PILOT_ENABLED=false`,
> `LYRIA_4_EXTERNAL_REQUESTS_ENABLED=false`, all 6 provider requirements
> unresolved by default).
>
> **Not legal advice.** This document records the engineering and product
> eligibility requirements from `#2978`. Legal and operator sign-off is required
> before enabling any external Lyria 4 transfer or spend.

## 1. Purpose and Scope

Vision Sprint 71 (`Keep my performance with Lyria 4`) evaluates whether an
authorized musician in Remix Studio can request one private accompaniment edit
against an untouched, rights-cleared instrumental recording and keep or discard
the take.

This document defines the **default-off, server-enforced eligibility gate**
(`#2978`) that must pass at every lifecycle boundary (`enqueue`, `dispatch`,
`completion`, `audition`, and `subsequent_edit`) before any audio may be sent to
or accepted from Google.

- **Simulated transport first:** Until all 6 provider requirements below are
  explicitly resolved and spend is approved, external calls remain hard-blocked
  and tests run only against simulated responses.
- **No public release or commerce:** Pilot outputs stay strictly private to the
  authorized tester's project. No catalog publishing, marketplace listing,
  export, recommendations, or payouts.
- **Manual creation preserved:** Artists who decline AI (`Artist.aiSourceUse =
  "disabled"` or `Artist.remixConsent = "disabled"`) retain full access to
  manual Remix Studio stem mixing (`stem_mix`) and existing drafts.

## 2. Requirements Matrix (Keep External Requests Off While Unresolved)

External requests (`transportMode = "external"`) remain refused unless
`LYRIA_4_PILOT_ENABLED=true`, `LYRIA_4_EXTERNAL_REQUESTS_ENABLED=true`, **and**
all 6 requirements below are marked resolved in `LYRIA_4_RESOLVED_REQUIREMENTS`:

| Requirement Key | Scope | Gate Condition Before External Requests May Run | Default State |
| --- | --- | --- | --- |
| `provider_terms_cleared` | **Provider eligibility** | Confirm paid-tier Gemini API / Vertex AI contract terms cover sending licensed/internal reference audio for accompaniment edits, verify training/reuse opt-out (Paid Services data handling, not unpaid-tier terms), and verify audio-reference input limits (`https://ai.google.dev/gemini-api/terms`, `https://ai.google.dev/gemini-api/docs/music-generation#audio-reference`). | Unresolved |
| `audience_approved` | **Audience** | Restrict the trial to explicitly allowlisted internal musicians/testers (`LyriaPilotSourceGrant.authorizedUserIds`). Zero public users, customer recruitment, or listener generation. | Unresolved |
| `region_approved` | **Region** | Confirm the serving Google Cloud / Gemini API region (`LYRIA_LOCATION` / API endpoint) and any EEA/UK/Switzerland cross-border transfer safeguards for pilot testers and fixture recordings. | Unresolved |
| `processing_scope_approved` | **Processing** | Confirm processing is limited to the approved `lyria-4` provider and `accompaniment_edit` operation on short (`<= 30s`, `<= 10 MiB`), verified human instrumental internal fixtures with no third-party material, vocals, or speech (or, for the offline benchmark only, the evaluation fixtures of §3a), and zero silent fallback to other providers. | Unresolved |
| `retention_policy_confirmed` | **Retention** | Confirm upstream prompt/audio retention windows (zero training retention and bounded abuse-monitoring logs under Paid Services terms) and local draft/quarantine retention limits. | Unresolved |
| `deletion_flow_verified` | **Deletion** | Verify that grant revocation (`revokedAt`), account erasure, or fixture removal immediately blocks further transfer/audition and deletes or quarantines associated pilot artifacts and upstream/local references. | Unresolved |

## 3. Source Recording and Grant Rules

An ordinary remix license (`RemixLicense` / stem purchase) or artist-wide
default (`Artist.remixConsent = "allowed"`, `Artist.aiSourceUse = "allowed"`)
**never** authorizes sending audio to Google.

Every pilot operation requires a matching row in `LyriaPilotSourceGrant` keyed by
`(trackId, sourceVersion, provider, operation)` and evaluated server-side by
`Lyria4PilotEligibilityService`:

1. **Approved internal instrumental fixture:** `internalFixture` must be `true`.
2. **Version-specific scope:** `grant.sourceVersion` and the requested source
   version must equal `Track.activeAudioRevision`, and all selected stems must be
   current (`isCurrent = true`) with matching `audioRevision`. Any upload
   replacement or stale revision is denied (`source_version_unapproved`).
3. **Provider & operation scope:** Exact match on `provider = "lyria-4"` and
   `operation = "accompaniment_edit"`.
4. **No third-party material, vocals, or speech:**
   - `TrackComposition.coverOrSamples` must be `false` and `grant.containsThirdParty` must be `false`.
   - `TrackDescriptor.vocal` must be `"instrumental"` (denies `"vocals"`, `"mixed"`, `"speech"`, or missing/unverified descriptors), `selectedStemTypes` must exclude `"vocals"`, `grant.containsVocals` must be `false`, and `grant.containsSpeech` / runtime speech flags must be `false`.
   - `Track.aiDisclosureLevel` must not be `ALL` (no fully AI-generated source).
5. **Rights & artist preference:** `Track.contentStatus === "clean"`, `rightsRoute` in `STANDARD_ESCROW | TRUSTED_FAST_PATH`, and neither `Artist.remixConsent` nor `Artist.aiSourceUse` is `"disabled"`.
6. **Allowlisted caller & non-revoked consent:** `grant.revokedAt === null` and `callerUserId` is present in `grant.authorizedUserIds`.
7. **Audio-reference input bounds:** Selection duration in `(0, 30]` seconds and payload in `(0, 10 MiB]`.

## 3a. Evaluation fixtures for the offline benchmark (amended 2026-12-16)

The #2982 benchmark runs outside the product, against the transport directly,
with no account, catalog track or customer audio involved. No first-party
instrumental recordings exist, so the owner approved two kinds of fixture for
the benchmark only:

1. **Public-domain dedicated recordings.** Instrumental recordings whose
   performer released the recording itself under CC0 (not merely an old
   composition). Each file's source page, performer, licence and download date
   are recorded next to the audio before use.
2. **Locally rendered pieces.** Short instrumental pieces written for the trial
   and rendered with a software synthesizer. They test plumbing and timing, not
   human feel, and are reported separately from group 1.

Still excluded: vocals, speech, catalog tracks, customer uploads, fully
AI-generated sources, and anything under a licence narrower than CC0. Only a
clip of at most 30 seconds per fixture is sent. The grant rules of §3 for the
in-product trial are unchanged: a real account still needs a
`LyriaPilotSourceGrant` on an internal fixture.

## 4. Reusable Lifecycle Enforcement

`Lyria4PilotEligibilityService` exposes reusable checks for all five stages:

- `enqueue` (`checkEnqueue` / `assertEnqueue`)
- `dispatch` (`checkDispatch` / `assertDispatch` / `guardBeforeTransfer`)
- `completion` (`checkCompletion` / `assertCompletion`)
- `audition` (`checkAudition` / `assertAudition`)
- `subsequent_edit` (`checkSubsequentEdit` / `assertSubsequentEdit`)

`guardBeforeTransfer` enforces `assertDispatch` synchronously before invoking
any transport callback so denied or revoked requests trigger zero transfers.

## 5. Business Model Conformance

Vision-neutral infrastructure and safeguards supporting **ADR-BM-6 line 2,
Phase 2** (creator tools). Preserves **ADR-BM-4** (artist-first split untouched,
no listener-subsidized payouts) and **ADR-BM-5** (no public distribution,
commerce, price changes, or spend authorization).
