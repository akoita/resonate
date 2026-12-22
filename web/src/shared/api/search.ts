/**
 * One search request for artists, releases, tracks and public playlists
 * (#2671). Types, query rules and the endpoint; each client lays results out
 * its own way.
 */
import type { ApiContext } from "./context";

export const SEARCH_MIN_QUERY_LENGTH = 2;
export const SEARCH_DEBOUNCE_MS = 250;

/**
 * `profile`: an artist account, opened by id. `credit`: a name credited on
 * releases with no account behind it (an imported catalog's artist), opened
 * on the catalog page for that name.
 */
export type SearchArtist = {
  kind: "profile" | "credit";
  id: string | null;
  displayName: string;
  imageUrl: string | null;
};
export type SearchRelease = {
  id: string;
  title: string;
  type: string;
  artistName: string;
  hasArtwork: boolean;
  artworkRevision: number;
};
export type SearchTrack = {
  id: string;
  title: string;
  artistName: string;
  releaseId: string;
  releaseTitle: string;
  hasArtwork: boolean;
  artworkRevision: number;
};
export type SearchPlaylist = {
  id: string;
  name: string;
  ownerDisplayName: string | null;
  playableTrackCount: number;
};
export type SearchResults = {
  query: string;
  artists: SearchArtist[];
  releases: SearchRelease[];
  tracks: SearchTrack[];
  playlists: SearchPlaylist[];
};

export function normalizeQuery(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function shouldSearch(raw: string): boolean {
  return normalizeQuery(raw).length >= SEARCH_MIN_QUERY_LENGTH;
}

export function createSearchApi({ request }: ApiContext, resolveAssetUrl: (value: string | null) => string | null) {
  return {
    /**
     * Search everything. Pass the viewer's token so restricted catalog content
     * (#2836) is found by viewers allowed to see it; `signal` cancels a stale
     * request while the listener types.
     */
    async searchEverything(query: string, options?: { token?: string | null; signal?: AbortSignal }) {
      const results = await request<SearchResults>(
        `/search?q=${encodeURIComponent(normalizeQuery(query))}`,
        { signal: options?.signal },
        options?.token,
      );
      // An uploaded artist picture is a path on the API (#3031).
      const artists = results.artists?.map((artist) => ({ ...artist, imageUrl: resolveAssetUrl(artist.imageUrl) }));
      return artists ? { ...results, artists } : results;
    },
  };
}
