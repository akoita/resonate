import { prisma } from "../../db/prisma";
import { PUBLIC_RELEASE_ROUTES } from "../catalog/catalog.service";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { AI_PROMOTIONAL_ELIGIBILITY_WHERE } from "../catalog/ai-disclosure.policy";
import { discoveryPopularityConfigFromEnv } from "../catalog/discovery-popularity.math";
import { resolveCreditedArtistIds } from "../shared/artist_attribution";

/**
 * Artist page for assistants (#2853): "who is this artist, and what are their
 * best tracks?". Public facts only, the same as the web artist page: the
 * artist's own profile text, their credited public releases, and their most
 * listened tracks.
 *
 * "Best" means most listened in the last 30 days, read from the same serving
 * table and minimum audience as Trending, so a track heard by fewer people
 * than that is never ranked (no count is shown either way). Fully
 * AI-generated tracks are never ranked, as on Trending. When nothing reaches
 * the minimum audience, the newest release's tracks are listed instead, and
 * the answer says so.
 */

export const ARTIST_ABOUT_TOP_TRACKS = 5;
export const ARTIST_ABOUT_RELEASES_MAX = 20;
const POPULARITY_WINDOW = "30d";

/** Credits that make a release the artist's own, as on the web artist page. */
const MAIN_CREDIT_ROLES = ["main", "primary"];

export type ArtistAboutInput = { artistId?: string; name?: string };

export type ArtistAboutTrack = { trackId: string; title: string; releaseId: string; releaseTitle: string };

export type ArtistAbout = {
  artistId: string;
  name: string;
  summary: string | null;
  imageUrl: string | null;
  website: string | null;
  releases: Array<{ id: string; title: string; releaseDate: string | null; genre: string | null }>;
  topTracks: ArtistAboutTrack[];
  /** How topTracks is ordered: by listeners in the last 30 days, or the newest release in order. */
  topTracksRankedBy: "listeners_30d" | "newest_release";
};

export type ArtistLookup =
  | { found: ArtistAbout }
  | { notFound: true }
  | { ambiguous: Array<{ artistId: string; name: string }> };

function publicReleaseWhere(artistId: string) {
  return {
    status: { in: ["ready", "published"] },
    OR: [{ rightsRoute: null }, { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } }],
    artistCredits: {
      some: { artistId, role: { in: MAIN_CREDIT_ROLES }, identityStatus: { not: "ambiguous" } },
    },
  };
}

/** Artist profiles credited on at least one public release, by exact name (any case). */
async function artistsNamed(name: string) {
  return prisma.artist.findMany({
    where: {
      displayName: { equals: name.trim(), mode: "insensitive" },
      releaseCredits: {
        some: {
          role: { in: MAIN_CREDIT_ROLES },
          identityStatus: { not: "ambiguous" },
          release: {
            status: { in: ["ready", "published"] },
            OR: [{ rightsRoute: null }, { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } }],
          },
        },
      },
    },
    select: { id: true, displayName: true },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
}

export async function lookupArtistAbout(input: ArtistAboutInput, now = new Date()): Promise<ArtistLookup> {
  let artistId = input.artistId?.trim();
  if (!artistId && input.name?.trim()) {
    const named = await artistsNamed(input.name);
    if (named.length === 0) return { notFound: true };
    if (named.length > 1) return { ambiguous: named.map((artist) => ({ artistId: artist.id, name: artist.displayName })) };
    artistId = named[0].id;
  }
  if (!artistId) return { notFound: true };

  const artist = await prisma.artist.findUnique({
    where: { id: artistId },
    select: { id: true, displayName: true, summary: true, imageUrl: true, website: true },
  });
  if (!artist) return { notFound: true };

  const releases = await prisma.release.findMany({
    where: publicReleaseWhere(artist.id),
    select: { id: true, title: true, releaseDate: true, genre: true, createdAt: true },
    orderBy: [{ releaseDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: ARTIST_ABOUT_RELEASES_MAX,
  });
  // A profile with no public release has no public page worth answering with
  // (an uploader account, or a stand-in profile): treat it as not found.
  if (releases.length === 0) return { notFound: true };

  const tracks = await prisma.track.findMany({
    where: { AND: [PLAYABLE_TRACK_WHERE, { releaseId: { in: releases.map((release) => release.id) } }] },
    select: {
      id: true,
      title: true,
      artist: true,
      position: true,
      releaseId: true,
      aiDisclosureLevel: true,
      release: {
        select: {
          primaryArtist: true,
          artist: { select: { displayName: true } },
          artistCredits: { select: { artistId: true, role: true, displayName: true, identityStatus: true } },
        },
      },
    },
    orderBy: [{ position: "asc" }],
  });
  // Only tracks credited to this artist: a release can hold a guest's track.
  const own = tracks.filter((track) =>
    resolveCreditedArtistIds({
      trackArtist: track.artist,
      credits: track.release.artistCredits,
      primaryArtist: track.release.primaryArtist,
      accountDisplayName: track.release.artist?.displayName,
    }).includes(artist.id),
  );
  const releaseTitle = new Map(releases.map((release) => [release.id, release.title]));
  const toTrack = (track: (typeof own)[number]): ArtistAboutTrack => ({
    trackId: track.id,
    title: track.title,
    releaseId: track.releaseId,
    releaseTitle: releaseTitle.get(track.releaseId) ?? "",
  });

  const config = discoveryPopularityConfigFromEnv();
  const freshSince = new Date(now.getTime() - config.snapshotMaxAgeMinutes * 60_000);
  const rankable = own.filter((track) => track.aiDisclosureLevel !== AI_PROMOTIONAL_ELIGIBILITY_WHERE.aiDisclosureLevel.not);
  const popularity = rankable.length
    ? await prisma.trackPopularity.findMany({
        where: {
          window: POPULARITY_WINDOW,
          genre: "",
          trackId: { in: rankable.map((track) => track.id) },
          uniqueListeners: { gte: config.minimumAudience },
          computedAt: { gte: freshSince, lte: now },
        },
        orderBy: [{ score: "desc" }, { uniqueListeners: "desc" }, { plays: "desc" }, { trackId: "asc" }],
        take: ARTIST_ABOUT_TOP_TRACKS,
        select: { trackId: true },
      })
    : [];
  const byId = new Map(own.map((track) => [track.id, track]));
  const ranked = popularity.flatMap((row) => {
    const track = byId.get(row.trackId);
    return track ? [toTrack(track)] : [];
  });
  const newest = own.filter((track) => track.releaseId === releases[0].id).slice(0, ARTIST_ABOUT_TOP_TRACKS).map(toTrack);

  return {
    found: {
      artistId: artist.id,
      name: artist.displayName,
      summary: artist.summary?.trim() || null,
      imageUrl: artist.imageUrl ?? null,
      website: artist.website ?? null,
      releases: releases.map((release) => ({
        id: release.id,
        title: release.title,
        releaseDate: release.releaseDate?.toISOString() ?? null,
        genre: release.genre,
      })),
      topTracks: ranked.length ? ranked : newest,
      topTracksRankedBy: ranked.length ? "listeners_30d" : "newest_release",
    },
  };
}
