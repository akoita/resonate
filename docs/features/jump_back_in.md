---
title: "Jump back in (Home)"
status: implemented
owner: "@akoita"
issues: [2735]
---

# Jump back in

## Goal

A returning listener's first question on Home is "where was I?". The **Jump
back in** row answers it: what the signed-in listener played or opened lately
(hours, days, months), newest first, between the featured campaign hero and the
catalog section. The catalog stays among the first Home components; the row is
hidden for signed-out visitors and for listeners with no history, so newcomers
still meet the catalog first.

Revenue line (ADR-BM-6): vision-neutral listener experience. No money, payouts
or prices are involved.

## What it shows

Up to 12 tiles, one per thing, newest first. Each tile shows a type badge, the
title, an artist or owner line, "Played …" or "Opened …", and a one-click play.

| Kind | Source | Play button |
| --- | --- | --- |
| Album / Single / EP / Remix | plays (server) and opened release pages | plays the release; a played one resumes at the last track |
| Playlist (your own, or someone's public one) | plays from that playlist (server) and opened playlist pages | plays the playlist; a played one resumes at the last track |
| Artist | opened pages of credited artists (never an account manager's page, #2858) | plays the artist's releases, newest first |
| Stems (a release's stem mixer) | opened `/release/:id?mixer=true` | plays the release; the tile opens the mixer |
| Show | opened campaign pages (never drafts) | none; opens the campaign |
| Stem | opened stem pages | none; opens the stem |
| Remix draft (your own) | opened Remix Studio projects that are not published | none; reopens the studio |

A release played and later opened is one tile at its latest moment and keeps
the resume point. A published remix draft is not recorded as a draft: it
appears as its Remix release.

## How it works

- **Plays:** `GET /listening/recent?limit=1..24` (JWT user only, default 12)
  reads the listener's own `complete`/`replay` AgentSignals of the last 180
  days, the same consented rows as [Your listening](listening_stats.md), newest
  600 at most. Computed on read, nothing stored. A taste reset hides everything
  before it. A play made from a playlist the listener can still open (own, or
  public) counts for that playlist, any other play for the track's release.
  Unavailable tracks (withdrawn, removed, under review, restricted) are left
  out. Device files never appear: they are not catalog tracks and the player
  never sends their ids. Release tiles carry the release's AI disclosure.
- **Opened pages:** recorded by the artist, release, playlist, show, stem and
  Remix Studio pages, for signed-in listeners only. An entry is written to this
  browser first (`localStorage`, `resonate.recentViews.v1.<userId>`), then to the
  account (`PUT /listening/recent/pages`, one `ListenerRecentPages` row per
  listener: 30 entries, 180 days). `GET /listening/recent` returns the account's
  list as `pages`; the web app merges it into the browser's copy and sends back
  whatever only that browser had, so pages opened before sync existed, or
  offline, reach the other devices too.
- **Covers:** a stem is remembered with its own picture, or its song's cover
  when it has none (never the generic stem picture). Stems remembered before
  this rule get the song's cover when Home shows them (one metadata read per
  stem and page load). A cover that fails to load is asked for again by itself:
  see `web/src/lib/imageRecovery.ts`, which does this for every picture in the
  web app, so no page reload is needed.
- **Permission:** the account keeps opened pages only while the listener lets
  Resonate remember their plays (the same `recording` rule). Otherwise they are
  never sent, not even after the listener later agrees (`localOnly` entries), and
  the account's list is emptied at the next read or save.
  They are not telemetry and no other feature reads them. They are part of the
  data export and are deleted on erasure. Entries are validated on write and on
  read (same-origin links, http(s) or same-origin images).
- **Freshness:** an open Home reads again every 30 seconds while visible, and as
  soon as the listener returns to the tab.
- **Clear** (`DELETE /listening/recent`) empties the list and hides everything
  up to that moment, plays included, on every device. It does not delete play
  history; Settings → Taste Memory reset does, and it empties this row as well.
  When the account can't be reached, nothing is cleared and the listener is told
  to try again.
- **Clocks:** the server returns `serverTime`; a device whose clock is wrong dates
  its opened pages in server time, so they compare correctly with a Clear.
- **Layout:** a compact two-row tray (`HomeShelf` with `JumpBackInCard`), so the
  catalog stays near the top. A skeleton keeps the space while a stored session
  is restored (`html[data-session="stored"]`), and the row collapses when there
  is nothing to show.

## Code

- Backend: `backend/src/modules/listening_stats/listening_recent.{aggregate,service,controller}.ts`,
  `listening_recent_pages{,.service,.dto}.ts`;
  tests `listening_recent_aggregate.spec.ts`, `listening_recent.controller.http.spec.ts`,
  `listening_recent.integration.spec.ts`, `listening_recent_pages.spec.ts`,
  `listening_recent_pages.integration.spec.ts`.
- Web: `web/src/components/home/JumpBackIn.tsx`, `RecordRecentView.tsx`,
  `web/src/lib/jumpBackIn.ts`, `web/src/lib/recentViews.ts`,
  `web/src/lib/recentViewsSync.ts`; tests next to each.
  Sample data for screenshots: `web/tests/fixtures/jump-back-in-mock.mjs`.
- User Guide: `/help/discover-music#jump-back-in`.
