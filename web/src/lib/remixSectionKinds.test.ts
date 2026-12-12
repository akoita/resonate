import { describe, expect, it } from "vitest";
import {
  boldPeaks,
  columnSectionKinds,
  guessSectionKinds,
  meanPeak,
  type SectionKindStem,
} from "./remixSectionKinds";

const SECTION = 10;

/** Sections of 10 s each, and peaks of 10 buckets per section from levels. */
function fixture(levels: number[]): { sections: { startSec: number; endSec: number }[]; peaks: number[] } {
  return {
    sections: levels.map((_, index) => ({ startSec: index * SECTION, endSec: (index + 1) * SECTION })),
    peaks: levels.flatMap((level) => Array.from({ length: 10 }, () => level)),
  };
}

function guess(stems: SectionKindStem[], count: number) {
  return guessSectionKinds({
    sections: fixture(Array.from({ length: count }, () => 0)).sections,
    durationSeconds: count * SECTION,
    stems,
  });
}

describe("guessSectionKinds (#2941)", () => {
  it("reads a pop shape: intro, verse, chorus, verse, chorus, bridge, chorus, outro", () => {
    const vocals = fixture([0.1, 0.5, 0.8, 0.5, 0.8, 0.3, 0.8, 0.1]).peaks;
    const drums = fixture([0.1, 0.5, 0.7, 0.5, 0.7, 0.2, 0.7, 0.05]).peaks;
    expect(
      guess(
        [
          { type: "vocals", peaks: vocals },
          { type: "drums", peaks: drums },
        ],
        8,
      ),
    ).toEqual(["intro", "verse", "chorus", "verse", "chorus", "bridge", "chorus", "outro"]);
  });

  it("calls a loud section carried by drums without vocals a drop", () => {
    // The vocals stem only carries bleed in the drops: still a drop.
    const vocals = fixture([0.2, 0.6, 0.05, 0.6, 0.05, 0.1]).peaks;
    const drums = fixture([0.1, 0.3, 1.0, 0.3, 1.0, 0.05]).peaks;
    const bass = fixture([0.1, 0.3, 0.9, 0.3, 0.9, 0.05]).peaks;
    expect(
      guess(
        [
          { type: "vocals", peaks: vocals },
          { type: "drums", peaks: drums },
          { type: "bass", peaks: bass },
        ],
        6,
      ),
    ).toEqual(["intro", "verse", "drop", "verse", "drop", "outro"]);
  });

  it("keeps a flat track as plain sections", () => {
    const flat = fixture([0.5, 0.55, 0.52, 0.5, 0.54]).peaks;
    expect(guess([{ type: "other", peaks: flat }], 5)).toEqual(Array(5).fill("section"));
  });

  it("keeps plain sections without waveforms or with fewer than three sections", () => {
    expect(guess([{ type: "vocals", peaks: null }], 6)).toEqual(Array(6).fill("section"));
    // Waits for every stem, so names don't change as waveforms arrive.
    const shape = fixture([0.1, 0.5, 0.9, 0.5, 0.9, 0.1]).peaks;
    expect(
      guess(
        [
          { type: "bass", peaks: shape },
          { type: "vocals", peaks: null },
        ],
        6,
      ),
    ).toEqual(Array(6).fill("section"));
    const short = fixture([0.1, 0.9]).peaks;
    expect(guess([{ type: "vocals", peaks: short }], 2)).toEqual(["section", "section"]);
  });
});

describe("columnSectionKinds (#2941)", () => {
  const columns = [0, 1, 2, 3].map((section) => ({
    section,
    outStartSec: section * SECTION,
    outEndSec: (section + 1) * SECTION,
  }));

  it("follows the guess for each block's source section", () => {
    expect(columnSectionKinds(columns, ["verse", "chorus", "verse", "chorus"])).toEqual([
      "verse",
      "chorus",
      "verse",
      "chorus",
    ]);
  });

  it("lets the artist's intro and outro cues win", () => {
    expect(
      columnSectionKinds(columns, ["verse", "chorus", "verse", "chorus"], {
        intro: { startSec: 0, endSec: 8 },
        outro: { startSec: 31, endSec: 40 },
      }),
    ).toEqual(["intro", "chorus", "verse", "outro"]);
  });

  it("falls back to plain sections for an unknown source section", () => {
    expect(columnSectionKinds([{ section: 9, outStartSec: 0, outEndSec: 1 }], [])).toEqual(["section"]);
  });
});

describe("meanPeak and boldPeaks", () => {
  it("averages the buckets a span covers", () => {
    expect(meanPeak([0, 1, 1, 0], 4, { startSec: 1, endSec: 3 })).toBe(1);
    expect(meanPeak([], 4, { startSec: 0, endSec: 1 })).toBeNull();
  });

  it("scales to a shared reference so a quiet stem stays quiet", () => {
    expect(boldPeaks([0.02, 0.02], 1)[0]).toBeLessThan(0.1);
  });

  it("normalizes to the loudest peak and lifts quiet ones", () => {
    const bold = boldPeaks([0, 0.1, 0.5]);
    expect(bold[0]).toBe(0);
    expect(bold[2]).toBe(1);
    expect(bold[1]).toBeGreaterThan(0.2);
    expect(boldPeaks([0, 0])).toEqual([0, 0]);
  });
});
