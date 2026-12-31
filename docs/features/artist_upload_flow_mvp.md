---
title: "Phase 1: Artist Upload Flow MVP"
status: draft
owner: "@akoita"
issue: 20
---

# Phase 1: Artist Upload Flow MVP

## Goal

Ship an MVP upload flow that accepts artist audio, triggers stem separation,
and registers the resulting assets in the catalog.

> [!NOTE]
> Rights handling for uploads should follow [Upload Rights Routing Policy](../architecture/upload_rights_routing_policy.md) and [Rights Verification & Copyright Enforcement Strategy](../rfc/rights-verification-strategy.md). Upload processing is not only a media pipeline; it is also a rights-verification decision point.

## Actions

1. **Upload endpoint & staging**
   - Accept audio files (wav/mp3/flac).
   - Store raw uploads in GCS staging bucket.
2. **Async processing job**
   - Trigger stem separation job.
   - Persist processing status and model version.
3. **Status & error handling**
   - Track `queued`, `processing`, `complete`, `failed`.
   - Provide retry for recoverable failures.
4. **Catalog linkage**
   - Create track + stem records.
   - Link stored file URIs to catalog entries.

## MVP Acceptance Criteria

- Uploads return a `track_id` immediately.
- Processing status is queryable via API.
- Stems are discoverable in the catalog after completion.

## Dependencies

- Storage provider configuration (local disk or GCS).
- Demucs worker running from the local infrastructure stack in `resonate-iac`.
- Redis for BullMQ job queue.
- Catalog service CRUD endpoints.

## Technical Implementation

### Demucs Worker
The stem separation is handled by a containerized Demucs worker using the `htdemucs_6s` model:

| Component | Details |
|-----------|---------|
| Model | `htdemucs_6s` - 6-stem separation |
| Output Stems | vocals, drums, bass, guitar, piano, other |
| Optional model | `SEPARATION_MODEL=scnet_large`: vocals, drums, bass, other; needs a GPU ([#3107](https://github.com/akoita/resonate/issues/3107)) |
| Output Format | MP3 320kbps, or FLAC (`STEM_OUTPUT_FORMAT=flac`) |
| Processing | GPU (~45 sec/song, default) or CPU (~10 min/song, fallback) |

### Processing Flow
1. Upload endpoint accepts audio → returns `release_id`
2. Job queued to BullMQ `stems` queue
3. `StemsProcessor` sends file to Demucs worker
4. Worker separates stems, converts to MP3
5. Stems uploaded to storage provider
6. `stems.processed` event emitted with stem URIs

The backend reads the worker's stems with its own storage credentials, so the
bucket needs no public read. A result whose stems cannot be stored is a failed
separation, not a release with the original alone
([#3111](https://github.com/akoita/resonate/issues/3111)).

### GPU Acceleration
GPU is enabled by default in the `resonate-iac` stack. Requires NVIDIA GPU + Container Toolkit.

See [`workers/demucs/README.md`](../../workers/demucs/README.md) for full setup and troubleshooting.

## The upload page (#3032)

`/artist/upload` asks for the file first and reads the rest from it.

1. **Drop a song.** Title, artist, genre, date, label, ISRC and cover come from
   its tags (`lib/metadataExtractor.ts`). A file that is not audio or is too
   large is named with the reason; a picture dropped with the songs becomes the
   cover.
   A track's suggested title drops an audio file ending and the release's
   artist when it leads the title ("Artist - Song.mp3" becomes "Song",
   `suggestTrackTitle` in `lib/releaseUpload.ts`). It follows the artist field
   until the uploader types a title; reopened drafts and published titles are
   never rewritten.
2. **Check and publish.** Cover, title, artist and genre are on one screen, with
   each track's AI answer, which is required and never filled in. "More
   details", "Track details", "Your own parts" and, only while a selling surface
   is on, "Selling" are folded behind one line that says what they hold. A deposit and the upload
   limits appear only when they apply.
3. **Progress.** Files sent (the real share, from `lib/uploadWithProgress.ts`),
   files received, then the artist's own parts when there are some. The on-chain record is written in the background and never
   holds the release back; a step before the files appears only when a deposit
   is due (see [Publishing Without a Deposit, With Upload
   Limits](publish_deposit_and_upload_limits.md#the-record-never-holds-a-release-back)). The browser warns before the
   tab is closed while files are on their way. Then the page says what happens
   next.

A cover within the server's limits is sent as chosen; a larger one is shrunk in
the browser (`lib/releaseCover.ts`). The artist comes from the file. When the file
names nobody, the account's name is filled in if it said it uploads its own music; a manager's or label's name never is
(#1492, `lib/artistCredit.ts`, [Artist Profile](artist_profile.md)). `lib/releaseUpload.ts` builds the request; its test pins
the payload. The rights evidence and deposit panels are still in English only.

### Unfinished releases

A release is saved as it is filled in, and at once when the artist leaves the
page, so nothing has to be typed or chosen twice. The start of the Upload page
lists them under "Unfinished releases" with Continue and Delete; "Save and
close" goes back to that list.

- **Where.** In this browser only (`lib/uploadDrafts.ts`, IndexedDB database
  `resonate-uploads`). No unpublished audio or detail is sent to the server.
  The details and the files are separate stores, so typing never rewrites audio.
- **Whose.** Each draft carries the account that started it. Another account on
  the same browser does not see it. This separates accounts in the interface;
  it is not encryption.
- **Until when.** Published or deleted by the artist, or the browser's data is
  cleared. A browser short of space may refuse the save, and the page says so.
  Closing the account does not clear drafts left in a browser.
- **While publishing.** A draft on its way shows "Publishing…" and cannot be
  opened or published from any tab (Web Locks), and a published one is
  remembered, so no tab can publish it twice.
- **Limits.** Drafts do not follow the account to another device. A draft open
  in two tabs keeps the last change saved.

Tests: `lib/uploadDrafts.test.ts`, `tests/upload.authenticated.spec.ts`.

## Deposit mode and upload limits (#2659)

Publishing can run with no Content Protection deposit (`PUBLISH_DEPOSIT_MODE=none`); the release is then attested in the background, without holding Publish back. Accounts that are not yet verified have daily and total upload limits, checked before any file is stored, which an admin can lift per account. Upload limits do not change a release's rights route. See [Publishing Without a Deposit, With Upload Limits](publish_deposit_and_upload_limits.md).

## Official stems (#1976)

Stems separated by the ingestion worker are recorded as `separated` (with the
model) and shown as "Separated (AI)". The artist's own lossless WAV or FLAC
parts are the real thing and are shown as "Official": they are checked against
the mix, stored encrypted and delivered lossless. They can be added with the
song, in "Your own parts" on each track of the upload page, or later from the
release page ("Official stems"). Separation still runs for every track, so the
parts the artist does not add come from it. See
[Official stems](official_stems.md#with-the-song).
