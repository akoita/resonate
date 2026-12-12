import { describe, expect, it, vi } from "vitest";
import { createResonateApi } from "./client";
import { isClientTelemetryRefused } from "./playback";
import type { ApiRequestFn } from "./request";

function setup(response: unknown = null) {
  const calls: Array<{ path: string; options?: RequestInit; token?: string | null }> = [];
  const request = vi.fn(async (path: string, options?: RequestInit, token?: string | null) => {
    calls.push({ path, options, token });
    return response;
  }) as unknown as ApiRequestFn;
  const api = createResonateApi({ baseUrl: "https://api.example", request });
  return { api, calls };
}

describe("createResonateApi", () => {
  it("builds catalog URLs from the given origin", () => {
    const { api } = setup();
    expect(api.catalog.getReleaseArtworkUrl("r1")).toBe("https://api.example/catalog/releases/r1/artwork");
    expect(api.catalog.getReleaseArtworkUrl("r1", { ownerScoped: true, artworkRevision: 3 })).toBe(
      "https://api.example/catalog/me/releases/r1/artwork/v3",
    );
    expect(api.catalog.getReleaseTrackStreamUrl("r1", "t1")).toBe(
      "https://api.example/catalog/releases/r1/tracks/t1/stream",
    );
    expect(api.catalog.resolveApiAssetUrl("/artists/a/image")).toBe("https://api.example/artists/a/image");
    expect(api.catalog.resolveApiAssetUrl("javascript:alert(1)")).toBeNull();
  });

  it("searches with a tidied query, the viewer's token and a cancel signal", async () => {
    const { api, calls } = setup({ query: "a b", artists: [], releases: [], tracks: [], playlists: [] });
    const controller = new AbortController();
    await api.search.searchEverything("  a   b ", { token: "tok", signal: controller.signal });
    expect(calls[0]).toMatchObject({ path: "/search?q=a%20b", token: "tok" });
    expect(calls[0].options?.signal).toBe(controller.signal);
  });

  it("follows and unfollows an artist with the listener's token", async () => {
    const { api, calls } = setup({ following: true });
    await api.follows.followArtist("artist 1", "tok", { source: "artist_page" });
    await api.follows.unfollowArtist("artist 1", "tok");
    expect(calls[0]).toMatchObject({ path: "/artists/artist%201/follow", token: "tok" });
    expect(calls[0].options).toMatchObject({ method: "PUT", body: JSON.stringify({ source: "artist_page" }) });
    expect(calls[1].options).toMatchObject({ method: "DELETE" });
  });

  it("sends sign-in requests without a token", async () => {
    const { api, calls } = setup({ nonce: "n" });
    await api.auth.fetchNonce("0xabc");
    expect(calls[0]).toMatchObject({ path: "/auth/nonce", options: { method: "POST", body: '{"address":"0xabc"}' } });
    expect(calls[0].token).toBeUndefined();
  });

  it("passes the caller's token and adds artwork URLs to releases", async () => {
    const { api, calls } = setup([{ id: "r1", artworkMimeType: "image/png", artworkRevision: 2 }, { id: "r2" }]);
    const releases = await api.catalog.listArtistReleases("a1", "tok");
    expect(calls[0]).toMatchObject({ path: "/catalog/artist/a1", token: "tok" });
    expect(releases.map((r) => r.artworkUrl)).toEqual(["https://api.example/catalog/releases/r1/artwork/v2", null]);
  });

  it("turns playlist cover paths into absolute URLs", async () => {
    const { api } = setup([{ id: "p1", coverArtworkPaths: ["/catalog/releases/r1/artwork"] }]);
    const [playlist] = await api.catalog.listPublicPlaylists(5);
    expect(playlist.coverArtworkUrls).toEqual(["https://api.example/catalog/releases/r1/artwork"]);
  });

  it("covers playlists, library and play events", async () => {
    const { api, calls } = setup();
    await api.playlists.getPublicPlaylistAPI("p1");
    await api.library.listLibraryTracksAPI("tok", "local");
    await api.playback.recordPlaybackEvent("tok", {} as never);
    expect(calls.map((c) => c.path)).toEqual([
      "/playlists/public/p1",
      "/library/tracks?source=local",
      "/analytics/playback/event",
    ]);
    expect(isClientTelemetryRefused({ recorded: false } as never)).toBe(true);
  });
});
