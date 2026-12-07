import { describe, expect, it } from "vitest";
import { emptyYearRecapMock, yearRecapMock } from "../../tests/fixtures/resonance-mock.mjs";
import type { YearRecap } from "./api";
import { buildResonanceCards } from "./resonance";
import { isShareToken, resonanceSharePath } from "./resonancePublic";
import { availableStoryKinds, isStoryKind, STORY_KINDS, storyImageModel } from "./resonanceStory";
import { isStoryImageFormat } from "./resonanceStoryImage";

const NOW = new Date("2026-12-02T12:00:00Z");
const full = () => yearRecapMock(2026, NOW) as YearRecap;
const empty = () => emptyYearRecapMock(2026, NOW) as YearRecap;

describe("Resonance story links and images", () => {
  it("can link to every card a full year shows", () => {
    for (const card of buildResonanceCards(full())) expect(STORY_KINDS).toContain(card.kind);
    expect(availableStoryKinds(full())).toEqual(buildResonanceCards(full()).map((card) => card.kind));
  });

  it("only accepts known stories, formats and tokens", () => {
    expect(isStoryKind("top-artist")).toBe(true);
    expect(isStoryKind("../etc")).toBe(false);
    expect(isStoryImageFormat("square")).toBe(true);
    expect(isStoryImageFormat("huge")).toBe(false);
    expect(isShareToken("a".repeat(22))).toBe(true);
    expect(isShareToken("a/b")).toBe(false);
    expect(resonanceSharePath("abc", "tracks")).toBe("/resonance/s/abc/tracks");
  });

  it("speaks in the first person, from the year's numbers", () => {
    const recap = full();
    const top = storyImageModel(recap, "top-artist");
    expect(top.title).toBe("My artist of the year");
    expect(top.eyebrow).toMatch(/^Nº 1 · /);
    expect(top.visual).toMatchObject({ kind: "poster", name: recap.listening.topArtists[0].name, cover: null });
    const tracks = storyImageModel(recap, "tracks");
    expect(tracks.visual.kind).toBe("list");
    expect(tracks.alt).toContain(recap.listening.topTracks[0].title);
    for (const kind of availableStoryKinds(recap)) {
      const model = storyImageModel(recap, kind);
      expect(model.title.length).toBeGreaterThan(0);
      expect(model.alt.length).toBeGreaterThan(0);
    }
  });

  it("falls back to the summary for a story the year doesn't have", () => {
    expect(storyImageModel(empty(), "top-artist").kind).toBe("outro");
  });
});
