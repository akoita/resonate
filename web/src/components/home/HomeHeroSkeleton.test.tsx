/**
 * Home hero loading state (#1869): the skeleton makes no claims and offers no
 * actions.
 */
import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HomeHeroSkeleton } from "./HomeHeroSkeleton";

/** Visible text only: tags stripped, entities for apostrophes decoded. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

describe("HomeHeroSkeleton", () => {
  const html = renderToStaticMarkup(<HomeHeroSkeleton />);

  it("reserves the approved hero frame while busy", () => {
    expect(html).toMatch(/^<div class="ng-hero ng-hero--loading"/);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('class="ng-hero__motif"');
  });

  it("makes no text claims and offers no rail, image or CTAs", () => {
    expect(textOf(html)).toBe("");
    expect(html).not.toMatch(/<a\b|<button\b|<img\b/);
    expect(html).not.toContain("ng-hero__campaign-rail");
  });
});
