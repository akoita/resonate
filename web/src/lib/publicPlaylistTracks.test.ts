import { describe, expect, it } from "vitest";
import type { PublicPlaylistTrack } from "./api";
import { publicPlaylistTrackToLocal } from "./publicPlaylistTracks";

const track: PublicPlaylistTrack = {
  id: "track-1",
  title: "Glass Rivers",
  artist: "Lune Mercier",
  album: null,
  duration: 60,
  streamPath: "/catalog/releases/r1/tracks/track-1/stream",
  artworkPath: null,
  catalogTrackId: "track-1",
  releaseId: "r1",
  playable: true,
};

describe("publicPlaylistTrackToLocal", () => {
  it("keeps the AI declaration the player labels the track from (#3030)", () => {
    const aiDisclosure = { level: "none" as const, facets: [] };
    expect(publicPlaylistTrackToLocal({ ...track, aiDisclosure }).aiDisclosure).toEqual(aiDisclosure);
  });

  it("leaves the declaration out when the server sent none", () => {
    expect(publicPlaylistTrackToLocal({ ...track, aiDisclosure: null }).aiDisclosure).toBeUndefined();
  });
});
