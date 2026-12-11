import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { DEFAULT_LOCALE, LOCALES, isLocale, localeDirection } from "./config";
import en from "./messages/en.json";

type Tree = { [key: string]: string | Tree };

const CATALOGS: Record<string, Tree> = { en };

/** Every leaf key of a catalog, dotted ("Navigation.items.home"). */
function leafKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : leafKeys(value, path);
  });
}

/** Placeholder names an ICU message uses ("{environment} build" → environment). */
function placeholders(message: string): string[] {
  return [...message.matchAll(/\{\s*([A-Za-z_][\w]*)\s*[,}]/g)].map((match) => match[1]!);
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
    const format = t as unknown as (key: string, values?: Record<string, string>) => string;
    for (const key of englishKeys) {
      const source = key.split(".").reduce<string | Tree>((node, part) => (node as Tree)[part]!, CATALOGS[locale]!);
      const values = Object.fromEntries(placeholders(source as string).map((name) => [name, "x"]));
      const output = format(key, values);
      expect(output, key).not.toBe(key);
      expect(output.trim(), key).not.toBe("");
    }
    expect(errors).toEqual([]);
  });

  it("keeps the English wording people already see", () => {
    const t = createTranslator({ locale: "en", messages: en });
    expect(t("Navigation.items.crates")).toBe("Crates & Stems");
    expect(t("Navigation.environment.label", { environment: "staging" })).toBe(
      "Environment: staging. Open About dialog.",
    );
    expect(t("Navigation.account.buttonLabelNamed", { name: "Ada" })).toBe("Signed in as Ada. Account menu.");
    expect(t("Topbar.routes.discover")).toBe("Discover");
  });
});
