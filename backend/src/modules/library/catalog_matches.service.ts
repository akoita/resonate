import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { AI_PROMOTIONAL_ELIGIBILITY_WHERE } from "../catalog/ai-disclosure.policy";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { resolveCreditedArtistNames } from "../shared/artist_attribution";

/**
 * "Also on Resonate" (#3081): the artist's own release of a song the listener
 * brought themselves, so they can choose the version that counts for the artist.
 *
 * The answer goes only to the listener who has the song. Nothing about their
 * files is stored, shown to the artist or used for recommendations.
 */

/** Newest first; a larger library is compared as far as this. */
const MAX_SONGS = 5_000;
/** Releases sharing a title with one of the songs. Common ones ("Intro") have many. */
const MAX_TITLE_MATCHES = 5_000;

/**
 * Releases whose uploader is known well enough to point listeners to. Anyone
 * can type a famous name on a new upload; a suggestion must not reward that.
 * What Resonate's own tools publish (remixes, generated music) gets the same
 * route whoever made it, so it is left out.
 */
const SUGGESTED_ROUTES = ["STANDARD_ESCROW", "TRUSTED_FAST_PATH"];
const TOOL_SOURCES = ["remix_publish", "ai_generated", "ai_generation"];
const SUGGESTED_RELEASE = Prisma.sql`
  r."rightsRoute" IN (${Prisma.join(SUGGESTED_ROUTES)})
  AND lower(r."type") <> 'remix'
  AND COALESCE(r."rightsSourceType", '') NOT IN (${Prisma.join(TOOL_SOURCES)})`;

export type CatalogMatch = {
  /** The listener's own song, by the id their devices know. */
  trackId: string;
  catalogTrackId: string;
  releaseId: string;
  title: string;
  artist: string;
  releaseTitle: string;
};

@Injectable()
export class CatalogMatchesService {
  async list(userId: string): Promise<{ matches: CatalogMatch[] }> {
    const [songs, saved] = await Promise.all([
      prisma.libraryTrack.findMany({
        where: { userId, source: "local" },
        select: { id: true, clientKey: true, title: true, artist: true, isrc: true },
        orderBy: { createdAt: "desc" },
        take: MAX_SONGS,
      }),
      prisma.libraryTrack.findMany({
        where: { userId, catalogTrackId: { not: null } },
        select: { catalogTrackId: true },
      }),
    ]);
    const isrcs = [...new Set(songs.map((song) => normalizeIsrc(song.isrc)).filter((isrc) => isrc !== null))];
    const titles = [...new Set(songs.filter((song) => song.artist).flatMap((song) => titleForms(song.title)))];
    const ids = await findCandidates(isrcs, titles);
    if (ids.length === 0) return { matches: [] };

    const candidates = await prisma.track.findMany({
      where: { AND: [{ id: { in: ids } }, PLAYABLE_TRACK_WHERE, AI_PROMOTIONAL_ELIGIBILITY_WHERE] },
      select: {
        id: true,
        title: true,
        artist: true,
        isrc: true,
        release: {
          select: {
            id: true,
            title: true,
            primaryArtist: true,
            artistCredits: { select: { role: true, displayName: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    // A song can be on a single and on an album: keep every version.
    const versions = new Map<string, typeof candidates>();
    const add = (key: string | null, track: (typeof candidates)[number]) => {
      if (key) versions.set(key, [...(versions.get(key) ?? []), track]);
    };
    for (const track of candidates) {
      add(normalizeIsrc(track.isrc), track);
      const names = creditedNames(track);
      for (const artist of new Set([...names, names.join(" ")])) add(nameKey(artist, track.title), track);
    }

    const inLibrary = new Set(saved.map((row) => row.catalogTrackId));
    const matches: CatalogMatch[] = [];
    for (const song of songs) {
      const found =
        versions.get(normalizeIsrc(song.isrc) ?? "") ?? versions.get(nameKey(song.artist, song.title) ?? "");
      if (!found || found.some((track) => inLibrary.has(track.id))) continue;
      const track = found[0]!;
      matches.push({
        trackId: song.clientKey ?? song.id,
        catalogTrackId: track.id,
        releaseId: track.release.id,
        title: track.title,
        artist: creditedNames(track).join(", "),
        releaseTitle: track.release.title,
      });
    }
    return { matches };
  }
}

/** Tracks with one of these recording codes, however they were typed, or one of these titles. */
async function findCandidates(isrcs: string[], titles: string[]): Promise<string[]> {
  const [byIsrc, byTitle] = await Promise.all([
    isrcs.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t."id" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId"
      WHERE upper(regexp_replace(t."isrc", '[^A-Za-z0-9]', '', 'g')) = ANY(${isrcs}) AND ${SUGGESTED_RELEASE}`),
    titles.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT t."id" FROM "Track" t JOIN "Release" r ON r."id" = t."releaseId"
      WHERE lower(t."title") = ANY(${titles}) AND ${SUGGESTED_RELEASE}
      ORDER BY t."createdAt" LIMIT ${MAX_TITLE_MATCHES}`),
  ]);
  return [...new Set([...byIsrc, ...byTitle].map((row) => row.id))];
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

/**
 * Case, spacing and the accents of an artist's name never tell two songs apart;
 * every other word does ("Live", "Remix").
 */
function nameKey(artist: string | null | undefined, title: string): string | null {
  const plain = (value: string) => {
    const lower = value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "");
    // Some names are only symbols ("!!!").
    return lower.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || lower.trim();
  };
  const [by, song] = [plain(artist ?? ""), plain(title)];
  return by && song ? `${by}\n${song}` : null;
}
