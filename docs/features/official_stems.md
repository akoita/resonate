---
title: "Official stems"
status: implemented
owner: "@akoita"
issue: 1976
---

# Official stems

## Status

`implemented` (Vision Sprint 42, [#1976](https://github.com/akoita/resonate/issues/1976),
decision ADR-TE-7 in [taste-engine-decisions.md](../strategy/taste-engine-decisions.md),
accepted 2026-10-24). Vision Sprint 43 ([#2379](https://github.com/akoita/resonate/issues/2379),
owner-approved 2026-10-24) allows partial packages and closes the test and guide
gaps, and an artist can withdraw an unminted official part (owner-approved
2026-11-01). Tuning the thresholds on real packages stays open in #2379
(data-gated, see [Known limits](#known-limits)). Revenue line: ADR-BM-6 Line 3, marketplace take-rate 10%,
phase 2. No fee, split or price changes; the artist still keeps at least 85%
(ADR-BM-4). The stem source is catalog metadata, not an on-chain field: no
contract changes.

## What it is for

A stem purchase sells a **license**; the audio file is how it is delivered.
Until now every stem was separated by Demucs (`htdemucs_6s`) from the uploaded
mix and delivered as MP3 320 kbps. DJ software separates any track on the DJ's
machine, so separated audio alone gives a professional little reason to pay.
Artists can now upload their own lossless parts, and every stem says where it
comes from wherever it is sold.

| Source | Label | Audio | Stored as | Sold as |
| --- | --- | --- | --- | --- |
| `official` | **Official** | The artist's own parts, aligned with the published mix | The uploaded WAV or FLAC, unchanged | Personal and Remix licences; the buyer receives the file |
| `separated` | **Separated (AI)** | Split from the mix by the ingestion worker; the model is recorded (`demucs-htdemucs-6s`, or `scnet-large` when the worker runs with `SEPARATION_MODEL=scnet_large`) | MP3 320 kbps, or FLAC when the worker runs with `STEM_OUTPUT_FORMAT=flac` | Remix licence only, without the file (#3134) |

The full-mix rows (`original`, remix `master`) are not stems a buyer licenses and
have no source.

## Who uses it

Artists (upload and price), DJs, producers and video creators (buy, filter),
agents (quote and receipt shapes), backend and frontend developers.

## Data model

`StemPurchase.deliversFile` (default `true`) records whether a sale delivers
the file (#3134, below). `Stem.source` (`StemSource`: `separated` | `official`, nullable) and
`Stem.separationModel` (text). Migration
`20261025150000_stem_source_official` backfills every existing stem whose type is
not `original` or `master` to `separated` with `demucs-htdemucs-6s`; those two
types keep a NULL source. New separated stems get `source = separated` and the
`modelVersion` of the `stems.processed` event; the stale-stem cleanup of a re-run
never deletes an official stem.

Official and separated stems of the same type coexist as separate rows with their
own `StemPricing`, listing and NFT, which is how the artist prices them
separately. There is no platform price floor.

## Upload

`POST /ingestion/releases/:releaseId/tracks/:trackId/official-stems` (JWT,
multipart, 5 requests a minute). One optional file field per stem type:
`vocals`, `drums`, `bass`, `guitar`, `piano`, `other`. A field outside that list is
refused (400), so the type is never guessed from a file name.

Who may upload (ADR-BM-5, same verification as the release):

- the account must manage the release's audio (`track_audio`: the owner or an
  accepted management grant), else **403** `official_stems_forbidden`;
- the release's rights route (strictest of release and track) must allow stem
  generation, else **403** `official_stems_rights_route` (a blocked or
  quarantined release takes no new stems; marketplace and payout gates are the
  release's, exactly as for separated stems);
- the release must be `ready` or `published`, or still `processing` with its
  first rights decision made (see [With the song](#with-the-song)), and not
  have an audio replacement pending (409).

A package is **any non-empty subset** of the six stem types (#2379): an artist who
has only the vocals and the bass uploads those two. Each part is judged on its
own, so one weak part never hides behind the others. Checks
(`official-stems.validation.ts`, measurements in `official-stems.audio.ts`); each
refusal is a 400 `official_stems_rejected` with `issues[]` of readable reasons,
one per problem and each naming its part (`stemType`), all reported at once:

| Check | Applies to | Rule |
| --- | --- | --- |
| Stem types | package | one of the six types, once each |
| Format | each part | WAV (PCM or float) or FLAC, read from the file header; lossy codecs inside WAV are refused |
| Sample rate | each part, package | 44.1, 48, 88.2, 96, 176.4 or 192 kHz, the same for every file |
| Channels | each part | mono or stereo |
| Duration | each part | within `max(0.5 s, 0.5% of the mix)` of the published mix |
| Silence | each part | not below -70 dBFS RMS |
| Level | each part | not more than 6 dB louder than the whole mix (`part_louder_than_mix`) |
| Alignment | each part | its loudness over time follows the mix's without a shift (`misaligned`), see below |
| Summed level | complete package only | the parts added sample for sample are within 6 dB RMS of the mix, and their 100 ms loudness envelope correlates at least 0.8 with the mix's |

The mix and the parts are decoded with `ffmpeg` (already in the backend image for
remix rendering) to 8 kHz mono; no ffprobe or Demucs-worker change is needed.

**Per-part alignment.** With the other parts absent, a part cannot be compared with
a sum, and a plain envelope correlation fails for a quiet part (a bass under loud
drums correlates with nothing, even when aligned). So the 100 ms loudness
envelope of the part is compared with the mix's **band by band** (0-200, 200-800,
800-2000 and 2000-4000 Hz), where the part is audible: only frames where the part
is active (within 20 dB of its own peak in that band) count, and bands are weighted
by the part's energy in them. The correlation is taken at every offset up to
+-1 s. An aligned part peaks within 100 ms of no offset; a part exported late or
early peaks at its real offset, which the message states ("matches the mix about
0.7 s later than where it sits"). A part is refused when:

- some other offset correlates better than the tolerated ones by more than
  `OFFICIAL_STEM_PART_OFFSET_MARGIN` (0.35), or
- its best tolerated correlation is below `OFFICIAL_STEM_PART_MIN_CORRELATION`
  (0.05): it follows nothing in the mix.

A part with fewer than 3 s of audio, or too few active frames in every band, is
not judged on alignment (it still gets every other check). The constants are in
`official-stems.validation.ts` with their calibration: on six synthetic parts
with rhythms of their own (`fullSong` in `official_stems_fixtures.ts`, eight
seeds, 20 s), aligned parts and parts half a frame off never exceed a 0.29 gap,
while parts 0.3 s or more late exceed 0.35 for every part with a rhythm of its
own. `official_stems_validation.spec.ts` pins these numbers.

**Complete packages.** The summed-level check runs only when the package supplies
every part the track is sold with: the types of the track's current separated
stems (`expectedPartTypes`; official stems do not count, so a partial package
cannot define its own completeness). A track with no separated stems has no
expectation, so nothing is compared with the sum. Catalog tracks are separated
into all six types, so in practice the sum check runs when all six parts are
uploaded; a four-part package is judged part by part. The response says which case
applied (`complete`, and `summedLevel` only when it ran).

An accepted package is encrypted like every stem (a stem that cannot be
encrypted is never stored in the clear), stored lossless under
`<stemId>.wav|flac`, and recorded with `mimeType` `audio/wav` or `audio/flac`. A
package **retires only the official stems of the types it supplies** (the old
rows become historical and a price already set for that part is carried over);
official parts of other types stay on sale (`kept` in the response). A part that
has been minted cannot be replaced (409 `official_stems_already_minted`), but a
minted part does not block replacing another part: leave it out of the package.
A track audio replacement makes every current stem, official ones included,
historical, because the parts no longer match the mix.

## With the song

An artist who has the real parts adds them while uploading the song, in **Your
own parts** on each track of `/artist/upload`
(`web/src/components/upload/UploadTrackParts.tsx`). The section is optional and
closed; a track without parts is separated exactly as before.

**In the browser.** One picker per part type, or several files at once placed
on their rows by their names (`guessPartType` in `web/src/lib/officialStems.ts`:
whole words such as "vocals", "vox", "batterie", "basse", never part of a word,
never two parts in one name). The placement is a suggestion the artist sees and
can change; the server still never guesses a part from a name. The files are
kept with the unfinished release (`lib/uploadDrafts.ts`), so a draft reopens
with them.

**When Publish is pressed.** The song goes first, by the usual upload request.
The parts follow, one request per track to the route above
(`sendPartsWithRelease`), with a step of their own on the progress screen. The
release is published once the songs are in: a refused part, a lost connection
or a closed tab never undoes it. The page then lists the parts that were added
and, for a refused one, the server's reason; the artist can add it again on the
release page.

**On the server.** The route takes a package for a release that is still
`processing`, because the mix the parts are checked against is stored when the
song arrives. Three things differ from a ready release:

- Nothing is taken before the release's first rights decision
  (`rightsEvaluatedAt`, written moments after the upload): 409
  `official_stems_release_not_ready`, which the page asks again a few times.
- No part has been separated yet, so a track is expected to get all six types:
  a package of all six is a complete one and its sum is held to the mix.
- **Parts wait for the audio check.** A release from an uploader who is not
  verified yet is held from the public until its audio has been checked
  (route `QUARANTINED_REVIEW` with the flag `AWAITING_AUDIO_CHECK`). Its parts
  are checked against the mix at once, so the artist hears of a problem while
  they are still there, then stored encrypted with `Stem.isCurrent = false` and
  `Stem.heldForAudioCheckAt` set (response `held: true`). Nothing offers,
  lists, prices or delivers a held part. When the route starts taking stems,
  because the check passed or a reviewer cleared the release,
  `releaseHeldOfficialStems` (`modules/rights/held-official-stems.ts`) makes
  them current. A release under any other review or block refuses parts as
  before (403 `official_stems_rights_route`), and held parts of a release that
  ends up under a human review stay held until it is decided. Parts sent again
  while waiting replace the waiting ones of the same type. Held parts that can
  no longer go on the release are removed with their stored files: the release
  is blocked, the track's audio was replaced since, or a part of the same type
  was added by hand meanwhile. The rights decision and the upload of parts take
  the same release row lock, so a part is never judged against a half-written
  decision.

The rights rule is one function, `officialStemsRightsGate` (`take`, `hold` or
`refuse`), used by the upload and by the release of held parts. Migration
`20261229170000_official_stems_held_for_audio_check` adds the column.

The uploaded song is always recorded as the track's mix (`ORIGINAL`). Its type
used to be read from its file name, so a song called "Bass Culture.flac" was
recorded as a bass part and had no mix to check parts against.

## Withdrawing a part

`DELETE /ingestion/releases/:releaseId/tracks/:trackId/official-stems/:stemType`
(JWT, 10 requests a minute, #2379) takes one official part off sale without a
replacement. It is the same move a replacement makes, without the new file:

- the current official row of that type becomes historical (`isCurrent = false`);
  nothing is deleted, so earlier buyers still download it with their settled
  x402 proof and old receipts keep pointing at it, while new quotes, listings,
  crate quotes and x402 challenges stop offering it;
- the separated stem of the same type, if any, is untouched;
- a minted part cannot be withdrawn (409 `official_stems_already_minted`): its
  token is already out in the world;
- 404 `official_stems_part_not_found` when there is no official part of that
  type on sale, 400 `official_stems_unknown_type` for a type outside the six;
- the same authority rule as an upload (403 `official_stems_forbidden`), but
  not the rights-route or release-status gates, because withdrawing puts
  nothing new on sale. It takes the release lock an upload takes, so the two
  never cross.

The response lists `withdrawnStemIds` and the official types still on sale
(`remaining`). On the release page each official chip has a × that asks for
confirmation first.

## Delivery

- `POST /encryption/download` and `POST /encryption/decrypt` use `Stem.mimeType`
  for `Content-Type` and the download file name (`.wav`, `.flac`, `.mp3`).
- `POST /encryption/decrypt` takes the stem's `uri` and the caller's signature.
  The stem's encryption data, storage location and format are read from the
  stored stem; the route answers `404 stem_not_found` when no stem is stored at
  that location and `409 stem_not_encrypted` when the stem has no encrypted
  file.
- x402 and MCP downloads name the file from the stored MIME type.
- Crate export names each file with the extension of its stored format and writes
  the rekordbox `Kind` (`WAV File`, `FLAC File`, `MP3 File`), so `Location` and
  the Serato path match the file the DJ downloaded. Byte-exact fixtures:
  `backend/src/tests/fixtures/crate-export/entries-lossless.json` and
  `rekordbox-lossless.xml`.
- The public preview of a separated stem stored as FLAC is the same bounded MP3
  transcode. `lossless` in the API stays reserved for official stems: a separated
  stem in a FLAC file is still an AI separation of the mix.
- The public side doors never serve the lossless file: `GET /catalog/stems/:id/blob`
  returns nothing for an official stem, and `GET /catalog/stems/:id/preview`
  serves a 128 kbps MP3 transcode. Token metadata points `animation_url` at that
  preview. The route is public, so the transcode is bounded
  (`shared/stem-preview.ts`): concurrent requests for one stem share one
  transcode, repeats come from a small per-instance cache, and at most two
  transcodes run at once per instance; beyond that the route answers 503
  `stem_preview_busy` instead of queueing work.

## Separated parts are not sold as files (#3134)

ADR-LD-11 §2: a part separated from the mix by a model is a feature of the
mixer and of Remix Studio, not a file for sale. Only official stems are sold as
downloads. A separated stem keeps its **Remix** licence, which is what opens it
in Remix Studio; that licence carries no file. This is the interim shape until
the per-song remix licence (#3136) replaces per-stem licences.

The rule is one function, `isSeparatedStem` in
`backend/src/modules/shared/stem-source.ts` (an explicit `separated` source, or
a legacy non-mix row with no source), applied at every seam:

| Seam | Behaviour for a separated stem |
| --- | --- |
| x402 (`GET /api/stems/:stemId/x402`, `/x402/info`) | 409 `separated_stem_not_sold` before any charge. A download already settled is still served. |
| Producer MCP `stem.quote` and `stem.download` | `RESOURCE_UNAVAILABLE` with `reason: "separated_stem_not_sold"`. |
| Agent payment router | The purchase is rejected, under any licence. |
| Storefront (`/api/storefront/stems`) | Lists and returns official stems only. |
| Listing intent (`POST /metadata/notify-listing`) | A Personal tier is refused with 400 `separated_stem_not_sold`; Remix is accepted. |
| Indexer and reconciliation | A Personal listing made on the chain is stored as `refused`: hidden from buyers, never relistable, shown to its seller with **Cancel listing**. |
| Sale indexing | `StemPurchase.deliversFile` is `false` for a separated stem sold from now on. |
| `POST /encryption/download` | 403 `license_without_file` when none of the caller's purchases of the stem carries a file. |
| Crate export | A licence without its file exports nothing. |
| Crate candidates | A separated stem gives a track no indicative Personal price. |

The listing is judged with the stem the token was minted for, so naming another
stem in the listing intent never lifts a refusal.

**What stays honoured.** Purchases made before the rule keep their file:
`deliversFile` defaults to `true` and only new sales of separated stems write
`false`. The migration `20261226200000_separated_stems_not_sold_as_files` adds
the column and sets active Personal listings of separated stems to `refused`,
so they stop selling; their sellers can cancel them on the chain from Manage
listings. Remix listings and every licence already sold are untouched.

**Web.** The tier pickers (list, mint and list, batch) offer Remix only for a
separated stem, the pricing panel has no per-play field for it, the buy window
and the stem page say the licence comes without a file, Quick checkout is off,
and Library shows such a holding with a **No file** badge and no download.

**Known limits of this step.**

- A Personal listing made before the rule stays open on the chain until its
  seller cancels it or it expires. A sale made on the chain around the hidden
  listing is recorded without a file.
- The buyer-bound smart-account x402 route redeems a payment already made on
  the chain, so it has no pre-payment refusal.
- Agents can license official stems only; the Remix licence of a separated
  stem is sold in the app.

## What the buyer may do

The buy window and the release page show the licence itself, row by row
(`LicenseTermsPreview`, words in `Licensing.terms` of the message catalogs). The
Terms of Service make these rows the licence the buyer receives, so they change
together with the code: Personal is private use with the file; Remix adds private
drafts and publishing on Resonate; export and sale need the Commercial licence,
which is no longer sold (#3133). No royalty on later sales is built.

## Where the source shows

Every surface shows "Official" or "Separated (AI)" next to the license tier, with
what the tier allows in plain words (`STEM_LICENSE_PLAIN_TERMS`):

- Marketplace listing cards, the stem page hero and the buy modal (`source`,
  `sourceLabel`, `separationModel`, `lossless`, `mimeType` on
  `GET /api/metadata/listings`, token metadata `properties.stem_source` and the
  `Source` attribute).
- The x402 quote and storefront (`source`, and `licenseOptions[].terms`), the MCP
  `stem.quote` output (`stem.source`, `rights.terms`), the x402 receipt
  (`resource.source`, `license.terms`).
- The crate page (stem chips), the crate quote (`items[].source`, `sourceLabel`,
  `mimeType`) and the export manifest (`mimeType`, `source`).
- The pricing panel and the artist's release page (Official stems panel).

## Filters

- Marketplace: `GET /api/metadata/listings?source=official|separated` and the
  source menu in Browse stems (`/crates?tab=stems`); the storefront accepts the
  same `source` query.
- Crate Digger: the `stemSource` filter (chip "Official stems"). The text parser
  reads "official stems", "lossless stems", "WAV stems" and "stems from the
  artist". Required stem types are then looked up among stems of that source.
  The AI DJ session parser ignores it (it only listens).

## Pricing

`GET /api/stem-pricing/:stemId` and `batch-get` report the stem's `source`. The
batch route `POST /api/stem-pricing/batch` takes an optional `source` to price
only the official or only the separated stems of a release; per-stem routes
price one stem. Pricing rows stay per stem, so the two sources never share a
price.

## Configuration

No new environment variables. The backend needs `ffmpeg` on its `PATH`, which the
backend image already installs.

## Known limits

- Parts added with the song are sent by the browser after the song. A tab
  closed in between leaves the release without them; they are not sent later
  from another device. The artist adds them on the release page.
- A held part is not listed anywhere yet: the release page does not show
  "waiting for the audio check", and a held part cannot be withdrawn, only
  replaced by sending it again.

- Withdrawing takes a part off sale; it does not delete the stored file, which
  earlier buyers still need. There is no artist-facing erasure of an official
  part.
- Every threshold is a first version tuned on synthetic fixtures, not on real
  artist packages (data-gated, open in #2379): the 6 dB summed-level tolerance (a
  mix with heavy master-bus processing may need more), the per-part offset margin
  and the correlation floor.
- A single part cannot be proved to belong to the track. A part with an almost
  steady level (a held pad, a quiet bass line) has no timing for the envelope to
  hold on to and can slip through when shifted; a part of another song with the
  same beat grid and instruments can correlate as well as a real one; and the
  mix itself uploaded as one part at a normal level passes the per-part checks
  (a complete package's sum catches it). Only a complete package's sum is held to
  the mix.
- The expected set is the track's separated stem types, which is all six for a
  catalog track, so the sum check rarely runs. An explicit "this is every part"
  signal from the artist would make it reachable for four-part packages; that is
  a product decision, not made here.
- Sync, sample and broadcast tiers stay reserved; there are no standard terms for
  them.
- Separated parts are not sold as files; see the limits of that step above.

## Testing

- Unit: `official_stems_validation.spec.ts` (rules, per-part alignment on the
  six-part fixture song, and a real FLAC decode through ffmpeg that skips with a
  stated reason when ffmpeg is not on `PATH`), `stem_source_media.spec.ts`,
  `crate_export.spec.ts`, `crate_selection.spec.ts`, `x402.quote.spec.ts`,
  `x402.receipt.spec.ts`, `official-stems.controller.http.spec.ts` (upload and
  withdraw routes).
- Separated parts (#3134): `separated_stem_not_sold.spec.ts` (the rule),
  `multi_tier_listing.integration.spec.ts` (intent, indexer, reconciliation,
  sale without the file), `purchase_consent.integration.spec.ts` (download
  refused for a licence without a file), `x402.middleware.integration.spec.ts`,
  `mcp.stem.integration.spec.ts`, `payment_router_x402.integration.spec.ts`,
  `storefront.service.integration.spec.ts`, `crate_export.integration.spec.ts`;
  web `multiTierListing.test.ts`, `TierPicker.test.tsx`,
  `StemDetailSections.test.tsx`, `ownedStems.test.ts`.
- Integration (Postgres, ffmpeg, AES encryption, local storage):
  `official_stems.integration.spec.ts` (partial packages, retire-only-supplied,
  minted part, complete package, real FLAC part, withdrawing a part, and parts
  sent with the song: nothing before the rights decision, refused under review,
  held for the audio check and released after it, a full set held to the mix,
  kept when the separated parts arrive), `crate_quote.integration.spec.ts`
  (the same stem type sold as Official and as Separated (AI): the quote follows
  the crate's `stemSource` filter and never counts both),
  `crate_export.integration.spec.ts`, `metadata.controller.integration.spec.ts`,
  `mcp.stem.integration.spec.ts`.
- Web: `stemSource.test.ts`, `marketplaceListingsQuery.test.ts` (the Browse stems
  `?source=` query), the listings proxy `route.test.ts`, `officialStems.test.ts`,
  `StemSourceBadge.test.tsx`, `OfficialStemsPanel.test.tsx`, `api.test.ts`,
  `crates.test.ts`; for parts added with the song, `officialStems.test.ts`,
  `uploadDrafts.test.ts`, `UploadTrackParts.test.tsx` and the browser test in
  `tests/upload.authenticated.spec.ts`.
- User Guide figures `official-stems-panel.png` and `stem-source-badges.png`:
  `CAPTURE_OFFICIAL_STEMS=true` pass of `web/scripts/capture-help-screenshots.mjs`
  against the mocked data in `web/tests/fixtures/official-stems-mock.mjs`.

## References

- [ADR-TE-7](../strategy/taste-engine-decisions.md)
- [Artist upload flow](artist_upload_flow_mvp.md)
- [Marketplace listing lifecycle](marketplace_listing_lifecycle.md)
- [Crate Digger](crate_digger.md)
