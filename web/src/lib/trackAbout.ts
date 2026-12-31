import type { TrackAbout, TrackAboutSource } from "./api";
import type { MessageKey, Translator } from "../i18n/translator";

/**
 * "About this track" (#2771) wording. Every fact says where it comes from, and
 * an unknown fact reads "Not known yet", never a guess.
 */

const SOURCE_KEYS: Record<TrackAboutSource, MessageKey<"TrackAbout">> = {
  credits: "source.credits",
  release: "source.release",
  measurement: "source.measurement",
  artist_profile: "source.artistProfile",
  artist_note: "source.artistNote",
  artist_intro: "source.artistIntro",
  artist_declaration: "source.declaration",
  pick_note: "source.pickNote",
  shows: "source.shows",
};

export function trackAboutSourceLabel(source: TrackAboutSource, t: Translator<"TrackAbout">): string {
  return t(SOURCE_KEYS[source] ?? "source.other");
}

const AI_USE_KEYS: Record<string, MessageKey<"TrackAbout">> = {
  NONE: "ai.none",
  PARTLY: "ai.partly",
  ALL: "ai.all",
  UNDECLARED: "ai.undeclared",
};

const ENERGY_KEYS: Record<string, MessageKey<"TrackAbout">> = {
  low: "energy.low",
  medium: "energy.medium",
  high: "energy.high",
};

export type TrackAboutRow = { key: string; label: string; value: string | null; href?: string };
export type TrackAboutGroup = { source: TrackAboutSource; caption: string; rows: TrackAboutRow[] };

/** Facts grouped by source, in reading order. A row with `value: null` reads "Not known yet". */
export function trackAboutGroups(about: TrackAbout, t: Translator<"TrackAbout">): TrackAboutGroup[] {
  const group = (source: TrackAboutSource, rows: TrackAboutRow[]): TrackAboutGroup => ({
    source,
    caption: trackAboutSourceLabel(source, t),
    rows,
  });
  const keyed = (key: MessageKey<"TrackAbout"> | undefined) => (key ? t(key) : null);
  return [
    group("release", [
      {
        key: "release",
        label: t("row.release"),
        value: about.release.value?.title ?? null,
        href: about.release.value ? `/release/${encodeURIComponent(about.release.value.id)}` : undefined,
      },
      { key: "year", label: t("row.year"), value: about.year.value !== null ? String(about.year.value) : null },
      { key: "genre", label: t("row.genre"), value: about.genre.value },
      { key: "label", label: t("row.label"), value: about.label.value },
    ]),
    group("measurement", [
      { key: "tempo", label: t("row.tempo"), value: about.tempoBpm.value !== null ? t("bpm", { bpm: about.tempoBpm.value }) : null },
      { key: "key", label: t("row.key"), value: about.key.value },
      { key: "energy", label: t("row.energy"), value: about.energy.value ? keyed(ENERGY_KEYS[about.energy.value]) : null },
    ]),
    group("artist_declaration", [
      { key: "ai", label: t("row.ai"), value: about.aiDisclosure.value ? keyed(AI_USE_KEYS[about.aiDisclosure.value]) : null },
    ]),
  ];
}

/** Who chose the pick, said plainly: a rule-based pick is never called an AI pick. */
export function trackAboutPickCaption(curatedBy: "llm" | "rules", t: Translator<"TrackAbout">): string {
  return t(curatedBy === "llm" ? "whyAi" : "whyRules");
}
