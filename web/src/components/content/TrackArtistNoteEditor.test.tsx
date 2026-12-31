/** #2794: the artist's note in the release editor, rendered statically (the unit suite has no DOM). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TrackArtistNoteEditor, draftBasisText, noteLength } from "./TrackArtistNoteEditor";
import { testTranslator } from "../../i18n/testTranslator";

const render = (props: Partial<React.ComponentProps<typeof TrackArtistNoteEditor>> = {}) =>
  renderToStaticMarkup(
    <TrackArtistNoteEditor trackTitle="Night Swim" canEdit onSave={vi.fn()} onRemove={vi.fn()} {...props} />,
  );

describe("TrackArtistNoteEditor", () => {
  it("shows nothing to people who cannot edit the track", () => {
    expect(render({ canEdit: false, note: { text: "Hi", status: "active", updatedAt: "2026-12-01T00:00:00Z" } })).toBe("");
  });

  it("offers to add a note when there is none", () => {
    const html = render();
    expect(html).toContain("Add a note");
    expect(html).toContain('aria-label="Add your note for Night Swim"');
    expect(html).not.toContain("Remove note");
  });

  it("shows an active note with edit and remove", () => {
    const html = render({ note: { text: "Recorded in one take.", status: "active", updatedAt: "2026-12-01T00:00:00Z" } });
    expect(html).toContain("Recorded in one take.");
    expect(html).toContain("Edit note");
    expect(html).toContain("Remove note");
  });

  it("explains a note an operator removed, without showing its text", () => {
    const html = render({ note: { text: "Bad words", status: "removed", updatedAt: "2026-12-01T00:00:00Z" } });
    expect(html).not.toContain("Bad words");
    expect(html).toContain("removed after a report");
    expect(html).toContain("Add a note");
  });
});

describe("noteLength", () => {
  it("counts characters after folding whitespace, as the server does", () => {
    expect(noteLength("  a  \n b ")).toBe(3);
    expect(noteLength("🎶🎶")).toBe(2);
  });
});

describe("drafting assistant copy (#2798)", () => {
  it("says which stored facts a suggestion used", () => {
    expect(draftBasisText(["release", "measurement"], testTranslator("ArtistNote"))).toBe("your release details and the measured tempo, key and energy");
    expect(draftBasisText(["credits"], testTranslator("ArtistNote"))).toBe("your credits");
    expect(draftBasisText([], testTranslator("ArtistNote"))).toBe("the track title");
  });
});
