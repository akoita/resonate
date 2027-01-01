# Playing-cost harness

Status: **implemented** (tooling and guardrail) · Audience: frontend developers,
agents doing perf work

`npm run perf:playing` (in `web/`) measures what Resonate costs while a song
plays and the listener is on some page. That is the state the app spends most
of its life in, and the other harnesses do not see it.

| Harness | Question |
| --- | --- |
| [`perf:home`](home-performance-harness.md) | How fast does Home paint? |
| [`perf:idle`](idle-cost-harness.md) | What does an open tab cost while nothing happens? |
| [`perf:load`](load-cost-harness.md) | How much CPU does opening a page burn? |
| `perf:playing` | What does the app cost, second after second, while music plays? |

## Running it

```bash
cd web
NEXT_PUBLIC_MOCK_AUTH=true npm run build && npm start -- -p 3001
npm run perf:playing
PLAYING_ROUTES=/library PLAYING_LIBRARY_TRACKS=1000 npm run perf:playing
```

The probe (`web/scripts/measure-playing-cost.mjs`) starts the same fake API as
`perf:load`, with a library of 300 tracks and a long silent song. It plays the
library, visits each route by in-app navigation so the song keeps playing,
waits for the page to settle, and measures a window. It prints main thread time
per second, CPU of the renderer and GPU processes, heap, DOM size and the tab's
memory (Linux only). Settings are listed at the top of the script. Results go
to `web/build/perf/playing-latest.json`.

Compare runs only on the same machine. A machine with no graphics card draws in
software, so its GPU column is far higher than a listener's would be.

## What it found (January 2027)

Same machine, 300 tracks, production builds, one run each:

| Page | Main thread, ms per second | Renderer CPU | GPU process CPU | Tab memory |
| --- | --- | --- | --- | --- |
| Library | 136 → 25 | 26% → 4% | 11% → 2% | 276 → 194 MB |
| Home | 157 → 35 | 31% → 10% | 55% → 24% | 306 → 232 MB |
| Catalog | 94 → 15 | 18% → 3% | 36% → 7% | 294 → 221 MB |
| Player | 116 → 21 | 20% → 5% | 97% → 98% | 304 → 225 MB |

Four causes, four rules:

1. **The song's position lived in the player context.** It changes four times a
   second, so every page and list that reads the player rendered again each
   time. It now has its own store (`web/src/lib/playerPosition.ts`), read only
   by the small components that draw it. `playerPosition.test.ts` lists them.
2. **The progress bar had a CSS transition.** Each step restarted it, so the
   page kept drawing frames. What follows the position has no transition.
3. **Lists loaded full-size covers.** An uploaded cover can be 4096 pixels wide
   and was decoded whole to fill 48. `CoverThumb` asks for the shown size, when
   the row is near the screen, and falls back to the original if it can't be
   resized. The resized copy comes from `/release/:id/cover/:version/:width`,
   which checks with the API on every request, so a withdrawn or replaced cover
   goes away at once. `next/image` answers from its own copy first.
4. **Hovering a cover rendered the whole Library again** to show its preview.
   `CoverPreview` keeps that state to itself.

With 1,000 tracks, moving over five covers went from about 790 ms of main
thread time to about 405 ms (script: 220 ms to 18 ms). Rows of a long library
also use `content-visibility`, which cut layout and style on opening from about
240 ms to 130 ms (means of two runs). Playlist rows are left out because their
drop line and blend note sit outside the row, where it would clip them.

Covers also answer with a content tag now. The browser still asks each time
(`no-cache`), so a replaced or withdrawn cover is never shown from a stale
copy, but an unchanged one costs a short 304 instead of a full download.

## Still open

- The Player page's decorative motion keeps the GPU process as busy as before.
- The wallet library (about 100 KB compressed) is part of every page's
  JavaScript. Loading it on demand touches sign-in, so it needs its own change.
- The shared stylesheet is about 83 KB compressed on every page.
