/**
 * Plain-words catalog search for assistants (#2853).
 *
 * Assistants pass what the listener said ("find some calm electronic music").
 * The whole phrase rarely appears in a title or genre, so when the phrase
 * alone finds nothing, the search matches each meaningful
 * word on its own and ranks releases by how many of the words they match:
 * genre and moods first, then titles and credited names.
 *
 * When the words fit no title, genre or mood tag at all, a word about how the
 * music should feel ("calm", "upbeat", "for the gym") is read as an energy
 * level, and the search answers with tracks measured at that level.
 */
import {
  ENERGY_IMPLYING_ACTIVITY_WORDS,
  LISTENER_HIGH_ENERGY_WORDS,
  LISTENER_LOW_ENERGY_WORDS,
  LISTENER_MEDIUM_ENERGY_WORDS,
  foldListenerText,
} from "../agents/agent_session_listener_words";

/** Filler words a listener says around what they want. Never searched alone. */
const FILLER_WORDS = new Set([
  "a", "an", "and", "any", "anything", "are", "by", "can", "find", "for", "from", "get", "give",
  "i", "in", "is", "it", "like", "me", "music", "my", "of", "on", "or", "play", "please", "put",
  "resonate", "show", "some", "something", "song", "songs", "sound", "sounds", "that", "the",
  "to", "track", "tracks", "want", "with", "you", "your",
  // French.
  "de", "des", "du", "et", "je", "joue", "la", "le", "les", "mets", "moi", "musique", "pour",
  "quelque", "chose", "un", "une", "veux",
]);

/** At most this many words are searched, so a long sentence stays one cheap query. */
export const MCP_SEARCH_TERMS_MAX = 6;
const TERM_MIN_LENGTH = 2;

/** The meaningful words of a search, lowercased and in order, without repeats. */
export function mcpSearchTerms(query: string): string[] {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}&'-]+/u)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ""))
    .filter((word) => word.length >= TERM_MIN_LENGTH && !FILLER_WORDS.has(word));
  return [...new Set(words)].slice(0, MCP_SEARCH_TERMS_MAX);
}

/**
 * Spellings of a mood tag to look for. Moods are stored as typed by the
 * artist ("Focus", "calm"), and array matching is exact.
 */
export function moodSpellings(term: string): string[] {
  const lower = term.toLowerCase();
  const capitalized = lower.charAt(0).toUpperCase() + lower.slice(1);
  return [...new Set([term, lower, capitalized, lower.toUpperCase()])];
}

export type McpSearchFields = {
  title: string;
  genre: string | null;
  moods: string[];
  names: string[];
};

/**
 * How well a release fits the words: 2 per word found in its genre or moods,
 * 1 per word found only in its title or credited names. A release the
 * database matched by a track title alone still scores 1.
 */
export function mcpTermScore(fields: McpSearchFields, terms: string[]): number {
  const tagWords = new Set([fields.genre ?? "", ...fields.moods].flatMap(words));
  const textWords = new Set([fields.title, ...fields.names].flatMap(words));
  let score = 0;
  for (const term of terms) {
    // Whole words only: "rap" does not fit "Trap".
    const parts = words(term);
    const fits = (set: Set<string>) => parts.length > 0 && parts.every((part) => set.has(part));
    if (fits(tagWords)) score += 2;
    else if (fits(textWords)) score += 1;
  }
  return Math.max(score, 1);
}

/**
 * True when at least one of the words stands as a whole word in one of the
 * texts. The database matches inside words ("late" in "Chocolate"); a request
 * for a feel keeps only releases that really carry one of its words.
 */
export function mcpFitsAWholeWord(texts: string[], terms: string[]): boolean {
  const present = new Set(texts.flatMap(words));
  return terms.some((term) => {
    const parts = words(term);
    return parts.length > 0 && parts.every((part) => present.has(part));
  });
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}&']+/u).filter(Boolean);
}

export type McpEnergyBand = "low" | "medium" | "high";

/** The energy level a listener asked for, and the word of theirs that said so. */
export type McpEnergyAsk = { band: McpEnergyBand; word: string };

/**
 * Moods an artist can tag a release with that say the same as an energy
 * level: a request for calm music also finds releases tagged Chill.
 */
export const MCP_ENERGY_MOODS: Readonly<Record<McpEnergyBand, readonly string[]>> = {
  low: ["Chill", "Zen", "Late Night"],
  medium: [],
  high: ["Hype", "Club"],
};

/** Times of day and settings that ask for quiet music without naming it. */
const QUIET_SETTING_WORDS: readonly string[] = [
  "late evening", "late night", "late at night", "evening", "tonight", "night time", "nighttime",
  "before bed", "rainy day", "sunday morning", "reading", "to read", "study", "studying",
  "meditation", "meditate", "yoga", "soiree", "ce soir", "pour lire", "pour dormir",
];

const ENERGY_PHRASES: ReadonlyArray<{ phrase: string; band: McpEnergyBand }> = [
  // Words that name the energy come before settings that only imply it.
  ...byLength(LISTENER_LOW_ENERGY_WORDS).map((phrase) => ({ phrase, band: "low" as const })),
  ...byLength(LISTENER_HIGH_ENERGY_WORDS).map((phrase) => ({ phrase, band: "high" as const })),
  ...byLength(LISTENER_MEDIUM_ENERGY_WORDS).map((phrase) => ({ phrase, band: "medium" as const })),
  ...byLength(ENERGY_IMPLYING_ACTIVITY_WORDS).map((phrase) => ({ phrase, band: "high" as const })),
  ...byLength(QUIET_SETTING_WORDS).map((phrase) => ({ phrase, band: "low" as const })),
];

function byLength(phrases: readonly string[]): string[] {
  return [...new Set(phrases.map((phrase) => foldListenerText(phrase).trim()))]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
}

/**
 * The energy a request asks for: "something calm for a late evening" is low,
 * "pump me up for the gym" is high. Whole words only, English and French, with
 * or without accents. Null when the words say nothing about energy.
 */
export function mcpEnergyAsk(query: string): McpEnergyAsk | null {
  const text = ` ${foldListenerText(query).split(/[^\p{L}\p{N}&]+/u).filter(Boolean).join(" ")} `;
  for (const { phrase, band } of ENERGY_PHRASES) {
    const spaced = ` ${phrase.split(/[\s-]+/).join(" ")} `;
    if (text.includes(spaced)) return { band, word: phrase };
  }
  return null;
}
