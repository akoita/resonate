import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, type Locale } from "./config";
import en from "./messages/en.json";

/**
 * Per-request i18n config for next-intl (#838), registered in next.config.js.
 *
 * Phase 1 serves the default locale only and reads no cookie or header, so
 * every route keeps its current static or dynamic rendering. Negotiation
 * (saved preference, then Accept-Language) arrives with the first pilot
 * locale; see docs/features/internationalization.md.
 *
 * Time zone (#2936): UTC, the same on the server and in the browser, so a
 * date formatted through next-intl never differs between the two (no
 * hydration mismatch). It suits calendar dates. A time of day in the
 * listener's own zone is formatted in the browser after mount with
 * `formatDate` from ./format, without a `timeZone` option.
 */
const CATALOGS: Record<Locale, typeof en> = { en };

export default getRequestConfig(async () => {
  const locale: Locale = DEFAULT_LOCALE;
  return {
    locale,
    messages: CATALOGS[locale],
    timeZone: "UTC",
  };
});
