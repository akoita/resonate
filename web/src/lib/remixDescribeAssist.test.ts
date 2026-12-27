import { describe, expect, it } from "vitest";
import { parseRemixDescription } from "./remixDescribe";
import {
  mergeAssistedDirectives,
  REMIX_DESCRIBE_ASSIST_MAX,
  sanitizeAssistedDirectives,
} from "./remixDescribeAssist";

describe("sanitizeAssistedDirectives (#3148)", () => {
  it("maps a checked answer onto the parser's own directives", () => {
    const directives = sanitizeAssistedDirectives({
      reader: "assisted",
      directives: [
        { kind: "speed", direction: "slower", intensity: "bit", phrase: "groovy" },
        { kind: "volume", direction: "louder", part: "bass", phrase: "thumping" },
        { kind: "echo", direction: "more", phrase: "cavernous" },
        { kind: "mute", part: "drums", phrase: "beatless" },
        { kind: "only", part: "vocals", phrase: "naked" },
        { kind: "instrumental", phrase: "wordless" },
        { kind: "shape", id: "short", phrase: "tiktok" },
        { kind: "vibe", id: "lofi", phrase: "cozy" },
      ],
    });
    expect(directives).toEqual([
      { kind: "speed", direction: "slower", intensity: "bit", phrase: "groovy" },
      { kind: "stemVolume", stemType: "bass", direction: "louder", intensity: "normal", phrase: "thumping" },
      { kind: "stemEcho", stemType: null, direction: "more", intensity: "normal", phrase: "cavernous" },
      { kind: "stemMute", stemType: "drums", phrase: "beatless" },
      { kind: "only", stemType: "vocals", phrase: "naked" },
      { kind: "instrumental", phrase: "wordless" },
      { kind: "shape", id: "short", phrase: "tiktok" },
      { kind: "vibe", id: "lofi", phrase: "cozy" },
    ]);
  });

  it("drops anything outside the allowed values", () => {
    expect(
      sanitizeAssistedDirectives({
        directives: [
          { kind: "generate", phrase: "trumpet" },
          { kind: "speed", direction: "sideways", phrase: "x" },
          { kind: "speed", direction: "slower" },
          { kind: "volume", direction: "louder", phrase: "everything" },
          { kind: "mute", part: "trumpet", phrase: "x" },
          { kind: "vibe", id: "none", phrase: "x" },
          { kind: "shape", id: "endless", phrase: "x" },
          { kind: "tone", direction: "darker", intensity: "extreme", phrase: "x" },
          "slower",
          null,
        ],
      }),
    ).toEqual([{ kind: "tone", direction: "darker", intensity: "normal", phrase: "x" }]);
    for (const answer of [null, undefined, "text", [], { directives: "slower" }, {}]) {
      expect(sanitizeAssistedDirectives(answer)).toEqual([]);
    }
  });

  it("keeps a bounded number of directives", () => {
    const many = Array.from({ length: 50 }, (_, index) => ({
      kind: "speed",
      direction: "slower",
      phrase: `w${index}`,
    }));
    expect(sanitizeAssistedDirectives({ directives: many })).toHaveLength(
      REMIX_DESCRIBE_ASSIST_MAX,
    );
  });
});

describe("mergeAssistedDirectives (#3148)", () => {
  it("adds a reading only for words the device left unread", () => {
    const plan = parseRemixDescription("slower and groovy, zorglub");
    expect(plan.unrecognizedWords).toEqual(["groovy", "zorglub"]);
    const merged = mergeAssistedDirectives(plan, [
      // About a word the device already read: ignored.
      { kind: "speed", direction: "faster", intensity: "very", phrase: "slower" },
      // Reaches into a word the device read, next to an unread one: ignored.
      { kind: "speed", direction: "faster", intensity: "very", phrase: "slower and groovy" },
      { kind: "vibe", id: "club", phrase: "groovy" },
    ]);
    expect(merged.directives).toEqual([
      ...plan.directives,
      { kind: "vibe", id: "club", phrase: "groovy" },
    ]);
    // The word nobody read is still reported.
    expect(merged.unrecognizedWords).toEqual(["zorglub"]);
  });

  it("returns the device's plan untouched when the model adds nothing", () => {
    const plan = parseRemixDescription("slower and groovy");
    expect(mergeAssistedDirectives(plan, [])).toBe(plan);
    expect(
      mergeAssistedDirectives(plan, [{ kind: "vibe", id: "club", phrase: "something else" }]),
    ).toBe(plan);
    const full = parseRemixDescription("slower");
    expect(
      mergeAssistedDirectives(full, [{ kind: "vibe", id: "club", phrase: "slower" }]),
    ).toBe(full);
  });
});
