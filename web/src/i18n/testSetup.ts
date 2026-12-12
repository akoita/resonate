import { vi } from "vitest";

/**
 * Unit-test shim (#838). Components read text with `useTranslations`, which
 * needs `NextIntlClientProvider`. The app always has it (root layout); unit
 * tests that render a component on its own do not. Without a provider this
 * falls back to the English catalog, so such tests see exactly the text a
 * person sees. With a provider, the real hook runs unchanged.
 */
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  const { default: en } = await import("./messages/en.json");
  return {
    ...actual,
    useTranslations: ((namespace?: string) => {
      try {
        return actual.useTranslations(namespace as never);
      } catch {
        return actual.createTranslator({ locale: "en", messages: en, namespace: namespace as never });
      }
    }) as typeof actual.useTranslations,
  };
});
