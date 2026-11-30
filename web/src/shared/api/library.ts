import type { ApiContext } from "./context";
import type { APILibraryTrack, AlbumLookupDetails, AlbumLookupMatch } from "./types";

/** A library track as the client sends it; the server fills in ownership, dates and catalog links. */
export type LibraryTrackInput = Omit<
  APILibraryTrack,
  "userId" | "createdAt" | "updatedAt" | "releaseId" | "creditedArtistId" | "creditedArtistName"
>;

/** The listener's saved library tracks, and album lookups for their own files. */
export function createLibraryApi({ request }: ApiContext) {
  return {
    saveLibraryTrackAPI(token: string, track: LibraryTrackInput) {
      return request<APILibraryTrack>("/library/tracks", { method: "POST", body: JSON.stringify(track) }, token);
    },
    saveLibraryTracksAPI(token: string, tracks: LibraryTrackInput[]) {
      return request<APILibraryTrack[]>(
        "/library/tracks/batch",
        { method: "POST", body: JSON.stringify({ tracks }) },
        token,
      );
    },
    listLibraryTracksAPI(token: string, source?: string) {
      const query = source ? `?source=${encodeURIComponent(source)}` : "";
      return request<APILibraryTrack[]>(`/library/tracks${query}`, {}, token);
    },
    getLibraryTrackAPI(id: string, token: string) {
      return request<APILibraryTrack>(`/library/tracks/${id}`, { silentErrorCodes: [404] }, token);
    },
    deleteLibraryTrackAPI(id: string, token: string) {
      return request<void>(`/library/tracks/${id}`, { method: "DELETE" }, token);
    },
    deleteLibraryTracksAPI(ids: string[], token: string) {
      return request<{ count: number }>(
        "/library/tracks/batch",
        { method: "DELETE", body: JSON.stringify({ ids }) },
        token,
      );
    },
    clearLocalLibraryAPI(token: string) {
      return request<void>("/library/tracks/local", { method: "DELETE" }, token);
    },
    /**
     * Searches MusicBrainz, through the backend, for an album of the listener's
     * own files. Sends only the album artist, album title and track count.
     */
    lookupAlbumReleasesAPI(token: string, query: { artist: string; album: string; trackCount: number }) {
      const params = new URLSearchParams({ album: query.album, tracks: String(query.trackCount) });
      if (query.artist) params.set("artist", query.artist);
      return request<{ matches: AlbumLookupMatch[] }>(`/library/lookup/releases?${params}`, {}, token);
    },
    lookupAlbumReleaseDetailsAPI(token: string, releaseId: string) {
      return request<AlbumLookupDetails>(`/library/lookup/releases/${encodeURIComponent(releaseId)}`, {}, token);
    },
  };
}
