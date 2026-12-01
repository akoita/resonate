/**
 * The artist's drafting assistant (#2798): proposes a note and mood tags for
 * one of their tracks from what Resonate already stores. Rules always draft
 * first. A draft is a suggestion only: nothing is saved or published until the
 * artist edits or accepts it in their editor.
 *
 * Drafts never invent facts. They use only the stored facts handed in here,
 * and say so plainly when there is little to go on.
 *
 * Pure: no database, no network, no clock.
 */
import { genreFamilyById } from "../recommendations/genre_families";
import { TASTE_EDIT_MOODS } from "../recommendations/taste_edit_vocabulary";
import { checkTrackArtistNote, TRACK_ARTIST_NOTE_MAX_LENGTH } from "./track_artist_note";

/** Stored facts a draft may use. Everything else is unknown and stays out. */
export type TrackNoteAssistFacts = {
  title: string;
  releaseTitle: string | null;
  year: number | null;
  genre: string | null;
  label: string | null;
  /** Credited featured artists, as the release credits them. */
  featuring: string[];
  tempoBpm: number | null;
  key: string | null;
  energy: "low" | "medium" | "high" | null;
  /** Descriptor genre families (ids) and vocal tag, as the artist confirmed them. */
  families: string[];
  vocal: string | null;
  /** Mood tags already on the release. */
  releaseMoods: string[];
};

export type TrackNoteDraftBasis =
  | "release"
  | "credits"
  | "measurement"
  | "descriptor";

export type TrackNoteDraft = {
  note: string;
  /** Catalog mood tags the release does not have yet, at most three. */
  moods: string[];
  /** Which kinds of stored facts the draft used. */
  basis: TrackNoteDraftBasis[];
  /** True when there was little to go on; the editor says so. */
  thin: boolean;
  draftedBy: "rules" | "model";
};

const MAX_SUGGESTED_MOODS = 3;

function familyLabels(ids: readonly string[]): string[] {
  return ids.map((id) => genreFamilyById(id)?.label).filter((label): label is string => Boolean(label));
}

/** "a", or "an" before a vowel sound we can see. */
function article(word: string): string {
  return /^[aeiou]/i.test(word) ? "an" : "a";
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Mood tags the stored facts support, that the release does not already carry. */
export function suggestMoods(facts: TrackNoteAssistFacts): string[] {
  const families = new Set(facts.families);
  const slow = facts.tempoBpm !== null && facts.tempoBpm < 95;
  const picks: string[] = [];
  const add = (mood: string) => {
    if (TASTE_EDIT_MOODS.includes(mood) && !picks.includes(mood) && !facts.releaseMoods.includes(mood)) picks.push(mood);
  };
  if (facts.energy === "high") {
    add("Hype");
    if (families.has("electronic")) add("Club");
  }
  if (facts.energy === "low") {
    add("Zen");
    if (families.has("ambient-lofi") || families.has("classical")) add("Focus");
    if (slow) add("Late Night");
  }
  if (facts.energy !== "high" && (families.has("r&b-soul") || families.has("jazz"))) add("Warm");
  if (facts.energy === "medium" && slow) add("Late Night");
  return picks.slice(0, MAX_SUGGESTED_MOODS);
}

/** The rules draft: plain sentences built only from stored facts. */
export function draftTrackNoteByRules(facts: TrackNoteAssistFacts): TrackNoteDraft {
  const basis = new Set<TrackNoteDraftBasis>();
  const describers: string[] = [];
  if (facts.tempoBpm !== null || facts.energy) basis.add("measurement");
  if (facts.energy) describers.push(`${facts.energy}-energy`);
  const families = familyLabels(facts.families);
  if (families.length > 0) basis.add("descriptor");
  const style = families[0] ?? (facts.genre?.trim() || null);
  if (!families[0] && style) basis.add("release");

  const sentences: string[] = [];
  const title = facts.title.trim();
  const from = facts.releaseTitle && facts.releaseTitle.trim() && facts.releaseTitle.trim() !== title
    ? `, from ${facts.releaseTitle.trim()}${facts.year ? ` (${facts.year})` : ""}`
    : facts.year ? ` (${facts.year})` : "";
  if (facts.releaseTitle || facts.year) basis.add("release");

  const body = [...describers, style ? `${style} track` : "track"].join(" ");
  const measured: string[] = [];
  if (facts.key) measured.push(`in ${facts.key}`);
  if (facts.tempoBpm !== null) measured.push(`around ${facts.tempoBpm} BPM`);
  if (facts.key) basis.add("measurement");
  const describeTrack = describers.length > 0 || style || measured.length > 0;
  sentences.push(
    describeTrack
      ? `${title}${from}: ${article(body)} ${body}${measured.length ? ` ${measured.join(", ")}` : ""}.`
      : `${title}${from}.`,
  );
  if (facts.featuring.length > 0) {
    sentences.push(`Featuring ${joinNames(facts.featuring.slice(0, 3))}.`);
    basis.add("credits");
  }
  if (facts.vocal === "instrumental") {
    sentences.push("An instrumental.");
    basis.add("descriptor");
  }
  if (facts.label?.trim()) {
    sentences.push(`Released on ${facts.label.trim()}.`);
    basis.add("release");
  }

  const note = fitNote(sentences);
  const thin = !describeTrack && facts.featuring.length === 0;
  return { note, moods: suggestMoods(facts), basis: [...basis], thin, draftedBy: "rules" };
}

/** Whole sentences up to the note limit, then cleaned like any note. */
function fitNote(sentences: readonly string[]): string {
  let note = "";
  for (const sentence of sentences) {
    const next = note ? `${note} ${sentence}` : sentence;
    if ([...next].length > TRACK_ARTIST_NOTE_MAX_LENGTH) break;
    note = next;
  }
  const checked = checkTrackArtistNote(note || sentences[0]?.slice(0, TRACK_ARTIST_NOTE_MAX_LENGTH));
  return checked.ok ? checked.text : "";
}

/**
 * Check a model's draft before it is offered. It must pass the note rules (no
 * links, length), and every number in it must be one of the stored facts, so a
 * made-up year, tempo or count never reaches the artist as a suggestion.
 */
export function acceptModelNote(raw: unknown, facts: TrackNoteAssistFacts): string | null {
  if (typeof raw !== "string") return null;
  const checked = checkTrackArtistNote(raw);
  if (!checked.ok || checked.text.length === 0) return null;
  const allowed = new Set<string>();
  for (const value of [facts.year, facts.tempoBpm]) if (value !== null) allowed.add(String(value));
  for (const text of [facts.title, facts.releaseTitle, facts.label, facts.key, ...facts.featuring]) {
    for (const number of (text ?? "").match(/\d+/g) ?? []) allowed.add(number);
  }
  const numbers = checked.text.match(/\d+/g) ?? [];
  if (numbers.some((number) => !allowed.has(number))) return null;
  return checked.text;
}
