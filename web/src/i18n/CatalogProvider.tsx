"use client";

import { NextIntlClientProvider } from "next-intl";
import { createContext, use, useContext, useMemo, type ReactNode } from "react";
import type { Catalog } from "./catalogs";
import type { Locale } from "./config";
import { knownTextTranslator, type SayKnown } from "./knownText";

/**
 * Gives client components the page's catalog. On the server it reads the
 * catalog file; in the browser it reads what the catalog script in the page's
 * head left behind (`catalogScript.ts`). If that script did not arrive, or
 * holds another language, it imports the catalog instead.
 */

type LoadedCatalog = Catalog & { locale: string };

declare global {
  interface Window {
    __resonateCatalog?: LoadedCatalog;
  }
}

const IMPORTS: Record<Locale, () => Promise<Catalog>> = {
  en: () => import("./messages/en.json").then((file) => ({ messages: file.default, known: {} })),
  fr: () =>
    Promise.all([import("./messages/fr.json"), import("./known/fr.json")]).then(([messages, known]) => ({
      messages: messages.default,
      known: known.default,
    })),
};

const imported = new Map<Locale, Promise<Catalog>>();

function importCatalog(locale: Locale): Promise<Catalog> {
  let catalog = imported.get(locale);
  if (!catalog) {
    catalog = IMPORTS[locale]();
    imported.set(locale, catalog);
  }
  return catalog;
}

function useCatalog(locale: Locale): Catalog {
  if (typeof window === "undefined") {
    // The bundler drops this branch, and the other languages with it, from the browser's code.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("./catalogs") as typeof import("./catalogs")).CATALOGS[locale];
  }
  const loaded = window.__resonateCatalog;
  if (loaded?.locale === locale) return loaded;
  return use(importCatalog(locale));
}

const same: SayKnown = (text) => text;
const KnownTextContext = createContext<SayKnown>(same);

/** Says a sentence that arrived in English (a server message, a thrown error) in the reader's language. */
export function useKnownText(): SayKnown {
  return useContext(KnownTextContext);
}

export function CatalogProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const catalog = useCatalog(locale);
  const say = useMemo(() => knownTextTranslator(catalog.known), [catalog]);
  return (
    <NextIntlClientProvider locale={locale} messages={catalog.messages} timeZone="UTC">
      <KnownTextContext.Provider value={say}>{children}</KnownTextContext.Provider>
    </NextIntlClientProvider>
  );
}
