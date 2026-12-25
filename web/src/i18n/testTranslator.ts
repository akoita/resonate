import { createTranslator, type Messages } from "next-intl";
import en from "./messages/en.json";
import fr from "./messages/fr.json";
import type { Translator } from "./translator";

/** A namespace's translator for unit tests of helpers that take one. Not for app code. */
export function testTranslator<Namespace extends keyof Messages>(
  namespace: Namespace,
  locale: "en" | "fr" = "en",
): Translator<Namespace> {
  return createTranslator({
    locale,
    messages: (locale === "fr" ? fr : en) as Messages,
    namespace: namespace as never,
  }) as unknown as Translator<Namespace>;
}
