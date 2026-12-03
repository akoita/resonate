import { resolveCreditedArtistIds, resolveCreditedArtistName } from "../shared/artist_attribution";

/**
 * The credited artist of a track or release, for every assistant surface
 * (cards, the in-chat player, play prompts, tool output).
 *
 * A release's `artistId` / `artist.displayName` is the account that uploaded
 * it (for example a manager called "Bouba"), not the artist it is by ("Booba").
 * Assistants must name and link the credited artist, exactly as the web app
 * does (`shared/artist_attribution.ts`, #1492, #2843).
 */

/** Prisma `release.select` fields the credited artist needs. */
export const CREDITED_RELEASE_SELECT = {
  primaryArtist: true,
  artist: { select: { displayName: true } },
  artistCredits: {
    orderBy: { sortOrder: "asc" as const },
    select: { artistId: true, role: true, displayName: true, identityStatus: true },
  },
};

export type CreditedReleaseFields = {
  primaryArtist: string | null;
  artist: { displayName: string } | null;
  artistCredits: Array<{ artistId: string; role: string; displayName: string; identityStatus: string }>;
};

export type CreditedArtist = {
  /** The name to show; null when nothing credits an artist. */
  name: string | null;
  /** The one credited artist profile behind that name, or null. Never the uploader account. */
  artistId: string | null;
};

export function creditedArtist(trackArtist: string | null | undefined, release: CreditedReleaseFields): CreditedArtist {
  const input = {
    trackArtist,
    credits: release.artistCredits,
    primaryArtist: release.primaryArtist,
    accountDisplayName: release.artist?.displayName,
  };
  const ids = resolveCreditedArtistIds(input);
  return { name: resolveCreditedArtistName(input), artistId: ids.length === 1 ? ids[0] : null };
}

/** The catalog's absolute links, as `creditedArtistUrl` needs them. */
export function catalogArtistLinks(catalog: {
  buildMcpArtistDeeplink(artistId: string): string;
  buildMcpArtistCreditDeeplink(name: string): string;
}) {
  return {
    profile: (artistId: string) => catalog.buildMcpArtistDeeplink(artistId),
    credit: (name: string) => catalog.buildMcpArtistCreditDeeplink(name),
  };
}

/**
 * Where an artist name links: the credited profile when exactly one identity
 * stands behind it, otherwise the catalog page for that credit name.
 */
export function creditedArtistUrl(
  artist: CreditedArtist,
  links: { profile: (artistId: string) => string; credit: (name: string) => string },
): string | null {
  if (artist.artistId) return links.profile(artist.artistId);
  return artist.name ? links.credit(artist.name) : null;
}
