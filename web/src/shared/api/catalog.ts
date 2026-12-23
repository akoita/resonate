import type { ApiContext } from "./context";
import type {
  ArtistProfile,
  PlayerTrackActionsResponse,
  PopularityResponse,
  PopularityWindow,
  PublicPlaylistSummary,
  Release,
  ReleaseArtworkUrlOptions,
  TopArtistItem,
  Track,
  TrackAbout,
  TrendingTrackItem,
} from "./types";

export type PublicPlaylistSummaryResponse = Omit<PublicPlaylistSummary, "coverArtworkUrls"> & {
  coverArtworkPaths?: string[];
};

type PopularityOptions = { window?: PopularityWindow; genre?: string; limit?: number };

function popularityQuery(options?: PopularityOptions) {
  const params = new URLSearchParams();
  if (options?.window) params.set("window", options.window);
  if (options?.genre) params.set("genre", options.genre);
  if (options?.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Public catalog: release and track reads, artwork and stream URLs, charts, public playlists. */
export function createCatalogApi({ baseUrl, request }: ApiContext) {
  function getReleaseArtworkUrl(releaseId: string, options?: ReleaseArtworkUrlOptions) {
    const revision =
      Number.isInteger(options?.artworkRevision) && (options?.artworkRevision ?? 0) > 0
        ? `/v${options?.artworkRevision}`
        : "";
    if (options?.ownerScoped) {
      return `${baseUrl}/catalog/me/releases/${releaseId}/artwork${revision}`;
    }
    return `${baseUrl}/catalog/releases/${releaseId}/artwork${revision}`;
  }

  function getReleaseTrackStreamUrl(releaseId: string, trackId: string, options?: { ownerScoped?: boolean }) {
    if (options?.ownerScoped) {
      return `${baseUrl}/catalog/me/releases/${releaseId}/tracks/${trackId}/stream`;
    }
    return `${baseUrl}/catalog/releases/${releaseId}/tracks/${trackId}/stream`;
  }

  function getStemPreviewUrl(stemId: string) {
    return `${baseUrl}/catalog/stems/${stemId}/preview`;
  }

  /** Resolve backend-served artist portraits without treating relative paths as frontend assets. */
  function resolveApiAssetUrl(value: string | null): string | null {
    const candidate = value?.trim();
    if (!candidate) return null;
    try {
      const url = new URL(candidate, `${baseUrl.replace(/\/$/, "")}/`);
      return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
    } catch {
      return null;
    }
  }

  function mapTopArtistItem(item: TopArtistItem): TopArtistItem {
    return { ...item, imageUrl: resolveApiAssetUrl(item.imageUrl) };
  }

  /** Resolve the backend's relative catalog artwork paths into absolute, renderable URLs. */
  function mapPublicPlaylistSummary(item: PublicPlaylistSummaryResponse): PublicPlaylistSummary {
    const { coverArtworkPaths, ...rest } = item;
    return { ...rest, coverArtworkUrls: (coverArtworkPaths ?? []).map((path) => `${baseUrl}${path}`) };
  }

  function withArtworkUrls(releases: Release[]) {
    return releases.map((r) => ({
      ...r,
      artworkUrl: r.artworkMimeType ? getReleaseArtworkUrl(r.id, { artworkRevision: r.artworkRevision }) : null,
    }));
  }

  return {
    getReleaseArtworkUrl,
    getReleaseTrackStreamUrl,
    getStemPreviewUrl,
    resolveApiAssetUrl,
    mapTopArtistItem,
    mapPublicPlaylistSummary,

    async getTrack(trackId: string, token?: string | null) {
      const track = await request<Track>(`/catalog/tracks/${trackId}`, {}, token);
      if (track && track.release && track.release.artworkMimeType) {
        track.release.artworkUrl = getReleaseArtworkUrl(track.release.id, {
          artworkRevision: track.release.artworkRevision,
        });
      }
      return track;
    },

    getPlayerTrackActions(trackId: string, input: { reasons?: string[] } = {}, token?: string | null) {
      const params = new URLSearchParams();
      for (const reason of input.reasons ?? []) {
        if (reason.trim()) params.append("reason", reason.trim());
      }
      const query = params.toString();
      return request<PlayerTrackActionsResponse>(
        `/catalog/tracks/${encodeURIComponent(trackId)}/actions${query ? `?${query}` : ""}`,
        {},
        token,
      );
    },

    /** "About this track" (#2771); the pick note comes back only for the signed-in listener. */
    getTrackAbout(trackId: string, input: { sessionId?: string | null } = {}, token?: string | null) {
      const query = input.sessionId ? `?sessionId=${encodeURIComponent(input.sessionId)}` : "";
      return request<TrackAbout>(`/catalog/tracks/${encodeURIComponent(trackId)}/about${query}`, {}, token);
    },

    async listArtistReleases(artistId: string, token?: string | null) {
      return withArtworkUrls(await request<Release[]>(`/catalog/artist/${artistId}`, {}, token));
    },

    async listMyReleases(token: string) {
      return withArtworkUrls(await request<Release[]>("/catalog/me", {}, token));
    },

    /**
     * The newest public releases. The server leaves out fully AI-generated ones
     * unless the listener opted in or `includeAiGenerated` asks for them
     * (management forms, not browsing).
     */
    async listPublishedReleases(
      limit = 20,
      primaryArtist?: string,
      options: { includeAiGenerated?: boolean } = {},
    ) {
      const params = new URLSearchParams({ limit: String(limit) });
      if (options.includeAiGenerated) params.set("includeAiGenerated", "true");
      if (primaryArtist) params.set("primaryArtist", primaryArtist);
      return withArtworkUrls(await request<Release[]>(`/catalog/published?${params}`, {}));
    },

    /** Engagement-ranked trending tracks (empty items = not enough listening data yet). */
    fetchTrendingTracks(options?: PopularityOptions): Promise<PopularityResponse<TrendingTrackItem>> {
      return request<PopularityResponse<TrendingTrackItem>>(`/catalog/trending${popularityQuery(options)}`, {});
    },

    /** Engagement-ranked top artists (empty items = not enough listening data yet). */
    async fetchTopArtists(options?: PopularityOptions): Promise<PopularityResponse<TopArtistItem>> {
      const response = await request<PopularityResponse<TopArtistItem>>(
        `/catalog/top-artists${popularityQuery(options)}`,
        {},
      );
      return { ...response, items: response.items.map(mapTopArtistItem) };
    },

    /** Public playlists for the global catalog / home discovery surfaces (no auth required). */
    async listPublicPlaylists(limit = 50): Promise<PublicPlaylistSummary[]> {
      const items = await request<PublicPlaylistSummaryResponse[]>(
        `/catalog/playlists?limit=${encodeURIComponent(String(limit))}`,
        {},
      );
      return items.map(mapPublicPlaylistSummary);
    },

    async getArtistPublic(artistId: string) {
      const artist = await request<ArtistProfile>(`/artists/${artistId}`, {});
      // Profile images can be API-relative paths (e.g. a Shows visual); an
      // unresolved path would load from the web origin and 404.
      return artist ? { ...artist, imageUrl: resolveApiAssetUrl(artist.imageUrl ?? null) } : artist;
    },
  };
}
