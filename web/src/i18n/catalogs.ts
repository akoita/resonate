import type { Locale } from "./config";
import type { KnownTable } from "./knownText";
import en from "./messages/en.json";
import fr from "./messages/fr.json";
import knownFr from "./known/fr.json";

/**
 * Every catalog, for the server only: client code reads the one catalog of the
 * page's language through `CatalogProvider`, so nobody downloads the others.
 */
export type Catalog = { messages: typeof en; known: KnownTable };

export const CATALOGS: Record<Locale, Catalog> = {
  en: { messages: en, known: {} },
  fr: { messages: fr, known: knownFr },
};
