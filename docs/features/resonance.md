---
title: "Resonance (year in review)"
status: implemented
owner: "@akoita"
issues: [2832]
---

# Resonance

## Goal

Play back a listener's year as a story with sound, and give artists a recap of
how listeners met their music. Resonance leads with what Resonate does
differently: listening that counts for the artists you actually play, stems,
remixes, early listening of new releases and direct support. The AI DJ comes
last.

Revenue line (ADR-BM-6): vision-neutral listener experience. No money moves;
the support card only counts the listener's own purchases and pledges and
restates the at-least-85%-to-the-artist rule.

## How to use

- Listeners: `/resonance`. Reached from the Home banner and a sidebar item
  (`Resonance <year>`, after Library) in December and January, and all year
  from the account menu (**Your year in Resonance**) and **Your listening**.
- Choose **Play with sound** or **Play silently**. Cards move on by themselves
  (7 s, 12 s for the stems card); tap the sides, use the arrow buttons or
  ←/→. Space pauses, M toggles sound.
- The last card names the year (an archetype), offers **Share your year**
  (story 9:16, square, wide images; Share, Download, Copy caption), **Play your
  year** (queues the top songs), **Watch again**, a year switch and, for
  accounts that run an artist profile, the artist recap.
- **Save as a playlist** (tracks card and last card): keeps up to 50 of the
  year's top songs as **Resonance <year>** in the Library. Saving again (shown
  as **Update with my latest top songs** while the year is open) refreshes the
  same playlist. The listener owns it (play, share, move, delete) but cannot
  rename it or change its songs.
- **Public link** (opt-in, on the share screen): **Make a public link** gives
  one link per year, `/resonance/s/<token>`, that anyone can open without
  signing in. **Stop sharing** deletes it and the link stops working. Once it
  exists, Post on and the caption use it, and its preview is the listener's
  own closing card.
- **Share one story**: the share button on every card opens a dialog to
  download that story as an image (story, square or wide) and, with a public
  link, copy or post a link that opens on that story
  (`/resonance/s/<token>/<story>`) with that story as its preview.
- Artists: `/resonance/artist`, with a profile and year switch.
- User Guide article: `/help/resonance`.

## How it works

### Data

- `GET /listening/recap?year=YYYY` (JWT; the listener is always the token's
  user). The year defaults to the current year, or last year during January;
  any year from 2025 to now is accepted. Computed on read; nothing is stored.
  - Listening: the same counted plays as Your listening
    (`complete`/`replay` AgentSignals, consent-gated, taste reset honoured),
    aggregated by `aggregateListeningStats` over 1 January to now (or the year's
    end). 15-minute UTC slots go to the browser, which builds local months,
    active days and the best streak. Top artists carry their share of the
    year's listened minutes.
  - First play of the year, and the soundtrack: the most played streamable
    track with up to four stems (drums, bass, other/piano/guitar, vocals).
  - Support: artists followed, stems bought (by the account's wallet
    addresses) and the artists behind them, show pledges submitted, confirmed
    or released.
  - Making: remix projects started and published, and the source artists.
  - Early ear: first-listener placements of new releases the listener then
    played.
  - AI DJ: sessions started and the plays inside them.
- `GET /listening/recap/artist?year=&artistId=` (JWT): the artist profiles the
  account owns or manages; 404 when it runs none or asks for another account's
  profile. Counts only: plays, listened time, distinct listeners, saves, top
  tracks with listener counts, time of day, releases, followers gained and
  total, first listeners, remixes of the work (by others), stems sold. Plays by
  the artist's own account and the requesting account are excluded. Reads are
  capped at 50,000 play rows (`truncated`). Listener counts under five
  (overall, per track, first listeners) come back as `null` and show as
  "Under 5"; with fewer than five listeners the time-of-day split is zeroed,
  so a handful of fans can't be singled out.
- The listener recap honours a taste reset for every section (plays, support,
  remixes, early picks, AI DJ sessions) and returns `hasArtistProfile` so the
  last card can link the artist recap without a second request.
- Code: `backend/src/modules/listening_stats/year_recap.{aggregate,service,controller}.ts`.

### Public links

- Table `ResonanceShare` (token, userId, year; unique per user and year,
  cascades on account deletion). Tokens are 16 random bytes, base64url.
