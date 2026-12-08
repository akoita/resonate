import { describe, expect, it } from "vitest";
import type { Release } from "../../lib/api";
import { artistLibraryTracks } from "./useCatalogReleaseActions";

function release(id: string, trackIds: string[]): Release {
  return {
    id,
    artistId: "a-1",
    title: id,
    status: "ready",
    type: "SINGLE",
    primaryArtist: "Nova",
    genre: "Pop",
    explicit: false,
    createdAt: "2026-09-01T00:00:00.000Z",
    tracks: trackIds.map((trackId, position) => ({
      id: trackId,
      releaseId: id,
      title: trackId,
      position,
      explicit: false,
      createdAt: "2026-09-01T00:00:00.000Z",
    })),
  } as Release;
}

describe("artistLibraryTracks", () => {
  it("lists every track of the artist's releases once, in release order", () => {
    const tracks = artistLibraryTracks({ releases: [release("r-2", ["t-3", "t-1"]), release("r-1", ["t-1", "t-2"])] });
    expect(tracks.map((track) => track.id)).toEqual(["t-3", "t-1", "t-2"]);
  });

  it("is empty for an artist without tracks", () => {
    expect(artistLibraryTracks({ releases: [release("r-1", [])] })).toEqual([]);
  });
});
