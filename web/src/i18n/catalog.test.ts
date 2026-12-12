import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { DEFAULT_LOCALE, LOCALES, isLocale, localeDirection, negotiateLocale, resolveLocale } from "./config";
import en from "./messages/en.json";
import fr from "./messages/fr.json";

type Tree = { [key: string]: string | Tree };

const CATALOGS: Record<string, Tree> = { en, fr };

/** Every leaf key of a catalog, dotted ("Navigation.items.home"). */
function leafKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : leafKeys(value, path);
  });
}

/**
 * A sample value for each placeholder an ICU message uses, typed by its
 * argument: a number for plural/number/selectordinal, a Date for date/time.
 */
function sampleValues(message: string): Record<string, string | number | Date> {
  const values: Record<string, string | number | Date> = {};
  for (const match of message.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(\w+))?/g)) {
    const [, name, type] = match;
    if (values[name!] !== undefined && !type) continue;
    values[name!] =
      type === "plural" || type === "number" || type === "selectordinal"
        ? 2
        : type === "date" || type === "time"
          ? new Date(Date.UTC(2026, 0, 15, 12))
          : "x";
  }
  return values;
}

describe("i18n config (#838)", () => {
  it("ships the default locale and a catalog for every locale", () => {
    expect(LOCALES).toContain(DEFAULT_LOCALE);
    for (const locale of LOCALES) expect(CATALOGS[locale]).toBeDefined();
  });

  it("recognises supported locales only", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("xx")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });

  it("gives right-to-left languages an rtl direction", () => {
    expect(localeDirection("en")).toBe("ltr");
    expect(localeDirection("fr-FR")).toBe("ltr");
    expect(localeDirection("ar")).toBe("rtl");
    expect(localeDirection("he-IL")).toBe("rtl");
  });
});

describe("message catalogs (#838)", () => {
  const englishKeys = leafKeys(en).sort();

  it.each(LOCALES)("%s has exactly the English keys", (locale) => {
    expect(leafKeys(CATALOGS[locale]!).sort()).toEqual(englishKeys);
  });

  it.each(LOCALES)("every %s message is valid ICU and formats without errors", (locale) => {
    const errors: string[] = [];
    const t = createTranslator({
      locale,
      messages: CATALOGS[locale]!,
      onError: (error) => errors.push(error.message),
    });
    const format = t as unknown as (key: string, values?: Record<string, string | number | Date>) => string;
    for (const key of englishKeys) {
      const source = key.split(".").reduce<string | Tree>((node, part) => (node as Tree)[part]!, CATALOGS[locale]!);
      // Rich-text tags (<terms>…</terms>) need a function per tag.
      const tags = [...(source as string).matchAll(/<(\w+)>/g)].map((match) => match[1]!);
      const output = tags.length
        ? (t as unknown as { markup: (key: string, values: object) => string }).markup(key, {
            ...sampleValues(source as string),
            ...Object.fromEntries(tags.map((tag) => [tag, (chunks: string) => chunks])),
          })
        : format(key, sampleValues(source as string));
      expect(output, key).not.toBe(key);
      expect(output.trim(), key).not.toBe("");
    }
    expect(errors).toEqual([]);
  });

  it("fills plural, number and date arguments with values of their type", () => {
    expect(sampleValues("{count, plural, one {# track} other {# tracks}} by {name}")).toEqual({ count: 2, name: "x" });
    expect(sampleValues("Played {when, date, short}")).toEqual({ when: new Date(Date.UTC(2026, 0, 15, 12)) });
  });

  it("keeps the English wording people already see", () => {
    const t = createTranslator({ locale: "en", messages: en });
    expect(t("Navigation.items.crates")).toBe("Crates & Stems");
    expect(t("Navigation.environment.label", { environment: "staging" })).toBe(
      "Environment: staging. Open About dialog.",
    );
    expect(t("Navigation.account.buttonLabelNamed", { name: "Ada" })).toBe("Signed in as Ada. Account menu.");
    expect(t("Topbar.routes.discover")).toBe("Discover");
    expect(t("Navigation.account.signOut")).toBe("Sign out");
  });
});

describe("choosing the locale (#2935)", () => {
  it("reads the browser's languages by quality and folds regions", () => {
    expect(negotiateLocale("fr-FR,fr;q=0.9,en;q=0.8")).toBe("fr");
    expect(negotiateLocale("de-DE,fr-CA;q=0.7,en;q=0.5")).toBe("fr");
    expect(negotiateLocale("en-US,fr;q=0.5")).toBe("en");
    expect(negotiateLocale("fr;q=0.4, en;q=0.9")).toBe("en");
    expect(negotiateLocale("de, es")).toBeNull();
    expect(negotiateLocale("fr;q=0")).toBeNull();
    expect(negotiateLocale("")).toBeNull();
    expect(negotiateLocale(null)).toBeNull();
  });

  it("puts the saved choice first, then the browser, then English", () => {
    expect(resolveLocale("en", "fr-FR")).toBe("en");
    expect(resolveLocale("fr", "en-US")).toBe("fr");
    expect(resolveLocale("klingon", "fr-FR")).toBe("fr");
    expect(resolveLocale(undefined, "de-DE")).toBe(DEFAULT_LOCALE);
    expect(resolveLocale(undefined, undefined)).toBe(DEFAULT_LOCALE);
  });
});
