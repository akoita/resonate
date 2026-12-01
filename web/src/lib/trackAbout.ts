import type { TrackAbout, TrackAboutSource } from "./api";

/**
 * "About this track" (#2771) wording. Every fact says where it comes from, and
 * an unknown fact reads "Not known yet", never a guess.
 */

export const TRACK_ABOUT_UNKNOWN = "Not known yet";

const SOURCE_LABELS: Record<TrackAboutSource, string> = {
  credits: "From the release credits",
  release: "From the release details the artist entered",
  measurement: "Measured from the full mix",
  artist_profile: "From the artist's profile",
  artist_note: "Written by the artist about this track",
  artist_intro: "Recorded by the artist in their own voice",
  artist_declaration: "The artist's AI-use declaration",
  pick_note: "Recorded when the DJ picked it for you",
  shows: "A show campaign on Resonate",
};

export function trackAboutSourceLabel(source: TrackAboutSource): string {
  return SOURCE_LABELS[source] ?? "From Resonate";
}

const AI_USE_LABELS: Record<string, string> = {
  NONE: "No AI used",
  PARTLY: "Partly made with AI",
  ALL: "Made with AI",
  UNDECLARED: "Not declared",
};

const ENERGY_LABELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High" };

export type TrackAboutRow = { key: string; label: string; value: string | null; href?: string };
export type TrackAboutGroup = { source: TrackAboutSource; caption: string; rows: TrackAboutRow[] };

/** Facts grouped by source, in reading order. A row with `value: null` reads "Not known yet". */
export function trackAboutGroups(about: TrackAbout): TrackAboutGroup[] {
  const group = (source: TrackAboutSource, rows: TrackAboutRow[]): TrackAboutGroup => ({
    source,
    caption: trackAboutSourceLabel(source),
    rows,
  });
  return [
    group("release", [
      {
        key: "release",
        label: "Release",
        value: about.release.value?.title ?? null,
        href: about.release.value ? `/release/${encodeURIComponent(about.release.value.id)}` : undefined,
      },
      { key: "year", label: "Year", value: about.year.value !== null ? String(about.year.value) : null },
      { key: "genre", label: "Genre", value: about.genre.value },
      { key: "label", label: "Label", value: about.label.value },
    ]),
    group("measurement", [
      { key: "tempo", label: "Tempo", value: about.tempoBpm.value !== null ? `${about.tempoBpm.value} BPM` : null },
      { key: "key", label: "Key", value: about.key.value },
      { key: "energy", label: "Energy", value: about.energy.value ? ENERGY_LABELS[about.energy.value] ?? null : null },
    ]),
    group("artist_declaration", [
      { key: "ai", label: "AI use", value: about.aiDisclosure.value ? AI_USE_LABELS[about.aiDisclosure.value] ?? null : null },
    ]),
  ];
}

/** Who chose the pick, said plainly: a rule-based pick is never called an AI pick. */
export function trackAboutPickCaption(curatedBy: "llm" | "rules"): string {
  return curatedBy === "llm" ? "Why the AI DJ picked it for you" : "Why the DJ's rules picked it for you";
}
