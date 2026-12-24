import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DjRequestsPanel, djRequestLabel } from "./DjRequestsPanel";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("ArtistAnalytics");

const row = {
  genreFamily: "ambient-lofi",
  genreFamilyLabel: "Ambient / Lo-fi",
  mood: "Zen",
  energy: "low" as const,
  tempoBand: "slow" as const,
  vocals: false,
  listeners: 6,
  requests: 9,
  nothingFits: 4,
};

describe("What listeners asked the DJ for (#2797)", () => {
  it("names each combination in plain words", () => {
    expect(djRequestLabel(row, t)).toBe("Ambient / Lo-fi · Zen · low energy · slow tempo");
    expect(djRequestLabel({ ...row, genreFamilyLabel: null, mood: null, energy: null, tempoBand: null, vocals: true }, t))
      .toBe("Vocals or instrumentals");
  });

  it("shows counts and how often nothing fit, with what is counted", () => {
    const html = renderToStaticMarkup(
      <DjRequestsPanel state={{ status: "ready", minimumListeners: 3, windowDays: 28, rows: [row] }} />,
    );
    expect(html).toContain("What listeners asked the DJ for");
    expect(html).toContain("6 listeners asked; nothing in the catalog fit 4 times");
    expect(html).toContain("Nothing a listener typed is kept or shown");
    expect(html).toContain("at least 3 different listeners");
  });

  it("has an empty state when there is not enough data", () => {
    const html = renderToStaticMarkup(
      <DjRequestsPanel state={{ status: "thin_data", minimumListeners: 3, windowDays: 28, rows: [] }} />,
    );
    expect(html).toContain("Not enough requests yet");
    expect(renderToStaticMarkup(<DjRequestsPanel />)).toBe("");
  });
});
