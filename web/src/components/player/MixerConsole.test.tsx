import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const playerState = {
  mixerVolumes: { vocals: 0.75, drums: 0.5, bass: 1, piano: 0.25, guitar: 1, other: 0 },
  setMixerVolumes: vi.fn(),
  toggleMixerMode: vi.fn(),
  isPlaying: false,
  currentTrack: {
    id: "track-1",
    title: "Manual Stem Mix",
    stems: [
      { id: "s1", type: "vocals" },
      { id: "s2", type: "drums" },
    ],
  } as { id: string; title: string; stems?: Array<{ id: string; type: string }> } | null,
};

vi.mock("../../lib/playerContext", () => ({
  usePlayer: () => playerState,
}));

import { MixerConsole } from "./MixerConsole";

describe("MixerConsole manual mixing isolation (#2977)", () => {
  beforeEach(() => {
    playerState.setMixerVolumes.mockReset();
    playerState.toggleMixerMode.mockReset();
    playerState.currentTrack = {
      id: "track-1",
      title: "Manual Stem Mix",
      stems: [
        { id: "s1", type: "vocals" },
        { id: "s2", type: "drums" },
      ],
    };
  });

  it("renders all 6 manual stem channels with their current percentages", () => {
    const html = renderToStaticMarkup(<MixerConsole />);

    expect(html).toContain("Studio Mixer");
    expect(html).toContain("Manual Stem Mix");
    for (const label of ["Vocals", "Drums", "Bass", "Piano", "Guitar", "Other"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("75%");
    expect(html).toContain("50%");
    expect(html).toContain("25%");
    expect(html).toContain("0%");
    expect(html).not.toContain("Stems not available for this track yet.");
  });

  it("renders the manual fallback notice when the track has no separated stems", () => {
    playerState.currentTrack = {
      id: "track-2",
      title: "Original Only",
      stems: [{ id: "s0", type: "original" }],
    };

    const html = renderToStaticMarkup(<MixerConsole />);
    expect(html).toContain("Stems not available for this track yet.");
    expect(html).toContain("Original audio playing instead.");
  });

  it("stays completely decoupled from Lyria RealTime and paid generation APIs", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "MixerConsole.tsx"),
      "utf8",
    );

    expect(source).not.toMatch(/useLyriaRealtime/);
    expect(source).not.toMatch(/realtime:/);
    expect(source).not.toMatch(/\/generation/);
    expect(source).not.toMatch(/credits/i);
  });
});
