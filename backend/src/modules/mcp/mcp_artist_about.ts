import { prisma } from "../../db/prisma";
import { PUBLIC_RELEASE_WHERE } from "../catalog/catalog-release-fields";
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
 * the minimum audience, the tracks of the newest releases are listed
 * instead, and the answer says so.
 */

export const ARTIST_ABOUT_TOP_TRACKS = 5;
export const ARTIST_ABOUT_RELEASES_MAX = 20;
/** Tracks considered for ranking: far above any one artist's public catalog today. */
const ARTIST_TRACKS_MAX = 1000;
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
  /** The newest public releases, up to ARTIST_ABOUT_RELEASES_MAX. */
  releases: Array<{ id: string; title: string; releaseDate: string | null; genre: string | null }>;
  /** All public releases credited to the artist. */
  releaseCount: number;
  /** The newest release with stored artwork, for a card picture. */
  cover: { id: string; artworkMimeType: string } | null;
  topTracks: ArtistAboutTrack[];
  /** How topTracks is ordered: by listeners in the last 30 days, or the newest release in order. */
  topTracksRankedBy: "listeners_30d" | "newest_release";
};

export type ArtistLookup =
  | { found: ArtistAbout }
  | { notFound: true }
  | { ambiguous: Array<{ artistId: string; name: string }> }
  | { nameMismatch: { artistId: string; name: string } };

/** An uploaded picture is stored as a path on this API (#3031); assistants need the full address. */
function absoluteArtistImage(imageUrl: string | null): string | null {
  if (!imageUrl?.startsWith("/")) return imageUrl ?? null;
  return new URL(imageUrl, process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`).toString();
}

function publicReleaseWhere(artistId: string) {
  return {
    ...PUBLIC_RELEASE_WHERE,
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
          release: PUBLIC_RELEASE_WHERE,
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
  // An id and a name that disagree: never answer with a different artist than the one named.
  if (input.artistId && input.name?.trim() && input.name.trim().toLowerCase() !== artist.displayName.toLowerCase()) {
    return { nameMismatch: { artistId: artist.id, name: artist.displayName } };
  }

  // Newest first: the release date, or the upload date when there is none.
  const allReleases = (
    await prisma.release.findMany({
      where: publicReleaseWhere(artist.id),
      select: { id: true, title: true, releaseDate: true, genre: true, createdAt: true, artworkMimeType: true },
    })
  ).sort((a, b) => (b.releaseDate ?? b.createdAt).getTime() - (a.releaseDate ?? a.createdAt).getTime() || a.id.localeCompare(b.id));
  // A profile with no public release has no public page worth answering with
  // (an uploader account, or a stand-in profile): treat it as not found.
  if (allReleases.length === 0) return { notFound: true };
  const releases = allReleases.slice(0, ARTIST_ABOUT_RELEASES_MAX);

  const tracks = await prisma.track.findMany({
    where: { AND: [PLAYABLE_TRACK_WHERE, { release: { is: publicReleaseWhere(artist.id) } }] },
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
    take: ARTIST_TRACKS_MAX,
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
  const releaseTitle = new Map(allReleases.map((release) => [release.id, release.title]));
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
  // Not enough listeners yet: the artist's own tracks from their newest releases, in order.
  const releaseOrder = new Map(allReleases.map((release, index) => [release.id, index]));
  const newest = [...own]
    .sort((a, b) => (releaseOrder.get(a.releaseId) ?? 0) - (releaseOrder.get(b.releaseId) ?? 0) || (a.position ?? 0) - (b.position ?? 0))
    .slice(0, ARTIST_ABOUT_TOP_TRACKS)
    .map(toTrack);

  return {
    found: {
      artistId: artist.id,
      name: artist.displayName,
      summary: artist.summary?.trim() || null,
      imageUrl: absoluteArtistImage(artist.imageUrl),
      website: artist.website ?? null,
      releases: releases.map((release) => ({
        id: release.id,
        title: release.title,
        releaseDate: release.releaseDate?.toISOString() ?? null,
        genre: release.genre,
      })),
      releaseCount: allReleases.length,
      cover: (() => {
        const withArt = allReleases.find((release) => release.artworkMimeType);
        return withArt ? { id: withArt.id, artworkMimeType: withArt.artworkMimeType! } : null;
      })(),
      topTracks: ranked.length ? ranked : newest,
      topTracksRankedBy: ranked.length ? "listeners_30d" : "newest_release",
    },
  };
}
