import { createAuthApi } from "./auth";
import { createCatalogApi } from "./catalog";
import type { ApiContext } from "./context";
import { createFollowsApi } from "./follows";
import { createLibraryApi } from "./library";
import { createPlaybackApi } from "./playback";
import { createPlaylistsApi } from "./playlists";
import { createSearchApi } from "./search";

/**
 * Every shared endpoint group bound to one API origin and request function.
 * A client builds it once: `createResonateApi({ baseUrl, request: createApiRequest({ baseUrl, onUnauthorized }) })`.
 * Tokens are passed per call, so sign-in state stays with the caller.
 */
export function createResonateApi(context: ApiContext) {
  const catalog = createCatalogApi(context);
  return {
    auth: createAuthApi(context),
    catalog,
    follows: createFollowsApi(context),
    library: createLibraryApi(context),
    playback: createPlaybackApi(context),
    playlists: createPlaylistsApi(context),
    search: createSearchApi(context, catalog.resolveApiAssetUrl),
  };
}

export type ResonateApi = ReturnType<typeof createResonateApi>;
