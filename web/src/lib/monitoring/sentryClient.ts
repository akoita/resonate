/**
 * Sentry trial for the browser (Linear plan, private).
 *
 * Loaded on demand by `src/instrumentation-client.ts`, and only when the build
 * has a Sentry DSN or local mode is on, so a build without either ships none
 * of this code to visitors.
 *
 * What it turns on, in plain words:
 * - Errors with readable stacks (source maps are uploaded at release time,
 *   never served) and the trail of page changes, clicks and requests before
 *   the crash ("breadcrumbs"; console messages are left out).
 * - Session Replay on error only: a rebuild of the page just before an error,
 *   with all text and inputs masked and media blocked. No random sessions.
 * - Release health: crash-free sessions per release (`BUILD_VERSION`, the same
 *   id Cloud Error Reporting shows).
 * - Web Vitals: how fast pages load and respond on real devices, for a small
 *   sample of page loads.
 *
 * What it does not do: no user id, cookies, headers, bodies or query strings;
 * no trace headers on API calls (the API's CORS policy would need to allow
 * them first); at most 5 error events per page load.
 *
 * Events go through our own `/api/monitoring/sentry` route (a "tunnel"), so
 * the CSP stays unchanged and ad blockers don't drop them.
 *
 * Local mode (development only): `npx sentry@latest local run --session web --
 * npm run dev` sets `NEXT_PUBLIC_SENTRY_SPOTLIGHT` to its local viewer's URL,
 * and the same data goes there instead, with no DSN and no account. People and
 * agents can then read it with `sentry local event list`.
 */
import {
  browserTracingIntegration,
  init,
  replayIntegration,
  spotlightBrowserIntegration,
  type BrowserOptions,
} from "@sentry/browser";
import { API_BASE } from "../api";
import { getEnvironment } from "../buildInfo";
import { BUILD_VERSION } from "../buildVersion";
import { createPageEventBudget, scrubBreadcrumb, scrubEvent, scrubSpan, SENTRY_TUNNEL_PATH } from "./sentryPrivacy";

type Integration = Extract<BrowserOptions["integrations"], unknown[]>[number];

/** Share of page loads that record Web Vitals and a page-load trace. */
const WEB_VITALS_SAMPLE_RATE = 0.05;

function ownOrigins(win: Window): string[] {
  const origins = [win.location.origin];
  try {
    origins.push(new URL(API_BASE).origin);
  } catch {
    // A malformed API_BASE only means API URLs are cut to their origin.
  }
  return origins;
}

export type SentryStartConfig = {
  dsn?: string;
  /** Local viewer URL from `sentry local run`; already checked to be localhost. */
  spotlightUrl?: string;
};

export function buildSentryOptions(win: Window, config: SentryStartConfig): BrowserOptions {
  const origins = ownOrigins(win);
  const allowEvent = createPageEventBudget();
  const integrations: Integration[] = [
    browserTracingIntegration(),
    replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true }),
  ];
  const local = Boolean(config.spotlightUrl);
  if (local) integrations.push(spotlightBrowserIntegration({ sidecarUrl: config.spotlightUrl }));

  return {
    // In local mode there is no DSN: nothing leaves the machine.
    dsn: local ? undefined : config.dsn,
    tunnel: local ? undefined : SENTRY_TUNNEL_PATH,
    release: BUILD_VERSION || undefined,
    environment: getEnvironment(),
    integrations,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: local ? 1 : WEB_VITALS_SAMPLE_RATE,
    // No sentry-trace/baggage/traceparent headers on any request for now.
    tracePropagationTargets: [],
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1,
    // Noise that is not ours: browser extensions and a harmless browser warning.
    denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari(-web)?-extension:\/\//],
    ignoreErrors: ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications"],
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb, origins),
    beforeSend: (event) => (local || allowEvent() ? scrubEvent(event, origins) : null),
    // Spans are streamed (the SDK default), so they pass through here.
    beforeSendSpan: (span) => scrubSpan(span, origins),
  };
}

export function startSentry(win: Window, config: SentryStartConfig): void {
  if (!config.dsn && !config.spotlightUrl) return;
  init(buildSentryOptions(win, config));
}
