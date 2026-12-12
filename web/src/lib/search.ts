/**
 * Top-bar search (#2671): one request for artists, releases, tracks and
 * public playlists, flattened into one keyboard order for the results panel.
 */
import { API_BASE, ApiRequestError, getReleaseArtworkUrl, viewerAuthHeaders } from "./api";
import { artistProfileHref, catalogArtistHref } from "./artistRoutes";

export {
  SEARCH_DEBOUNCE_MS,
  SEARCH_MIN_QUERY_LENGTH,
  normalizeQuery,
  shouldSearch,
  type SearchArtist,
  type SearchPlaylist,
  type SearchRelease,
  type SearchResults,
  type SearchTrack,
} from "../shared/api/search";
import { normalizeQuery, type SearchResults } from "../shared/api/search";

export type SearchGroupKey = "artists" | "releases" | "tracks" | "playlists";

/** One row in the results panel. */
export type SearchOption = {
  /** Unique within one result set; used for the option's DOM id. */
  key: string;
  group: SearchGroupKey;
  label: string;
  detail: string;
  href: string;
  imageUrl: string | null;
};

/**
 * Words in a result's detail line. The top bar passes them from the message
 * catalog (#838); the English defaults keep plain callers working.
 */
export type SearchDetailLabels = {
  artist: string;
  releaseType: (type: string) => string;
  trackCount: (count: number) => string;
};

/** Upper-cases the first letter ("album" → "Album"); EP and a missing type are the caller's to word. */
export function capitalizeReleaseType(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

const ENGLISH_DETAIL_LABELS: SearchDetailLabels = {
  artist: "Artist",
  releaseType: (type) => (type === "ep" ? "EP" : type ? capitalizeReleaseType(type) : "Release"),
  trackCount: (count) => `${count} track${count === 1 ? "" : "s"}`,
};

/** Group order is the reading order: artists, releases, tracks, playlists. */
export function toSearchOptions(
  results: SearchResults,
  labels: SearchDetailLabels = ENGLISH_DETAIL_LABELS,
): Array<{ group: SearchGroupKey; options: SearchOption[] }> {
  const artwork = (releaseId: string, hasArtwork: boolean, artworkRevision: number) =>
    hasArtwork ? getReleaseArtworkUrl(releaseId, { artworkRevision }) : null;
  const groups: Array<{ group: SearchGroupKey; options: SearchOption[] }> = [
    {
      group: "artists",
      options: results.artists.map((artist, index) => ({
        key: artist.kind === "profile" && artist.id ? `artist-${artist.id}` : `artist-credit-${index}`,
        group: "artists",
        label: artist.displayName,
        detail: labels.artist,
        href: artist.kind === "profile" && artist.id
          ? artistProfileHref(artist.id)
          : catalogArtistHref(artist.displayName),
        imageUrl: artist.imageUrl,
      })),
    },
    {
      group: "releases",
      options: results.releases.map((release) => ({
        key: `release-${release.id}`,
        group: "releases",
        label: release.title,
        detail: `${labels.releaseType(release.type)} · ${release.artistName}`,
        href: `/release/${encodeURIComponent(release.id)}`,
        imageUrl: artwork(release.id, release.hasArtwork, release.artworkRevision),
      })),
    },
    {
      group: "tracks",
      options: results.tracks.map((track) => ({
        key: `track-${track.id}`,
        group: "tracks",
        label: track.title,
        detail: `${track.artistName} · ${track.releaseTitle}`,
        href: `/release/${encodeURIComponent(track.releaseId)}`,
        imageUrl: artwork(track.releaseId, track.hasArtwork, track.artworkRevision),
      })),
    },
    {
      group: "playlists",
      options: results.playlists.map((playlist) => ({
        key: `playlist-${playlist.id}`,
        group: "playlists",
        label: playlist.name,
        detail: [playlist.ownerDisplayName, labels.trackCount(playlist.playableTrackCount)].filter(Boolean).join(" · "),
        href: `/playlist/${encodeURIComponent(playlist.id)}`,
        imageUrl: null,
      })),
    },
  ];
  return groups.filter((entry) => entry.options.length > 0);
}

/** Next option index for an arrow key, wrapping at both ends; -1 means none. */
export function moveActive(current: number, count: number, direction: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

export async function searchEverything(query: string, signal?: AbortSignal): Promise<SearchResults> {
  const response = await fetch(`${API_BASE}/search?q=${encodeURIComponent(normalizeQuery(query))}`, {
    signal,
    // Restricted catalog content (#2836) is found by viewers allowed to see it.
    headers: viewerAuthHeaders(),
  });
  if (!response.ok) {
    throw new ApiRequestError("Search failed", response.status, null);
  }
  return (await response.json()) as SearchResults;
}
