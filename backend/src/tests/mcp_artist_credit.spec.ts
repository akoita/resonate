// @source-guard: reads source files from disk, so CI runs it on every backend change
// (.github/scripts/select-backend-tests.sh).
import { readFileSync } from "fs";
import { join } from "path";
import { artistHideKeys, creditedArtist, creditedArtistUrl } from "../modules/mcp/mcp_artist_credit";

/**
 * Assistant surfaces name and link the credited artist ("Booba"), never the
 * account that uploaded the release ("Bouba"): cards, the in-chat player, play
 * prompts, focus sessions and every tool's output (#1492, owner report 2026-12-02).
 */
const links = {
  profile: (id: string) => `https://app.test/artist/${id}`,
  credit: (name: string) => `https://app.test/catalog/artists/${encodeURIComponent(name)}`,
};

function release(overrides: {
  primaryArtist?: string | null;
  credits?: Array<{ artistId: string; role: string; displayName: string; identityStatus: string }>;
}) {
  return {
    primaryArtist: overrides.primaryArtist ?? null,
    artist: { displayName: "Bouba" },
    artistCredits: overrides.credits ?? [],
  };
}

const BOOBA = { artistId: "booba", role: "main", displayName: "Booba", identityStatus: "selected" };

describe("assistant credited artist", () => {
  it("names and links the credited artist, not the uploading account", () => {
    const artist = creditedArtist(null, release({ credits: [BOOBA] }));
    expect(artist).toEqual({ name: "Booba", artistId: "booba" });
    expect(creditedArtistUrl(artist, links)).toBe("https://app.test/artist/booba");
  });

  it("links a free-text credit to its catalog page, never the uploader's profile", () => {
    const artist = creditedArtist(null, release({ primaryArtist: "Booba" }));
    expect(artist).toEqual({ name: "Booba", artistId: null });
    expect(creditedArtistUrl(artist, links)).toBe("https://app.test/catalog/artists/Booba");
  });

  it("drops the profile link when the credit is ambiguous", () => {
    const artist = creditedArtist(null, release({ credits: [{ ...BOOBA, identityStatus: "ambiguous" }] }));
    expect(artist.name).toBe("Booba");
    expect(artist.artistId).toBeNull();
  });

  it("falls back to the account name only when nothing credits an artist", () => {
    expect(creditedArtist(null, release({})).name).toBe("Bouba");
  });

  it("lists every name and id a hide can match, the uploading account included", () => {
    const keys = artistHideKeys("Booba, Kaaris", { ...release({ credits: [BOOBA] }), artistId: "acct_1" });
    expect(keys).toEqual(expect.arrayContaining(["Booba", "Kaaris", "booba", "Bouba", "acct_1"]));
  });

  // Every assistant surface that shows an artist name or link. A new one goes here.
  const SURFACES = [
    "modules/mcp/mcp-listener-tools.service.ts",
    "modules/mcp/focus_sessions.service.ts",
    "modules/mcp/focus_sessions.controller.ts",
    "modules/mcp/mcp-card.ts",
  ];

  it.each(SURFACES)("%s never names or links the uploading account", (file) => {
    const source = readFileSync(join(__dirname, "..", file), "utf8");
    expect(source).not.toMatch(/release\??\.artist\??\.displayName/);
    expect(source).not.toMatch(/buildMcpArtistDeeplink\([^)]*release/);
    expect(source).not.toMatch(/release\??\.artistId/);
  });
});
