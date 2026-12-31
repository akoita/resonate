import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatStemType } from "../shared/catalog/catalogDisplay";
import { formatDate } from "./format";
import type { MessageKey, Translator } from "./translator";

/**
 * Words the whole app shares (#838): release and stem types, and how long ago
 * something happened. The stored value ("ep", "vocals") stays the data; these
 * say it in the reader's language. An unknown value shows as it is stored.
 */

const RELEASE_TYPES: Record<string, MessageKey<"Labels">> = {
  single: "releaseType.single",
  ep: "releaseType.ep",
  album: "releaseType.album",
  mixtape: "releaseType.mixtape",
  compilation: "releaseType.compilation",
  remix: "releaseType.remix",
  live: "releaseType.live",
};

const STEM_TYPES: Record<string, MessageKey<"Labels">> = {
  "Full mix": "stemType.fullMix",
  Vocals: "stemType.vocals",
  Drums: "stemType.drums",
  Bass: "stemType.bass",
  Piano: "stemType.piano",
  Guitar: "stemType.guitar",
  Other: "stemType.other",
  Stem: "stemType.stem",
};

export function releaseTypeLabel(type: string | null | undefined, t: Translator<"Labels">): string {
  const value = (type ?? "").trim();
  if (!value) return t("releaseType.release");
  const key = RELEASE_TYPES[value.toLowerCase()];
  return key ? t(key) : value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

export function stemTypeLabel(type: string, t: Translator<"Labels">): string {
  const label = formatStemType(type);
  const key = STEM_TYPES[label];
  return key ? t(key) : label;
}

/** `just now`, `5m ago`, `3h ago`, `12d ago`, then a date after 30 days. */
export function shortAgeLabel(time: number, t: Translator<"Labels">, locale: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return t("age.now");
  if (minutes < 60) return t("age.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("age.hours", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t("age.days", { count: days });
  return formatDate(time, { month: "short", day: "numeric", year: "numeric" }, locale);
}

export function useLabels() {
  const t = useTranslations("Labels");
  const locale = useLocale();
  return useMemo(
    () => ({
      releaseType: (type?: string | null) => releaseTypeLabel(type, t),
      stemType: (type: string) => stemTypeLabel(type, t),
      shortAge: (time: number, now?: number) => shortAgeLabel(time, t, locale, now),
    }),
    [t, locale],
  );
}
