import { createTranslator, useTranslations, type Messages } from "next-intl";
import { useCallback } from "react";
import en from "./messages/en.json";

/**
 * Error wording (#838, #2937). Backend errors carry a stable `code`; the web
 * app maps each code to a message under `Errors` instead of showing the
 * server's English. A key that mirrors a backend code keeps the code's
 * spelling (`contactEmail.email_unavailable`).
 *
 * Library code returns an `ErrorMessage` (what to say), and components turn it
 * into text with `useErrorText` (how to say it in the reader's language).
 */

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type ErrorKey = Leaves<Messages["Errors"]>;

export type ErrorMessage =
  | { key: ErrorKey; values?: Record<string, string | number> }
  /** The server's own explanation, shown as sent (for example a suspension reason). */
  | { text: string };

type Format = (key: string, values?: Record<string, string | number>) => string;

function render(format: Format, message: ErrorMessage): string {
  return "text" in message ? message.text : format(message.key, message.values);
}

/** Turns an `ErrorMessage` into text in the active locale. */
export function useErrorText(): (message: ErrorMessage) => string {
  const t = useTranslations("Errors");
  return useCallback((message: ErrorMessage) => render(t as unknown as Format, message), [t]);
}

const english = createTranslator({ locale: "en", messages: en, namespace: "Errors" });

/** English text for an `ErrorMessage`, for tests and for code outside React. */
export function englishErrorText(message: ErrorMessage): string {
  return render(english as unknown as Format, message);
}
