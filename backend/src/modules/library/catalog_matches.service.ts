import { Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { AI_PROMOTIONAL_ELIGIBILITY_WHERE } from "../catalog/ai-disclosure.policy";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { accountChanged } from "../../events/event_types";
import { EventBus } from "../shared/event_bus";
import { resolveCreditedArtistNames } from "../shared/artist_attribution";
import { CatalogMatchReader, type DoubtfulPair } from "./catalog_match_reader";
import {
  NearNames,
  artistNames,
  compareNames,
  lookupKeys,
  plain,
  readTitle,
  type NameConfidence,
} from "./catalog_match_text";
import { SUGGESTED_ROUTES, SWAPPABLE_TRACK_WHERE, TOOL_SOURCES, sameSound } from "./catalog_sound_match";

/**
 * "Also on Resonate" (#3081, #3180): the artist's own release of a song the
 * listener brought themselves, and the listener's choice to play that release
 * in place of their file, so their plays count for the artist.
 *
 * A song is found by its recording code, by how it sounds (when the listener
 * keeps an online copy), or by its names read as a person would. Each match
 * says how sure it is; the listener confirms before anything changes.
 *
 * Everything here goes only to the listener who has the song. Artists are not
 * told who has their songs, and nothing is used for recommendations.
 * Vision-neutral: it moves no money; plays of the artist's release are counted
 * and paid like any other play of it.
 */

/** Newest first; a larger library is compared as far as this. */
const MAX_SONGS = 5_000;
/** Releases sharing a title with one of the songs. Common ones ("Intro") have many. */
const MAX_TITLE_MATCHES = 5_000;
/** Released tracks by the artists of the listener's songs. */
const MAX_ARTIST_MATCHES = 10_000;
/** Artist names looked up for one library. */
const MAX_ARTIST_NAMES = 2_000;
/** Pairs whose sound is compared while the listener waits. */
const MAX_SOUND_CHECKS = 60;
/** Songs one request may swap, take back or decline. */
export const MAX_SWAP_PAIRS = 1_000;
/** How long the catalog's artist names are remembered. */
const ARTIST_NAMES_TTL_MS = 10 * 60_000;
/** Past this many names, only exact names are looked up (no typing mistakes). */
const MAX_NEAR_NAMES = 50_000;

const SUGGESTED_RELEASE = Prisma.sql`
  r."rightsRoute" IN (${Prisma.join(SUGGESTED_ROUTES)})
  AND lower(r."type") <> 'remix'
  AND COALESCE(r."rightsSourceType", '') NOT IN (${Prisma.join(TOOL_SOURCES)})`;

const CANDIDATE_SELECT = {
  id: true,
  title: true,
  artist: true,
  isrc: true,
  position: true,
  stems: { where: { isCurrent: true, durationSeconds: { gt: 0 } }, select: { durationSeconds: true } },
  fingerprint: { select: { duration: true } },
  release: {
    select: {
      id: true,
      title: true,
      primaryArtist: true,
      artworkMimeType: true,
      artistCredits: { select: { role: true, displayName: true } },
    },
  },
} satisfies Prisma.TrackSelect;
type Candidate = Prisma.TrackGetPayload<{ select: typeof CANDIDATE_SELECT }>;

/**
 * `sure`: the same recording code, the same sound, or the same names. `likely`:
 * the names differ in a way a person would not notice. `check`: only the
 * listener can tell.
 */
export type MatchConfidence = NameConfidence;
/** What the match rests on. */
export type MatchReason = "code" | "sound" | "names";

export type CatalogMatch = {
  /** The listener's own song, by the id their devices know. */
  trackId: string;
  catalogTrackId: string;
  releaseId: string;
  title: string;
  artist: string;
  releaseTitle: string;
  /** Its place on the release, to list an album in order. */
  position: number | null;
  duration: number | null;
  /** A path on this API, or null when the release has no cover. */
  artworkPath: string | null;
  /** The listener's song as they have it, to show both when the names differ. */
  own: { title: string; artist: string | null; album: string | null; duration: number | null };
  confidence: MatchConfidence;
  reason: MatchReason;
  namesDiffer: boolean;
  /** The artist's version is already in the listener's library. */
  inLibrary: boolean;
};

export type SwapPair = { trackId: string; catalogTrackId: string };

type OwnRow = {
  id: string;
  clientKey: string | null;
  title: string;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  duration: number | null;
  isrc: string | null;
  sourcePath: string | null;
  catalogLink: { catalogTrackId: string; status: string; declinedTrackIds: string[] } | null;
  personalUpload: { id: string; soundMatchTrackId: string | null; status: string } | null;
};

type Found = {
  song: OwnRow; track: Candidate; confidence: MatchConfidence; reason: MatchReason; namesDiffer: boolean; score: number;
  /** The two do not sound alike: nothing but the listener may raise this doubt. */
  soundDiffers?: boolean;
};

@Injectable()
export class CatalogMatchesService {
  private artistNamesCache: { at: number; names: Promise<CatalogArtistNames> } | null = null;

  private reader = new CatalogMatchReader();

  constructor(@Optional() private readonly eventBus?: EventBus) {}

  /** The listener's other open devices read their library again. */
  private announce(userId: string): void {
    this.eventBus?.publish(accountChanged(userId, "library"));
  }

  /** Seam for tests: the model reader is off unless the deployment turns it on. */
  useReader(reader: CatalogMatchReader): void {
    this.reader = reader;
  }

  async list(userId: string): Promise<{ matches: CatalogMatch[] }> {
    const [songs, saved] = await Promise.all([
      prisma.libraryTrack.findMany({
        where: { userId, source: "local" },
        select: {
          id: true, clientKey: true, title: true, artist: true, albumArtist: true, album: true,
          duration: true, isrc: true, sourcePath: true,
          catalogLink: { select: { catalogTrackId: true, status: true, declinedTrackIds: true } },
          personalUpload: { select: { id: true, soundMatchTrackId: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: MAX_SONGS,
      }),
      prisma.libraryTrack.findMany({
        where: { userId, catalogTrackId: { not: null } },
        select: { catalogTrackId: true },
      }),
    ]);
    // A song already swapped has its answer.
    const open: OwnRow[] = songs.filter((song) => song.catalogLink?.status !== "swapped");
    if (open.length === 0) return { matches: [] };

    const keys = new Map(open.map((song) => [song.id, lookupKeys(song)]));
    const isrcs = unique(open.map((song) => normalizeIsrc(song.isrc)));
    const titles = unique(open.flatMap((song) => titleForms(song.title)));
    const sounded = unique(open.map((song) => soundMatchOf(song)));
    const artists = await this.spellingsFor(unique([...keys.values()].flatMap((key) => key.artists)));
    const ids = await findCandidates(isrcs, titles, artists, sounded);
    if (ids.length === 0) return { matches: [] };

    const candidates = await prisma.track.findMany({
      where: { AND: [{ id: { in: ids } }, SWAPPABLE_TRACK_WHERE] },
      select: CANDIDATE_SELECT,
      orderBy: { createdAt: "asc" },
    });
    const inLibrary = new Set(saved.map((row) => row.catalogTrackId));
    const index = new CandidateIndex(candidates);

    let found: Found[] = [];
    for (const [at, song] of open.entries()) {
      // A large library must not hold up everyone else's requests.
      if (at > 0 && at % 20 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
      const best = bestFor(song, keys.get(song.id)!, index, inLibrary, new Set(song.catalogLink?.declinedTrackIds ?? []));
      if (best) found.push(best);
    }
    found = await this.listenToDoubts(found);
    found = await this.readDoubts(userId, found);
    raiseWholeAlbums(found);

    return {
      matches: found.map(({ song, track, confidence, reason, namesDiffer }) => ({
        trackId: song.clientKey ?? song.id,
        catalogTrackId: track.id,
        releaseId: track.release.id,
        title: track.title,
        artist: creditedNames(track).join(", "),
        releaseTitle: track.release.title,
        position: track.position ?? null,
        duration: durationOf(track),
        artworkPath: track.release.artworkMimeType
          ? catalogPathsFor({ releaseId: track.release.id, trackId: track.id }).artworkPath
          : null,
        own: { title: song.title, artist: song.artist, album: song.album, duration: song.duration },
        confidence,
        reason,
        namesDiffer,
        inLibrary: inLibrary.has(track.id),
      })),
    };
  }

  /**
   * Plays the artist's release in place of each of the listener's files. The
   * file, its online copy and every playlist stay as they are: the swap is one
   * row, and taking it back is deleting that row.
   */
  async swap(userId: string, pairs: SwapPair[]): Promise<{ swapped: string[] }> {
    const wanted = await this.ownPairs(userId, pairs);
    if (wanted.length === 0) return { swapped: [] };
    const tracks = await prisma.track.findMany({
      where: { AND: [{ id: { in: unique(wanted.map((pair) => pair.catalogTrackId)) } }, SWAPPABLE_TRACK_WHERE] },
      select: CANDIDATE_SELECT,
    });
    const byId = new Map(tracks.map((track) => [track.id, track]));
    const swapped: string[] = [];
    await prisma.$transaction(async (tx) => {
      const existing = await tx.libraryTrack.findMany({
        where: { userId, catalogTrackId: { in: [...byId.keys()] } },
        select: { catalogTrackId: true },
      });
      const had = new Set(existing.map((row) => row.catalogTrackId));
      for (const pair of wanted) {
        const track = byId.get(pair.catalogTrackId);
        if (!track) continue;
        const added = !had.has(track.id);
        if (added) {
          const paths = catalogPathsFor({ releaseId: track.release.id, trackId: track.id });
          await tx.libraryTrack.create({
            data: {
              userId,
              source: "remote",
              catalogTrackId: track.id,
              title: track.title,
              artist: creditedNames(track).join(", ") || null,
              album: track.release.title,
              duration: durationOf(track),
              remoteUrl: paths.streamPath,
              remoteArtworkUrl: track.release.artworkMimeType ? paths.artworkPath : null,
            },
          });
          had.add(track.id);
        }
        const before = await tx.libraryCatalogLink.findUnique({ where: { libraryTrackId: pair.rowId } });
        // Swapping again must not forget that the first swap added the row.
        const addedLibraryRow =
          added || (before?.status === "swapped" && before.catalogTrackId === track.id && before.addedLibraryRow);
        await tx.libraryCatalogLink.upsert({
          where: { libraryTrackId: pair.rowId },
          create: { userId, libraryTrackId: pair.rowId, catalogTrackId: track.id, status: "swapped", addedLibraryRow },
          // Choosing a release takes back an earlier "not the same song" about it.
          update: {
            catalogTrackId: track.id, status: "swapped", addedLibraryRow,
            declinedTrackIds: (before?.declinedTrackIds ?? []).filter((id) => id !== track.id),
          },
        });
        swapped.push(pair.trackId);
      }
    }, { timeout: 60_000 });
    if (swapped.length > 0) this.announce(userId);
    return { swapped };
  }

  /** The listener's own files come back, everywhere. */
  async restore(userId: string, trackIds: string[]): Promise<{ restored: string[] }> {
    const rows = await ownRows(userId, trackIds.slice(0, MAX_SWAP_PAIRS));
    const links = await prisma.libraryCatalogLink.findMany({
      where: { userId, status: "swapped", libraryTrackId: { in: rows.map((row) => row.id) } },
    });
    if (links.length === 0) return { restored: [] };
    const added = unique(links.filter((link) => link.addedLibraryRow).map((link) => link.catalogTrackId));
    await prisma.$transaction(async (tx) => {
      await endSwaps(tx, links);
      if (added.length === 0) return;
      // The artist's version the swap brought leaves with it, unless something else now needs it:
      // another swapped song, or a playlist it was added to since.
      const [stillLinked, playlists] = await Promise.all([
        tx.libraryCatalogLink.findMany({
          where: { userId, status: "swapped", catalogTrackId: { in: added } },
          select: { catalogTrackId: true },
        }),
        tx.playlist.findMany({ where: { userId, trackIds: { hasSome: added } }, select: { trackIds: true } }),
      ]);
      const kept = new Set([
        ...stillLinked.map((link) => link.catalogTrackId),
        ...playlists.flatMap((playlist) => playlist.trackIds),
      ]);
      await tx.libraryTrack.deleteMany({
        where: { userId, source: "remote", catalogTrackId: { in: added.filter((id) => !kept.has(id)) } },
      });
    });
    const byRow = new Map(rows.map((row) => [row.id, row.clientKey ?? row.id]));
    this.announce(userId);
    return { restored: links.map((link) => byRow.get(link.libraryTrackId)!) };
  }

  /** "Not the same song": these pairs are not suggested again. */
  async decline(userId: string, pairs: SwapPair[]): Promise<{ declined: string[] }> {
    const wanted = await this.ownPairs(userId, pairs);
    const declined: string[] = [];
    for (const pair of wanted) {
      const link = await prisma.libraryCatalogLink.findUnique({ where: { libraryTrackId: pair.rowId } });
      // A swap is taken back with `restore`, never by declining.
      if (link?.status === "swapped") continue;
      const refused = [...new Set([...(link?.declinedTrackIds ?? []), pair.catalogTrackId])].slice(-MAX_DECLINED);
      await prisma.libraryCatalogLink.upsert({
        where: { libraryTrackId: pair.rowId },
        create: { userId, libraryTrackId: pair.rowId, catalogTrackId: pair.catalogTrackId, status: "declined", declinedTrackIds: refused },
        update: { catalogTrackId: pair.catalogTrackId, status: "declined", addedLibraryRow: false, declinedTrackIds: refused },
      });
      declined.push(pair.trackId);
    }
    return { declined };
  }

  /**
   * The swaps in force: each of the listener's files whose place the artist's
   * release takes right now. A release that stopped playing is left out, so
   * the listener's own file is back without anyone doing anything, and the
   * swap returns with the release. A listener who removed the artist's version
   * from their library ended the swap: it is forgotten here.
   */
  async swaps(userId: string): Promise<{ swaps: SwapPair[] }> {
    const links = await prisma.libraryCatalogLink.findMany({
      where: { userId, status: "swapped" },
      select: { id: true, catalogTrackId: true, declinedTrackIds: true, libraryTrack: { select: { id: true, clientKey: true } } },
    });
    if (links.length === 0) return { swaps: [] };
    const ids = unique(links.map((link) => link.catalogTrackId));
    const [playing, kept] = await Promise.all([
      prisma.track.findMany({ where: { AND: [{ id: { in: ids } }, PLAYABLE_TRACK_WHERE] }, select: { id: true } }),
      prisma.libraryTrack.findMany({
        where: { userId, source: "remote", catalogTrackId: { in: ids } },
        select: { catalogTrackId: true },
      }),
    ]);
    const inLibrary = new Set(kept.map((row) => row.catalogTrackId));
    const ended = links.filter((link) => !inLibrary.has(link.catalogTrackId));
    if (ended.length > 0) {
      await endSwaps(prisma, ended);
    }
    const plays = new Set(playing.map((track) => track.id));
    return {
      swaps: links
        .filter((link) => inLibrary.has(link.catalogTrackId) && plays.has(link.catalogTrackId))
        .map((link) => ({
          trackId: link.libraryTrack.clientKey ?? link.libraryTrack.id,
          catalogTrackId: link.catalogTrackId,
        })),
    };
  }

  /** Marks the listener's files that the artist's release stands in for (`replacedBy`). */
  async annotate<T extends { id: string; source: string }>(
    userId: string,
    tracks: T[],
  ): Promise<Array<T & { replacedBy?: { catalogTrackId: string } }>> {
    if (!tracks.some((track) => track.source === "local")) return tracks;
    const { swaps } = await this.swaps(userId);
    if (swaps.length === 0) return tracks;
    const byTrack = new Map(swaps.map((swap) => [swap.trackId, swap.catalogTrackId]));
    return tracks.map((track) => {
      const catalogTrackId = track.source === "local" ? byTrack.get(track.id) : undefined;
      return catalogTrackId ? { ...track, replacedBy: { catalogTrackId } } : track;
    });
  }

  /** The pairs that name one of the listener's own files, each file once. */
  private async ownPairs(userId: string, pairs: SwapPair[]): Promise<Array<SwapPair & { rowId: string }>> {
    const asked = pairs.slice(0, MAX_SWAP_PAIRS);
    const rows = await ownRows(userId, asked.map((pair) => pair.trackId));
    const byKey = new Map<string, string>();
    for (const row of rows) {
      byKey.set(row.id, row.id);
      if (row.clientKey) byKey.set(row.clientKey, row.id);
    }
    const seen = new Set<string>();
    const own: Array<SwapPair & { rowId: string }> = [];
    for (const pair of asked) {
      const rowId = byKey.get(pair.trackId);
      if (!rowId || seen.has(rowId)) continue;
      seen.add(rowId);
      own.push({ ...pair, rowId });
    }
    return own;
  }

  /**
   * The catalog's spellings of the artists a library names, a typing mistake
   * included ("Zoe Lunne" finds "Zoé Lune").
   */
  private async spellingsFor(names: string[]): Promise<string[]> {
    if (names.length === 0) return [];
    if (!this.artistNamesCache || Date.now() - this.artistNamesCache.at > ARTIST_NAMES_TTL_MS) {
      const names = loadCatalogArtistNames();
      this.artistNamesCache = { at: Date.now(), names };
      names.catch(() => {
        if (this.artistNamesCache?.names === names) this.artistNamesCache = null;
      });
    }
    const known = await this.artistNamesCache.names;
    const spellings = new Set<string>();
    for (const name of names.slice(0, MAX_ARTIST_NAMES)) {
      for (const key of [name, ...(known.near?.near(name) ?? [])]) {
        for (const spelling of known.byName.get(key) ?? []) spellings.add(spelling);
      }
    }
    return [...spellings];
  }

  /**
   * Names leave a doubt, but both sides have a fingerprint: the sound settles
   * it. The same sound makes the match sure; another sound means another
   * recording, which is dropped unless the names were exactly the same.
   */
  private async listenToDoubts(found: Found[]): Promise<Found[]> {
    const doubts = found
      .filter((match) => match.reason === "names" && match.song.personalUpload?.status === "ready")
      // The least sure first: they gain the most.
      .sort((a, b) => a.score - b.score)
      .slice(0, MAX_SOUND_CHECKS);
    if (doubts.length === 0) return found;
    const [own, released] = await Promise.all([
      prisma.personalUpload.findMany({
        where: { id: { in: doubts.map((match) => match.song.personalUpload!.id) }, fingerprint: { not: null } },
        select: { id: true, fingerprint: true },
      }),
      prisma.audioFingerprint.findMany({
        where: { trackId: { in: unique(doubts.map((match) => match.track.id)) } },
        select: { trackId: true, fingerprint: true },
      }),
    ]);
    const ownSound = new Map(own.map((row) => [row.id, row.fingerprint]));
    const releasedSound = new Map(released.map((row) => [row.trackId, row.fingerprint]));
    const dropped = new Set<Found>();
    for (const match of doubts) {
      const same = sameSound(ownSound.get(match.song.personalUpload!.id), releasedSound.get(match.track.id));
      if (same === true) Object.assign(match, { confidence: "sure", reason: "sound" });
      else if (same === false && match.confidence === "sure") Object.assign(match, { confidence: "check", soundDiffers: true });
      else if (same === false) dropped.add(match);
    }
    return found.filter((match) => !dropped.has(match));
  }

  /**
   * Optional (`LIBRARY_MATCH_STRATEGY=model-assisted`): a model reads the
   * pairs that are still a doubt, as a person who knows music would. Its
   * "same" raises one to `likely`, its "different" drops it; anything else
   * leaves it for the listener.
   */
  private async readDoubts(userId: string, found: Found[]): Promise<Found[]> {
    const doubts = found.filter((match) => match.confidence === "check" && match.reason === "names" && !match.soundDiffers);
    if (doubts.length === 0) return found;
    const pairs: DoubtfulPair[] = doubts.map((match) => ({
      own: { title: match.song.title, artist: match.song.artist, album: match.song.album, file: fileNameOf(match.song.sourcePath) },
      released: { title: match.track.title, artist: creditedNames(match.track).join(", "), album: match.track.release.title },
    }));
    const verdicts = await this.reader.read(userId, pairs);
    const dropped = new Set<Found>();
    doubts.forEach((match, index) => {
      if (verdicts[index] === "same") match.confidence = "likely";
      else if (verdicts[index] === "different") dropped.add(match);
    });
    return found.filter((match) => !dropped.has(match));
  }
}

/** Remembered per file: more than a song has releases. */
const MAX_DECLINED = 20;

/** A swap ends. What the listener refused for that file stays refused. */
async function endSwaps(
  db: Pick<Prisma.TransactionClient, "libraryCatalogLink">,
  links: Array<{ id: string; declinedTrackIds: string[] }>,
): Promise<void> {
  const remembering = links.filter((link) => link.declinedTrackIds.length > 0).map((link) => link.id);
  const forgotten = links.filter((link) => link.declinedTrackIds.length === 0).map((link) => link.id);
  if (remembering.length > 0) {
    await db.libraryCatalogLink.updateMany({
      where: { id: { in: remembering }, status: "swapped" },
      data: { status: "declined", addedLibraryRow: false },
    });
  }
  if (forgotten.length > 0) {
    await db.libraryCatalogLink.deleteMany({ where: { id: { in: forgotten }, status: "swapped" } });
  }
}

type CatalogArtistNames = { byName: Map<string, Set<string>>; near: NearNames | null };

/** Every artist name of the releases that can be suggested, by its plain form. */
async function loadCatalogArtistNames(): Promise<CatalogArtistNames> {
  const rows = await prisma.$queryRaw<Array<{ name: string }>>(Prisma.sql`
    SELECT DISTINCT name FROM (
      SELECT r."primaryArtist" AS name FROM "Release" r WHERE ${SUGGESTED_RELEASE}
      UNION ALL
      SELECT c."displayName" FROM "ReleaseArtistCredit" c JOIN "Release" r ON r."id" = c."releaseId" WHERE ${SUGGESTED_RELEASE}
      UNION ALL
      SELECT t."artist" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId" WHERE ${SUGGESTED_RELEASE}
    ) names WHERE name IS NOT NULL AND name <> '' LIMIT 200000`);
  const byName = new Map<string, Set<string>>();
  for (const { name } of rows) {
    for (const key of artistNames(name)) {
      const spellings = byName.get(key);
      if (spellings) spellings.add(name);
      else byName.set(key, new Set([name]));
    }
  }
  return { byName, near: byName.size <= MAX_NEAR_NAMES ? new NearNames(byName.keys()) : null };
}

/** Tracks with one of these recording codes, titles or artists, or one of these ids. */
async function findCandidates(isrcs: string[], titles: string[], artists: string[], ids: string[]): Promise<string[]> {
  const [byIsrc, byTitle, byArtist] = await Promise.all([
    isrcs.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t."id" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId"
      WHERE upper(regexp_replace(t."isrc", '[^A-Za-z0-9]', '', 'g')) = ANY(${isrcs}) AND ${SUGGESTED_RELEASE}`),
    titles.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t."id" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId"
      WHERE lower(t."title") = ANY(${titles}) AND ${SUGGESTED_RELEASE}
      ORDER BY t."createdAt" LIMIT ${MAX_TITLE_MATCHES}`),
    artists.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t."id" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId"
      WHERE ${SUGGESTED_RELEASE} AND (
        r."primaryArtist" = ANY(${artists}) OR t."artist" = ANY(${artists})
        OR EXISTS (SELECT 1 FROM "ReleaseArtistCredit" c WHERE c."releaseId" = r."id" AND c."displayName" = ANY(${artists})))
      ORDER BY t."createdAt" LIMIT ${MAX_ARTIST_MATCHES}`),
  ]);
  return unique([...byIsrc, ...byTitle, ...byArtist].map((row) => row.id).concat(ids));
}

/** The candidates by what a song can be looked up with. */
class CandidateIndex {
  readonly byId = new Map<string, Candidate>();
  private readonly byIsrc = new Map<string, Candidate[]>();
  private readonly byArtist = new Map<string, Candidate[]>();
  private readonly byTitle = new Map<string, Candidate[]>();

  constructor(candidates: Candidate[]) {
    for (const track of candidates) {
      this.byId.set(track.id, track);
      push(this.byIsrc, normalizeIsrc(track.isrc), track);
      for (const name of new Set(creditedNames(track).flatMap(artistNames))) push(this.byArtist, name, track);
      const title = readTitle(track.title);
      for (const key of new Set([title.core, title.bare, plain(track.title)])) push(this.byTitle, key, track);
    }
  }

  withIsrc(isrc: string | null): Candidate[] {
    return (isrc && this.byIsrc.get(isrc)) || [];
  }

  /** Releases by one of these artists, a typing mistake away included, or with one of these titles. */
  named(artists: string[], titles: string[]): Candidate[] {
    const found = new Set<Candidate>();
    if (!this.near) this.near = new NearNames(this.byArtist.keys());
    for (const name of artists) {
      for (const key of [name, ...this.near.near(name)]) for (const track of this.byArtist.get(key) ?? []) found.add(track);
    }
    for (const title of titles) for (const track of this.byTitle.get(title) ?? []) found.add(track);
    return [...found];
  }

  private near: NearNames | null = null;
}

function push<T>(map: Map<string, T[]>, key: string | null, value: T): void {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const CONFIDENCE_ORDER: Record<MatchConfidence, number> = { sure: 2, likely: 1, check: 0 };

/** The artist's release of one song, when there is one. */
function bestFor(
  song: OwnRow,
  keys: { artists: string[]; titles: string[] },
  index: CandidateIndex,
  inLibrary: ReadonlySet<string | null>,
  declined: ReadonlySet<string>,
): Found | null {
  // A song can be on a single and on an album: the one already saved, else the first released.
  const prefer = (tracks: Candidate[]) => tracks.find((track) => inLibrary.has(track.id)) ?? tracks[0];
  const allowed = (track: Candidate) => !declined.has(track.id);

  const coded = index.withIsrc(normalizeIsrc(song.isrc)).filter(allowed);
  if (coded.length > 0) {
    const track = prefer(coded)!;
    return { song, track, confidence: "sure", reason: "code", namesDiffer: namesDiffer(song, track), score: 2 };
  }
  const sounded = index.byId.get(soundMatchOf(song) ?? "");
  if (sounded && allowed(sounded)) {
    return { song, track: sounded, confidence: "sure", reason: "sound", namesDiffer: namesDiffer(song, sounded), score: 2 };
  }

  let best: Found | null = null;
  for (const track of worthComparing(song, index.named(keys.artists, keys.titles))) {
    if (!allowed(track)) continue;
    const match = compareNames(song, {
      title: track.title,
      artists: creditedNames(track),
      album: track.release.title,
      duration: durationOf(track),
    });
    if (!match) continue;
    const rank = CONFIDENCE_ORDER[match.confidence] * 10 + match.score + (inLibrary.has(track.id) ? 0.01 : 0);
    if (!best || rank > best.score) {
      best = { song, track, confidence: match.confidence, reason: "names", namesDiffer: match.namesDiffer, score: rank };
    }
  }
  return best;
}

const MAX_FULL_COMPARISONS = 40;

/**
 * An artist with hundreds of releases: only the titles that begin like one of
 * the file's words are worth a full comparison. Short lists are compared whole.
 */
function worthComparing(song: OwnRow, tracks: Candidate[]): Candidate[] {
  if (tracks.length <= MAX_FULL_COMPARISONS) return tracks;
  const starts = (text: string | null) =>
    new Set(plain(text).split(" ").filter((word) => word.length >= 2).map((word) => word.slice(0, 2)));
  const mine = starts(`${song.title} ${fileNameOf(song.sourcePath) ?? ""}`);
  return tracks.filter((track) => [...starts(track.title)].some((start) => mine.has(start)));
}

/**
 * Most of an album found on one release: its doubtful songs on that release
 * are the album's other songs, not look-alikes.
 */
function raiseWholeAlbums(found: Found[]): void {
  const groups = new Map<string, Found[]>();
  for (const match of found) {
    const album = plain(match.song.album);
    if (album) push(groups, `${album}\n${match.track.release.id}`, match);
  }
  for (const group of groups.values()) {
    const agreed = group.filter((match) => match.confidence !== "check").length;
    if (agreed < 3) continue;
    for (const match of group) if (match.confidence === "check" && !match.soundDiffers) match.confidence = "likely";
  }
}

function namesDiffer(song: OwnRow, track: Candidate): boolean {
  if (plain(song.title) !== plain(track.title)) return true;
  const theirs = new Set(creditedNames(track).flatMap(artistNames));
  return !artistNames(song.artist).some((name) => theirs.has(name));
}

/** The release an online copy sounds like, once the background comparison found one. */
function soundMatchOf(song: OwnRow): string | null {
  return song.personalUpload?.status === "ready" ? song.personalUpload.soundMatchTrackId : null;
}

/** Paths on this API, as the web app's own Save writes them. */
function catalogPathsFor(refs: { releaseId: string; trackId: string }): { streamPath: string; artworkPath: string } {
  const release = encodeURIComponent(refs.releaseId);
  return {
    streamPath: `/catalog/releases/${release}/tracks/${encodeURIComponent(refs.trackId)}/stream`,
    artworkPath: `/catalog/releases/${release}/artwork`,
  };
}

function durationOf(track: Candidate): number | null {
  const lengths = track.stems.map((stem) => stem.durationSeconds ?? 0).filter((value) => value > 0);
  if (lengths.length > 0) return Math.max(...lengths);
  return track.fingerprint && track.fingerprint.duration > 0 ? track.fingerprint.duration : null;
}

function fileNameOf(path: string | null): string | null {
  return path ? path.split(/[\\/]/).pop() ?? null : null;
}

/** The listener's own files among these ids, whichever id their devices use. */
function ownRows(userId: string, trackIds: string[]): Promise<Array<{ id: string; clientKey: string | null }>> {
  const ids = unique(trackIds.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 200));
  if (ids.length === 0) return Promise.resolve([]);
  return prisma.libraryTrack.findMany({
    where: { userId, source: "local", OR: [{ clientKey: { in: ids } }, { id: { in: ids } }] },
    select: { id: true, clientKey: true },
  });
}

function unique<T>(values: Array<T | null | undefined>): T[] {
  return [...new Set(values.filter((value): value is T => value !== null && value !== undefined))];
}

function creditedNames(track: {
  artist: string | null;
  release: { primaryArtist: string | null; artistCredits: Array<{ role: string; displayName: string }> };
}): string[] {
  return resolveCreditedArtistNames({
    trackArtist: track.artist,
    credits: track.release.artistCredits,
    primaryArtist: track.release.primaryArtist,
  });
}

/** Twelve letters and digits, however the file or the release writes them. */
export function normalizeIsrc(value: string | null | undefined): string | null {
  const compact = (value ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(compact) ? compact : null;
}

/** The title as typed, and with the other kind of apostrophe. */
function titleForms(title: string): string[] {
  const lower = title.trim().toLowerCase();
  return lower ? [lower, lower.replace(/['’]/g, "'"), lower.replace(/['’]/g, "’")] : [];
}
