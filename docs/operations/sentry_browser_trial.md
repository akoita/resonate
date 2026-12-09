# Sentry browser trial

The web app already reports browser errors to Cloud Error Reporting (see
[Browser error reporting](./browser_error_reporting.md)). That works, but the
stacks point into minified code and say nothing about what the visitor did
before the crash. This trial adds **Sentry** for the browser side only, next to
the existing reporter, so the two can be compared. Server-side monitoring
(traces, logs, uptime, SLOs) stays on Google Cloud.

It is **off by default**: without a DSN at build time, no Sentry code is
downloaded.

## What it turns on

| Feature | Plain words | Setting |
| --- | --- | --- |
| Errors with readable stacks | Each error is shown against the real source file and line, because the build's source maps are uploaded to Sentry. | Source maps at release time |
| Breadcrumbs | The trail before an error: page changes, clicks, requests. Console messages are left out. | Default, scrubbed |
| Session Replay on error | A rebuild of the page (not a video) for the moments before an error. All text and inputs are masked, media is blocked, random sessions are never recorded. | `replaysOnErrorSampleRate: 1`, `replaysSessionSampleRate: 0` |
| Release health | Crash-free sessions per release. The release id is `BUILD_VERSION`, the same one Error Reporting shows. | Default |
| Web Vitals | Load and responsiveness on real devices, for 5% of page loads. | `tracesSampleRate: 0.05` |

## How it works

1. `web/src/instrumentation-client.ts` loads `lib/monitoring/sentryClient.ts`
   as a separate chunk when `NEXT_PUBLIC_SENTRY_DSN` was set at build time.
   Errors before that chunk loads are still caught by the existing reporter.
2. The SDK sends its envelopes to our own `POST /api/monitoring/sentry`
   (a **tunnel**). The route checks that the envelope is addressed to the
   configured Sentry project and forwards it. The CSP needs no new origin,
   ad blockers don't drop reports, and Sentry sees our server's address
   rather than the visitor's.
3. At release time, `publish-deployable-images.yml` injects a debug id into
   each browser chunk and uploads its source map with `sentry-cli`, when the
   environment has a Sentry token. `prepare-frontend-runtime-context.sh`
   then deletes every `.map` file, so the image never serves them.

## Privacy and cost

- No user id, cookies, headers, request bodies or query strings
  (`dataCollection`, `beforeSend`, `beforeBreadcrumb` in
  `lib/monitoring/sentryPrivacy.ts`). URLs of other sites, such as chain RPCs
  that carry keys, are cut to their origin.
- No trace headers are added to API calls (`tracePropagationTargets: []`).
  Joining browser and API traces needs the API's CORS policy to allow them
  first.
- At most 5 error events per page load, extension noise ignored, and the
  tunnel forwards at most 600 envelopes a minute per web instance.
- Sentry's free plan holds 5,000 errors and 50 replays a month. Going over
  drops events; it never bills unless a card is added to the account.

## Local mode (no account)

Sentry's CLI can collect the same data on your machine while you develop, with
no account and no DSN. People see it in a viewer; agents read it from the
command line, which helps them check their own changes:

```bash
cd web
npx sentry@latest local run --session web -- npm run dev
```

`sentry local run` starts a local server on port 8969 and passes its URL to the
dev server as `NEXT_PUBLIC_SENTRY_SPOTLIGHT`; the app then sends errors,
breadcrumbs and page-load traces there. Open the printed `local.sentry.dev`
link to watch, or query it:

```bash
npx sentry@latest local event list --session web
```

Only `localhost` URLs are used and production builds ignore the variable.
Without a DSN, replays are not recorded locally.

## Turning it on for an environment

The deployment values (Sentry project, token, which environment) live in
`resonate-iac`. In short: set the `NEXT_PUBLIC_SENTRY_DSN` variable for the
build, and the `SENTRY_AUTH_TOKEN` secret plus `SENTRY_ORG` and
`SENTRY_WEB_PROJECT` variables on the GitHub environment for source maps (see
[environment variables](../deployment/environment.md)). Turning it off is
removing the DSN variable and deploying again.
