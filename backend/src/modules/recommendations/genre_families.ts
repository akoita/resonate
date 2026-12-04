/**
 * Genre families for AI DJ retrieval, ranking and coverage (#2088).
 *
 * Catalog genres are FREE TEXT typed by artists ("African", "French Rap",
 * "Hip Hop"), so a listener's "World" session or "Hip-Hop" request cannot rely
 * on literal substring equality. A family groups the labels that mean the same
 * or a nested thing. This module is pure (no Prisma, no Nest) so retrieval,
 * ranking and coverage share one vocabulary.
 *
 * Matching is directional on purpose:
 *  - A release genre belongs to EVERY family one of whose members appears in it
 *    as a whole word or phrase ("French Rap" -> hip-hop, "Afro House" ->
 *    african + electronic).
 *  - A requested term resolves to the families it NAMES or narrowly belongs to.
 *    `broad` families (world, african, electronic, latin) are only reached by
 *    their own names, never through a member: asking for "Afrobeats" must not
 *    widen to everything under "World", while a "World" request does match an
 *    Afrobeats release.
 *  - Exact first (#2453): a requested term that IS a member of some family
 *    (broad or not) resolves only to the families that name it plus the narrow
 *    families listing it exactly. Member containment is NOT applied, so "Afro
 *    Pop" reaches afrobeats and not pop (through its inner word "pop"), and
 *    "Latin Pop" or "Baile Funk" reach no narrow family. Containment still
 *    resolves terms that are not members ("psych rock" -> rock).
 *  - The release side is exact first as well: a release labelled "Dance Pop"
 *    belongs to pop (which lists it), not also to electronic through "dance".
 *    Labels that are not members ("Lo-fi Hip Hop") still classify by every
 *    member they contain.
 *  - Reverse containment (a generic release label inside a specific request,
 *    "House" for "Deep House") is guarded the same way: when the request is an
 *    exact member of some family, the release must belong to a family listing
 *    it, so a "Pop" release no longer satisfies "Afro-Pop".
 *
 * `genreMatchesRequest` is the ONE genre matcher (#2236): ordinary sessions,
 * My Mix lanes (membership and ordering), request coverage and the ranking
 * `session_request` signal all call it, so a track that matches a session for a
 * genre also matches a lane for that genre.
 */

import {
  TASTE_EDIT_GENRE_ALIASES,
  TASTE_EDIT_GENRES,
} from "./taste_edit_vocabulary";

export interface GenreFamily {
  id: string;
  label: string;
  /** Extra names a request can use to reach a broad family. */
  names?: readonly string[];
  /**
   * Broad families are reached from a request only by id, label or `names`;
   * their members still classify release genres.
   */
  broad?: boolean;
  /** Labels in this family, lowercase. Accents and hyphens are allowed. */
  members: readonly string[];
  /**
   * Labels that mean the family itself rather than a style inside it. Listening
   * stats show them under the family label, so "Hip-hop/Rap", "Rap" and
   * "Hip Hop" count as one genre while "Drill" stays its own (#2868).
   */
  sameAs?: readonly string[];
}

