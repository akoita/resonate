import { describe, expect, it } from "vitest";
import type { Release, Track } from "./api";
import { firstListenSet } from "./firstListen";

const release = (id: string, artist: string, tracks: Array<Partial<Track>> = [{}], extra: Partial<Release> = {}): Release =>
  ({
    id,
    artistId: artist,
    title: id,
    status: "published",
    type: "SINGLE",
    explicit: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    primaryArtist: artist,
    tracks: tracks.map((track, index) => ({ id: `${id}-${index}`, releaseId: id, title: id, position: index, ...track })),
    ...extra,
  }) as Release;

const ids = (set: Release[]) => set.map((item) => item.tracks![0].id);

describe("firstListenSet (#3026)", () => {
  it("takes one song per release, and a new artist before a second song by the same one", () => {
    const set = firstListenSet([release("a", "Lune", [{}, {}]), release("b", "Lune"), release("c", "Koto")], 0);
    expect(ids(set)).toEqual(["a-0", "c-0", "b-0"]);
  });

  it("leaves out fully AI-generated songs, by track or by release", () => {
    const all = { level: "all" as const, facets: [] };
    const set = firstListenSet(
      [
        release("ai", "A", [{ aiDisclosure: all }]),
        release("ai2", "B", [{}], { aiDisclosure: all }),
        release("mixed", "C", [{ aiDisclosure: all }, { aiDisclosure: { level: "none", facets: [] } }]),
      ],
      0,
    );
    expect(ids(set)).toEqual(["mixed-1"]);
  });

  it("leaves out withdrawn and unfinished songs", () => {
    const set = firstListenSet(
      [
        release("gone", "A", [{}], { withdrawnAt: "2026-12-02T00:00:00.000Z" }),
        release("busy", "C", [{ processingStatus: "separating" }]),
        release("ok", "D", [{ processingStatus: "complete" }]),
        release("bare", "E", []),
      ],
      0,
    );
    expect(ids(set)).toEqual(["ok-0"]);
  });

  it("starts one release further each day and keeps the set short", () => {
    const catalog = Array.from({ length: 14 }, (_, index) => release(`r${index}`, `artist ${index}`));
    expect(firstListenSet(catalog, 0)).toHaveLength(10);
    expect(ids(firstListenSet(catalog, 15))[0]).toBe("r1-0");
    expect(firstListenSet(catalog, 15)).toEqual(firstListenSet(catalog, 15));
  });

  it("is empty for an empty catalog", () => {
    expect(firstListenSet([], 3)).toEqual([]);
  });
});
