# Shared client code

Code here is platform-neutral: it must run in the web app, in other clients,
in Node scripts and in tests. It has no React, Next.js, browser globals
(`window`, `document`, `localStorage`, `navigator`) or imports from the rest of
`web/src`. Configuration (API origin, storage, session callbacks) is passed in
by the caller. `npm run lint` enforces this (`eslint.config.mjs`).

The web app wires it in `src/lib` (for example `src/lib/api.ts` creates its
request helper with `createApiRequest`). Old `src/lib` paths of moved modules
re-export from here so existing imports keep working.

| Module | What it holds |
| --- | --- |
| `api/request.ts` | API request core, `ApiRequestError`, error wording |
| `api/types.ts` | API request and response types (re-exported by `src/lib/api.ts`) |
| `verificationSemantics.ts` | Release verification and review states |
| `remix/` | Remix recipe logic: structure, beat grid, cues, parts, FX, mashup, gain |
| `accountRestriction.ts` | Wording for suspended and closed accounts |
