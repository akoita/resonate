import { createHash } from "node:crypto";
import { CATALOGS } from "./catalogs";
import { LOCALES, type Locale } from "./config";

/**
 * The catalog as a script of its own (#838). Inlined in every page it would be
 * downloaded again on every page load; as a script whose address changes only
 * with its content, a browser fetches it once and keeps it.
 */

/** Where the script leaves the catalog for `CatalogProvider`. */
export const CATALOG_GLOBAL = "__resonateCatalog";

/** `<` is escaped so the text can never close a script element. */
function scriptFor(locale: Locale): string {
  const json = JSON.stringify({ locale, ...CATALOGS[locale] }).replace(/</g, "\\u003c");
  return `window.${CATALOG_GLOBAL}=${json};`;
}

const scripts = Object.fromEntries(
  LOCALES.map((locale) => {
    const body = scriptFor(locale);
    return [locale, { body, version: createHash("sha256").update(body).digest("hex").slice(0, 16) }];
  }),
) as Record<Locale, { body: string; version: string }>;

export function catalogScript(locale: Locale): { body: string; version: string } {
  return scripts[locale];
}

export function catalogScriptUrl(locale: Locale): string {
  return `/i18n/${locale}/${scripts[locale].version}`;
}
