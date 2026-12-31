---
title: "AI Music Generation"
status: implemented
owner: "@akoita"
---

# AI Music Generation

## Status

`implemented`

## Audience

Listeners and artists alike (#3000) use this to generate Lyria-backed tracks
from prompts, publish them to their library, send them into Demucs processing, and inspect the resulting
release in the catalog. Developers and agents use the generation API as the
durable system-of-record for generated-track provenance.

## Value

Resonate creates the audio, stores the generated track metadata, and records
system provenance for the resulting release. AI-generated releases do not ask
the artist to submit manual proof-of-control evidence for marketplace rights:
the platform already knows the generation provider, prompt, job, timestamp, and
track origin.

Generated music is a hobby and personal creation tool, never a paid product
(ADR-BM-5 amendment, 2026-12-05). A generated track is recorded as *Fully
AI-generated*, so it can be kept, played, shared and published with its
label, but it is never minted, sold, licensed for a fee or paid out, and it
is not promoted as human-artist work. Resonate earns from the tool itself
(generation credits, ADR-BM-3), not from the music it makes. See
[AI Music Integrity: Never paid](ai_music_integrity.md#never-paid-fully-ai-generated-music).
System provenance still records the release's rights route, but the
never-paid rule refuses every sale path before that route is consulted.

## How To Use

- UI: `/create`, last of the shared sidebar entries for every account while the
  `aiGeneration` surface is on. No artist profile is needed.
- The first time, confirm being 18 or older (see [Who can use it](#who-can-use-it)).
- Check the live credit quote and generate a track from a prompt and duration (`30s` up to `5 min`).
- Inspect the parsed timestamped song plan, select a section or the whole track, and branch new versions with an explicit per-edit quote while keeping saved-version replay free (`$0.00`).
- Every initial track and iterative edit remains labeled `Fully AI-generated` (`ALL`, not for sale); existing `lyria-002` and `lyria-3-pro-preview` tracks remain playable.
- Use "Save to Library" to publish metadata and save any selected version.
- Use "Send to Demucs" to publish metadata and start stem processing.
- Open the release page to inspect rights status, provenance, stems, and
  marketplace readiness.

## Who can use it

- Every signed-in adult. `User.adultConfirmedAt` records a one-time "I am 18 or
  older" confirmation, asked of listeners and artists before their first
  generation. `AdultConfirmedGuard` refuses `quote`, `create`, `complementary`
  and `artwork` with `403` and code `adult_confirmation_required` until then. The
  date is in the personal data export and is cleared by account erasure.
- Credits and limits are per account, so listeners and artists share one set of
  rules: same price, same starter credits, same hourly limit.
- A listener stays a listener. Their tracks hang on an `Artist` row with
  `profileType = "creator"` (`artist/creator-profile.ts`), which
  `GET /artists/me`, uploads, show campaigns, artist notices and artist search
  do not treat as an artist profile. Setting up an artist profile, or publishing
  a remix, turns the same row into a normal one and keeps the tracks.
- Listener tracks are `ALL` like any other generated track: labelled, never
  sold or paid, and out of recommendations, charts and default browsing.

## Surfaces

- `GET` / `POST /generation/adult-confirmation`
- `POST /generation/quote`
- `POST /generation/create`
- `GET /generation/:jobId/status`
- `GET /generation/tracks/:trackId/versions`
- Edit turns hand the provider back the parent audio part with the opaque continuation signature it returned, so untouched sections are kept rather than re-imagined from a reference. The signature is stored in object storage next to the audio (`continuationSignatureUri`), not in the track row. A missing signature degrades to an audio-reference refinement.
- Provider content blocks (prompt, or output and recitation checks reported on the candidate finish reason) fail the job on the first attempt, refund the credits, record no provider cost, and show a plain message without the provider's reason code.
- `GET /generation/mine`
- `PATCH /generation/:trackId/publish`
- `Release.type = "ai_generated"`
- `Track.generationMetadata`
- System rights provenance:
  - `Release.rightsSourceType = "ai_generation"`
  - approved `ReleaseRightsUpgradeRequest` from `system:ai-generation`
  - `RightsEvidence.kind = "rights_metadata"`
  - `RightsEvidence.verificationStatus = "system_generated"`

## Request Validation And Ownership

Request bodies are class-validator DTOs (`generation.dto.ts`) enforced by the
backend-wide `ValidationPipe` (#1888, `backend/src/config/validation.ts`). A body
that violates a declared constraint is rejected with `400 Bad Request` before any
credit is debited or job enqueued:

- `POST /generation/quote`: optional `durationSeconds`, `parentTrackId`,
  `targetSection` (`<= 120`), `editInstruction` (`<= 500`); returns model,
  quoted cost, remaining spendable credits, and `$0.00` saved-version replay indicator (#2990).
- `POST /generation/create`: `prompt` required, at most 1000 characters;
  `negativePrompt` at most 500; `seed` an integer in `0..2147483647`;
  `durationSeconds` one of `30`, `60`, `120`, `180`, `240`, `300` (a JSON number, not a
  string), matching the durations the credit meter prices; optional `parentTrackId`,
  `editInstruction` (`<= 500`), and `targetSection` (`<= 120`) for branching edits (#2990).
- `GET /generation/tracks/:trackId/versions`: owner-scoped version lineage (`v1`, `v2`, ...) with sanitized song plans (`continuationSignature` and `continuationSignatureUri` stripped server-side) and `aiDisclosureLevel: "ALL"`.
- `POST /generation/complementary`: `trackId` and `stemType` required.
- `PATCH /generation/:trackId/publish` (multipart): `title` and `artist`
  required, at most 100 characters; `genre` at most 50, `label` at most 100,
  `featuredArtists` at most 200. The `/create` UI applies matching input limits.

`artistId` on `POST /generation/create` is optional. When present it must be an
artist profile the caller owns (`hasArtistManagementAccess(..., "profile_owner")`)
or the request fails with `403` before any debit; when omitted, the job uses the
caller's own profile, or creates a creator profile for a listener. Internal agent flows call the service directly
and are not subject to this HTTP-boundary check.

## Realtime Generation Sessions

Google retired the upstream Live Music endpoint (`models/lyria-realtime-exp`), so
interactive Lyria RealTime sessions are disabled and fail closed across every
entry point (#2977; the original streaming mixer proposal in #348 stays separate):

- `LyriaRealtimeService.getAvailability()` / `isAvailable()` report
  `available: false` with `code: "REALTIME_UNAVAILABLE"` and
  `reason: "lyria_realtime_retired"`.
- `EventsGateway` refuses `realtime:start` as well as stale-client or
  reconnected `realtime:control`, `realtime:stop`, `realtime:record-start`, and
  `realtime:record-stop` requests with `realtime:error` (`code: "REALTIME_UNAVAILABLE"`,
  `reason: "lyria_realtime_retired"`, `retired: true`) and a clear explanation.
- `useLyriaRealtime` defaults to retired without opening a realtime socket,
  never dials another paid render as a fallback, and preserves manual stem mixing
  (`MixerConsole`), existing drafts, and any previously captured local recording
  across disconnects and reconnects.
- Retired realtime attempts never debit generation credits or strand reservations
  (and ownership/auth isolation from #1678 remains enforced for any simulated
  transport).

## Verification

- Realtime retirement & ownership (unit):
  `cd backend && npx jest --runInBand --no-cache src/modules/generation/lyria_realtime.service.spec.ts src/modules/shared/events.gateway.spec.ts`
- Realtime retirement (integration):
  `cd backend && npm run test:integration -- src/tests/lyria_realtime_retired.integration.spec.ts`
- Backend: `cd backend && npm run test -- generation.error_normalization.spec.ts generation.controller.spec.ts`
- Integration: `cd backend && npm run test:integration -- generation.integration.spec.ts`
- Frontend: `cd web && npx vitest run src/hooks/useLyriaRealtime.test.ts src/components/player/MixerConsole.test.tsx src/lib/help`
- Frontend rights onboarding: `cd web && npm run test:unit -- rightsOnboarding.test.ts`
