import type { Locale } from "./config";
import type en from "./messages/en.json";

// Typed message keys and locales for next-intl (#838): a missing or misspelled
// key fails the type check.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof en;
  }
}