export const GENRE_FAMILIES: readonly GenreFamily[] = [
  {
    id: "hip-hop",
    label: "Hip-Hop",
    members: [
      "hip hop", "hip-hop", "hiphop", "rap", "french rap", "rap francais",
      "rap français", "trap", "drill", "uk drill", "grime", "boom bap",
      "gangsta rap", "conscious hip hop", "phonk", "cloud rap", "afro trap",
      "old school hip hop",
    ],
    sameAs: ["hip hop", "hiphop", "rap", "hip hop rap", "rap hip hop"],
  },
  {
    id: "r&b-soul",
    label: "R&B / Soul",
    members: [
      "r&b", "r and b", "rnb", "soul", "neo soul", "neo-soul", "funk",
      "contemporary r&b", "contemporary r and b",
    ],
  },
  {
    id: "world",
    label: "World",
    broad: true,
    names: ["world music", "musiques du monde", "musique du monde", "worldwide", "global"],
    members: [
      "world", "world music", "musiques du monde", "musique du monde",
      "african", "africa", "afro", "afrobeat", "afrobeats", "afro pop",
      "afropop", "highlife", "mandingue", "manding", "wassoulou", "griot",
      "soukous", "rumba congolaise", "ndombolo", "makossa", "mbalax",
      "coupe decale", "coupé-décalé", "zouk", "kompa", "rai", "raï", "gnawa",
      "maghreb", "arabic", "oriental", "flamenco", "fado", "celtic",
      "traditional", "folk", "latin folk", "bossa nova", "samba", "cumbia",
      "kuduro", "amapiano",
    ],
  },
  {
    id: "african",
    label: "African",
    broad: true,
    names: ["african music", "africa", "afro"],
    members: [
      "african", "africa", "afro", "afrobeat", "afrobeats", "afro pop",
      "afropop", "highlife", "mandingue", "manding", "wassoulou", "griot",
      "soukous", "rumba congolaise", "ndombolo", "makossa", "mbalax",
      "coupe decale", "coupé-décalé", "kuduro", "amapiano", "gqom", "gnawa",
      "maghreb", "afro swing", "afro fusion", "afro house",
    ],
  },
  {
    id: "afrobeats",
    label: "Afrobeats",
    members: [
      "afrobeats", "afrobeat", "afro pop", "afropop", "amapiano",
      "afro swing", "afro fusion", "naija",
    ],
  },
  {
    id: "reggae-dancehall",
    label: "Reggae / Dancehall",
    members: [
      "reggae", "dancehall", "dub", "ska", "roots reggae", "ragga",
      "reggae fusion",
    ],
  },
  {
    id: "reggaeton",
    label: "Reggaeton",
    members: [
      "reggaeton", "urbano", "dembow", "latin trap", "perreo", "latin urban",
    ],
  },
  {
    id: "latin",
    label: "Latin",
    broad: true,
    names: ["latin music", "musica latina", "latino"],
    members: [
      "latin", "latino", "reggaeton", "urbano", "dembow", "latin pop",
      "salsa", "bachata", "cumbia", "baile funk", "merengue", "bossa nova",
      "samba",
    ],
  },
  {
    id: "pop",
    label: "Pop",
    members: [
      "pop", "dance pop", "synth pop", "synthpop", "electropop", "indie pop",
      "k pop", "k-pop", "j pop", "j-pop", "pop rock", "chanson",
    ],
  },
  {
    id: "electronic",
    label: "Electronic",
    broad: true,
    names: ["electronica", "edm", "electronic music", "dance"],
    members: [
      "electronic", "electronica", "edm", "house", "deep house", "techno",
      "trance", "drum and bass", "drum & bass", "dnb", "dubstep", "garage",
      "uk garage", "breakbeat", "electro", "synthwave", "idm", "afro house",
      "melodic house", "tech house", "progressive house",
    ],
  },
  {
    id: "jazz",
    label: "Jazz",
    members: [
      "jazz", "bebop", "swing", "smooth jazz", "acid jazz", "jazz fusion",
      "nu jazz", "big band", "bossa jazz",
    ],
  },
  {
    id: "rock",
    label: "Rock",
    members: [
      "rock", "indie rock", "alternative", "alternative rock", "punk",
      "post punk", "post-punk", "metal", "hard rock", "grunge", "shoegaze",
      "indie",
    ],
  },
  {
    id: "ambient-lofi",
    label: "Ambient / Lo-fi",
    members: [
      "ambient", "lo-fi", "lo fi", "lofi", "chillhop", "downtempo",
      "chillout", "chill out", "drone", "atmospheric", "new age",
    ],
  },
  {
    id: "classical",
    label: "Classical",
    members: [
      "classical", "orchestral", "baroque", "symphony", "chamber music",
      "piano", "cinematic", "opera", "neoclassical",
    ],
  },
];

/**
 * Lowercase, accent-free, punctuation-free form used for every comparison:
 * "Hip-Hop" -> "hip hop", "Coupé-Décalé" -> "coupe decale", "R&B" -> "r and b".
 */
export function normalizeGenreTerm(value: string): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface IndexedFamily {
  family: GenreFamily;
  names: Set<string>;
  members: Set<string>;
}

const INDEXED_FAMILIES: readonly IndexedFamily[] = GENRE_FAMILIES.map((family) => {
  const names = new Set(
    [family.id, family.label, ...(family.names ?? [])].map(normalizeGenreTerm),
  );
  const members = new Set([...family.members.map(normalizeGenreTerm), ...names]);
  return { family, names, members };
});

