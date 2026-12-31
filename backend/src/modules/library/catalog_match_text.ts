/**
 * Reading two songs' names as a person would (#3180).
 *
 * A listener's own file is rarely named like the artist's release: a track
 * number in front, "(feat. …)", "- Remastered 2011", a typo, an artist written
 * "A & B" on one side and "A, B" on the other, or no tags at all and only a
 * file name. This tells how likely two sets of names are the same recording,
 * and never takes another version (live, remix, acoustic…) for the song.
 *
 * Pure: no Nest, no Prisma.
 */

/** Case, accents, apostrophes and punctuation never tell two names apart. */
export function plain(value: string | null | undefined): string {
  const lower = (value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’`´]/g, "")
    .replace(/&/g, " and ");
  // Some names are only symbols ("!!!").
  return lower.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || lower.trim();
}

/**
 * Words that make a title another recording of the song. Two titles match
 * only when they carry the same ones.
 */
const VERSION_WORDS = [
  "live", "remix", "remixed", "rmx", "mix", "edit", "acoustic", "instrumental", "demo", "cover",
  "karaoke", "version", "unplugged", "session", "sessions", "rework", "reworked", "bootleg", "dub",
  "acapella", "cappella", "extended", "reprise", "slowed", "sped", "nightcore", "clean", "orchestral",
  "piano", "stripped", "rehearsal", "outtake", "alternate", "take", "mashup", "flip", "vip",
];
const VERSION = new Set(VERSION_WORDS);
/** Said of the release everyone knows: nothing to tell apart. */
const USUAL_VERSION = /^(?:(?:the )?(?:original|album|single|studio|main|full|lp|standard)(?: (?:version|mix|edit))?|explicit(?: version)?|stereo|mono)$/;
/** Notes about the file or the edition, not about the recording. */
const NOISE = /^(?:(?:\d{4} )?(?:digital(?:ly)? )?remaster(?:ed)?(?: (?:version|edition))?(?: \d{4})?|bonus(?: track)?|deluxe(?: (?:edition|version))?|official(?: (?:music )?(?:video|audio))?|(?:with )?lyrics?(?: video)?|audio|video|hq|hd|\d{4}|from .+|album|single)$/;
const FEATURING = /^(?:feat|ft|featuring|with)\b\.?\s*(.+)$/;

export type ReadTitle = {
  /** The song's own words. */
  core: string;
  /** The same without a bracket that says nothing we know ("(Interlude)"). */
  bare: string;
  /** What makes it another recording, sorted. */
  versions: string[];
  /** Artists named in the title. */
  featured: string[];
};

/** The song inside a title, apart from what was added around it. */
export function readTitle(raw: string | null | undefined): ReadTitle {
  let text = (raw ?? "").normalize("NFKC").trim();
  // A file name: the extension, then the track number in front.
  text = text.replace(/\.(?:mp3|m4a|aac|flac|wav|aiff?|ogg|opus|wma|alac)$/i, "");
  text = text.replace(/_/g, " ");
  text = text.replace(/^\s*(?:\d{1,2}[-.]\d{1,2}|\d{1,3})\s*[-.)_]+\s+/, "").replace(/^\s*0\d\s+(?=\S)/, "");

  const versions = new Set<string>();
  const featured: string[] = [];
  const kept: string[] = [];
  const take = (segment: string): boolean => {
    const words = plain(segment);
    if (!words) return true;
    const feat = FEATURING.exec(words);
    if (feat) {
      featured.push(...artistNames(feat[1]));
      return true;
    }
    if (USUAL_VERSION.test(words) || NOISE.test(words)) return true;
    const found = words.split(" ").filter((word) => VERSION.has(word));
    if (found.length > 0) {
      // "Kygo Remix" is not "Tiësto Remix": every word of it counts.
      versions.add(words);
      return true;
    }
    return false;
  };

  // Brackets first, then what follows " - ".
  text = text.replace(/[([{]([^)\]}]*)[)\]}]/g, (_whole, inner: string) => {
    if (!take(inner)) kept.push(inner);
    return " ";
  });
  const parts = text.split(/\s+[-–—]\s+/);
  let head = parts.shift() ?? "";
  const tail: string[] = [];
  for (const part of parts) {
    if (!take(part)) tail.push(part);
  }
  // "Song feat. Someone" with no bracket.
  const inline = /^(.*?)\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i.exec(head);
  if (inline) {
    head = inline[1]!;
    featured.push(...artistNames(inline[2]));
  }
  const bare = plain([head, ...tail].join(" "));
  const core = plain([head, ...tail, ...kept].join(" "));
  return { core: core || bare, bare: bare || core, versions: [...versions].sort(), featured };
}

/** Each artist of a credit: "A & B feat. C" names three. */
export function artistNames(raw: string | null | undefined): string[] {
  const text = (raw ?? "").normalize("NFKC");
  const names = text
    .split(/\s*(?:,|;|\/|\+|&|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\band\b|\bx\b|\bvs\.?|\bet\b)\s*/i)
    .map((name) => plain(name).replace(/^the /, ""))
    .filter(Boolean);
  return [...new Set(names)];
}

/** One key for a whole credit, whatever joins its names and whatever their order. */
export function artistKey(raw: string | null | undefined): string {
  return artistNames(raw).sort().join("\n");
}

/** Small words a title or a name gains or loses without becoming another one. */
const SMALL_WORDS = new Set([
  "the", "a", "an", "of", "and", "le", "la", "les", "l", "un", "une", "de", "du", "des", "d", "et",
  "el", "los", "las", "y", "der", "die", "das", "und", "il", "lo", "gli", "e", "o", "os", "as",
]);
/** A number tells two songs apart: "Part 1" and "Part 2", "Symphony IV" and "Symphony V". */
const NUMBER = /\d|^(?:i{1,3}|iv|vi{0,3}|ix|xi{0,3})$/;

/**
 * 0 (another name) or how alike two plain names are, up to 1 (the same).
 * Word by word, as a person compares them: one typing mistake in a long word
 * is the same word, a small word more or less changes little, and any other
 * word, or any number, makes it another name. Never a share of letters: two
 * long titles that differ by one short word are two songs.
 */
export function similarity(a: string, b: string): number {
  if (a === b) return a ? 1 : 0;
  if (!a || !b) return 0;
  // Only the spacing differs ("Moon Light").
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return 0.97;

  const left = a.split(" ");
  const right = b.split(" ");
  const unmatched = (words: string[], others: string[]) => {
    const pool = [...others];
    return words.filter((word) => {
      const at = pool.indexOf(word);
      if (at >= 0) pool.splice(at, 1);
      return at < 0;
    });
  };
  const onlyLeft = unmatched(left, right);
  const onlyRight = unmatched(right, left);
  if ([...onlyLeft, ...onlyRight].some((word) => NUMBER.test(word))) return 0;

  // Words written differently, in the order they come.
  const pairs = Math.min(onlyLeft.length, onlyRight.length);
  if (onlyLeft.length === onlyRight.length) {
    if (pairs > 2 || pairs * 2 > Math.max(left.length, right.length) + 1) return 0;
    let doubtful = false;
    for (let index = 0; index < pairs; index += 1) {
      const mistyped = sameWordMistyped(onlyLeft[index]!, onlyRight[index]!);
      if (mistyped === null) return 0;
      // A short word one letter off next to words that agree: perhaps a mistake, perhaps another name.
      if (mistyped === "perhaps" && left.length === pairs) return 0;
      doubtful ||= mistyped === "perhaps";
    }
    return doubtful ? 0.8 : 0.98 - 0.06 * pairs;
  }
  // One side says more: only small words may be missing.
  const extra = onlyLeft.length > 0 ? onlyLeft : onlyRight;
  if (pairs > 0 || extra.some((word) => !SMALL_WORDS.has(word))) return 0;
  return Math.min(left.length, right.length) >= 2 ? 0.8 : 0;
}

/**
 * One mistake in a word of five letters or more, two in a word of nine or
 * more: the same word. One mistake in a word of four ("Lune", "Lunne"):
 * perhaps. Anything else: another word.
 */
function sameWordMistyped(a: string, b: string): true | "perhaps" | null {
  const shortest = Math.min(a.length, b.length);
  if (shortest < 4) return null;
  const distance = editDistance(a, b);
  if (shortest === 4) return distance <= 1 ? "perhaps" : null;
  return distance <= (shortest >= 9 ? 2 : 1) ? true : null;
}

/** Letters to add, drop, change or swap with a neighbour to turn one word into the other. */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return Math.max(a.length, b.length);
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_unused, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j]!, beforePrevious[j - 2]! + 1);
      }
    }
    beforePrevious = previous;
    previous = current;
  }
  return previous[b.length]!;
}

export type OwnSong = {
  title: string;
  artist: string | null;
  albumArtist?: string | null;
  album?: string | null;
  duration?: number | null;
  /** `Album/01 Song.flac`: read when the tags say little. */
  sourcePath?: string | null;
};

export type ReleasedSong = {
  title: string;
  /** Every credited artist, as the release writes them. */
  artists: string[];
  album?: string | null;
  duration?: number | null;
};

/**
 * `sure`: the same names, the same version. `likely`: a person would say yes
 * at a glance. `check`: worth showing, but only the listener can tell.
 */
export type NameConfidence = "sure" | "likely" | "check";

export type NameMatch = {
  confidence: NameConfidence;
  /** 0 to 1, to order several candidates for one song. */
  score: number;
  /** The names were not written the same way. */
  namesDiffer: boolean;
};

/** Lengths that are the same recording: a few seconds of silence apart. */
export function sameLength(a: number | null | undefined, b: number | null | undefined): boolean | null {
  if (!a || !b || a <= 0 || b <= 0) return null;
  return Math.abs(a - b) <= Math.max(4, Math.min(a, b) * 0.03);
}

function sameVersions(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((version, index) => version === b[index]);
}

/** The file's own name without its folders. */
function fileName(path: string | null | undefined): string {
  return (path ?? "").split(/[\\/]/).pop() ?? "";
}

/** How well the artists agree: one shared name is enough ("A" on a song by "A & B"). */
function artistAgreement(own: string[], released: string[]): number {
  let best = 0;
  for (const mine of own) {
    for (const theirs of released) {
      best = Math.max(best, similarity(mine, theirs));
      if (best === 1) return 1;
    }
  }
  return best;
}

type Reading = { title: ReadTitle; artists: string[]; fromFile: boolean };

/** Every way to read the listener's song: its tags first, then what its names may hide. */
function ownReadings(own: OwnSong): Reading[] {
  // The tags first; then the file name, which often holds "Artist - Title".
  const readings: Reading[] = [];
  const tagged = readTitle(own.title);
  const taggedArtists = [...new Set([...artistNames(own.artist), ...artistNames(own.albumArtist), ...tagged.featured])];
  readings.push({ title: tagged, artists: taggedArtists, fromFile: false });
  // "12 Song" may be track twelve, or a song called "12 Song".
  const numbered = /^\s*\d{1,3}\s+(\S.*)$/.exec(own.title);
  if (numbered) readings.push({ title: readTitle(numbered[1]), artists: taggedArtists, fromFile: true });
  for (const text of new Set([own.title, fileName(own.sourcePath)])) {
    const sides = readTitle(text.replace(/\.[a-z0-9]{2,4}$/i, "")).core ? text.split(/\s+[-–—]\s+/) : [];
    if (sides.length < 2) continue;
    for (let cut = 1; cut < sides.length; cut += 1) {
      const artistSide = sides.slice(0, cut).join(" - ").replace(/^\s*\d{1,3}\s*[-.)]*\s*/, "");
      const titleSide = readTitle(sides.slice(cut).join(" - "));
      readings.push({ title: titleSide, artists: [...new Set([...artistNames(artistSide), ...taggedArtists])], fromFile: true });
    }
  }
  return readings;
}

/** Each artist the listener's song may be by, and each title it may have, to look releases up with. */
export function lookupKeys(own: OwnSong): { artists: string[]; titles: string[] } {
  const readings = ownReadings(own);
  return {
    artists: [...new Set(readings.flatMap((reading) => reading.artists))],
    titles: [...new Set(readings.flatMap((reading) => [reading.title.core, reading.title.bare]).filter(Boolean))],
  };
}

/**
 * Whether the listener's song and the released one are the same recording,
 * going by their names and lengths alone. Null when they are not.
 */
export function compareNames(own: OwnSong, released: ReleasedSong): NameMatch | null {
  const theirs = readTitle(released.title);
  const theirArtists = [...new Set(released.artists.flatMap(artistNames))];
  if (!theirs.core || theirArtists.length === 0) return null;

  const readings = ownReadings(own);

  let best: NameMatch | null = null;
  const length = sameLength(own.duration, released.duration);
  const sameAlbum = similarity(readTitle(own.album).bare, readTitle(released.album).bare) >= 0.85;
  for (const reading of readings) {
    if (!reading.title.core || !sameVersions(reading.title.versions, theirs.versions)) continue;
    // A bracket only one side wrote: a little less sure than the same words. When both
    // wrote one, the brackets tell two songs apart ("(Part I)", "(Part II)") and must agree.
    const bothBracketed = reading.title.core !== reading.title.bare && theirs.core !== theirs.bare;
    const title = Math.max(
      similarity(reading.title.core, theirs.core),
      bothBracketed ? 0 : 0.97 * similarity(reading.title.bare, theirs.bare),
    );
    const artist = artistAgreement(reading.artists, theirArtists);
    if (title < 0.72) continue;

    let confidence: NameConfidence | null = null;
    if (title === 1 && artist === 1 && length !== false && !reading.fromFile) confidence = "sure";
    else if (title >= 0.88 && artist >= 0.84 && length !== false) confidence = "likely";
    else if (title >= 0.72 && artist >= 0.7) confidence = "check";
    // No artist on the file: the album or the exact length has to agree as well.
    else if (reading.artists.length === 0 && title >= 0.95 && (sameAlbum || length === true)) {
      confidence = sameAlbum && length === true ? "likely" : "check";
    }
    if (!confidence) continue;
    // Names a little off, but the same album and the same length: a person would say yes.
    if (confidence === "check" && sameAlbum && length === true && title >= 0.8) confidence = "likely";

    const score = title * 0.55 + artist * 0.3 + (length === true ? 0.1 : length === null ? 0.04 : 0) + (sameAlbum ? 0.05 : 0);
    const candidate: NameMatch = {
      confidence,
      score,
      namesDiffer: plain(own.title) !== plain(released.title) || artist < 1,
    };
    if (!best || rank(candidate) > rank(best)) best = candidate;
  }
  return best;
}

const ORDER: Record<NameConfidence, number> = { sure: 2, likely: 1, check: 0 };
function rank(match: NameMatch): number {
  return ORDER[match.confidence] * 10 + match.score;
}

/**
 * Names one typing mistake away. `near(name)` gives the known names that are
 * `name` with one letter more, less or changed, without comparing every pair.
 */
export class NearNames {
  private readonly byKey = new Map<string, Set<string>>();

  constructor(names: Iterable<string>) {
    for (const name of names) {
      for (const key of deletions(name)) {
        const known = this.byKey.get(key);
        if (known) known.add(name);
        else this.byKey.set(key, new Set([name]));
      }
    }
  }

  near(name: string): string[] {
    const found = new Set<string>();
    for (const key of deletions(name)) {
      for (const known of this.byKey.get(key) ?? []) {
        if (Math.abs(known.length - name.length) <= 1 && editDistance(known, name) <= 1) found.add(known);
      }
    }
    return [...found];
  }
}

/** The name itself and, when long enough to be told apart, each way of dropping one letter. */
function deletions(name: string): string[] {
  if (name.length < 5) return [name];
  const keys = new Set([name]);
  for (let index = 0; index < name.length; index += 1) keys.add(name.slice(0, index) + name.slice(index + 1));
  return [...keys];
}
