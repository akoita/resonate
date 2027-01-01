/** The request helper, its sign-in headers and the calls shared with the mobile app. */
import { createApiRequest } from "../../shared/api/request";
import { createResonateApi } from "../../shared/api/client";
import { invalidateStoredAuthSession, TOKEN_KEY } from "../authSession";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

const PUBLIC_RELEASE_ROUTES = new Set([
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
]);

export function isPublicReleaseRoute(route?: string | null) {
  return !route || PUBLIC_RELEASE_ROUTES.has(route);
}

export async function getOwnerScopedArtworkObjectUrl(
  releaseId: string,
  token: string,
  artworkRevision?: number | null,
): Promise<string | undefined> {
  if (
    typeof window === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return undefined;
  }

  const response = await fetch(getReleaseArtworkUrl(releaseId, { ownerScoped: true, artworkRevision }), {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    return undefined;
  }

  const contentType =
    response.headers.get("Content-Type") || "application/octet-stream";
  const body = await response.arrayBuffer();
  return URL.createObjectURL(new Blob([body], { type: contentType }));
}

export async function getOwnerScopedTrackStreamObjectUrl(
  releaseId: string,
  trackId: string,
  token: string,
): Promise<string | undefined> {
  if (
    typeof window === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return undefined;
  }

  const response = await fetch(
    getReleaseTrackStreamUrl(releaseId, trackId, { ownerScoped: true }),
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!response.ok) {
    return undefined;
  }

  const contentType =
    response.headers.get("Content-Type") || "audio/mpeg";
  const body = await response.arrayBuffer();
  return URL.createObjectURL(new Blob([body], { type: contentType }));
}

export const apiRequest = createApiRequest({
  baseUrl: API_BASE,
  // Late-bound so tests that mock the session module see their mock.
  onUnauthorized: () => invalidateStoredAuthSession(),
  // #2836: public catalog calls answer for the signed-in viewer.
  ambientToken: () => viewerSessionToken(),
});

/**
 * The signed-in viewer's session token, or null (server render, signed out,
 * storage blocked). Public reads send it so restricted catalog content (#2836)
 * — releases, shows, search results — is shown to the accounts allowed to see
 * it; the server treats a missing or expired token as signed out.
 */
export function viewerSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** `Authorization` header for a public read made with plain `fetch`. */
export function viewerAuthHeaders(): Record<string, string> {
  const token = viewerSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Endpoints shared with other clients (src/shared/api), bound to this app's origin and session.
export const sharedApi = createResonateApi({ baseUrl: API_BASE, request: apiRequest });

export const {
  fetchNonce,
  verifySignature,
} = sharedApi.auth;

export const {
  getReleaseArtworkUrl,
  getReleaseTrackStreamUrl,
  getStemPreviewUrl,
  resolveApiAssetUrl,
  mapTopArtistItem,
  mapPublicPlaylistSummary,
  getTrack,
  getPlayerTrackActions,
  getTrackAbout,
  listArtistReleases,
  listMyReleases,
  listPublishedReleases,
  fetchTrendingTracks,
  fetchTopArtists,
  listPublicPlaylists,
  getArtistPublic,
} = sharedApi.catalog;
