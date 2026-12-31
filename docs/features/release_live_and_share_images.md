---
title: "Release live screen and share images"
status: implemented
owner: "@akoita"
---

# Release live screen and share images

**Status:** implemented (#3033)
**Audience:** artists, frontend and backend developers

## What it is for

An artist's music going live is their best minute here. They get a screen that
shows it, the link that lets anyone listen without an account, and pictures good
enough to post.

## Owner view and Listener view

Whoever manages a release (its owner, or a manager with any catalog scope) gets
a two-button switch at the top of the release page. **Listener view** answers
"no" to every managing test on the page (`isOwner`, the catalog scopes, the full
rights panel), so each owner tool is hidden by the same condition that hides it
from a listener: edit pencils, tags, notes, intros, audio replacement, processing
and rights panels. Two things keep the owner's standing: playback still uses the
owner's stream, so a release the public can't open yet still plays, and the
report links stay hidden. A release listeners can't open yet says so. The choice
lasts until the page is left; nothing is stored. A new owner tool on this page
must test one of those flags, never `release.artist.userId` directly.

## The screen

`web/src/components/release/ReleaseLive.tsx` opens on the release page for the
artist, once per release and per browser (`lib/releaseLive.ts`), when the
release was uploaded in the last 14 days and the public can open it. It shows the
cover, the song's measured waveform, the link with Copy, sharing (the device's
own share sheet carries the square picture too, where it accepts files), and
the pictures to save. The pictures stay under **Share** afterwards. The feedback
question (#3034) waits until the screen is closed.

## The pictures

`GET /release/:id/share-image/{wide,square,story}` on the web server returns a
PNG of 1200 × 630, 1080 × 1080 or 1080 × 1920. `wide` is the release page's link
preview.

- **What is drawn.** The cover, a blurred backdrop and an accent taken from the
  cover, the opening track's real waveform, title, artist and the Resonate mark.
  No price and no claim. A song that isn't measured yet is drawn without a
  waveform.
- **Only what is public.** The release is read again on every request.
  Withdrawn, held, unfinished or all-quarantined releases answer `404`, and
  their page has a generic preview with no name or cover
  (`isReleaseShareable`, `lib/releaseShare.ts`).
- **Cost.** A drawing is kept in memory by release, format, cover revision,
  names and waveform (60 at most). Responses may be cached for five minutes, so
  a withdrawn release's picture also disappears from caches. Chat apps keep
  their own copy; that can't be recalled.
- **Names.** Long titles shrink, then wrap, then end in an ellipsis. Japanese,
  Chinese, Korean, Cyrillic and Greek are drawn. The drawing library can't set
  Arabic, Hebrew or the Indic scripts correctly, so such a name is left out of
  the picture; the preview's text still carries it.

## Loudness curves

`StemLoudnessService` measures each stem once, from its streaming rendition or
official stem file: 20 steps a second, one byte a step, from −60 dBFS (0) to full
scale (255), stored in `StemLoudness`. The sweep (`stemLoudnessSweep`) takes six
stems every 30 seconds, backfills the existing catalog and gives up on a stem
after three failures.

`GET /catalog/tracks/:trackId/loudness` returns
`{ hz, parts: { <stem type>: <base64> } }` under the same access rules as the
track's public stream, and `404` until something is measured. A curve can't be
turned back into sound.

## How to test

- `backend/src/tests/stem_loudness.spec.ts` and
  `stem_loudness.integration.spec.ts`: measuring, silence, retries, access.
- `web/src/lib/releaseShareRender.test.tsx`: sizes, withdrawal after drawing,
  redrawing on a new cover, accent, names. `web/src/lib/loudness.test.ts`: the
  waveform.
- `web/tests/release-live.authenticated.spec.ts`: once for the artist at phone
  and laptop width, closed for everyone else.
