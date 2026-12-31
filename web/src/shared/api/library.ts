import type { ApiContext } from "./context";
import type {
  APILibraryTrack,
  AlbumLookupDetails,
  AlbumLookupMatch,
  AdminPersonalUploadReport,
  CatalogMatch,
  CatalogSwap,
  PersonalUpload,
  PersonalUploadOverview,
} from "./types";

/** A library track as the client sends it; the server fills in ownership, dates and catalog links. */
export type LibraryTrackInput = Omit<
  APILibraryTrack,
  "userId" | "createdAt" | "updatedAt" | "releaseId" | "creditedArtistId" | "creditedArtistName" | "onlineCopy"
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
    /** The artist's own releases of songs the listener brought themselves (#3081). */
    listCatalogMatchesAPI(token: string) {
      return request<{ matches: CatalogMatch[] }>("/library/tracks/catalog-matches", {}, token);
    },
    /** The listener's files whose place an artist's release takes right now (#3180). */
    listCatalogSwapsAPI(token: string) {
      return request<{ swaps: CatalogSwap[] }>("/library/tracks/catalog-swaps", {}, token);
    },
    /** Play the artists' releases in place of these files. Nothing is deleted. */
    swapForCatalogAPI(token: string, pairs: CatalogSwap[]) {
      return request<{ swapped: string[] }>(
        "/library/tracks/catalog-swaps", { method: "POST", body: JSON.stringify({ pairs }) }, token,
      );
    },
    /** The listener's own files take their place back. */
    restoreOwnFilesAPI(token: string, trackIds: string[]) {
      return request<{ restored: string[] }>(
        "/library/tracks/catalog-swaps/restore", { method: "POST", body: JSON.stringify({ trackIds }) }, token,
      );
    },
    /** "Not the same song": these pairs are not suggested again. */
    declineCatalogMatchesAPI(token: string, pairs: CatalogSwap[]) {
      return request<{ declined: string[] }>(
        "/library/tracks/catalog-matches/decline", { method: "POST", body: JSON.stringify({ pairs }) }, token,
      );
    },
    /** What the listener keeps online, and how much room is left (#3081). */
    getAdminPersonalUploadsAPI(token: string) {
      return request<AdminPersonalUploadReport>("/admin/personal-uploads", {}, token);
    },
    setPersonalUploadsBlockedAPI(token: string, userId: string, blocked: boolean) {
      return request<{ userId: string; blocked: boolean; blockedAt: string | null }>(
        `/admin/personal-uploads/listeners/${encodeURIComponent(userId)}/block`,
        { method: "PUT", body: JSON.stringify({ blocked }) },
        token,
      );
    },
    removePersonalUploadsOfAPI(token: string, userId: string, stepUpProof?: string) {
      return request<{ userId: string; removed: number }>(
        `/admin/personal-uploads/listeners/${encodeURIComponent(userId)}/files`,
        { method: "DELETE", headers: stepUpProof ? { "X-Admin-Step-Up": stepUpProof } : undefined },
        token,
      );
    },
    getPersonalUploadsAPI(token: string) {
      return request<PersonalUploadOverview>("/library/uploads", {}, token);
    },
    /** Opens an upload for one of the listener's own files, or returns the one already open. */
    startPersonalUploadAPI(
      token: string,
      input: { trackId: string; sizeBytes: number; durationSeconds?: number; rightsConfirmed: true; newTrack?: boolean },
    ) {
      return request<PersonalUpload>(
        "/library/uploads",
        { method: "POST", body: JSON.stringify(input), silentErrorCodes: [400, 409, 413, 429, 503] },
        token,
      );
    },
    completePersonalUploadAPI(token: string, id: string) {
      return request<PersonalUpload>(
        `/library/uploads/${encodeURIComponent(id)}/complete`,
        { method: "POST", silentErrorCodes: [409] },
        token,
      );
    },
    /** Deletes the online copy; the library row and the listener's file stay. */
    deletePersonalUploadAPI(token: string, id: string) {
      return request<void>(`/library/uploads/${encodeURIComponent(id)}`, { method: "DELETE" }, token);
    },
    /** A playable address for an online copy: a path on the API that works for a few hours. */
    getPersonalUploadLinkAPI(token: string, id: string) {
      return request<{ url: string; expiresAt: string }>(
        `/library/uploads/${encodeURIComponent(id)}/link`,
        { silentErrorCodes: [404, 409] },
        token,
      );
    },
  };
}
