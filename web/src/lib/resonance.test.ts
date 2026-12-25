import { testTranslator } from "../i18n/testTranslator";
import { describe, expect, it } from "vitest";
import { yearRecapMock, emptyYearRecapMock, artistYearRecapMock } from "../../tests/fixtures/resonance-mock.mjs";
import type { ArtistYearRecap, YearRecap } from "./api";
import {
  artistShareText,
  buildResonanceCards,
  fairShareSlices,
  formatShare,
  hashSeed,
  isResonanceSeason,
  monthlyMinutes,
  peakMonth,
  resonanceArchetype,
  seasonYear,
  shareText,
  signatureRings,
  stemLabel,
} from "./resonance";
import { shareCardLines } from "./resonanceShareImage";

const NOW = new Date("2026-12-02T12:00:00Z");
const full = () => yearRecapMock(2026, NOW) as YearRecap;
const empty = () => emptyYearRecapMock(2026, NOW) as YearRecap;

describe("Resonance season", () => {
  it("runs through December and January, celebrating the year that is ending", () => {
    expect(isResonanceSeason(new Date(2026, 11, 2))).toBe(true);
    expect(isResonanceSeason(new Date(2027, 0, 30))).toBe(true);
    expect(isResonanceSeason(new Date(2026, 10, 30))).toBe(false);
    expect(seasonYear(new Date(2027, 0, 10))).toBe(2026);
    expect(seasonYear(new Date(2026, 11, 10))).toBe(2026);
  });
});

describe("Resonance cards", () => {
  it("tells a full year in story order, ending on the summary", () => {
    const kinds = buildResonanceCards(full()).map((card) => card.kind);
    expect(kinds).toEqual([
      "intro", "time", "first", "top-artist", "fair-share", "tracks", "stems", "sound", "discovery", "support", "making", "dj", "outro",
    ]);
  });

  it("gives an empty year a short story that still opens and closes", () => {
    expect(buildResonanceCards(empty()).map((card) => card.kind)).toEqual(["intro", "outro"]);
  });

  it("skips cards without data on a small catalog", () => {
    const recap = full();
    recap.listening.topArtists = recap.listening.topArtists.slice(0, 1);
    recap.soundtrack = { ...recap.soundtrack!, stems: [{ id: "s", type: "vocals" }] };
    recap.making.remixesStarted = 0;
    recap.dj.sessions = 0;
    const kinds = buildResonanceCards(recap).map((card) => card.kind);
    expect(kinds).not.toContain("fair-share");
    expect(kinds).not.toContain("stems");
    expect(kinds).not.toContain("making");
    expect(kinds).not.toContain("dj");
  });

  it("plays the listener's own songs, the top artist's on their card and stems on Taken apart", () => {
    const cards = buildResonanceCards(full());
    const intro = cards[0].sound;
    expect(intro.kind === "track" && intro.track.title).toBe("Golden Hour");
    const artist = cards.find((card) => card.kind === "top-artist")!.sound;
    expect(artist.kind === "track" && artist.track.artistName).toBe("Nova Line");
    expect(cards.find((card) => card.kind === "stems")!.sound.kind).toBe("stems");
  });

  it("plays nothing it cannot stream", () => {
    const recap = full();
    recap.listening.topTracks = recap.listening.topTracks.map((track) => ({ ...track, available: false }));
    expect(buildResonanceCards(recap).every((card) => card.sound.kind !== "track")).toBe(true);
  });
});

describe("Resonance numbers", () => {
  it("adds up each month of the year", () => {
    const months = monthlyMinutes(full());
    expect(months).toHaveLength(12);
    expect(months[11]).toBeGreaterThan(0);
    expect(peakMonth(months)?.name).toBe("October");
    expect(peakMonth(new Array(12).fill(0))).toBeNull();
  });

  it("splits the ring between top artists and everyone else", () => {
    const slices = fairShareSlices(full());
    expect(slices).toHaveLength(6);
    expect(slices[5]).toMatchObject({ name: "33 other artists", rest: true });
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 3);
    expect(formatShare(0.004)).toBe("<1%");
    expect(formatShare(0.42)).toBe("42%");
  });

  it("names the year by what the listener did first, listening patterns after", () => {
    expect(resonanceArchetype(full()).key).toBe("maker");
    const patron = full();
    patron.making = { remixesStarted: 0, remixesPublished: 0, remixedArtists: [] };
    expect(resonanceArchetype(patron).key).toBe("patron");
    expect(resonanceArchetype(empty()).key).toBe("drifter");
  });

  it("draws the same signature for the same year and a different one for another listener", () => {
    const months = monthlyMinutes(full());
    expect(signatureRings(months, "a:2026")).toEqual(signatureRings(months, "a:2026"));
    expect(signatureRings(months, "a:2026")[0].d).not.toEqual(signatureRings(months, "b:2026")[0].d);
    expect(signatureRings(new Array(12).fill(0), "a")[0].d).toMatch(/^M[\d.]+ [\d.]+ C/);
    expect(hashSeed("x")).toBe(hashSeed("x"));
  });

  it("writes share text and card lines from numbers and names only", () => {
    const recap = full();
    const text = shareText(recap, resonanceArchetype(recap), testTranslator("Resonance"));
    expect(text).toContain("My 2026 in music: The Studio Hand.");
    expect(text).toContain("Made on Resonate");
    expect(text).toContain("38 artists,");
    expect(shareCardLines(recap).map((line) => line.label)).toEqual(["Listened", "Top artist", "Top song", "Artists I listened to"]);
    expect(shareCardLines(empty())).toEqual([]);
    expect(stemLabel("other")).toBe("Melody");
  });

  it("thanks listeners without naming any", () => {
    const text = artistShareText(artistYearRecapMock(2026, NOW) as ArtistYearRecap, testTranslator("Resonance"));
    expect(text).toBe("My 2026 on Resonate: 612 listeners played my music, 143 new followers, 19 remixes of my work. Thank you!");
  });
});
