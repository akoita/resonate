---
title: "AI Music Integrity"
status: partial
owner: "@akoita"
issue: "https://github.com/akoita/resonate/issues/1336"
---

# AI Music Integrity

Track-level AI disclosure and promotion rules that let artists describe how AI
contributed to a recording and let listeners interpret that contribution
consistently across Resonate.

- **Revenue line / phase:** `vision:core` trust infrastructure supporting
  revenue line (3), marketplace take-rate, and the cross-phase AI Music
  Integrity program. This slice does not add or change a fee, split, price, or
  payout amount.
- **Status:** `partial`. The #1336 disclosure and promotion-policy slice is
  implemented. Detection, enforcement, appeals, portable
  provenance credentials, and XML exchange remain explicitly deferred.

## Who it's for

- **Artists and producers** declaring AI involvement when they upload music.
- **Listeners** deciding what to play, save, collect, license, or buy.
- **Backend, frontend, and agent developers** consuming one normalized
  disclosure contract and applying the same promotion rule.
- **Operators and trust reviewers** who need declarations kept separate from
  later detection or enforcement decisions.

## Disclosure model

The source of truth belongs to each track. Its three artist-facing choices map
to the DDEX ERN `SoundRecording.ContainsAI` vocabulary:

| Artist choice | Stored level | DDEX `ContainsAI` | Meaning |
| --- | --- | --- | --- |
| Human-made | `NONE` | `None` | No AI contribution is declared. |
| AI-assisted | `PARTLY` | `Partly` | AI contributed to part of the track. At least one affected facet is required. |
| Fully AI-generated | `ALL` | `All` | The recording is declared fully AI-generated. |

AI-assisted facets cover vocals, instruments, composition/lyrics, production,
and post-production. They describe the declared contribution; they are not a
detector score or a moderation verdict.

Legacy or incomplete records use `UNDECLARED`. Resonate does not translate
that state into DDEX and never presents it as verified human-made. A release
summary is derived from its tracks, so mixed releases do not overwrite the
more precise track-level declarations.

The shape aligns with DDEX ERN 4.3.x `ContainsAI` and `AiContribution`
semantics, but this slice does **not** implement general-purpose DDEX XML import
or export.

## Artist workflow

On `/artist/upload`, the intended completed flow requires one declaration for
every new track. Artists can apply one level to every track and then adjust
individual tracks. AI-assisted tracks require at least one contribution facet.
The choice and its listener-facing consequences appear before publication.

