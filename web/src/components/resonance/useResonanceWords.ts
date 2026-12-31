import { useLocale, useTranslations } from "next-intl";

export type ResonanceCountKind =
  | "play"
  | "day"
  | "artist"
  | "song"
  | "piece"
  | "release"
  | "newRelease"
  | "remix"
  | "moreArtist"
  | "set"
  | "listener";

const STEM_KINDS = ["drums", "bass", "vocals", "piano", "guitar", "other"] as const;
const MONTH_INDEXES = Array.from({ length: 12 }, (_, index) => index);

/** Counted nouns and month names for the Resonance story, in the page's language. */
export function useResonanceWords() {
  const t = useTranslations("Resonance");
  const locale = useLocale();
  const long = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  const short = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const capital = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  const names = MONTH_INDEXES.map((month) => capital(long.format(new Date(Date.UTC(2024, month, 1)))));
  const shortNames = MONTH_INDEXES.map((month) => capital(short.format(new Date(Date.UTC(2024, month, 1)))));
  return {
    locale,
    count: (kind: ResonanceCountKind, count: number) => t(`count.${kind}`, { count }),
    number: (value: number) => value.toLocaleString(locale),
    stem(type: string) {
      const kind = STEM_KINDS.find((known) => known === type.toLowerCase());
      return kind ? t(`stem.${kind}`) : type;
    },
    month: (index: number) => names[index] ?? "",
    monthShort: (index: number) => shortNames[index] ?? "",
  };
}