/** True when `member` appears in `normalized` as a whole word or phrase. */
function containsWholePhrase(normalized: string, member: string): boolean {
  return ` ${normalized} `.includes(` ${member} `);
}

/** Every family (broad or not) listing a normalized label exactly, by member or name. */
const EXACT_MEMBER_INDEX: ReadonlyMap<string, readonly IndexedFamily[]> = (() => {
  const index = new Map<string, IndexedFamily[]>();
  for (const entry of INDEXED_FAMILIES) {
    for (const member of entry.members) {
      const list = index.get(member);
      if (list) list.push(entry);
      else index.set(member, [entry]);
    }
  }
  return index;
})();

function releaseSideFamilies(normalized: string): IndexedFamily[] {
  if (!normalized) return [];
  // Exact first on the release side too (#2453): a release labelled with a
  // known label ("Dance Pop", "Indie Pop") belongs to the families listing it,
  // not to every family one of its inner words names ("dance" -> electronic).
  const exact = EXACT_MEMBER_INDEX.get(normalized);
  if (exact) return INDEXED_FAMILIES.filter((entry) => exact.includes(entry));
  return INDEXED_FAMILIES.filter((entry) =>
    [...entry.members].some((member) => containsWholePhrase(normalized, member)),
  );
}

function requestSideFamilies(normalized: string): IndexedFamily[] {
  if (!normalized) return [];
  const exact = EXACT_MEMBER_INDEX.get(normalized);
  return INDEXED_FAMILIES.filter((entry) => {
    if (entry.names.has(normalized)) return true;
    if (entry.family.broad) return false;
    // Exact first (#2453): a known label never widens through an inner word.
    if (exact) return exact.includes(entry);
    return [...entry.members].some((member) => containsWholePhrase(normalized, member));
  });
}

/**
 * The families a REQUESTED term resolves to: those it names, plus (for narrow
 * families) those holding it or a phrase inside it ("french rap" -> hip-hop,
 * "World Music" -> world).
 */
export function genreFamiliesFor(term: string): GenreFamily[] {
  return requestSideFamilies(normalizeGenreTerm(term)).map((entry) => entry.family);
}

/** The families a catalog (release) genre label belongs to. */
export function releaseGenreFamilies(releaseGenre: string): GenreFamily[] {
  return releaseSideFamilies(normalizeGenreTerm(releaseGenre)).map((entry) => entry.family);
}

const DEFAULT_MAX_SEARCH_TERMS = 80;

/** Spellings a SQL `contains` needs: as written, accent-free, hyphenated. */
function sqlSpellings(member: string): string[] {
  const lower = member.trim().toLowerCase();
  const normalized = normalizeGenreTerm(member);
  const spellings = [lower, normalized];
  if (normalized.includes(" ")) spellings.push(normalized.replace(/ /g, "-"));
  return spellings.filter((spelling) => spelling.length >= 3);
}

/**
 * Catalog search terms for a requested genre: the term itself first, then the
 * labels of its families, so a "World" request reaches "African" releases.
 * Free-text catalog labels vary in spacing and hyphens, so each label is also
 * offered in its accent-free and hyphenated spelling.
 */
export function expandGenreSearchTerms(
  term: string,
  max = DEFAULT_MAX_SEARCH_TERMS,
): string[] {
  const original = (term ?? "").trim();
  if (!original) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const key = value.toLowerCase();
    if (!value || seen.has(key)) return;
    seen.add(key);
    out.push(value);
  };
  push(original);
  for (const family of genreFamiliesFor(original)) {
    for (const member of family.members) {
      for (const spelling of sqlSpellings(member)) push(spelling);
    }
  }
  return out.slice(0, Math.max(1, max));
}

const CANONICAL_VOCABULARY_GENRES: ReadonlyMap<string, string> = new Map([
  ...Object.entries(TASTE_EDIT_GENRE_ALIASES).map(
    ([alias, canonical]): [string, string] => [normalizeGenreTerm(alias), normalizeGenreTerm(canonical)],
  ),
  ...TASTE_EDIT_GENRES.map((genre): [string, string] => [normalizeGenreTerm(genre), normalizeGenreTerm(genre)]),
]);

/** The taste-edit vocabulary genre (normalized) a normalized label names, if any. */
function canonicalVocabularyGenre(normalized: string): string | undefined {
  return CANONICAL_VOCABULARY_GENRES.get(normalized);
}

