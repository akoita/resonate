import { useTranslations, type Messages } from "next-intl";
import { useCallback } from "react";
import { useKnownText } from "./CatalogProvider";

/**
 * Error wording (#838, #2937). Backend errors carry a stable `code`; the web
 * app maps each code to a message under `Errors` instead of showing the
 * server's English. A key that mirrors a backend code keeps the code's
 * spelling (`contactEmail.email_unavailable`).
 *
 * Library code returns an `ErrorMessage` (what to say), and components turn it
 * into text with `useErrorText` (how to say it in the reader's language).
 * Tests use `englishErrorText` from `./errorsEnglish`, kept apart so client
 * bundles do not carry a second copy of the catalog.
 */

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type ErrorKey = Leaves<Messages["Errors"]>;

export type ErrorMessage =
  | { key: ErrorKey; values?: Record<string, string | number> }
  /** The server's own explanation, shown as sent (for example a suspension reason). */
  | { text: string };

export type Format = (key: string, values?: Record<string, string | number>) => string;

export function renderErrorMessage(format: Format, message: ErrorMessage): string {
  return "text" in message ? message.text : format(message.key, message.values);
}

/** Turns an `ErrorMessage` into text in the active locale. */
export function useErrorText(): (message: ErrorMessage) => string {
  const t = useTranslations("Errors");
  const say = useKnownText();
  return useCallback(
    (message: ErrorMessage) => ("text" in message ? say(message.text) : renderErrorMessage(t as unknown as Format, message)),
    [t, say],
  );
}
