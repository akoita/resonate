import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReleaseMoodsEditor, toggleMood } from "./ReleaseMoodsEditor";

const save = async () => undefined;

describe("toggleMood", () => {
  it("adds and removes a mood, in the vocabulary's order", () => {
    expect(toggleMood(["Warm"], "Chill")).toEqual(["Chill", "Warm"]);
    expect(toggleMood(["Chill", "Warm"], "Chill")).toEqual(["Warm"]);
  });

  it("keeps a mood from before the vocabulary changed", () => {
    expect(toggleMood(["Dreamy"], "Zen")).toEqual(["Zen", "Dreamy"]);
  });
});

describe("ReleaseMoodsEditor", () => {
  it("shows listeners the chosen moods as plain tags, and nothing when none is set", () => {
    const html = renderToStaticMarkup(<ReleaseMoodsEditor moods={["Chill", "Late Night"]} canEdit={false} />);
    expect(html).toContain(">Chill</li>");
    expect(html).toContain(">Late Night</li>");
    expect(html).not.toMatch(/<button/);
    expect(renderToStaticMarkup(<ReleaseMoodsEditor moods={[]} canEdit={false} />)).toBe("");
  });

  it("gives the release team every mood as a button that says whether it is on", () => {
    const html = renderToStaticMarkup(<ReleaseMoodsEditor moods={["Chill"]} canEdit onChange={save} />);
    expect(html).toContain("Moods help listeners and the AI DJ find this release");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Chill</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Zen</);
    expect(html.match(/<button/g)).toHaveLength(8);
  });
});
