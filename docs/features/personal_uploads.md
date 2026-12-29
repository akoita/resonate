---
title: "Your own music on every device"
status: partial
owner: "@akoita"
---

# Your own music on every device

**Status:** `partial` ([#3081](https://github.com/akoita/resonate/issues/3081)).
Sending, playing, the "Also on Resonate" suggestion and the operator view all
work on the web. The mobile app is not built, and a larger allowance waits for
a listener membership (both tracked on
[#3081](https://github.com/akoita/resonate/issues/3081)).

A listener can keep a private online copy of music files they own and play them
on any of their devices, next to artists' releases.

## Who it's for

- **Listeners** with music that is not on Resonate, or that they already own.
- **Operators**, who set how much is kept and can stop misuse.
- **Developers**, who must keep these files apart from releases.

## The rules

| Rule | Why |
| --- | --- |
| A copy belongs to one `local` library row, never to a Release, Track or Stem | Everything that works on the catalog keeps ignoring it without a special case |
| Only the account that sent it can play it; there is no sharing | It is a personal copy, not publishing |
| It is never counted as a play, never paid, never in charts, search, recommendations or AI features | A listener's own file must not take anything from artists' releases |
| Limited in hours of music, not megabytes | The same promise whatever the file format |
| Going over the limit stops new uploads and deletes nothing | Nobody loses music because a setting changed |
| A song made for an upload that is never finished leaves the library with it, after a day | `newTrack`; a row a folder scan has found since stays |
| The listener confirms, for each upload, that they may keep a personal copy | Stored as `rightsConfirmedAt` |

Limits: 10 hours per listener, 200 MB and 3 hours per file, and a total for the
deployment ([environment](../deployment/environment.md#listeners-own-music)).
`PERSONAL_UPLOADS_ENABLED` stops new uploads; copies already online still play.

## How it works

1. `POST /library/uploads` reserves room for a library row and says how many
   8 MB parts to send. The declared length only reserves; the real one is
   measured later. Asking again for the same file resumes it.
2. `PUT /library/uploads/:id/parts/:index` sends the parts in order. Sending one
   again after a lost answer changes nothing.
3. `PUT /library/uploads/:id/artwork` (optional) sends a cover of up to 512 KB.
   A cover the listener later chooses in *Edit details* or *Edit album* is sent
   the same way, so every device shows it. A device shows its own stored cover
   only while that is the one online (`v` in the cover's address), or a newer
   one that could not be sent yet.
4. `POST /library/uploads/:id/complete` queues it. The `personalUploadSweep`
   loop checks that it is audio, removes every tag and picture, makes the MP3 at
   the streaming quality (an MP3 already at or under 192 kbps is not encoded
   again), measures it, checks the allowance again and deletes the parts. The
   file that was sent is not kept.
5. `GET /library/tracks` returns `onlineCopy` on the row: `uploading`,
   `processing`, `ready` or `failed` with a `failureCode` (`not_audio`,
   `unsupported`, `too_long`, `over_limit`, `processing_failed`).
6. `GET /library/uploads/:id/link` gives a link that plays for six hours. It is
   signed for that one file, because an audio element cannot send the session.

Accepted: MP3, M4A/AAC/ALAC, FLAC, WAV, AIFF, OGG/Opus and WMA, decided by the
content and not by the name.

**Safety of the conversion.** ffmpeg may open only the listed containers and
only the one local file (`INPUT_GUARD` in `personal_upload_audio.ts`), so a text
playlist renamed to `.mp3` cannot make it read another file or address.

**Deletion.** Removing the copy, the library row or the account detaches the
row (`libraryTrackId` becomes null, set by the database whatever deleted the
library row). The hours are free at once, and the sweep deletes the files, then
the row. If storage refuses, the row stays and the next sweep tries again.
Uploads that receive nothing for 24 hours are dropped the same way.
*Clear all* for a device's files keeps music that is online.

**Storage.** Only a provider that keeps files private and can delete them is
accepted (`StorageProvider.keepsFilesPrivate`). Both current providers, local
disk and GCS, qualify; a provider that published what it stores would have
uploads refused.

## In the web app

- **Adding.** *Add music* in the Library opens an ordinary file picker, so it
  works in every browser and on phones. *Play on all my devices*, in the menu of
  a song, an album or a selection from a folder on this device, does the same
  for files already in the library. Both ask for the rights confirmation and
  show how many hours are used.
- **Sending** (`personalUploads.ts`). One queue per tab, one file at a time. It
  goes on while the listener uses other pages. A lost connection retries a part
  for about two minutes, not counting time offline; picking the same file again
  later (same name and size) continues it. A file the server refuses, or that
  the listener stops, takes its library row back, unless the row was there
  before.
- **Playing** (`resolveTrackPlayback`). The file on this device first; the
  online copy when the file is elsewhere, was moved, or needs a permission the
  browser has not given yet. The link is reused until an hour before it ends,
  because the player tells "resume" from "new track" by its address. If it ended
  while a song was paused, the player asks for a new one and goes on from the
  same second.
- **States.** `available` means "plays here", `onThisDevice` means "the file is
  here". The badge says *My file*, *Getting ready*, *Not finished*, *Not online*
  or *On all my devices*.
- **Other devices.** A copy that becomes ready, is refused or is removed shows
  on the listener's other open devices by itself: see
  [Your other devices follow](account_live_updates.md).
- With the switch off, *Add music* and *Play on all my devices* are hidden;
  copies already online still play and can be removed.

## Also on Resonate

When the artist of one of the listener's songs released it on Resonate, the
Library shows one line and offers to save the artist's version, whose plays
count for the artist (`GET /library/tracks/catalog-matches`).

- A song matches by ISRC, however it was typed, or else by artist and full
  title, whatever the case, accents or apostrophes. "Live" or "Remix" in the
  title makes it another song. A song released by several artists matches any
  one of them, or all of them together.
- Only releases that play now, that are not fully AI-generated, and whose rights
  route is `STANDARD_ESCROW` or `TRUSTED_FAST_PATH` are suggested. Anyone can
  type a known name on a new upload, and a suggestion must not reward that.
  Remixes and music made with Resonate's own tools are never suggested: they
  get that route whoever made them.
- A song that is on a single and on an album is suggested once, and not at all
  once the listener saved either.
- Two expression indexes on `Track` (lowercase title, normalized ISRC) keep the
  lookup off a full scan.
- The answer goes only to the listener. Nothing is stored, and artists are not
  told who has their songs.
- The listener's own file is never replaced. *Not now* hides the line on this
  browser until another song matches.

## Code

| Piece | Where |
| --- | --- |
| Rules, sweep, playback | `backend/src/modules/library/personal_upload.service.ts` |
| Limits | `personal_upload.config.ts` |
| Check and conversion | `personal_upload_audio.ts` |
| Signed links | `personal_upload_link.service.ts` |
| Table | `PersonalUpload` in `backend/prisma/schema.prisma` |
| Artist's own releases | `backend/src/modules/library/catalog_matches.service.ts`, `web/src/components/library/AlsoOnResonate.tsx` |
| Sending queue | `web/src/lib/personalUploads.ts` |
| Playable links | `web/src/lib/onlineCopyLinks.ts` |
| Add music, progress, badge | `web/src/components/library/OwnMusic.tsx` |

## Tests

- `web/src/lib/libraryTrackKinds.test.ts` and
  `backend/src/tests/library_track_kinds.integration.spec.ts`: a file with an
  online copy next to a file without one and a release, through every decision
  ([the kinds of library track](local_library.md#the-kinds-of-library-track))
- `backend/src/tests/personal_upload.integration.spec.ts` (real database,
  storage on disk and ffmpeg)
- `backend/src/tests/personal_upload_link.spec.ts`
- `backend/src/tests/catalog_matches.integration.spec.ts`
- `web/src/lib/personalUploads.test.ts`, `localLibraryDevice.test.ts`

## Business model

ADR-BM-4: no listener is paid and no artist payout changes. ADR-BM-6:
vision-neutral, no price. A larger allowance could later belong to a listener
membership.

## Related

- [Local Audio Library](local_library.md)
- [Audio delivery](audio_delivery.md)
- [Product surface switches](product_surface_switches.md)

## Operator view

`/admin/listener-uploads` (admins only) shows the room used: the total against
the deployment's limit, files by state, and the listeners who use the most (up
to 200, plus every blocked one). It shows amounts only. Titles, covers and the
audio are never sent to this page, and no route lets staff play a listener's
file.

| Route | Who | Notes |
|---|---|---|
| `GET /admin/personal-uploads` | admin | `@AdminAudit("personal_uploads.viewed")` |
| `PUT /admin/personal-uploads/listeners/:userId/block` | admin | Body `{ blocked }`. `@AdminAudit("personal_uploads.block_set")` |
| `DELETE /admin/personal-uploads/listeners/:userId/files` | admin | `@AdminAudit("personal_uploads.files_removed")`; needs a fresh step-up proof |

- **Block** sets `User.personalUploadsBlockedAt`. The listener can no longer
  add music (`403`, code `blocked`, with its own message in the app); what they
  already added keeps playing. The reason is not stored: say it to the listener
  through support.
- **Take offline** detaches all of one listener's copies. The sweep then
  deletes the stored files, as when the listener removes them. Their library
  rows and the files on their own devices are not touched. It cannot be undone.

## Editing an artist

On an artist of your own files (`/library/artists/:name`), *Edit artist* changes
the name and the picture.

- The **name** is the one on your tracks: every file of yours under it is edited
  (the album artist follows where it was the same). Catalog tracks and artists
  are never changed, and the files on disk are not written.
- The **picture** is private to your account and shows on all your devices. It
  is matched by the artist's name, moves with a rename, and is not an `Artist`
  record. It needs online copies to be available in the deployment.

| Route | Notes |
|---|---|
| `GET /library/artist-pictures` | Your pictures, as signed addresses |
| `PUT /library/artist-pictures?name=` | Image of up to 512 KB; at most 500 per account |
| `POST /library/artist-pictures/rename` | `{ from, to }` |
| `DELETE /library/artist-pictures?name=` | Back to an album cover |
| `GET /library/artist-pictures/:id/file` | No session; checks the signature |

A picture stays stored when its artist no longer has any track; it is deleted
when removed or when the account is erased.
