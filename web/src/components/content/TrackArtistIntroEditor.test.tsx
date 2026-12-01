/** #2795: the intro editor in the release editor, rendered statically (the unit suite has no DOM). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TrackArtistIntroEditor } from "./TrackArtistIntroEditor";

const render = (props: Partial<React.ComponentProps<typeof TrackArtistIntroEditor>> = {}) =>
  renderToStaticMarkup(
    <TrackArtistIntroEditor
      trackTitle="Night Swim"
      canEdit
      onSave={vi.fn()}
      onRemove={vi.fn()}
      loadSaved={vi.fn()}
      {...props}
    />,
  );

describe("TrackArtistIntroEditor", () => {
  it("shows nothing to people who cannot edit the track", () => {
    expect(render({ canEdit: false })).toBe("");
  });

  it("offers to record an intro when there is none", () => {
    const html = render();
    expect(html).toContain("Record an intro");
    expect(html).not.toContain("Remove intro");
  });

  it("shows a saved intro with listen, replace and remove", () => {
    const html = render({ intro: { status: "active", durationMs: 8_000, updatedAt: "2026-12-01T00:00:00Z" } });
    expect(html).toContain("Intro in your voice · 0:08");
    expect(html).toContain("Listen");
    expect(html).toContain("Replace intro");
    expect(html).toContain("Remove intro");
  });

  it("explains an intro an operator removed", () => {
    const html = render({ intro: { status: "removed", durationMs: 8_000, updatedAt: "2026-12-01T00:00:00Z" } });
    expect(html).toContain("removed after a report");
    expect(html).not.toContain("Intro in your voice");
  });
});