/**
 * Whether a catalog genre satisfies a requested genre: same label modulo
 * spacing, hyphens and accents; one contains the other as whole words ("Deep
 * House" satisfies "house", but "Dubstep" does not satisfy "dub", and a generic
 * "Pop" release does not satisfy the specific "Afro-Pop"); or the
 * release genre belongs to a family the request names.
 */
export function genreMatchesRequest(
  releaseGenre: string | null | undefined,
  requestedTerm: string | null | undefined,
): boolean {
  const genre = normalizeGenreTerm(releaseGenre ?? "");
  const term = normalizeGenreTerm(requestedTerm ?? "");
  if (!genre || !term) return false;
  if (genre === term) return true;
  // The taste-edit vocabulary's spellings ("DnB" = "Drum & Bass") name the same
  // genre; My Mix lanes keyed by those labels depend on it.
  const canonical = canonicalVocabularyGenre(genre);
  if (canonical !== undefined && canonical === canonicalVocabularyGenre(term)) return true;
  if (containsWholePhrase(genre, term)) return true;
  if (genre.length >= 3 && containsWholePhrase(term, genre)) {
    // A generic release label inside a specific request satisfies it only when
    // the request is not a known label, or the release sits in a family that
    // lists it ("House" for "Deep House", not "Pop" for "Afro-Pop") (#2453).
    const listing = EXACT_MEMBER_INDEX.get(term);
    if (!listing) return true;
    if (releaseSideFamilies(genre).some((entry) => listing.includes(entry))) return true;
  }
  const requested = new Set(requestSideFamilies(term).map((entry) => entry.family.id));
  if (requested.size === 0) return false;
  return releaseSideFamilies(genre).some((entry) => requested.has(entry.family.id));
}

/**
 * Whether a track's stored descriptor families (#2240: ids of this module's
 * families, set once from its genre, title and sound) satisfy a requested
 * term, by the same request-side rule as a release genre: the families the term
 * NAMES, or narrowly belongs to. "World" reaches a track the descriptor tagged
 * `world`/`african` even if its genre field says "Bambara".
 */
export function descriptorMatchesRequest(
  descriptorFamilies: readonly string[] | null | undefined,
  requestedTerm: string | null | undefined,
): boolean {
  if (!descriptorFamilies || descriptorFamilies.length === 0) return false;
  const term = normalizeGenreTerm(requestedTerm ?? "");
  if (!term) return false;
  const have = new Set(descriptorFamilies);
  return requestSideFamilies(term).some((entry) => have.has(entry.family.id));
}

/**
 * The genre matcher with the track descriptor as a second source: the release
 * genre label (`genreMatchesRequest`) OR the stored descriptor families.
 */
export function genreOrDescriptorMatchesRequest(
  releaseGenre: string | null | undefined,
  descriptorFamilies: readonly string[] | null | undefined,
  requestedTerm: string | null | undefined,
): boolean {
  return (
    genreMatchesRequest(releaseGenre, requestedTerm) ||
    descriptorMatchesRequest(descriptorFamilies, requestedTerm)
  );
}

/**
 * Other labels in the families a term resolves to, for describing a session in
 * words ("Hip-Hop, plus related styles: rap, trap, ..."). Excludes the term.
 */
