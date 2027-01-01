import type { APIFolder } from "../../shared/api/types";
import { apiRequest, sharedApi } from "./core";

export const {
  createPlaylistAPI,
  listPlaylistsAPI,
  getPlaylistAPI,
  updatePlaylistAPI,
  setPlaylistVisibilityAPI,
  deletePlaylistAPI,
  getPublicPlaylistAPI,
  savePlaylistAPI,
  listSavedPlaylistsAPI,
  removeSavedPlaylistAPI,
} = sharedApi.playlists;

export const {
  saveLibraryTrackAPI,
  saveLibraryTracksAPI,
  listLibraryTracksAPI,
  getLibraryTrackAPI,
  deleteLibraryTrackAPI,
  deleteLibraryTracksAPI,
  clearLocalLibraryAPI,
  lookupAlbumReleasesAPI,
  lookupAlbumReleaseDetailsAPI,
  listCatalogMatchesAPI,
  listCatalogSwapsAPI,
  swapForCatalogAPI,
  restoreOwnFilesAPI,
  declineCatalogMatchesAPI,
  getPersonalUploadsAPI,
  getAdminPersonalUploadsAPI,
  setPersonalUploadsBlockedAPI,
  removePersonalUploadsOfAPI,
  startPersonalUploadAPI,
  completePersonalUploadAPI,
  deletePersonalUploadAPI,
  getPersonalUploadLinkAPI,
} = sharedApi.library;

// ========== Playlist API ==========

// ========== Public & saved playlists ==========

export async function createFolderAPI(token: string, name: string) {
  return apiRequest<APIFolder>(
    "/playlists/folders",
    { method: "POST", body: JSON.stringify({ name }) },
    token
  );
}

export async function listFoldersAPI(token: string) {
  return apiRequest<APIFolder[]>("/playlists/folders", {}, token);
}

export async function updateFolderAPI(id: string, token: string, name: string) {
  return apiRequest<APIFolder>(
    `/playlists/folders/${id}`,
    { method: "PUT", body: JSON.stringify({ name }) },
    token
  );
}

export async function deleteFolderAPI(id: string, token: string) {
  return apiRequest<void>(`/playlists/folders/${id}`, { method: "DELETE" }, token);
}
