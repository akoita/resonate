import { describe, expect, it } from "vitest";
import type { TrackAbout } from "./api";
import { TRACK_ABOUT_UNKNOWN, trackAboutGroups, trackAboutPickCaption, trackAboutSourceLabel } from "./trackAbout";

function aboutFixture(overrides: Partial<TrackAbout> = {}): TrackAbout {
  return {
    trackId: "trk-1",
    title: { value: "Night Swim", source: "release" },
    artists: { value: [{ name: "Ama", artistId: "art-1", role: "primary" }], source: "credits" },
    release: { value: { id: "rel-1", title: "Tides" }, source: "release" },
    year: { value: 2024, source: "release" },
    label: { value: null, source: "release" },
    genre: { value: "Afrobeat", source: "release" },
    tempoBpm: { value: 118, source: "measurement" },
    key: { value: "A minor", source: "measurement" },
    energy: { value: "medium", source: "measurement" },
    aiDisclosure: { value: "NONE", source: "artist_declaration" },
    artistNote: { value: null, source: "artist_profile" },
    pick: { value: null, source: "pick_note" },
    show: { value: null, source: "shows" },
    ...overrides,
  };
}

describe("trackAbout wording (#2771)", () => {
  it("groups facts by source with a caption for each", () => {
    const groups = trackAboutGroups(aboutFixture());
    expect(groups.map((group) => group.source)).toEqual(["release", "measurement", "artist_declaration"]);
    expect(groups[1].caption).toBe("Measured from the full mix");
    const rows = Object.fromEntries(groups.flatMap((group) => group.rows).map((row) => [row.key, row]));
    expect(rows.release).toMatchObject({ value: "Tides", href: "/release/rel-1" });
    expect(rows.year.value).toBe("2024");
    expect(rows.tempo.value).toBe("118 BPM");
    expect(rows.energy.value).toBe("Medium");
    expect(rows.ai.value).toBe("No AI used");
    expect(rows.label.value).toBeNull();
  });

  it("keeps unknown facts null so the view says they are not known yet", () => {
    const groups = trackAboutGroups(
      aboutFixture({ tempoBpm: { value: null, source: "measurement" }, aiDisclosure: { value: null, source: "artist_declaration" } }),
    );
    const rows = groups.flatMap((group) => group.rows);
    expect(rows.find((row) => row.key === "tempo")?.value).toBeNull();
    expect(rows.find((row) => row.key === "ai")?.value).toBeNull();
    expect(TRACK_ABOUT_UNKNOWN).toBe("Not known yet");
  });

  it("never calls a rule-based pick an AI pick", () => {
    expect(trackAboutPickCaption("llm")).toBe("Why the AI DJ picked it for you");
    expect(trackAboutPickCaption("rules")).not.toMatch(/AI/);
    expect(trackAboutSourceLabel("pick_note")).toMatch(/DJ picked it/);
  });
});
