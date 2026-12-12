import type { ApiContext } from "./context";
import type { ArtistFollowContext, ArtistFollowStatus } from "./types";

/** The signed-in listener's private follows (#1968); there is no public follower count. */
export function createFollowsApi({ request }: ApiContext) {
  const path = (artistId: string) => `/artists/${encodeURIComponent(artistId)}/follow`;
  return {
    getArtistFollowStatus(artistId: string, token: string) {
      return request<ArtistFollowStatus>(path(artistId), {}, token);
    },
    /** `context` says where the listener was; the server keeps it only if it belongs to the artist. */
    followArtist(artistId: string, token: string, context: ArtistFollowContext = {}) {
      return request<ArtistFollowStatus>(path(artistId), { method: "PUT", body: JSON.stringify(context) }, token);
    },
    unfollowArtist(artistId: string, token: string) {
      return request<ArtistFollowStatus>(path(artistId), { method: "DELETE" }, token);
    },
  };
}
