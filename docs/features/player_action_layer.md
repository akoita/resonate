---
title: "Player Action Layer"
status: in-progress
owner: "@akoita"
issue: "https://github.com/akoita/resonate/issues/1005"
---

# Player Action Layer

## Status

`in-progress`

The first implementation slice adds a player-facing action availability contract
and a Now Playing action surface in the player console. It connects playback to
existing save, playlist, stem inspection, marketplace/license, remix, and
active Shows campaign paths while keeping future community and collect/drop
actions safely disabled or planned until those surfaces expose linkable public
state. The Support-a-show chip is implemented in [#1367](https://github.com/akoita/resonate/issues/1367):
when the playing artist has an active Shows campaign, it deep-links to that
campaign with compact title and funding progress metadata; otherwise it explains
that no live campaign is open for the artist right now.

The player-session improvements in [#1614](https://github.com/akoita/resonate/issues/1614)
add ordered batch queue mutations, fair shuffle cycles, authenticated Saved/remove
state, immersive mode, and a mute toggle that restores the previous audible level.
This is vision-neutral product quality work and changes no fees, payouts, or
monetization mechanics.

## Who It Is For

- Listeners who want to act while music is playing.
- Artists who benefit when listening leads to saves, playlists, licensing,
  remix eligibility, community, Shows, and collecting flows.
- Frontend and backend developers adding music-native actions to playback.
- Agent developers that need a compact, redacted action model for track context.

## Value

The player becomes more than transport controls. It gives listeners a clear
answer to: why this track, what can I do with it, and which actions are
available right now?

## Current Surfaces

- UI: `/player?trackId=<track-id>`
- API: `GET /catalog/tracks/:trackId/actions`
- Web helper: `getPlayerTrackActions`
- Player component: `PlayerActionPanel`
- Track credits (`TrackCredits`, `playerArtistHref`, `playerReleaseHref`):
  in Now Playing the album name and artwork open `/release/<releaseId>`; in
  Now Playing and the queue the artist name opens the credited artist's
  profile when the track carries a resolved credit id, otherwise the catalog
  credit page for the name (or the Library artist for a local file). The
  release's own artist id is never used, since it is the uploader's profile
  (#1419). Playlist rows link the album to its release (or the Library album
  for a local file) and the artist the same way.
- Analytics:
  - `player.action_impression`
  - `player.action_selected`
  - `player.track_shared` (listening share, see below)

The authenticated `POST /analytics/product/event` endpoint accepts both action
events with a `track` subject. Impressions carry aligned, unique `actionKeys`
and `actionStatuses` arrays; selections carry one known `actionKey` with
`actionStatus: available`. The backend fixes the source to `player`, derives
the pseudonymous actor from the session, and drops extra payload fields,
including titles, links, wallet details, and availability reasons. Unavailable
actions are observed in impressions but do not produce selection events.

The player suppresses unchanged action-panel impressions during a mounted page
visit. Retrying either event with the same client event ID, actor, session, and
track retains one ledger event; a new deliberate action receives a fresh ID.
Warehouse export and Dataflow preserve the action fields without counting them
as listening or revenue. Authenticated staging acceptance, browser impression suppression, retry
deduplication, and selection ingestion were verified on 2026-09-06; see
[#1732](https://github.com/akoita/resonate/issues/1732) and the
[Sprint 20 evidence](../sprints/2026-09-06-vision-sprint-20-player-action-telemetry.md#staging-outcome).

The player UI keeps album art, title, artist, and stem mixer access in the hero.
Actions render in the right console near progress, volume, and queue context,
in **fixed slots**: a 2×2 grid of main actions (Save, Add to playlist, Inspect
stems, Remix) and one row of small pills (Buy or license, Support a show,
Artist room, Collect). An action that is unavailable for the current track stays
in its slot, dimmed, with its safe reason as a tooltip, and pressing it explains
why instead of navigating; available pills take the accent colour. Because the
slots never depend on availability, switching tracks never changes the panel's
height, and while the next track's actions load the previous layout stays in
place, inert, so the queue below does not move.

Queue actions are available for individual tracks, selected release tracks,
albums, and playlists. Additions keep their source order, skip track IDs already
present in the active queue, update the queue immediately, and persist for the
browser playback session. Removing an entry reconciles the current position and
the active shuffle cycle.

Cards can be queued without opening them or starting playback. Catalog release,
artist and public playlist cards, the home catalog snapshot, and the home
recommendation rails (personalized feed, Trending Now, Top Artists) show a queue
button on hover or keyboard focus (always visible on touch), and right-clicking
the card opens the same **Play Next / Add to Queue** menu. A release queues its
tracks, an artist queues every track of their public releases (newest release
first), a playlist queues its streamable tracks, and a feed or trending tile
queues that one track. Cards that only carry ids fetch the tracks when the
listener chooses a menu entry. **Add to Queue** never starts playback; **Play
Next** keeps the existing rule that an empty queue starts with the added
tracks. The shared pieces are `CardQueueButton` and `lib/cardQueue.ts`.

Shuffle keeps a played set and navigation history instead of choosing each next
track independently. A track does not repeat automatically until every eligible
unique queue entry has played. Added entries join the current cycle; removed
entries are filtered without resetting playback; Previous walks known history;
Next retraces that history before drawing another eligible entry. Repeat All
starts a new cycle only after exhaustion.

Previous first takes the playing song back to its start. Pressed within the
song's first 3 seconds (`PREVIOUS_RESTART_AFTER_SECONDS`), it goes to the song
before it; with no song before it, the song starts again, so the button is
enabled whenever a song is loaded. The rule lives in `previousPressAction`
(`web/src/shared/player/playerQueue.ts`) and applies to every Previous control:
the player bar, the console, the mini player, media keys, the lock screen and
the desktop app's taskbar buttons.

The volume icon is a keyboard-operable mute toggle. Muting records the last
non-zero volume, and unmuting restores it while keeping the slider, master audio,
and stem mixer synchronized. The same player stage can enter browser fullscreen;
when fullscreen is unavailable or denied, it uses an in-page immersive fallback.
Escape and the visible exit control leave immersive mode without replacing the
audio element or queue.

### The song as its parts (#3035)

Full screen draws a measured catalog track as voice, drums, bass and everything
else, scrolling with the song: what was played on the left, what comes on the
right. Each part has its own shape, sized by that stem's real loudness, in
colours taken from the cover.

- **Hearing one part.** Hold a shape to hear it alone and let go to bring the
  song back; a short tap keeps it until the next tap. Mouse, finger, and Space
  or Enter work the same. `soloStems` in `playerContext.tsx` uses the stem
  mixer's playback, so the part stays in step with the song, and the full mix
  goes on until the part is really playing.
- **Ready before the press.** The parts that sound in the song are loaded,
  paused and silent, as the view opens (`warmStems` in `playerContext.tsx`), and
  stay loaded between holds. Without this a part started loading only on the
  press, and a hold shorter than the download ended before any sound. With the
  browser's data saver on, nothing is loaded ahead and a part loads when asked
  for. A stem's audio is fetched again only when its address changes, never
  when a level or the mixer mode changes.
- **Data.** The loudness curves of
  [the release live screen](release_live_and_share_images.md#loudness-curves):
  no audio is analysed in the browser. `lib/songParts.ts` groups the stems; a
  track that isn't separated is one shape, and one that isn't measured (or a
  listener's own file) keeps its cover.
- **Cost.** One canvas at 30 frames a second and at most 1.5× density, only
  while the song plays in full screen and the stage is in view. Paused, it draws once per change. The
  blurred backdrop holds still behind it. Measure with
  `IDLE_ROUTES=/player,/player#full npm run perf:idle`.
- **Parts or cover.** A **Song parts / Cover** switch in the console, shown in
  full screen for a song that has parts, picks between this view and the large
  cover. The choice is kept on the device (`lib/playerStageView.ts`,
  `resonate.player.stageView.v1`); in the cover view no canvas is mounted.
  With the console minimized to its pill, one button in the pill flips the
  choice, since the switch itself is out of sight.
- **A part that is slow or missing.** The full mix is silenced on the stem's
  `playing` event, never on `play`, so nothing goes quiet before the part is
  heard. A lane shows "Loading…" after 0.4 s. A stem that fails to load is asked
  for again after 1.5 s and 3 s; then the solo ends, the song stays whole and
  the hint says the part can't be played alone right now (`soloState` in
  `playerContext.tsx`).
- **Silence that is right.** A held part with no level where the song is says
  "Silent right now"; a part whose curve is empty for the whole song is not a
  button and says "Not in this song". Silence is then never read as a fault.
- **Opening by link.** `/player?trackId=` builds its queue with
  `mapReleaseToLocalTracks`, like the catalog, so parts come from their public
  previews there too.
- **Less motion.** With reduced motion, the whole song stands still at once and
  only a thin line marks the place.

**Full screen** under the track's title opens it, as does the control in the
console. On a phone the parts come first and the console follows below.

Covered by `web/src/lib/songParts.test.ts` and `web/tests/song-stage.spec.ts`,
both against a song with known silences.

### Console layout (#2569)

The console docks to the right edge (the default) or the left edge, floats
anywhere on the stage, or minimizes to its header row in any of those places.
The header carries a move handle, a layout menu (Dock left, Dock right, Undock,
Reset layout) and minimize/restore. Dragging the header undocks a docked console;
dropping a floating one within 56px of a side edge docks it there, with a dashed
preview of the dock while dragging. A floating console resizes from its corner,
down to 300×240px. It is kept inside the stage and above the player bar at
render time, so a window that shrinks briefly does not overwrite the remembered
spot. The move handle takes the arrow keys: on a docked console left and right
pick the side; on a floating one they move it by 16px, or 64px with Shift. The
hero artwork re-centres while the console floats or is minimized, and leaves the
left side free when it is docked left; immersive mode keeps the chosen layout.

The layout is stored per device in `localStorage` under
`resonate.player.consoleLayout.v1` (`web/src/lib/playerConsoleLayout.ts`) and
never sent to the server; a missing or corrupted value falls back to docked
right, and resetting removes the key. Under 768px the console stays stacked under
the artwork and only minimize applies. Drags write to the panel's style directly
and commit on release, so moving the console does not re-render the player at
pointer rate. This is vision-neutral product quality work.

The Shows campaign action is part of the implemented conversion feed for revenue
line (1) Shows campaign fees: active campaigns render as `Support a show` chips
linking to `/shows/<slug>`. Non-active campaign states stay disabled here
because player support means pledging is open now.

## Listening Share (Share section)

The player console's Share section shares the playing track. The share model
lives in `web/src/lib/listeningShare.ts`; `SocialShare` renders it. This is
vision-neutral product quality work: it restates the existing ADR-BM-4 artist
share and changes no fees, payouts, or monetization mechanics.

- **Deep link.** Shares point to the track's public release page
  (`/release/<releaseId>`), whose server-rendered metadata provides the cover
  art and description for the social card. The release id comes from the
  playing track or, when a queued catalog track lacks it, from the player
  actions response. Tracks without a release (device files, private tracks)
  have no public page, so the panel shows "Sharing is available for tracks with
  a public Resonate release." instead of share buttons.
- **Attribution.** Every link carries
  `utm_source=<x|facebook|reddit|native|copy>`, `utm_medium=social` (or
  `share` for the system share sheet and copied links), and
  `utm_campaign=listening_share`.
- **Copy.** X posts read `🎧 Now playing: "<title>" by <artist>`, one hook
  sentence, and `#NowPlaying #Resonate`, truncating title/artist with "…" to
  stay within 280 characters counting every link as 23. The hook is "Listen on
  Resonate." (plus the stem-by-stem mixer line only for tracks with mixer
  stems). The at-least-85%-of-every-sale claim appears **only when something
  is for sale** (the `buy_license` action is available); otherwise the copy
  makes no sale or support claim. When the artist has a live campaign (an
  available `shows_campaign` action), the text adds
  `Back <artist>'s show campaign "<title>": <campaign link>` with the same UTM
  attribution; on X the hashtags, then the hook, are dropped before the title
  and artist are shortened. Reddit titles read `"<title>" by <artist> — listen
  on Resonate`, with the 85% parenthetical only when for sale. The system share
  sheet uses the X text without hashtags; Facebook takes only the link and
  reads the release page metadata.
- **Listening share stays a listening signal (#1915).** Collectible, drop,
  license, and remix details never join this share; each has its own tailored
  share at the moment the fan acts (`collectibleShare.ts`, `campaignShare.ts`,
  `fanActionShare.ts`). **Decision on the campaign line (2026-10-31):** keep
  it. With the campaign share (#1916) shipped, we revisited the one exception
  #1913 kept and chose to retain it: a live show campaign is the artist's own
  call to action, it appears only while the campaign is active, it makes no
  money or ticket claim, and removing it would cut
  the only path from a listening share to a campaign for listeners who have
  not visited the campaign page. The tailored campaign share remains the
  richer post after a pledge or signal.
- **Release card.** The release page description reads
  `Listen to "<title>" by <artist> on Resonate — <details>.`, adding "Stream it
  or remix the stems" only when the release has mixer stems, within a
  200-character budget. `releaseShareDescription` makes the 85% claim only
  when its caller passes `forSale`; the release layout does not know sale
  availability, so it makes none.
- **Analytics.** Each completed share action records `player.track_shared` with a
  `track` subject, source `player`, and a payload of `channel`, `trackId`, and
  `releaseId`. X, Facebook, and Reddit record on click; the share sheet and copy
  record on success. The backend accepts only the enum channel and those
  identifiers, drops any other field, and resolves `artistId` from the track at
  ingest.

## Action Contract

Each action has:

- `key`
- `label`
- `status`: `available`, `disabled`, or `planned`
- optional `href`
- optional safe `reason`
- optional compact `metadata`

Authenticated responses also contain owner-scoped `library` state with the
listener's saved flag and library-row ID. Anonymous responses use `library: null`.
The identity comes only from optional JWT authentication; no caller can query
another listener's library state.

Initial action keys:

- `save`
- `add_to_playlist`
- `inspect_stems` — links to the release page, which lists every stem of the
  track.
- `buy_license`
- `remix` — when remix rights come from stem NFT metadata the player opens
  Remix Studio directly (reusing the latest matching draft); a marketplace
  remix listing still routes to the license purchase.
- `artist_room`
- `shows_campaign`
- `collect_drop`

## Privacy Boundary

The action endpoint is public and intentionally compact. It must not expose:

- hidden wallet addresses;
- owner-only marketplace lifecycle rows;
- private ownership claims;
- raw taste history;
- private community eligibility.

Marketplace/license availability is based only on public active listings with
positive amount and future expiry. Expired, sold, cancelled, zero-amount, and
owner-only inventory must not make player purchase actions available.

Shows campaign availability is stricter than general campaign discovery:
only `active` campaigns are linkable from the player. Draft, pending, funded,
booked, cancelled, refund, and released states remain disabled for this action.

## Remaining Work

- Artist room actions remain planned until public listener room eligibility and
  deep links are available from the action endpoint.
- Collect/drop actions remain planned until active drop state has a public,
  redacted player contract.
- Remix and marketplace/license chips should continue to be hardened as their
  downstream workflows evolve, but no new analytics event names are required for
  this slice.

## How To Test

Backend:

```bash
cd backend
npm run test -- catalog.controller.spec.ts catalog.controller.http.spec.ts
npm run test:integration -- catalog.integration.spec.ts
```

Frontend:

```bash
cd web
npm run test:unit -- api.test.ts productAnalytics.test.ts PlayerActionPanel.test.tsx listeningShare.test.ts
```

Manual:

1. Open `/player?trackId=<published-track-id>`.
2. Confirm Now Playing actions render in the right console without shifting
   playback controls.
3. Confirm save changes to `Saved` after success and add-to-playlist uses the
   existing playlist flow; activating Saved removes the track and returns it to
   Save without a reload.
4. Confirm marketplace/license appears only when an active public listing exists.
5. Confirm Support a show links to `/shows/<slug>` only when the playing artist
   has an active campaign, with title/funding progress shown on the chip.
6. Confirm disabled/planned actions show safe reasons.
7. Add a track, selection, album, and playlist; confirm source order is retained,
   duplicates are skipped, and the current track is not interrupted.
8. On `/catalog` (Releases, Artists, Playlists) and the home rails, hover a
   card, open its queue button or right-click it, and choose Add to Queue;
   confirm nothing starts playing and the toast reports the queued tracks.
9. Enable shuffle and confirm every queued track plays once before Repeat All
   starts another cycle; add and remove entries during the cycle.
10. Mute and unmute with pointer and keyboard, then enter and exit immersive mode
   with its button and Escape; confirm playback position and queue stay unchanged.
12. Dock the console left from its layout menu, minimize it, and reload: it
    stays docked left and minimized. Drag the header into the stage to undock
    it, resize it from the corner, drop it on the right edge to dock it, and
    focus the move handle to move it with the arrow keys. On a phone width only
    minimize is offered. `npx playwright test tests/player.spec.ts` covers this
    (PLAYER-06, PLAYER-07).
11. Play a published track and use each Share button; confirm the
    link opens `/release/<id>` with `utm_campaign=listening_share` and the X
    and Reddit drafts carry the track copy. Play a device file and confirm the
    panel shows the published-tracks note instead of buttons.

## References

- [#1005](https://github.com/akoita/resonate/issues/1005)
- [#1367](https://github.com/akoita/resonate/issues/1367)
- [#1614](https://github.com/akoita/resonate/issues/1614)
- [#2569](https://github.com/akoita/resonate/issues/2569)
- [#2699](https://github.com/akoita/resonate/issues/2699)
- [Strategy execution plan](../strategy/next_generation_music_platform_execution_plan.md)
- [Agent Taste Intelligence](agent_taste_intelligence.md)
- [Marketplace Listing Lifecycle](marketplace_listing_lifecycle.md)
- [Resonate Shows](resonate_shows.md)
- [Remix Studio](remix_studio.md)
- [Listener Community Network](listener_community_network.md)


## Save and control a listening session

Implemented for #1724, #1721 and #1723. These
controls serve listeners and curators; they are vision-neutral product quality.

**Clear queue** sits in the same Queue header chip row whenever the queue
holds tracks other than the playing one. It removes every other position in one
step (played and upcoming), keeps the current track playing, and empties the
queue when nothing is current. It cancels a queue repeat plan (a track repeat
stays). A status line offers **Undo**, which restores the full list, its
position and its playlist source without restarting playback; Undo is offered
only while the queue is still exactly what the clear left, so any later add,
removal or play retires it.

**Save queue as playlist** appears beside the Queue heading for ad-hoc or modified
queues. It snapshots past, current and upcoming tracks in manifest order, never
shuffle traversal order. An unchanged playlist links to its source. Provenance
survives player-state restoration; a coincidental content match does not create
source identity. Saving uses existing folder selection and private defaults and
does not change playback or overwrite the source playlist.

Unsupported local entries are listed and require confirmation before omission.
Deleted or unavailable catalog entries cause the server to reject the entire
save, with no partially created playlist. The dialog identifies those entries
and requires confirmation before retrying without them. Authenticated snapshots create the
playlist and resolve catalog entries into the owner's library in one database
transaction. An API failure is surfaced rather than silently creating a local
replacement. Signed-out saves use local storage; public sharing still requires
account synchronization.

**Loop and repeat** is available in the compact bar and full player. On the
player page the console owns the panel and the compact bar does not repeat it.
The panel is a console module rather than a form: a `.studio-label` kicker,
status LEDs for an armed passage or repeat plan, hairline rules instead of
nested boxes, inset rack wells with mono readouts, and the same chip family as
the Now Playing action row.
A–B markers
are seconds within a known track duration. The timeline highlights the range;
seeking is clamped within it, and B returns to A. Editing applies on Update
passage; Clear passage restores normal playback. Track changes clear markers.

Finite repeats count **additional** replays (minimum 1; the field has − / + step
buttons because the console hides native number spinners). A track plan advances after its last
replay; a queue plan finishes after its last complete cycle. Manual seeking does
not consume counts; selecting/skipping another track cancels a track plan.
Queue replacement/clear cancels a queue plan; additions/removals follow existing
queue and fair-shuffle rules. Finite and infinite repeats replace each other.
A–B loops take priority without consuming counts. Finite plans survive in-app
navigation, but are not persisted across browser sessions.

**Set repeats** in any single-track menu (queue rows, library, playlists,
release and browse rows) sets a track plan for a track that is not playing.
The count is held per track (`scheduledRepeats` in the player context) and
becomes the track plan when that track next starts, emitting
`player.repeat_count_set` then; on the playing track it acts like the panel.
A count of 0 cancels it. A queue plan in progress keeps the single repeat slot,
so the scheduled count waits for a later start of that track. Queue rows show a
↻N badge. Scheduled counts live in memory only, like other finite plans.

**Multi-select in track lists.** The player queue and the playlist page let a
listener select several rows: Shift+click for a range from the anchor,
Ctrl/Cmd+click to toggle a row, Ctrl/Cmd+Shift+click to add a range; on the
focused list ↑/↓ (Home/End) move and select one row, Shift extends from the
anchor, Ctrl/Cmd+↑/↓ moves without selecting and Ctrl/Cmd+Space toggles,
Ctrl/Cmd+A selects all, Enter plays, Delete removes and Escape clears. A plain
click still plays. The model is pure (`web/src/lib/listSelection.ts`, unit
tested) and wired by `useListSelection`; the list is an ARIA `listbox` with
`aria-multiselectable` and `aria-activedescendant`. The selection clears
whenever the list's rows change, so an index never points at another track.
A `TrackSelectionBar` above the list and the right-click menu on a selected row
offer the same actions: queue: Play next, Loop these (replaces the queue with
the selection and sets Repeat All), Set repeats (the same count on each track,
via the Set repeats dialog), Add to playlist, Remove from queue (one
`removeQueueTracks` call; the playing track keeps playing if it survives);
playlist: Play, Loop these, Play next, Add to queue, Set repeats, Add to
playlist, Remove from playlist (one confirmed write, `removeTracksFromPlaylist`).
A queue row's own menu now adds *its* track to a playlist (it used to add the
playing track) and offers Remove from queue. The library track list keeps its
earlier checkbox selection; moving it to the shared model is a follow-up.


### A calmer `/player` console

The `/player` console follows the Session Dock's calm: the queue is the main
event, the rest is one quiet line until asked. About this track and Ask the DJ
are two closed rows side by side (an opened one takes the full width; Ask the
DJ starts closed and this device remembers it open, `resonate.askDj.open.v1`).
Ask the DJ keeps one short hint; the microphone notice shows once, before the
first use of voice (`resonate.askDj.voiceNotice.v1`), instead of under the box
every time. The queue heading reads **Up next** with the place and minutes
left, and Save queue as playlist and Clear queue become icon buttons on that
line. Queue rows show the title over the artist, Loop and repeat sits under
the queue, and Share is a closed row. Styles: `web/src/styles/player-calm.css`.

A fold button ends the **Now playing actions** line. Folded, the four main
actions become one row of icon buttons (their labels stay as accessible
names), the secondary pills and About this track / Ask the DJ step aside, and
the queue takes the room. The choice is kept on this device
(`resonate.player.actionsCollapsed.v1`, `web/src/lib/playerActionsCollapsed.ts`).
A listener's own file (no catalog identity) keeps **Add to playlist** and one
quiet line saying stems, remix and Ask the DJ need a catalog track, instead of
an empty panel; its hero shows no AI-disclosure badge, since a device file
has no declaration. For a fully AI-generated track, **Buy or license** stays
disabled and says such music is never sold or licensed (ADR-BM-4 AI policy).

### Session Dock on every page (#2699)

Off `/player`, the same console layout carries a compact **Session Dock**
(`web/src/components/player/SessionDock.tsx`): now playing with its artwork,
the queue (play a row, remove it, drag it onto a playlist) and Loop and repeat.
It sits in `.app-stage`, the area under the top bar: docked left or right as a
column beside the page (content moves over, nothing is covered), floating over
the page, or folded into the player bar. It shares
`resonate.player.consoleLayout.v1`, so docking, floating or folding it on any
page does the same on `/player`. The player bar's queue chip (place in the queue
and minutes left, beside the volume, `aria-pressed` while the dock is open)
folds and unfolds it (on `/player`, the console). Folded, nothing floats over
the page: Loop and repeat becomes a bar button whose panel opens above the bar
and closes on Escape or an outside click; the folded dock reappears as a drop
capsule only while something queueable is dragged. It appears whenever
there is a queue, and while a queueable drag is in progress even when the queue
is empty.

Dragging opens three drop lanes (`QueueDropLanes.tsx`, also in the `/player`
console): **Play now**, **Up next** and **Later**. The dock accepts the drag
payloads the playlists panel already understands (library rows and selections,
library album and artist cards, release rows, selections and artwork, playlist
rows) plus an in-memory offer for sources that hold or fetch their tracks:
catalog and Home cards (resolved on drop with `resolveCardQueueTracks`) and
whole playlists from the playlists panel and from the playlist cards on the
Library Playlists tab (`web/src/lib/queueDrag.ts`; unavailable tracks are left
out, as when a playlist is played). Only
drags that started in the page are accepted, so drag data from another site
cannot point the player at an arbitrary URL. Queue rows drag with a `track`
payload and a queue-row marker type, so they copy onto playlists and are never
offered back to the queue.

Phones get no floating panel: the queue button opens a Session sheet (native
`<dialog>`) with now playing, the queue, shuffle and repeat mode, and Loop and
repeat. Below 768px the player bar keeps only the track, previous, play, next
and that queue button, all inside the bar (previous drops below 360px), and a
fade behind the bar keeps page content from showing around it. On wide screens
the bar's floating queue chip shows only while the dock is folded, since the
open dock already shows the place in the queue. A docked dock runs the full
height beside the page, its bottom edge level with the player bar, and the bar
spans only the page column, so the two never overlap.

Slice 2 (#2699): the dock has **Session** and **Playlists** tabs. Where the
dock can show (off `/player`, wide enough for it), the top bar's playlists
button and Ctrl/Cmd+J open the Playlists tab (`GlobalPlaylistPanel` with
`variant="embedded"`) instead of the side drawer; `uiStore.isDockAvailable`
decides, and the drawer stays for `/player` and narrow screens. The tabs are
spring-loaded: a queueable drag over Session switches to the queue, a drag over
Playlists to the playlists. In the queue, rows drag to reorder
(`moveQueueTrack`), anything queueable dropped between two rows lands exactly
there (`insertQueueTracksAtGap`, which moves an already queued track rather
than duplicating it and never moves the current one), and a coral line marks
the gap. Alt+Up/Down on a focused row moves it and announces the new position.
The `/player` console's queue takes the same row reordering and between-row
drops (`useQueueGapDrop`, shared with the dock); its keyboard keeps the
existing selection keys.

### Sidebar width and icon rail (#2699)

On screens 1280px and wider the left navigation's edge drags between 200 and
340px; dragging past 150px folds it to the 72px icon rail. Double-click the
edge, press Enter or Space on it, or use the button beside the logo to fold or
open it; the arrow keys, Home and End resize it. The choice is stored per device
under `resonate.sidebar.v1` (`web/src/lib/sidebarLayout.ts`) and applied by the
root layout's first-paint script, so the page does not shift on load. Tablets
always use the rail. The rail (folded or tablet) shows icon tooltips, turns the
environment label and new-item badges into dots, and hides labels visually only, so
links keep their names for screen readers.
### Analytics and API

`POST /playlists` accepts optional `queueContext` with `origin: player_queue`,
`sourceKind: ad_hoc | modified_playlist`, `queueCount`, and `omittedCount`.
Authenticated queue saves emit one server `playlist.created` event containing
that context and `savedTrackCount`; the browser emits no duplicate creation.
Names and track titles are excluded from that event. Folder ownership and track
availability are checked before committing a snapshot.

The authenticated product-event ingestion path accepts
`player.segment_loop_enabled`, `player.segment_loop_updated`,
`player.segment_loop_disabled`, `player.repeat_count_set`,
`player.repeat_count_updated`, and `player.repeat_count_cleared`. Payloads carry
canonical track/artist/release and playback context when available, plus range
milliseconds or target/configured/remaining counts. The server validates ranges
and counts and discards unrelated payload fields. Signed-out interactions do
not upload events. Automatic loop/repeat iterations emit no control-action
events; segment loops never reset qualifying-play state.

### Verification

- `web/src/lib/listeningSession.test.ts`: provenance, snapshots, boundaries,
  repeat counts and repeated shuffle cycles.
- `web/src/lib/queuePlaylist.test.ts`: atomic client request, failure/cache
  behavior, and no duplicate analytics.
- `web/tests/listening-session.spec.ts`: real player context with controlled
  audio events, queue snapshots, provenance and loop/repeat interaction.
- Backend playlist Testcontainers and analytics HTTP/envelope/bridge suites
  cover persistence, owner checks and event acceptance.
- Refresh the player overview with `CAPTURE_ONLY=player.png` using
  `web/scripts/capture-help-screenshots.mjs`. Set `CAPTURE_LISTENING_HELP=true`
  when running the passage-loop browser scenario to refresh the populated
  controls illustration.
- Verify desktop and mobile controls with keyboard focus, then perform a
  combined staging walkthrough before closing the milestone.

No new environment variables, schema migration, pricing, payout, or contract
changes are required. Named saved passages and cross-device repeat plans remain
out of scope.

### Empty queue and plain labels

When the queue is empty the Player page shows a clean empty state: no cover
left over from the last session, no time or playhead, a disabled Play button
and no Share section. The console sections use plain names: Now playing,
Progress, Volume, Queue and Share.

### Library selection to the queue

The Library selection bar offers **Play now**, **Play next** and **Add to
queue** for the ticked tracks (unavailable tracks are skipped), and dragging
a ticked track carries the whole selection to the dock's Play now / Up next /
Later lanes.

### Collection Play buttons follow playback

The Play button at the top of a playlist (own or public), a release, a library
album, and the catalog, profile and library artist pages is one shared
component, `CollectionPlayButton` (`web/src/components/player/CollectionPlayButton.tsx`).
While that collection is what the player is playing it shows Pause; once paused
it shows Resume, which calls `togglePlay` and continues the current track from
its position instead of restarting the collection.

The match rule lives in `isCollectionActive` (`web/src/lib/collectionPlayback.ts`):

- A playlist matches by the queue source the player recorded when it was
  started, as long as the current track belongs to the playlist. Adding,
  removing or reordering queue tracks keeps the link; a track added from
  elsewhere returns the button to Play while it plays.
- Albums, releases and artists have no recorded source, so they match when
  the queue holds exactly their tracks, in any order (shuffle keeps the match).
- Replacing the queue with anything else, or clearing it, returns the button
  to Play, which starts the collection from the top. Queue edits never change
  a saved playlist.

Covered by `web/src/lib/collectionPlayback.test.ts` and
`web/tests/collection-play-button.spec.ts`.

### About this track (#2771)

Now Playing (under the action panel) and the AI DJ page (under Now & Up next)
offer **About this track**, a native `<details>` disclosure
(`web/src/components/track/TrackAboutPanel.tsx`) that loads only when opened.

`GET /catalog/tracks/:trackId/about` (optional JWT; `sessionId` query optional)
returns grounded facts shaped by the pure `shapeTrackAbout`
(`backend/src/modules/catalog/track_about.ts`). Every field is
`{ value, source }`; an unknown fact is `value: null` and the view reads "Not
known yet". Sources and what feeds them:

| Source | Fields | From |
| --- | --- | --- |
| `credits` | artists (name, profile id, primary/featured) | per-track artist list, else release credits, else the release's primary artist; featured names from the release. A name is linked only to a resolved credit; an `ambiguous` credit is shown by name only, with no profile, Follow or note |
| `release` | title, release, year, genre, label | release metadata the artist entered |
| `measurement` | tempo (rounded BPM), key, energy band | the original stem's stored analysis through `measuredTrackFeatures` (confidence cut-offs apply) |
| `artist_declaration` | AI disclosure | the track's AI-use declaration |
| `artist_profile` | artist note (at most 400 characters) | the linked primary artist's own profile summary |
| `artist_note` | track note (at most 280 characters), credited to the release's artist | the artist's own note about this track (#2794), only while active |
| `artist_intro` | intro (credited name, duration) | an intro the artist recorded in their own voice (#2795), only while active |
| `pick_note` | up to two reasons and who curated | the listener's own `AgentPickNote` for this track in the given DJ session; nothing without a session, and never shown to anyone else |
| `shows` | live show campaign | a pledge-open campaign (same rule as the Support a show chip: active, artist authority, escrow linked) of a resolved credit, with a future deadline |

No model writes anything here, and a track that is not publicly visible
answers `404`. The same shape is what the Ask the DJ chat (#2773) reads. On the
AI DJ page the panel links to Now Playing for Save and Add to playlist.

#### Artist notes (#2794)

The release owner, or a manager with track-metadata rights, writes one note
per track on the release page (`TrackArtistNoteEditor`):
`PUT /catalog/releases/:releaseId/tracks/:trackId/artist-note` `{ text,
assisted? }` and `DELETE` on the same path. The text is normalized (whitespace
folded, control and invisible formatting characters dropped), at most 280
characters, and may not contain links (`track_artist_note.ts`); it renders as
text only. It is stored in `TrackArtistNote` (`status` active or removed;
`assisted` marks a draft saved from the artist assistant, #2798).

About this track shows an active note first, as "<artist>, about this track",
with a "Report this note" link to the public report form prefilled with the
release and track. Ask the DJ quotes it in "about" answers, labelled
`artist_note`, before the profile text. In the admin takedown queue a notice
on a track with a note shows the note and "Remove the note only"
(`DELETE /catalog/admin/tracks/:trackId/artist-note`, admin or operator,
audited as `catalog.artist_note_removed`): the note stops showing everywhere at
once, the track stays, and the artist sees it as removed and can write a new
one. The reviewer then closes the notice as not upheld for the track, saying in
the statement of reasons that the note was removed. Tests: `track_artist_note.spec.ts`, `track_artist_note.integration.spec.ts`,
`catalog.controller.http.spec.ts`, `ask_dj.spec.ts`,
`web/src/components/content/TrackArtistNoteEditor.test.tsx`.

#### Drafting assistant for notes (#2798)

While editing a note, **Suggest a draft** calls
`POST /catalog/releases/:releaseId/tracks/:trackId/artist-note/draft` (same
authorization as the note). It returns `{note, moods, basis, thin, draftedBy}`
and saves nothing. Rules draft from stored facts only
(`track_note_assist.ts`): title, release and year, genre, label, featured
credits, measured tempo, key and energy, descriptor families and vocal tag.
`thin` says when there was little to go on. Suggested mood tags are catalog
moods the release does not already have, derived from the measured energy,
tempo and families; **Add these tags** writes them with
`PATCH /catalog/releases/:releaseId` (`moods`), only on the artist's click.

An optional model step (`TrackNoteAssistant`) rewrites the same facts into one
note when `ARTIST_NOTE_ASSIST_STRATEGY=model` and a key is set (default
`rules`, the off switch), within per-user and global daily limits. Its reply
must pass the note rules and contain no number that is not a stored fact;
otherwise the rules draft is used. A note saved from a suggestion is stored
with `assisted: true`.

#### Artist-recorded intros (#2795)

The same people record or upload a spoken intro per track on the release page
(`TrackArtistIntroEditor`): in the browser through `MediaRecorder` where it is
available (it stops by itself at 20 seconds), or as an audio file (a phone
voice memo works). They listen back, tick "This is my own voice, recorded by
me. It is not synthetic, generated or cloned." and save. No synthetic voice or
voice clone is ever made by Resonate (ADR-TE-8).

`PUT /catalog/releases/:releaseId/tracks/:trackId/intro` (multipart `intro`
plus `ownVoice=true`; at most 5 MB; WebM, Ogg, MP4/M4A, AAC, MP3 or WAV)
authorizes first, then requires the confirmation, then decodes the upload with
ffmpeg to mono PCM (at most 25 s decoded), measures 5 to 20 seconds on the
decoded audio, and re-encodes it to a loudness-normalized mono MP3 with no
metadata (`track_artist_intro.ts`, `TrackArtistIntroService`). Nothing of the
uploaded container is kept. The row (`TrackArtistIntro`) stores the storage
URI, duration, the time and wording version of the confirmation
(`own-voice/v1`) and a status. Replacing an intro deletes the old file;
`DELETE` on the same path removes the row and the file.

Listeners hear it at `GET /catalog/tracks/:trackId/intro/audio` (byte ranges,
`private, max-age=60`), only for an active intro of a track that is published,
clean and publicly visible. About this track offers it as a native audio player
(`preload="none"`) with "Report this intro". The owner preview is
`GET /catalog/releases/:releaseId/tracks/:trackId/intro/audio`. In the admin
takedown queue the intro plays next to "Remove the intro only"
(`DELETE /catalog/admin/tracks/:trackId/intro`, audited as
`catalog.artist_intro_removed`): it stops playing at once, the artist still
hears it and can record a new one. The intro is listed in the personal data
export; account erasure deletes the row and the stored audio.

#### Intros in AI DJ sessions (#2796)

The public track (`GET /catalog/tracks/:trackId`) carries `introDurationMs`:
the length of an active intro, or `null`. Only that number is public; a
removed intro and who recorded it stay out. When the AI DJ queues tracks
(`resolveDjQueue`), a track with an intro gets `djIntro` (the public audio URL
and length). No other queue sets it, so intros play only in DJ sessions.

When a DJ track starts, `playQueue` asks `decideDjIntro` (`web/src/lib/djIntros.ts`):

- the listener setting **Play artist intros** is on (Settings → AI DJ,
  stored on the device, on by default);
- at least two tracks have started since the last intro (at most one intro
  every three tracks);
- this track's intro has not played in this session (kept in
  `sessionStorage`, so a reload does not replay it).

If it plays, the main audio pauses and the intro plays on its own audio
element at the player's volume. The player bar shows "Intro by <artist>" with
**Skip intro**; Next and the Media Session next action skip the intro, not the
track; play/pause pauses the intro. The track starts when the intro ends, is
skipped, fails (blocked autoplay, missing file) or runs past 25 s, and any
other track request cancels it. Because the intro never goes through the main
element, it records no playback events, heartbeats, completions, stats or
payouts. The player has no crossfade, so there is nothing to fade around.

#### Measuring artists inside the DJ (#2799)

Each intro's outcome is a product event `agent.artist_intro` with
`action` `finished`, `skipped` or `failed` and the track id; turning the
setting off or on sends `turned_off` or `turned_on`. They are sent only under
the listener's analytics consent and are never playback events. The product
route keeps the action (unknown actions are refused with 400) and an id-shaped
track id, and drops anything else. The AI DJ quality dashboard's
`artistVoice` section ("Artists inside the DJ", admins only) shows the share
of playable tracks with an active note and with an active intro, how many of
those notes started from a suggested draft versus by hand, intro plays, skips
and failures with the skip rate, and intros turned off against the browser
sessions that heard one. Counts only; see
[Analytics dashboard](analytics_dashboard.md).

The site's Permissions-Policy allows the microphone for Resonate's own origin
only (`microphone=(self)`), which recording here and Ask the DJ voice input
need; the browser still asks the person.

Tests: `track_artist_intro.spec.ts`, `track_artist_intro.controller.http.spec.ts`,
`track_artist_intro.integration.spec.ts` (real ffmpeg where installed),
`track_artist_intro_erasure.integration.spec.ts`,
`web/src/components/content/TrackArtistIntroEditor.test.tsx`,
`web/src/lib/introRecorder.test.ts`.

Tests: `backend/src/tests/track_about.spec.ts` (every field carries a source,
unknown stays null), `track_about.integration.spec.ts` (real Postgres, pick-note
privacy, hidden tracks), `catalog.controller.http.spec.ts`, and
`web/src/components/track/TrackAboutPanel.test.tsx`, `web/src/lib/trackAbout.test.ts`.
