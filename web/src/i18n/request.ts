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
 * No `timeZone` yet: nothing formats dates through next-intl. Set one before
 * the first date is formatted with it (#2936), or server and browser times
 * will differ.
 */
const CATALOGS: Record<Locale, typeof en> = { en };

export default getRequestConfig(async () => {
  const locale: Locale = DEFAULT_LOCALE;
  return {
    locale,
    messages: CATALOGS[locale],
  };
});