Known Resonate-native generation records `ALL` with a `resonate_native` source
automatically, instead of asking an artist to self-declare provenance already
known by the platform. Published Remix Studio work derives its level from its
grounding mode and records a `remix_derived` source. Other new uploads record
the artist declaration. Existing records without reliable provenance remain
`UNDECLARED` after migration, except releases whose human origin is publicly
established, which an operator-reviewed batch can attest (see
[Catalog attestation](#catalog-attestation-2252)).

Owners may correct a declaration before publication. Post-publication changes
must be explicit and auditable rather than silently replacing the earlier
statement.

## Catalog attestation (#2252)

[#1336 decision 3](../issue-1336-implementation-plan.md) backfilled legacy
records to `UNDECLARED` because their provenance was unknown. Much of the
catalog is well-known recordings by established artists, many released long
before generative music AI existed, whose human origin is public knowledge.
For those, the "AI disclosure unavailable" pill is wrong and casts doubt on the
human artists behind them.

**Amended legacy rule.** Records without reliable provenance still backfill to
`UNDECLARED`, not `NONE`, **except** tracks of releases whose human origin is
publicly established. A one-off, operator-reviewed batch moves those tracks to
`NONE` with the distinct source **`catalog_attestation`**. Unknown or
unverifiable origins stay `UNDECLARED`: Resonate does not take responsibility
for authenticating origins it cannot establish from public knowledge.

This is a platform attestation, not an artist self-declaration. It is stored
with its own source so the declaration stays truthful about who made it, and
listeners see wording to match: where the Human-made badge is shown its tooltip
reads "Resonate identified this recording as a published human-made work".
`NONE` badges are hidden by default, so the "AI disclosure unavailable" pill
simply disappears for attested tracks. Promotion is unchanged (`NONE` and
`UNDECLARED` are both promotion-eligible) and so is payout eligibility.

### Evidence criteria

Signals only **propose**; a person decides. The report script
(`classifyAttestationCandidate`) places every release that has an `UNDECLARED`
track in exactly one bucket:

| Bucket | Rule |
| --- | --- |
| `excluded` | Release type `ai_generated` or `remix`; any track with `generationMetadata`; no `UNDECLARED` + `migration` track; or no signal at all. |
| `needs_review` | Some signal exists but a conflicting signal exists (release date or ISRC year on or after the cutoff), the release mixes `UNDECLARED` tracks with tracks declared at another level or source, or only one category of evidence is present. |
| `proposed` | Date evidence **and** provenance evidence, with nothing conflicting. |

- **Date evidence:** `Release.releaseDate` strictly before the cutoff
  `GENERATIVE_AI_ERA_CUTOFF` (2023-01-01), or every `Track.isrc` year of
  reference before it (at least one valid ISRC).
- **Provenance evidence** (#2258), any one of:
  - a known label (non-empty and not a self-release placeholder such as
    "independent");
  - **stored artist ids**: the MusicBrainz artist id (and Wikidata QID) that
    artist enrichment matched, persisted on the `Artist` row with a match
    confidence and match time, signal code `artist_external_id`. Only `high`
    (display name equals the matched name) and `medium` (one name is a
    whole-word run of the other) matches count; a `low` match, or a missing or
    malformed id, does not;
  - **fallback**, used only when the artist has no usable stored ids: an
    artist profile pointing at MusicBrainz / Wikidata / Wikimedia Commons hosts
    (signal code `artist_external_reference`). An artist never emits both
    signals; stored ids win.
- A date alone or a label alone never proposes: anyone can type a release date.
- Limits: the ids are written when an artist manager or `PROFILE_EDIT` grantee
  loads enrichment suggestions for a MusicBrainz candidate they selected
  (`ArtistService.recordEnrichmentMatch`), so they are a public reference
  match, not proof of identity or ownership; the confidence only compares the
  profile name with the matched record. There is no forced backfill: artists
  who have not run enrichment since #2258 keep only the URL-host fallback until
  they do. An ISRC year shows the recording existed then, not who uploaded it.
  Review the report before trusting any bucket. The report `rulesVersion` is
  `2258-v1`.

The apply step does not trust the report or the manifest alone. It re-checks,
per track and again inside the write, that the track is `UNDECLARED` with source
`migration`, has no `generationMetadata`, and that its release is in the
manifest and is not `ai_generated` or `remix`. The report excludes a whole
release when any track has `generationMetadata`; the apply guard is per track,
so a manifest that names such a release still never touches the generated
track.

### Application runbook

Environment wiring, credentials, and when to run it belong to the deployment
repository; this is the application procedure. Both scripts need only a
database URL and run in the backend image (`:prod` npm variants use `dist/`).

1. **Report (read-only).**
   `npm run catalog:report-attestation-candidates -- --out report.json`
   prints the bucket counts and reason tallies and writes the full JSON
   (signals per release, plus a `manifestDraft` of the proposed ids) with
   owner-only permissions. `--json` prints the full JSON to stdout instead.
2. **Review.** A person reads the report and writes the manifest: a JSON array
   of release ids (or `{ "releaseIds": [...] }`, the `manifestDraft` shape)
   containing only releases they approve, including any `needs_review` release
   they have verified from public sources. The manifest is an input for one
   environment and is never committed.
3. **Dry run (default).**
   `npm run catalog:apply-attestation -- --manifest manifest.json`
   writes nothing and prints how many tracks would change and which manifest
   entries fail a guard and why.
4. **Apply.**
   `npm run catalog:apply-attestation -- --manifest manifest.json --apply`
   sets `NONE`, empty facets, source `catalog_attestation`, the current
   disclosure schema version, and `aiDeclaredAt = now()` on each eligible
   track, then emits one `catalog.ai_disclosure_recorded` analytics event per
   changed track (identifiers, level, source). Re-running it is a no-op.

The analytics event bridge drops empty arrays, so attested events carry no
`facets` key.

### Reversal and correction

Attested rows are identified by source. The inverse statement returns them to
the legacy state (tracks an artist has since corrected carry source `artist`
and are not matched):

```sql
UPDATE "Track"
SET "aiDisclosureLevel" = 'UNDECLARED',
    "aiDisclosureSource" = 'migration',
    "aiDisclosureVersion" = NULL,
    "aiDeclaredAt" = NULL
WHERE "aiDisclosureLevel" = 'NONE'
  AND "aiDisclosureSource" = 'catalog_attestation';
```

An artist who claims a track can still correct its declaration through the
existing auditable post-publication path, which records source `artist`.

### No new `UNDECLARED` writers

Every track-creation path writes an explicit declaration (#2257 closed the last
three):

- multipart ingestion (`stems.uploaded`) and `createRelease` require one
  (`normalizeAiDisclosureInput` rejects a missing or `undeclared` input);
- native generation records `ALL` / `resonate_native`, and Remix Studio publish
  records a derived level / `remix_derived`;
- the `stems.processed` handler never creates a track. The event carries no
  disclosure and its production producer (the Demucs stem-result subscriber)
  does not have one, so the handler only updates tracks that `stems.uploaded`
  or `createRelease` already created. An event naming a track that does not
  exist is rejected atomically (logged as `Rejecting stems.processed ...`, the
  release is left unchanged) instead of upserting an `UNDECLARED` /
  `migration` row;
- the dev seed (`prisma/seed.ts`) and the privacy-harness fixture
  (`src/scripts/governance_validation.ts`) declare `NONE` / `artist`
  explicitly.

Test-only fixtures under `src/tests/*.integration.spec.ts` are out of scope.
`catalog.integration.spec.ts` covers the `stems.processed` rule against real
Postgres. The only remaining `UNDECLARED` rows are legacy records and
releases the attestation batch has not (or could not) classify.

## Listener and promotion behavior

Listener-safe badges distinguish **AI-assisted**, **AI-generated**, and
**AI disclosure unavailable** on the primary catalog, release, player, artist
catalog, and marketplace surfaces. Public responses expose the normalized
disclosure, not generation prompts or raw provider metadata.

Tracks declared `ALL` are excluded from surfaces that promote work as human-
artist discovery:

- personalized recommendations and home-feed promotional rails;
- AI DJ and agent catalog candidates;
- Trending rankings;
- engagement used to rank Top Artists.

Browsing lists leave them out by default too. `GET /catalog/published`, which
feeds Home and `/catalog` (releases, artists and stems), drops a release when
every one of its tracks is `ALL`; a mixed release stays. A signed-in listener
can turn on **Show AI-generated music** in Settings → Taste memory
(`ListenerTasteMemorySettings.showAiGeneratedMusic`, default off) to list them.
The choice affects those lists only, never the promotional surfaces above. A
visitor always gets the default. The same route with `primaryArtist` stays
complete, because the listener went to that artist's page, and management forms
(the show campaign form) pass `includeAiGenerated=true` to pick from every
artist. Releases whose recorded source is Resonate's own generation tools are
left out too, even when a legacy copy's tracks are still `UNDECLARED`.

This promotion rule is not a delisting. Fully AI-generated tracks remain
available through search, artist pages, owned playlists, release links and
playback. Since 2026-12-05 they are also never paid (see
[Never paid](#never-paid-fully-ai-generated-music)). `PARTLY` tracks remain
promotion-eligible with disclosure.
`UNDECLARED` legacy tracks remain available and honestly labeled while the
migration and later integrity work continue.

## Never paid: fully AI-generated music

The [ADR-BM-5 amendment of 2026-12-05](../strategy/business-model-phase0-decisions.md#adr-bm-5-amendment--fully-ai-generated-music-is-never-paid-2026-12-05)
makes AI disclosure an input to monetization. Music generated from a prompt is
a hobby and a personal creation tool on Resonate, not a competitor to human
craft:

| Level | Earns money? |
| --- | --- |
| Human-made (`NONE`), legacy (`UNDECLARED`) | Yes, under the usual payout rules. |
| AI-assisted (`PARTLY`) | Yes. Human work where AI helped with a part, including remixes built on licensed human stems (source share per ADR-LD-1). |
| Fully AI-generated (`ALL`) | **Never.** No marketplace mint or listing, no agent purchase, no paid licence, no listener payout. |

- Resonate earns from the AI **tools** (generation credits, ADR-BM-3), never
  from generated music.
- An artist can still sell licences of their own human-made work to people
  who then use AI on it; that money goes to the human whose work was used.
- The policy is `isEarningEligible` in
  `backend/src/modules/catalog/ai-disclosure.policy.ts`. Refusals use the
  stable code `fully_ai_not_paid` (`FULLY_AI_NOT_PAID_REFUSAL`) at:
  marketplace mint authorization
  (`backend/src/modules/contracts/mint-authorization.service.ts`), stem
  pricing writes (`backend/src/modules/pricing/stem-pricing.service.ts`), and
  agent stem purchases over x402 (`x402.middleware.ts`, and the stem quote in
  `x402.controller.ts`). Crate quotes need a marketplace listing, so fully
  AI-generated tracks no longer reach them.
- A purchase already settled stays honoured: buyers keep what they bought.
- Contract indexing (#2884): the marketplace contract cannot read a track's
  AI disclosure, so the `Listed` handler in
  `backend/src/modules/contracts/contracts.service.ts` stores a new on-chain
  listing of a fully AI-generated track with status `refused` (and
  `cancelledAt`) instead of `active`, through `indexedListingStatus` in
  `listing-lifecycle.ts`. Orphan listings linked to their stem later get the
  same check. A refused listing reads as `cancelled` to its seller, is never
  purchasable, and cannot be relisted.
- Public listings (`GET /api/metadata/listings`) leave out every listing of a
  fully AI-generated track, including listings indexed before this rule, so
  Browse stems and the stem page never offer them. The rows stay in the
  database; the on-chain listings themselves are not cancelled.
- Web (#2884): the release page shows the track as "Not for sale" instead of
  its mint and list controls and leaves it out of stem pricing; the stem page
  hides Buy, List for Sale and tier prices (token metadata now carries
  `properties.ai_disclosure_level`); the Library hides Resell Stem. The helper
  is `web/src/lib/fullyAiNotForSale.ts`.

Generation tools are open to listeners without an artist profile (#3000); see
[AI Music Generation](ai_music_generation.md#who-can-use-it).

Not yet done (tracked in #2884): the creator tier price for AI tools, cancelling
on-chain listings minted before this rule (they are hidden, not cancelled),
Listener Pro allocation, and a declaration dispute path for a track wrongly
declared as human-made.

## Payout boundary

Issue #1336 does not change payout eligibility. The separately shipped
[Payout Eligibility Gating](payout_eligibility.md) remains the authority for
Shows beneficiaries and marketplace mint destinations: human verification,
rights review, payout release, and rights restrictions are evaluated
independently from this disclosure and promotion slice.

## Main surfaces and code

- UI: `/artist/upload`, catalog/home cards, release detail, player, artist
  catalog, and marketplace/listing views.
- Normalized policy:
  `backend/src/modules/catalog/ai-disclosure.policy.ts`.
- Persistence: `Track.aiDisclosureLevel`, contribution facets, declaration
  source/version, and declaration timestamp in `backend/prisma/schema.prisma`.
- Catalog write/read paths:
  `backend/src/modules/catalog/catalog.controller.ts` and
  `backend/src/modules/catalog/catalog.service.ts`.
- Native provenance: `backend/src/modules/generation/generation.service.ts`
  and `backend/src/modules/remix/remix-project.service.ts`.
- Catalog attestation (#2252):
  `backend/src/modules/catalog/ai-disclosure-attestation.ts` (classification
  and apply logic), reading the enrichment ids stored by
  `backend/src/modules/artist/artist-external-ids.ts` (#2258: confidence
  rules and stored-id signal; schema columns `Artist.musicbrainzArtistId`,
  `wikidataQid`, `externalIdMatchConfidence`, `externalIdMatchedAt`), with thin
  operator scripts
  `backend/src/scripts/report_ai_disclosure_attestation_candidates.ts` and
  `backend/src/scripts/apply_ai_disclosure_attestation.ts`.
- Promotion consumers: recommendation, home-feed, agent selector/tool registry,
  and discovery-popularity services.
- Web contract and badge: `web/src/lib/api.ts` and
  `web/src/components/content/AiDisclosureBadge.tsx`.
- Analytics event: `catalog.ai_disclosure_recorded`, containing identifiers,
  level, source, and facet codes only—never prompts or free text.
- No new environment variables are introduced by this slice or by the
  attestation scripts.

## How to verify

Focused validation should cover:

- DDEX mapping, facet validation, mixed-release summaries, and promotion
  eligibility in `backend/src/tests/ai-disclosure.policy.spec.ts`;
- required upload declarations, native/remix provenance, honest legacy state,
  public response redaction, and direct catalog/marketplace availability;
- the default browsing filter, the opt-in and the artist-page exception in
  `backend/src/tests/catalog_ai_browse.integration.spec.ts`;
- exclusion of `ALL` from recommendations, AI DJ, Trending, and Top Artists;
- continued promotion eligibility and labels for `PARTLY`;
- upload controls and shared badge copy in web tests;
- User Guide integrity in `web/src/lib/help/help.test.ts`;
- catalog attestation classification, manifest and argument parsing in
  `backend/src/tests/ai-disclosure-attestation.spec.ts`, and report bucketing,
  apply guards, idempotence, dry run, the analytics audit trail, and the public
  catalog response for attested tracks in
  `backend/src/tests/ai-disclosure-attestation.integration.spec.ts`;
- stored artist ids (#2258): the confidence rules and stored-id signal in
  `backend/src/tests/artist-external-ids.spec.ts`, the report preferring stored
  ids with the URL-host fallback in the two attestation specs above, and
  enrichment writing the ids, confidence and match time in
  `backend/src/tests/artist-enrichment.integration.spec.ts`;
- attested versus unattested badge and tooltip wording in
  `web/src/components/content/AiDisclosureBadge.test.tsx`.

The exact focused commands are maintained in the
[#1336 implementation plan](../issue-1336-implementation-plan.md).

## Remaining work

Tracked by the [AI Music Integrity epic
#1164](https://github.com/akoita/resonate/issues/1164) and linked issues:

- classifier/detector selection, confidence, model versions, re-scans, and
  mismatch handling ([#347](https://github.com/akoita/resonate/issues/347));
- sanctions, demonetization, delisting, moderation queues, and appeal flows
  ([#1164](https://github.com/akoita/resonate/issues/1164),
  [#404](https://github.com/akoita/resonate/issues/404));
- C2PA and on-chain generation credentials
  ([#349](https://github.com/akoita/resonate/issues/349));
- uploader-proven human origin for unknown or independent releases (linked
  artist identity, project files/stems, session evidence, or third-party
  verification), planned separately under the epic;
- general-purpose DDEX XML import/export;
- the creator-tier price, and removal of
  marketplace listings minted before the 2026-12-05 never-paid rule.

## References

- [Issue #1336](https://github.com/akoita/resonate/issues/1336)
- [Issue #2252](https://github.com/akoita/resonate/issues/2252) (catalog attestation)
- [Issue #2258](https://github.com/akoita/resonate/issues/2258) (stored artist ids for the attestation signal)
- [Implementation plan](../issue-1336-implementation-plan.md)
- [DDEX ERN 4.3.1 SoundRecording data dictionary](https://service.ddex.net/dd/DD-ERN-431/dd/ern_SoundRecording.html)
- [DDEX ERN 4.3.1 Contributor data dictionary](https://service.ddex.net/dd/DD-ERN-431/dd/ern_Contributor.html)
- [Business Model Phase 0 decisions](../strategy/business-model-phase0-decisions.md)
