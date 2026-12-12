/**
 * Plain-words catalog search for assistants (#2853).
 *
 * Assistants pass what the listener said ("find some calm electronic music").
 * The whole phrase rarely appears in a title or genre, so when the phrase
 * alone finds nothing, the search matches each meaningful
 * word on its own and ranks releases by how many of the words they match:
 * genre and moods first, then titles and credited names.
 */

/** Filler words a listener says around what they want. Never searched alone. */
const FILLER_WORDS = new Set([
  "a", "an", "and", "any", "anything", "are", "by", "can", "find", "for", "from", "get", "give",
  "i", "in", "is", "it", "like", "me", "music", "my", "of", "on", "or", "play", "please", "put",
  "resonate", "show", "some", "something", "song", "songs", "sound", "sounds", "that", "the",
  "to", "track", "tracks", "want", "with", "you", "your",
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

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}&']+/u).filter(Boolean);
}
