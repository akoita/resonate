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
  const genre = (fields.genre ?? "").toLowerCase();
  const moods = fields.moods.map((mood) => mood.toLowerCase());
  const text = [fields.title, ...fields.names].join(" ").toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (genre.includes(term) || moods.some((mood) => mood.includes(term))) score += 2;
    else if (text.includes(term)) score += 1;
  }
  return Math.max(score, 1);
}
