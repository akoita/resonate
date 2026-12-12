/**
 * Central i18n configuration (#838). Every locale constant lives here; pages
 * and components never redeclare them. See docs/features/internationalization.md.
 */

/** Locales the web app ships. French (France) is the pilot second language (#2935). */
export const LOCALES = ["en", "fr"] as const;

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

/** Each locale's name in its own language, for the language switch. Never translated. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", fr: "Français" };

/** The cookie that keeps the language a person chose in Settings, for a year. */
export const LOCALE_COOKIE = "NEXT_LOCALE";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * The best supported locale for an `Accept-Language` header, by quality, or
 * null when none fits. Regions fold to their language: `fr-CA` gets `fr`.
 */
export function negotiateLocale(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      const quality = q ? Number(q.slice(2)) : 1;
      return { language: tag.trim().toLowerCase().split("-")[0] ?? "", quality: Number.isFinite(quality) ? quality : 0, index };
    })
    .filter((entry) => entry.language && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  for (const entry of ranked) {
    if (isLocale(entry.language)) return entry.language;
  }
  return null;
}

/** Saved choice first, then the browser's languages, then the default. */
export function resolveLocale(saved: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(saved)) return saved;
  return negotiateLocale(acceptLanguage) ?? DEFAULT_LOCALE;
}
