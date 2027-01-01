# Artist Identity — Credited Artist vs Manager Account

- **Status:** `partial` (Phase A shipped; Phase B tracked in
  [#1492](https://github.com/akoita/resonate/issues/1492))
- **Audience:** listeners, artists, backend/frontend developers, data/analytics
  developers
- **Vision label:** `vision:keep` — trust/quality, no fee/split/payout impact
  (ADR-BM-4 untouched).

## Two distinct concepts

Resonate deliberately separates two things that surfaces kept conflating:

1. **The artist-manager account** — the `Artist` row that uploaded/owns a
   release. Its `displayName` (e.g. "Bouba", "proof") is an *account label*:
   often a manager, label, or uploader handle. It is the right identity for
   ownership, authority, and managed-catalog views.

2. **The credited artist** — the real artist a track/release is *by*. It lives
   in main-role `ReleaseArtistCredit` rows, then the free-text
   `Release.primaryArtist`, and (as a per-track scalar override) `Track.artist`.
   It is the right identity for **public discovery display and ranking**.

Discovery and public surfaces must show and rank concept #2, never falling back
to concept #1's account label unless nothing better exists. Multiple surfaces
regressed into showing the uploader account's `Artist.displayName` where the
credited release artist belongs (see [#1419](https://github.com/akoita/resonate/issues/1419),
[#1492](https://github.com/akoita/resonate/issues/1492)).

## The canonical rule

One resolution rule, resolved first-non-empty-wins:

```
trackArtist → joined main-role credits → primaryArtist → accountDisplayName → null
```

- **Backend:** `resolveCreditedArtistName(...)`,
  `normalizeCreditName(...)`, and `MAIN_ARTIST_CREDIT_ROLES` in
  [`backend/src/modules/shared/artist_attribution.ts`](../../backend/src/modules/shared/artist_attribution.ts).
  Every discovery/serializer surface routes through it instead of re-inlining an
  `a || b || c` chain. Callers that need a visible fallback apply their own
  `"Unknown Artist"` on `null`.
- **Frontend:** `getArtistName` in
  [`web/src/lib/catalogDisplay.ts`](../../web/src/lib/catalogDisplay.ts) is the
  counterpart rule for release objects; keep the two in step. Displayed-name →
  profile linking uses `artistCreditHref` / `catalogArtistHref` in
  [`web/src/lib/artistRoutes.ts`](../../web/src/lib/artistRoutes.ts) so a
  free-text credit never mis-links to the uploader's profile. The same helper
  sends unresolved credits to `/catalog/artists/<credited-name>` rather than
  fabricating an `/artist/<slug>` profile.

### Surfaces routed through the helper (Phase A)

`catalog-release-fields.ts` (`publicArtistCreditName`), `discovery-popularity.service.ts`
(Trending + Top Artists), `recommendations.service.ts`, `home-feed.service.ts`
(`new_from_artists` + `exploration` rails), `punchline-drop.service.ts`
(featured drops), `punchline-collect.service.ts` + `punchline-unlock.service.ts`
(collector/unlock inventory), and `agent_selector.service.ts` (AI DJ ranking
context).

Added in [#2849](https://github.com/akoita/resonate/issues/2849) so every
listener- and agent-facing surface gives the same answer: top-bar search
(releases and tracks), tracks saved from a playlist and the "Resonance" year
playlist, playback intent candidates (the play prompt), About this track (artist
note and intro credit), the stem storefront, the composition report, analytics
track metadata and the DJ learning fallback. Hide rules keep matching the
account label too (recommendation candidates, embedding seeds), so a hide is
never weaker. Assistant tool output moved to the same resolver in
[#2848](https://github.com/akoita/resonate/pull/2848).

Intentionally **not** routed (account-anchored on purpose): community
rooms/cohorts, playlist owner display name, and remix-project creation defaults.

## Credited IDs in Top Artists (Phase B)

`GET /catalog/top-artists` rolls engagement up by credited `Artist.id` from
main-role release credits. This keeps two same-name artists separate and keeps
the uploader's manager identity out of public rankings.

- `ReleaseArtistCredit.identityStatus` records whether an ID was explicitly
  selected, newly created, inferred from a unique name, or is ambiguous. The
  migration marks legacy name collisions, mismatches, and manager-profile
  links ambiguous without
  rewriting their links. An operator repairs a flagged credit by sending its
  exact `artistId` and a review note to
  `PATCH /catalog/credits/:creditId/identity`. The credit becomes `reviewed`;
  review time, reviewer ID, and note stay private. Release credit edits replace
  the credit and require a new review if the association becomes ambiguous again.
- Same-name profiles that were created from a credit name alone and that
  nobody has claimed are treated as one artist: a credit by that name reuses the
  oldest such profile and is `inferred`, and no further duplicate is created. A
  name stays `ambiguous` (operator review) when a manager account or a claimed
  profile shares it, or when its unclaimed profiles carry different reference
  identifiers; the credit then still reuses the oldest unclaimed profile. A
  migration repointed existing ambiguous credits that meet the one-artist rule;
  the duplicate profile rows are kept.
- `refresh()` writes only resolved credited IDs to `ArtistEngagement.artistId`.
  Ambiguous credits remain visible on tracks but do not acquire someone else's
  engagement. Old name-keyed serving rows are cleared by the migration and
  rebuilt from source listening events.
- `getTopArtists()` hydrates the ranked profile directly by ID. Catalog and
  Library links use the same resolution status; an ambiguous credit opens its
  name-based catalog page without asserting a profile identity.

## Public profiles, catalog credits, and the local library

An account manager's own `/artist/<id>` page (`profileType: "manager"`) is
labelled **Account manager**, not Artist: no Follow, DJ, Shows or
discography, since credits never point at a manager profile. Home's Jump back
in remembers only credited profiles (`isCreditedArtistProfile` in
`web/src/lib/artistRoutes.ts`) and drops stored entries without a credited
type; recent plays take their artist id from `resolveCreditedArtistId`
([#2858](https://github.com/akoita/resonate/issues/2858)).

The three destinations communicate different identity guarantees:

- `/artist/<profile-id>` is a managed Resonate profile backed by a stable id.
- `/catalog/artists/<credited-name>` groups public releases by an unresolved or
  unclaimed credit without implying profile ownership.
- `/library/artists/<artist-name>` and Library album query links are private
  groupings from the listener's saved or device-local metadata.

`web/src/lib/artistRoutes.ts` owns these builders, including public release and
local album destinations. A missing `/artist/<id>` no longer renders an empty
profile: a resolvable legacy name redirects using public catalog evidence, and
an unresolved value renders an explicit not-found state. The compact Player
also preserves source scope: catalog-backed tracks open the public catalog
credit, while device-local tracks open the local Library grouping.

### Moving between the catalog and My Library

The catalog and My Library remain separate scopes, but related pages provide a
way across when the relationship is trustworthy:

- Saved catalog tracks are enriched from their stable catalog track id with the
  authoritative release id and credited-artist id. Library album pages can then
  link to the exact public release, and Library artist pages can link to the
  exact managed profile only when every grouped track agrees on one credited
  identity.
- A mixed or device-only Library artist never claims a managed identity from a
  matching display name. Its fallback action opens the name-based catalog-credit
  page instead.
- Public artist and catalog-credit pages offer **Open in My Library** only when
  the signed-in listener has the corresponding grouping. A saved public release
  changes its **Save** action to **In your library**, which opens it there.

Library tabs and details are URL-driven. Artist details have one canonical
`/library/artists/<artist-name>` implementation, while album details retain the
Library query route and include a release id when catalog evidence exists. Back
actions name and target their parent list instead of depending on browser
history. Scope labels use **My Library** for private groupings and **Resonate
Catalog/Profile** for public resources. Public and Library artist pages expose
the same Play and Queue artist pattern when tracks are available. The public page
puts Follow beside Play and opens with the artist's first five tracks, headed
**Popular** only when current listening data ranks at least one of them (#3029).

[#1450](https://github.com/akoita/resonate/issues/1450)'s warehouse marts use
the same credited ID key so the serving contract stays consistent. They take a
track's ids from its most recent stamped engagement event, so a corrected credit
re-credits earlier listens once the track is played again
([#2638](https://github.com/akoita/resonate/issues/2638); see
[Discovery popularity](discovery_popularity.md)).

## Creation-time laundering (and the fix)

Resolution rules can't help when the DATA is poisoned at creation time. Two
paths used to write the manager account's name into `Release.primaryArtist`:

- **Old upload-form behavior:** `/artist/upload` prefilled the Primary-artist
  field with the account's `displayName`, and the file-metadata autofill ranked
  that account name ABOVE the audio file's embedded artist tag. Artists tabbing
  past the field shipped releases credited to "Bouba"/"proof".
- **Backend default:** `createRelease` still defaults `primaryArtist` to
  `artist.displayName` when the caller omits it (`catalog.service.ts`). The
  upload form requires the field, so this only affects direct API callers; the
  default is retained for now and noted here so Phase B can revisit it.

**New upload behavior (#1492):** the form prefills the credited artist only
when the fetched profile is self-managed (`profileType` present and not
`"manager"`); manager accounts get an empty field with the placeholder
"Credited artist — e.g. The Game" and help text explaining the credit is the
artist on the music, not the account name. The audio file's embedded artist tag
now outranks any account label in the metadata autofill. The existing required
validation is unchanged.

**Owner correction flow:** already-poisoned releases can be fixed post-hoc.
`PATCH /catalog/releases/:id` now accepts `primaryArtist` (trimmed, non-empty,
max 200 chars) and is owner-scoped — the service verifies
`release.artist.userId` matches the caller (403 otherwise; previously this
endpoint had NO ownership check). On the release page, owners see a pencil
affordance next to the displayed artist name (hidden for non-owners) that opens
an inline input with save/cancel, wired to `updateRelease(token, releaseId,
{ primaryArtist })` in `web/src/lib/api.ts`.

## Regression guard

This bug class regressed repeatedly, so a fast unit test defends it:
[`backend/src/tests/artist_attribution.spec.ts`](../../backend/src/tests/artist_attribution.spec.ts)
covers the resolution order **and** source-scans the routed serializer files —
asserting they import `resolveCreditedArtistName` and no longer inline the raw
`|| …artist?.displayName` account fallback.

A second, repository-wide guard,
[`backend/src/tests/credited_artist_guard.spec.ts`](../../backend/src/tests/credited_artist_guard.spec.ts)
(#2849), scans every backend module and fails when code reads
`release.artist.displayName` outside a resolver call (`accountDisplayName:`).
Screens that mean the account (admin review, duplicate checks, analytics'
separate manager field) are listed with a reason, and a listed file that no
longer reads the label fails too. The credits graph is the source of truth for
"who made this"; free-text fields (`primaryArtist`, `Track.artist`) are inputs
to it, never shown on their own.

## How to test

- Backend unit: `cd backend && npx jest --testPathPattern='artist_attribution'`
- Discovery integration:
  `cd backend && npx jest --runInBand --forceExit --config jest.integration.config.js --testPathPattern='discovery-popularity'`
- Owner correction (ownership + validation):
  `cd backend && npx jest --runInBand --forceExit --config jest.integration.config.js --testPathPattern='catalog.integration'`
- Frontend rail: `cd web && npx vitest run PopularityRails`
- Frontend destinations: `cd web && npx vitest run src/lib/artistRoutes.test.ts`

## References

- Issue: [#1492](https://github.com/akoita/resonate/issues/1492) (Phase A here,
  Phase B stable ids)
- Related: [#1419](https://github.com/akoita/resonate/issues/1419) (artist links),
  [#1451](https://github.com/akoita/resonate/issues/1451) (True Trending & Top
  Artists), [#1450](https://github.com/akoita/resonate/issues/1450) (warehouse
  marts), [#1820](https://github.com/akoita/resonate/issues/1820) (destination
  consistency)
- Code: `backend/src/modules/shared/artist_attribution.ts`,
  `web/src/lib/catalogDisplay.ts`, `web/src/lib/artistRoutes.ts`
