import { vi } from "vitest";

/**
 * Unit-test shim (#838). Components read text with `useTranslations`, which
 * needs `NextIntlClientProvider`. The app always has it (root layout); unit
 * tests that render a component on its own do not. Without a provider this
 * falls back to the English catalog, so such tests see exactly the text a
 * person sees, and `useLocale` answers "en". With a provider, the real hooks
 * run unchanged.
 */
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  const { default: en } = await import("./messages/en.json");
  // One translator per namespace, so `t` is stable across renders as it is in the app.
  const fallbacks = new Map<string, unknown>();
  return {
    ...actual,
    useTranslations: ((namespace?: string) => {
      try {
        return actual.useTranslations(namespace as never);
      } catch {
        const key = namespace ?? "";
        if (!fallbacks.has(key)) {
          fallbacks.set(key, actual.createTranslator({ locale: "en", messages: en, namespace: namespace as never }));
        }
        return fallbacks.get(key);
      }
    }) as typeof actual.useTranslations,
    useLocale: (() => {
      try {
        return actual.useLocale();
      } catch {
        return "en";
      }
    }) as typeof actual.useLocale,
  };
});
