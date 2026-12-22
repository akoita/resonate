import { describe, expect, it } from "vitest";
import { accentOf, coverPalette } from "./coverColours";
import { createPlaybackClock, levelAt, partLevels, songParts } from "./songParts";

const encode = (values: number[]) => btoa(String.fromCharCode(...values));
const seconds = (count: number, value: number) => Array<number>(count * 20).fill(value);

/** Voice from 2 s to 4 s; drums stop between 3 s and 5 s; bass throughout; guitar and piano never together. */
const fixture = {
  hz: 20,
  parts: {
    original: encode(seconds(6, 230)),
    vocals: encode([...seconds(2, 0), ...seconds(2, 200), ...seconds(2, 0)]),
    drums: encode([...seconds(3, 220), ...seconds(2, 0), ...seconds(1, 220)]),
    bass: encode(seconds(6, 190)),
    guitar: encode([...seconds(3, 180), ...seconds(3, 0)]),
    piano: encode([...seconds(3, 0), ...seconds(3, 180)]),
  },
};

describe("a song as its parts (#3035)", () => {
  it("is still exactly where the part is silent, and moves where it plays", () => {
    const { parts, seconds: length } = songParts(fixture, ["vocals", "DRUMS", "guitar"])!;
    expect(length).toBe(6);
    expect(parts.map(({ kind }) => kind)).toEqual(["voice", "drums", "bass", "rest"]);
    const at = (kind: string, time: number) => levelAt(parts.find((part) => part.kind === kind)!.levels, 20, time);
    expect([1, 3, 5].map((time) => at("voice", time))).toEqual([0, 1, 0]);
    expect([1, 4, 5.5].map((time) => at("drums", time))).toEqual([1, 0, 1]);
    expect([1, 4].map((time) => at("rest", time))).toEqual([1, 1]);
    expect(at("voice", 60)).toBe(0);
  });

  it("solos only the stems the player has", () => {
    const { parts } = songParts(fixture, ["vocals", "DRUMS", "guitar"])!;
    expect(parts.map(({ stems }) => stems)).toEqual([["vocals"], ["drums"], [], ["guitar"]]);
  });

  it("draws the whole song when it isn't separated, and nothing when it isn't measured", () => {
    const mix = songParts({ hz: 20, parts: { original: fixture.parts.original } }, [])!;
    expect(mix.parts.map(({ kind, stems }) => [kind, stems])).toEqual([["mix", []]]);
    expect(songParts(null, [])).toBeNull();
    expect(songParts({ hz: 20, parts: {} }, [])).toBeNull();
  });

  it("does not turn faint bleed into playing", () => {
    expect([...partLevels(Uint8Array.from([30, 50, 20]))]).toEqual([0, 0, 0]);
    expect(partLevels(Uint8Array.from([220, 90]))[1]).toBe(0);
  });
});

describe("the playback clock", () => {
  it("runs on between reports, follows a seek at once and stops with the song", () => {
    const clock = createPlaybackClock();
    expect(clock(10, 0, true)).toBe(10);
    expect(clock(10, 100, true)).toBeCloseTo(10.09, 2);
    expect(clock(10.2, 200, true)).toBeCloseTo(10.19, 1);
    expect(clock(50, 233, true)).toBe(50);
    expect(clock(50, 1000, false)).toBe(50);
  });
});

describe("cover colours", () => {
  const fill = (rgba: number[], count = 100) => Array.from({ length: count }, () => rgba).flat();
  const rgb = (hex: string) => hex.match(/\w\w/g)!.map((pair) => parseInt(pair, 16));

  it("takes the cover's own colour, light enough to read, and invents none for a grey cover", () => {
    const [r, g, b] = rgb(accentOf(fill([192, 32, 32]), 3));
    expect(r).toBeGreaterThan(g + 40);
    expect(Math.abs(g - b)).toBeLessThan(3);
    expect(accentOf(fill([90, 90, 90]), 3)).toBe("#DAD7E6");
  });

  it("finds each strong colour, then adds neighbours, all different", () => {
    const palette = coverPalette([...fill([200, 40, 40, 255]), ...fill([40, 60, 200, 255], 60)], 4);
    expect(new Set(palette).size).toBe(4);
    expect(rgb(palette[0])[0]).toBeGreaterThan(rgb(palette[0])[2]);
    expect(rgb(palette[1])[2]).toBeGreaterThan(rgb(palette[1])[0]);
  });
});
