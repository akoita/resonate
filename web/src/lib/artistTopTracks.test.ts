import { describe, expect, it } from "vitest";
import type { LocalTrack } from "./localLibrary";
import { artistTopTracks } from "./artistTopTracks";

const track = (id: string) => ({ id, catalogTrackId: id, title: id }) as LocalTrack;
const all = ["a", "b", "c", "d"].map(track);
const ids = (result: { tracks: LocalTrack[] }) => result.tracks.map((item) => item.id);

describe("artistTopTracks (#3029)", () => {
  it("puts trending tracks first and keeps the release order for the rest", () => {
    const result = artistTopTracks(all, ["x", "c", "b"], 3);
    expect(ids(result)).toEqual(["c", "b", "a"]);
    expect(result.popular).toBe(true);
  });

  it("does not call the list popular without listening data", () => {
    const result = artistTopTracks(all, ["x"]);
    expect(ids(result)).toEqual(["a", "b", "c", "d"]);
    expect(result.popular).toBe(false);
  });
});
