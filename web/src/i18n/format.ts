import { DEFAULT_LOCALE } from "./config";

/**
 * Locale-aware formatting (#2936). Every number, price and date a person
 * reads goes through these helpers with the active locale (`useLocale()` in a
 * component), never a hard-coded US English locale. Library functions take the locale as
 * their last argument and default to `DEFAULT_LOCALE`, so a caller that has
 * not been threaded yet still formats as today.
 *
 * Formatters are cached: building an `Intl` formatter is far slower than
 * using one.
 */

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function numberFormat(locale: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }
  return format;
}

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format;
}

/** 1234.5 → "1,234.5" in English. */
export function formatNumber(
  value: number,
  locale: string = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions,
): string {
  return numberFormat(locale, options).format(value);
}

/** 67200, "EUR" → "€67,200.00" in English; pass digits to round. */
export function formatCurrency(
  amount: number,
  currency: string,
  locale: string = DEFAULT_LOCALE,
  options?: Omit<Intl.NumberFormatOptions, "style" | "currency">,
): string {
  return numberFormat(locale, { ...options, style: "currency", currency }).format(amount);
}

/**
 * A date (or date and time) in the reader's language, or "" for a value that
 * is not a date (Intl throws on one; an empty label beats a broken screen). Pass `timeZone: "UTC"`
 * for calendar dates that must not move with the viewer's time zone, and for
 * anything rendered on the server, which does not know the viewer's zone.
 */
export function formatDate(
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions,
  locale: string = DEFAULT_LOCALE,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return dateFormat(locale, options).format(date);
}

/**
 * The locale for a direct `toLocaleString` call in the browser: the page's
 * language, or `undefined` (the browser's own, with its region) when the
 * browser already speaks that language, so British dates stay British.
 */
export function activeLocale(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const page = document.documentElement.lang;
  if (!page || navigator.language.toLowerCase().startsWith(page.toLowerCase())) return undefined;
  return page;
}

/** The page's language for dates that keep the day-month order in English. */
export function dayMonthLocale(): string {
  const page = typeof document === "undefined" ? "" : document.documentElement.lang;
  return !page || page === DEFAULT_LOCALE ? `${DEFAULT_LOCALE}-GB` : page;
}
