import type { Messages, useTranslations } from "next-intl";

/**
 * Types for text outside a component (#838). A helper that words something
 * takes the component's translator as its last argument:
 * `formatStatus(status, t)` with `t: Translator<"Home">`. A constant that
 * carries a label stores the key: `labelKey: MessageKey<"Home">`.
 */
export type Translator<Namespace extends keyof Messages> = ReturnType<typeof useTranslations<Namespace>>;

type Leaves<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** A message key of one namespace. */
export type MessageKey<Namespace extends keyof Messages> = Leaves<Messages[Namespace]>;
