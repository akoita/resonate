import { createTranslator } from "next-intl";
import { renderErrorMessage, type ErrorMessage, type Format } from "./errors";
import en from "./messages/en.json";

const english = createTranslator({ locale: "en", messages: en, namespace: "Errors" });

/** English text for an `ErrorMessage`, for tests and code outside React. Not for client components. */
export function englishErrorText(message: ErrorMessage): string {
  return renderErrorMessage(english as unknown as Format, message);
}
