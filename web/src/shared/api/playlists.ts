import type { ApiContext } from "./context";
import type { APIPlaylist, PlaylistVisibility, PublicPlaylistView, SavedPlaylistView } from "./types";

export type CreatePlaylistInput = {
  name: string;
  folderId?: string;
  trackIds?: string[];
  queueContext?: {
    origin: "player_queue";
    sourceKind: "ad_hoc" | "modified_playlist";
    queueCount: number;
    omittedCount: number;
  };
};

export type UpdatePlaylistInput = {
  name?: string;
  folderId?: string | null;
  trackIds?: string[];
  visibility?: PlaylistVisibility;
};

/** The listener's own playlists, and public playlists they view or save. */
export function createPlaylistsApi({ request }: ApiContext) {
  return {
    createPlaylistAPI(token: string, input: CreatePlaylistInput) {
      return request<APIPlaylist>("/playlists", { method: "POST", body: JSON.stringify(input) }, token);
    },
    listPlaylistsAPI(token: string, folderId?: string) {
      const query = folderId ? `?folderId=${encodeURIComponent(folderId)}` : "";
      return request<APIPlaylist[]>(`/playlists${query}`, {}, token);
    },
    getPlaylistAPI(id: string, token: string) {
      return request<APIPlaylist>(`/playlists/${id}`, {}, token);
    },
    updatePlaylistAPI(id: string, token: string, input: UpdatePlaylistInput) {
      return request<APIPlaylist>(`/playlists/${id}`, { method: "PUT", body: JSON.stringify(input) }, token);
    },
    setPlaylistVisibilityAPI(id: string, token: string, visibility: PlaylistVisibility) {
      return request<APIPlaylist>(`/playlists/${id}`, { method: "PUT", body: JSON.stringify({ visibility }) }, token);
    },
    deletePlaylistAPI(id: string, token: string) {
      return request<void>(`/playlists/${id}`, { method: "DELETE" }, token);
    },
    /**
     * Fetch a public playlist for viewing/playback. Works unauthenticated; passing
     * a token lets the backend report `isOwner`/`isSaved` for the current user.
     */
    getPublicPlaylistAPI(id: string, token?: string) {
      return request<PublicPlaylistView>(`/playlists/public/${id}`, { silentErrorCodes: [404] }, token);
    },
    savePlaylistAPI(token: string, sourcePlaylistId: string) {
      return request<SavedPlaylistView>(
        "/playlists/saved",
        { method: "POST", body: JSON.stringify({ sourcePlaylistId }) },
        token,
      );
    },
    listSavedPlaylistsAPI(token: string) {
      return request<SavedPlaylistView[]>("/playlists/saved", {}, token);
    },
    removeSavedPlaylistAPI(savedPlaylistId: string, token: string) {
      return request<{ removed: boolean }>(`/playlists/saved/${savedPlaylistId}`, { method: "DELETE" }, token);
    },
  };
}
