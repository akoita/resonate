# Installable Web App: OS Media Controls and Offline Page

**Status:** `implemented`
**Audience:** listeners on phones, tablets and desktops; frontend developers
**Surface:** global (player and every page of the Next.js frontend)

## What it does

- **OS media controls.** The web player publishes the current track to the
  operating system through the Media Session API. The phone lock screen and
  notification shade, headphone and car buttons, and keyboard media keys show
  the title, artist, album and cover, and can play, pause, skip next/previous,
  seek to a position, and skip back or forward 10 seconds.
- **Offline page.** A service worker shows a branded "You're offline" page
  when a page cannot load, instead of the browser's error. The page retries by
  itself when the connection returns.

## How it works

### Media Session (`web/src/lib/mediaSession.ts`)

- `useMediaSession` is called once in `PlayerProvider`
  (`web/src/lib/playerContext.tsx`) with the current track, artwork, playing
  state, the main audio element and the player's own actions (play, pause,
  next, previous, seek, stop). OS actions go through the same code paths as
  the on-screen buttons, so segment loops, mixer stems and repeat plans behave
  the same.
- Position state is sent on discrete audio events (metadata, duration change,
  seek, play, pause, rate change), not on every time update: the OS
  extrapolates the position while playing.
- A track without cover art falls back to the 512 px app icon.
- Feature-detected: where `navigator.mediaSession` is missing, nothing changes.
  Unknown actions are ignored per action.

### Service worker (`web/public/sw.js`)

- **Page loads:** network first (with navigation preload). Only a failed
  network request is answered, with the precached `web/public/offline.html`.
- **Hashed build assets** under `/_next/static/` are cached first and capped at
  150 entries; their names change on every build, so they never go stale.
- **Never cached:** anything under `/api/`, other origins (API, audio storage,
  RPCs), and non-GET requests.
- `web/src/components/system/ServiceWorkerRegistrar.tsx` registers the worker
  after the page settles, in production builds only (`next dev` is
  unaffected), with `updateViaCache: "none"`. `next.config.js` serves `/sw.js`
  with `Cache-Control: no-cache, no-store, must-revalidate`, so a new deploy's
  worker is picked up on the next visit.
- **Kill switch:** building with `NEXT_PUBLIC_SERVICE_WORKER=off` skips
  registration and unregisters a worker an earlier build installed. Bump
  `CACHE_VERSION` in `sw.js` to drop every cache the worker made.

## Not yet

- No offline playback, cached API answers or cached audio.
- No custom install prompt; browsers offer installation from the manifest.

## Testing

- Unit: `cd web && npx vitest run src/lib/mediaSession.test.ts src/lib/serviceWorker.test.ts`
- Manual (Android Chrome): play a track, lock the phone, check the controls;
  install the app, switch to airplane mode, open it and check the offline page.
