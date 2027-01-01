# Shared client code

Code here is platform-neutral: it must run in the web app, in other clients,
in Node scripts and in tests. It has no React, Next.js, browser globals
(`window`, `document`, `localStorage`, `navigator`) or imports from the rest of
`web/src`. Configuration (API origin, storage, session callbacks) is passed in
by the caller. `npm run lint` enforces this (`eslint.config.mjs`).

The web app wires it in `src/lib` (for example `src/lib/api.ts` creates its
request helper with `createApiRequest`). Old `src/lib` paths of moved modules
re-export from here so existing imports keep working. Where a module keeps
something in storage, the shared version takes the store as an argument and
the `src/lib` file passes the browser's (`billingCurrency.ts`, `crates.ts`).

| Module | What it holds |
| --- | --- |
| `api/request.ts` | API request core, `ApiRequestError`, error wording |
| `api/types.ts`, `api/types/` | API request and response types, one file per area (re-exported by `src/lib/api.ts`) |
| `api/client.ts` | `createResonateApi`: listener endpoints (sign-in, catalog, follows, playlists, library, play events, search) bound to one origin |
| `api/auth.ts`, `catalog.ts`, `follows.ts`, `playlists.ts`, `library.ts`, `playback.ts`, `search.ts` | Those endpoint groups; `src/lib/api.ts` re-exports them under their old names |
| `api/constants.ts` | Constant lists those types are built from (stem types, stats windows) |
| `billingCurrency.ts` | Which currency prices are shown in, and money formatting |
| `crates.ts` | Crate Digger types and helpers |
| `stemSource.ts` | Stem sources and license wording |
| `player/` | Player track shape (`track.ts`), track identity, queue logic and queue feedback wording |
| `catalog/catalogDisplay.ts` | Catalog display helpers: artist credits, counts, ages, genres, stem grouping. Artwork URLs come from a builder the caller passes |
| `verificationSemantics.ts` | Release verification and review states |
| `remix/` | Remix recipe logic: structure, beat grid, cues, parts, FX, mashup, gain |
| `accountRestriction.ts` | Wording for suspended and closed accounts |
