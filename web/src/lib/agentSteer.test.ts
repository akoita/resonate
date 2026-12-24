import { describe, expect, it } from "vitest";
import { steerChipLabel } from "./agentSteer";
import { testTranslator } from "../i18n/testTranslator";

const t = testTranslator("Dj");

describe("steerChipLabel (#2772)", () => {
  it("names every part of the steer in a fixed order", () => {
    expect(
      steerChipLabel({
        kinds: ["drop_genre", "tempo_down", "energy_down", "drop_artist", "more_like_artist"],
        excludeGenres: ["drill"],
        excludeArtistNames: ["Kofi"],
        likeArtists: ["Nadia Okoro"],
      }, t),
    ).toBe("Slower, calmer, more like Nadia Okoro, no drill, no Kofi");
  });

  it("has no label without a steer", () => {
    expect(steerChipLabel(null, t)).toBeNull();
    expect(steerChipLabel({ kinds: [] }, t)).toBeNull();
  });
});
