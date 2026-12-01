import { describe, expect, it } from "vitest";
import { steerChipLabel } from "./agentSteer";

describe("steerChipLabel (#2772)", () => {
  it("names every part of the steer in a fixed order", () => {
    expect(
      steerChipLabel({
        kinds: ["drop_genre", "tempo_down", "energy_down", "drop_artist", "more_like_artist"],
        excludeGenres: ["drill"],
        excludeArtistNames: ["Kofi"],
        likeArtists: ["Nadia Okoro"],
      }),
    ).toBe("Slower, calmer, more like Nadia Okoro, no drill, no Kofi");
  });

  it("has no label without a steer", () => {
    expect(steerChipLabel(null)).toBeNull();
    expect(steerChipLabel({ kinds: [] })).toBeNull();
  });
});
