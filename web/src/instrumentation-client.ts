// Runs in the browser before the app becomes interactive (Next.js
// instrumentation-client convention). Keep it tiny: it is on every page.
import { installBrowserErrorReporting } from "./lib/monitoring/browserErrors";
import { localSpotlightUrl } from "./lib/monitoring/sentryPrivacy";

try {
  installBrowserErrorReporting(window);
} catch {
  // Monitoring must never stop the app from starting.
}

// Sentry trial: loaded as a separate chunk only when this build has a DSN, or
// in development under `sentry local run` (Sentry's local viewer). Builds
// without either never download it. See docs/operations/sentry_browser_trial.md.
const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const spotlightUrl =
  process.env.NODE_ENV === "production" ? undefined : localSpotlightUrl(process.env.NEXT_PUBLIC_SENTRY_SPOTLIGHT);
if (sentryDsn || spotlightUrl) {
  import("./lib/monitoring/sentryClient")
    .then(({ startSentry }) => startSentry(window, { dsn: sentryDsn, spotlightUrl }))
    .catch(() => {
      // A blocked or failed chunk only means no Sentry for this page load.
    });
}
