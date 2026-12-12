import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, resolveLocale, type Locale } from "./config";
import en from "./messages/en.json";
import fr from "./messages/fr.json";

/**
 * Per-request i18n config for next-intl (#838), registered in next.config.js.
 *
 * The locale is the language saved in Settings (cookie), then the browser's
 * `Accept-Language`, then English (#2935). URLs carry no locale. Reading the
 * request makes pages render per request; the owner chose this over locale
 * URLs on 2026-12-12. See docs/features/internationalization.md.
 *
 * Time zone (#2936): UTC, the same on the server and in the browser, so a
 * date formatted through next-intl never differs between the two (no
 * hydration mismatch). It suits calendar dates. A time of day in the
 * listener's own zone is formatted in the browser after mount with
 * `formatDate` from ./format, without a `timeZone` option.
 */
const CATALOGS: Record<Locale, typeof en> = { en, fr };

export default getRequestConfig(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const locale: Locale = resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value, headerStore.get("accept-language"));
  return {
    locale,
    messages: CATALOGS[locale],
    timeZone: "UTC",
  };
});
