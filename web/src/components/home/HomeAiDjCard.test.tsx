/**
 * Home's AI DJ card (#2746): a short entry to the AI DJ page, with Moments
 * starters that open the page with that starter chosen.
 */
import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HomeAiDjCard from "./HomeAiDjCard";
import { SESSION_PRESETS } from "../agent/sessionPresetData";

describe("HomeAiDjCard", () => {
  const html = renderToStaticMarkup(<HomeAiDjCard />);

  it("links to the AI DJ page", () => {
    expect(html).toMatch(/<a[^>]*href="\/dj"[^>]*>Open AI DJ<\/a>/);
  });

  it("offers Moments starters that open the page with that starter", () => {
    const moments = SESSION_PRESETS.filter((preset) => preset.group === "mood");
    expect(moments.length).toBeGreaterThan(0);
    for (const preset of moments.slice(0, 6)) {
      expect(html).toContain(`href="/dj?starter=${encodeURIComponent(preset.intent)}"`);
    }
  });

  it("offers no Sounds starters, which depend on the catalog", () => {
    const sound = SESSION_PRESETS.find((preset) => preset.group === "genre");
    if (sound) expect(html).not.toContain(`starter=${encodeURIComponent(sound.intent)}"`);
  });
});