- `POST|GET|DELETE /listening/recap/share?year=` (JWT, the caller's own link
  only) and public `GET /listening/recap/shared/:token` (throttled 60/min per
  IP, 404 for a malformed, unknown or revoked token, cached 2 minutes per
  instance; revoking clears that instance's cache at once).
- The public year is `toPublicRecap` (`year_recap.aggregate.ts`): activity
  folded to one slot per month, first play to its day, release artwork,
  soundtrack, followed and remixed artist names, early-ear picks and the
  artist-profile flag removed. Nothing names the listener. The page drops the
  days and streak line for it.
- Web: `web/src/app/resonance/s/[token]/` (and `[story]/`) render the same
  story with no sound and no sharing, opening on the linked story, plus a
  quiet "shared from Resonate" line that links to `NEXT_PUBLIC_SHOWCASE_URL`
  (Home when unset). Pages are `noindex`.
- Story images (`resonanceStory.ts` facts, `resonanceStoryImage.tsx` drawing,
  `resonanceStoryRender.tsx`): Satori via `next/og`, first person, numbers and
  names only, in Be Vietnam Pro (OFL, `web/public/fonts/og/`). They serve as
  each link's `opengraph-image` and as downloads from `/resonance/image`
  (`?token=` for a public link, or the listener's own `Authorization` header
  and `?year=`).
- Post text ends with one line on what Resonate is, since most people who see
  a post have never heard of it.

### Year playlist

- `Playlist.kind` (`user` by default, `resonance` for a saved year) and
  `Playlist.recapYear`, unique per user and year.
- `GET|POST /listening/recap/playlist?year=` (JWT; POST throttled 10/min per
  user). POST ranks the year's plays (after any listening-memory reset), keeps
  available tracks, up to 50, and upserts the playlist; 404 when nothing can
  be saved.
- `PlaylistService.updatePlaylist` refuses a new name or track list on any
  non-`user` playlist (403), which also covers assistant tools. Visibility and
  folder changes, and deletion, stay allowed.
- Web: `isReadOnlyPlaylist` (`playlistStore.ts`) turns every store edit into a
  no-op, and the Library, playlist panel and add-to-playlist dialog hide
  rename, remove, reorder and drop targets for it, with a "Made by Resonance"
  badge.

### Story and sound

- `web/src/lib/resonance.ts`: season window, card list (cards without data are
  skipped, so an empty year is intro + outro), archetype, the sound signature
  (twelve petals, one per month, with inward echoes, seeded per listener and
  year), share text.
- `web/src/lib/resonanceSound.ts`: plain `Audio` elements outside the main
  player, so previews never send play signals. Tracks start 30% in and
  crossfade; on the stems card every stem starts silent and fades in 2.2 s
  apart. Only an autoplay refusal is reported to the listener.
- `web/src/lib/resonanceShareImage.ts`: canvas share images from numbers and
  names only (no cover artwork). Without a public link the shared link is
  `/resonance`, which opens the viewer's own year. The share screen also links to X, Bluesky, Threads,
  LinkedIn, Facebook, WhatsApp and Telegram compose pages
  (`web/src/lib/resonanceSocial.ts`); the click copies the image to the
  clipboard, or saves it, since those pages can't take an image by link.
- Art direction (`ResonanceCards.tsx`, `resonance.css`): each card is a poster
  with its own colour world, an outlined backdrop word and one drawn object:
  the year as a bloom of monthly petals, the top artist's cover as a blurred
  aura with a record that turns while sound plays, the artists as a small sky
  (top five as planets sized by share, one star per other artist), genres and
  moods set as poster type, and a starfield of new artists. Printed grain sits
  over every card. Loops move transform or opacity only.
- Accessibility: a live region announces each card, a caption names what is
  playing (and each stem as it joins), keyboard controls, a pause button, no
  auto-advance under reduced motion, tap zones sit under the card's own
  controls. Loops animate transform/opacity only; nothing inside an SVG moves.

### In a connected assistant

With the `listening:read` permission ("See your listening stats"), an assistant
such as Claude can call `resonance.year`: the year as an MCP Apps card that
plays the listener's top songs in the chat and opens `/resonance`, plus the
numbers (minutes, top artists with share and credited link, top tracks,
genres, moods, first play, early discoveries, saved Resonance playlist). It
reads `YearRecapService.getRecap`, so the same privacy rules apply.
`listening.stats` gives the Your listening numbers for 7 to 365 days.
See [assistant-sign-in.md](assistant-sign-in.md).

## Tests

- `backend/src/tests/year_recap_aggregate.spec.ts`,
  `year_recap.controller.http.spec.ts`, `year_recap.integration.spec.ts`.
- `web/src/lib/resonance.test.ts`, `web/src/lib/resonanceStory.test.ts`,
  `web/src/lib/resonancePlaylist.test.ts`,
  `web/src/components/layout/sidebarDestinations.test.ts`.
- Fixture for screenshots and visual checks: `web/tests/fixtures/resonance-mock.mjs`.

## Limits and follow-ups

- Video: a short animated clip of a story is a follow-up; images and links
  ship first.
- The public link's signature is seeded by the link, so it differs from the
  one the listener sees on their own screen.
- No in-app notification when the season opens; the Home banner and sidebar
  item carry it.
- Artist recap has no share image yet (copy message only).
