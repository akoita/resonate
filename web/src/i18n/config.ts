/**
 * Central i18n configuration (#838). Every locale constant lives here; pages
 * and components never redeclare them. See docs/features/internationalization.md.
 */

/** Locales the web app ships. English only until a pilot locale is added. */
export const LOCALES = ["en"] as const;

export type Locale = (typeof LOCALES)[number];

/** Used for first visits and whenever a requested locale is not supported. */
export const DEFAULT_LOCALE: Locale = "en";

/**
 * Right-to-left language subtags, so `dir` is right the day one ships. Kurdish
 * is split on purpose: Sorani (`ckb`) is right-to-left, Kurmanji (`ku`) is not.
 */
const RTL_LANGUAGES = new Set(["ar", "ckb", "dv", "fa", "he", "ps", "sd", "syr", "ug", "ur", "yi"]);

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Writing direction for a locale's `<html dir>`. */
export function localeDirection(locale: string): "ltr" | "rtl" {
  const language = locale.split("-")[0]?.toLowerCase() ?? "";
  return RTL_LANGUAGES.has(language) ? "rtl" : "ltr";
}