export function relatedGenreLabels(term: string, max = 8): string[] {
  const own = normalizeGenreTerm(term);
  const out: string[] = [];
  const seen = new Set<string>([own]);
  for (const family of genreFamiliesFor(term)) {
    for (const member of family.members) {
      const normalized = normalizeGenreTerm(member);
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      out.push(member);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/**
 * The first of `requestedTerms` a catalog genre satisfies, or undefined. The
 * lane paths (membership, ordering) ask this of a lane's genre keys.
 */
export function firstMatchingGenreTerm(
  releaseGenre: string | null | undefined,
  requestedTerms: readonly string[],
): string | undefined {
  return requestedTerms.find((term) => genreMatchesRequest(releaseGenre, term));
}

/**
 * The single family a free-text catalog genre is keyed by in a listening lane
 * (#2236): a narrow family wins over a broad one (a "French Rap" release is
 * hip-hop), and among broad families the smallest wins, so "Mandingue" is
 * african rather than world. Undefined when no family names the genre.
 */
export function primaryGenreFamily(releaseGenre: string | null | undefined): GenreFamily | undefined {
  const families = releaseGenreFamilies(releaseGenre ?? "");
  if (families.length === 0) return undefined;
  const narrow = families.filter((family) => !family.broad);
  if (narrow.length > 0) return narrow[0];
  return [...families].sort((a, b) => a.members.length - b.members.length)[0];
}

/** The family a lane key names (its id), for display and tests. */
export function genreFamilyById(id: string): GenreFamily | undefined {
  return GENRE_FAMILIES.find((family) => family.id === id);
}

/**
 * The family a declared genre value NAMES by id, label or alias, or undefined.
 * Unlike `genreFamiliesFor`, a narrow phrase inside the value ("French Rap")
 * does not count: a declared boost reaches a whole family only when the
 * listener (or a family-keyed My Mix lane, #2270) named the family itself.
 */
export function genreFamilyNamed(value: string | null | undefined): GenreFamily | undefined {
  const normalized = normalizeGenreTerm(value ?? "");
  if (!normalized) return undefined;
  return INDEXED_FAMILIES.find((entry) => entry.names.has(normalized))?.family;
}

/**
 * Whether a release genre satisfies a declared "more of this" genre (#1961,
 * #2270). The value always matches the same label modulo case. When it names a
 * genre family (a family-keyed lane's id such as "ambient-lofi", or the label
 * "Ambient / Lo-fi"), the family's members match too, through the shared
 * matcher; any other value stays an exact label match.
 */
export function declaredGenreMatchesRelease(
  declaredValue: string | null | undefined,
  releaseGenre: string | null | undefined,
): boolean {
  const declared = (declaredValue ?? "").trim().toLowerCase();
  const release = (releaseGenre ?? "").trim().toLowerCase();
  if (!declared || !release) return false;
  if (declared === release) return true;
  return genreFamilyNamed(declaredValue) !== undefined && genreMatchesRequest(releaseGenre, declaredValue);
}

/**
 * Whether a listener's word names a genre the families know (#2772): a family
 * id, label or alias, or a label one of them lists ("drill", "lo-fi").
 */
export function isKnownGenreTerm(value: string | null | undefined): boolean {
  const normalized = normalizeGenreTerm(value ?? "");
  if (!normalized) return false;
  return EXACT_MEMBER_INDEX.has(normalized);
}

/**
 * Whether a "no more <genre>" steer (#2772) leaves a track out. Narrower than
 * {@link genreMatchesRequest}: "no more drill" drops "Drill" and "UK Drill"
 * releases, not the whole hip-hop family. Only a term that NAMES a family
 * ("no more hip-hop", "no more electronic") drops the family's members, by the
 * release genre or the stored descriptor families.
 */
export function genreExcludedBy(
  releaseGenre: string | null | undefined,
  descriptorFamilies: readonly string[] | null | undefined,
  excludedTerm: string | null | undefined,
): boolean {
  const term = normalizeGenreTerm(excludedTerm ?? "");
  if (!term) return false;
  const genre = normalizeGenreTerm(releaseGenre ?? "");
  if (genre && (genre === term || containsWholePhrase(genre, term))) return true;
  const named = genreFamilyNamed(term);
  if (!named) return false;
  if ((descriptorFamilies ?? []).includes(named.id)) return true;
  return genre ? releaseSideFamilies(genre).some((entry) => entry.family.id === named.id) : false;
}

const SAME_AS_INDEX: ReadonlyMap<string, GenreFamily> = (() => {
  const index = new Map<string, GenreFamily>();
  for (const family of GENRE_FAMILIES) {
    for (const label of family.sameAs ?? []) index.set(normalizeGenreTerm(label), family);
  }
  return index;
})();

/**
 * The label a listening breakdown shows for a free-text catalog genre (#2868).
 * A label that only names a family in another spelling ("Hip-hop/Rap", "Rap",
 * "hip hop") becomes the family label; every part of a slash or comma list
 * must name the same family. Any other label is returned trimmed, as written.
 */
export function genreDisplayLabel(raw: string | null | undefined): string {
  const label = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!label) return "";
  const parts = label.split(/[/,;|]/).map(normalizeGenreTerm).filter(Boolean);
  if (parts.length === 0) return label;
  const families = new Set(parts.map((part) => SAME_AS_INDEX.get(part)));
  const [family] = families;
  return families.size === 1 && family ? family.label : label;
}
