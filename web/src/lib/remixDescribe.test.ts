import { describe, expect, it } from "vitest";
import en from "../i18n/messages/en.json";
import fr from "../i18n/messages/fr.json";
import type { RemixSectionGrid } from "./api";
import {
  describeRemix,
  describeShapeLabel,
  formatSongLength,
  parseRemixDescription,
  planToEdits,
  removeDescribeChange,
  REMIX_DESCRIBE_AMOUNTS,
  REMIX_DESCRIBE_CANT_NOTES,
  withStemVolumesOf,
  REMIX_DESCRIBE_SHAPE_LABELS,
  sameDescribeEdits,
  type RemixDescribeContext,
  type RemixDescribeEdits,
  type RemixDescribeStem,
  type RemixIntentDirective,
} from "./remixDescribe";
import {
  REMIX_FX_SCHEMA_VERSION,
  remixFxMaster,
  remixFxPitch,
  type RemixFxRecipe,
} from "./remixFx";
import {
  extendedMix,
  shortEdit,
  structureEditState,
  structureTooLongReason,
} from "./remixStructure";

/** Directives without their phrase, for compact expectations. */
function kinds(text: string): Array<Omit<RemixIntentDirective, "phrase">> {
  return parseRemixDescription(text).directives.map((directive) => {
    const { phrase: _phrase, ...rest } = directive;
    void _phrase;
    return rest;
  });
}

function first(text: string): RemixIntentDirective | undefined {
  return parseRemixDescription(text).directives[0];
}


/** The diff lines without their revert targets (#2948). */
function lines(changes: ReadonlyArray<{ label: string; from: string; to: string }>) {
  return changes.map(({ label, from, to }) => ({ label, from, to }));
}

describe("parseRemixDescription (#1900)", () => {
  it("reads the headline example as tempo, space, a mute and a shape", () => {
    const plan = parseRemixDescription("slower and dreamy, no drums, make it longer");
    expect(plan.directives).toEqual([
      { kind: "speed", direction: "slower", intensity: "normal", phrase: "slower" },
      { kind: "space", direction: "more", intensity: "normal", phrase: "dreamy" },
      {
        kind: "tone",
        direction: "darker",
        intensity: "bit",
        implied: true,
        phrase: "dreamy",
      },
      { kind: "stemMute", stemType: "drums", phrase: "no drums" },
      { kind: "shape", id: "extended", phrase: "longer" },
    ]);
    expect(plan.unrecognizedWords).toEqual([]);
    expect(plan.notes).toEqual([]);
  });

  it("returns an empty plan for empty, blank or punctuation-only text", () => {
    for (const text of ["", "   ", "... !!! ,,,", "the and a"]) {
      expect(parseRemixDescription(text)).toEqual({
        directives: [],
        unrecognizedWords: [],
        notes: [],
      });
    }
    // Defensive: a non-string never throws.
    expect(parseRemixDescription(undefined as unknown as string).directives).toEqual([]);
  });

  it.each([
    ["slower", "slower"],
    ["slow", "slower"],
    ["slowed", "slower"],
    ["slow it down", "slower"],
    ["faster", "faster"],
    ["sped up", "faster"],
    ["speed it up", "faster"],
    ["quicker", "faster"],
  ])("tempo: %s", (text, direction) => {
    expect(first(text)).toMatchObject({ kind: "speed", direction, intensity: "normal" });
  });

  it("nightcore is very fast unless told otherwise", () => {
    expect(first("nightcore")).toMatchObject({ direction: "faster", intensity: "very" });
    expect(first("a bit nightcore")).toMatchObject({ intensity: "bit" });
  });

  it.each(["dreamy", "spacey", "ethereal", "airy"])(
    "space: %s adds space and implies a little darker tone",
    (word) => {
      expect(kinds(word)).toEqual([
        { kind: "space", direction: "more", intensity: "normal" },
        { kind: "tone", direction: "darker", intensity: "bit", implied: true },
      ]);
    },
  );

  it.each(["reverb", "roomy", "spacious"])("space: %s adds space only", (word) => {
    expect(kinds(word)).toEqual([{ kind: "space", direction: "more", intensity: "normal" }]);
  });

  it.each(["dry", "tight", "no reverb", "less reverb", "not dreamy"])(
    "space: %s takes it away",
    (text) => {
      expect(kinds(text)).toEqual([{ kind: "space", direction: "less", intensity: "normal" }]);
    },
  );

  it.each([
    ["dark", "darker"],
    ["moody", "darker"],
    ["muffled", "darker"],
    ["bright", "brighter"],
    ["crisp", "brighter"],
    ["not so dark", "less_dark"],
    ["too dark", "less_dark"],
    ["less bright", "less_bright"],
  ])("tone: %s", (text, direction) => {
    expect(first(text)).toMatchObject({ kind: "tone", direction });
    expect(first(text)).not.toHaveProperty("implied");
  });

  it.each([
    ["warm", "more"],
    ["vintage", "more"],
    ["tape", "more"],
    ["clean", "less"],
    ["not so warm", "less"],
  ])("warmth: %s", (text, direction) => {
    expect(first(text)).toMatchObject({ kind: "warmth", direction });
  });

  it.each([
    ["lo-fi", "lofi"],
    ["lofi", "lofi"],
    ["lo fi", "lofi"],
    ["chill", "lofi"],
    ["club", "club"],
    ["dance", "club"],
    ["party", "club"],
    ["slowed + reverb", "slowed_reverb"],
    ["no effects", "none"],
    ["without fx", "none"],
  ])("vibe: %s", (text, id) => {
    expect(kinds(text)).toEqual([{ kind: "vibe", id }]);
  });

  it.each([
    ["a bit slower", "bit"],
    ["slightly slower", "bit"],
    ["a little slower", "bit"],
    ["a touch slower", "bit"],
    ["very slow", "very"],
    ["super slow", "very"],
    ["much slower", "very"],
    ["way slower", "very"],
  ])("intensity: %s", (text, intensity) => {
    expect(first(text)).toMatchObject({ kind: "speed", intensity });
  });

  it("negation: speed back toward the original", () => {
    expect(first("not so slow")).toMatchObject({ direction: "less_slow" });
    expect(first("too fast")).toMatchObject({ direction: "less_fast" });
  });

  it.each([
    ["no drums", "drums"],
    ["without the vocals", "vocals"],
    ["don't want the bass", "bass"],
    ["mute the guitar", "guitar"],
    ["turn off the piano", "piano"],
    ["get rid of the keys", "piano"],
    ["drums off", "drums"],
    ["vocals out", "vocals"],
    ["no beat", "drums"],
    ["no singing", "vocals"],
  ])("mute: %s", (text, stemType) => {
    expect(kinds(text)).toEqual([{ kind: "stemMute", stemType }]);
  });

  it("a negation carries over and-joined parts, not past the clause", () => {
    expect(kinds("no drums and bass")).toEqual([
      { kind: "stemMute", stemType: "drums" },
      { kind: "stemMute", stemType: "bass" },
    ]);
    expect(kinds("no drums, slower")).toEqual([
      { kind: "stemMute", stemType: "drums" },
      { kind: "speed", direction: "slower", intensity: "normal" },
    ]);
    expect(kinds("no drums and slower")[1]).toMatchObject({ direction: "slower" });
    expect(kinds("no drums but bright")[1]).toMatchObject({ direction: "brighter" });
  });

  it.each([
    ["only vocals", ["vocals"]],
    ["vocals only", ["vocals"]],
    ["just the vocals", ["vocals"]],
    ["vocals alone", ["vocals"]],
    ["acapella", ["vocals"]],
    ["a cappella", ["vocals"]],
    ["just the drums and bass", ["drums", "bass"]],
  ])("only: %s", (text, types) => {
    expect(kinds(text)).toEqual(types.map((stemType) => ({ kind: "only", stemType })));
  });

  it.each(["instrumental", "karaoke", "Karaoke version!"])("instrumental: %s", (text) => {
    expect(kinds(text)).toEqual([{ kind: "instrumental" }]);
  });

  it("echo: on a named part, the vocals by default, or taken away", () => {
    const echo = (stemType: string | null, direction = "more", intensity = "normal") => ({
      kind: "stemEcho",
      stemType,
      direction,
      intensity,
    });
    expect(kinds("vocal echo")).toEqual([echo("vocals")]);
    expect(kinds("echo the vocals")).toEqual([echo("vocals")]);
    expect(kinds("echo on vocals and drums")).toEqual([echo("vocals"), echo("drums")]);
    expect(kinds("vocals with echo")).toEqual([echo("vocals")]);
    expect(kinds("add a bit of echo")).toEqual([echo(null, "more", "bit")]);
    expect(kinds("no echo")).toEqual([echo(null, "less")]);
    expect(kinds("no vocal echo")).toEqual([echo("vocals", "less")]);
    expect(kinds("too much echo")).toEqual([echo(null, "less", "very")]);
  });

  it.each([
    ["longer", "extended"],
    ["extended", "extended"],
    ["make it longer", "extended"],
    ["shorter", "short"],
    ["short", "short"],
    ["radio edit", "short"],
    ["original length", "original"],
    ["not so long", "original"],
    ["too short", "original"],
  ])("shape: %s", (text, id) => {
    expect(kinds(text)).toEqual([{ kind: "shape", id }]);
  });

  it("ignores case and punctuation", () => {
    expect(kinds("SLOWER!!! Dreamy...")).toEqual(kinds("slower dreamy"));
    expect(kinds("No-Drums; LONGER?")).toEqual(kinds("no drums, longer"));
  });

  it("keeps the words as written in each phrase", () => {
    const phrases = parseRemixDescription(
      "a bit less reverb, not so dark, without the drums, echo on the vocals",
    ).directives.map((directive) => directive.phrase);
    expect(phrases).toEqual([
      "a bit less reverb",
      "not so dark",
      "without the drums",
      "echo on the vocals",
    ]);
  });

  it("lists meaningful unknown words, never filler", () => {
    const plan = parseRemixDescription("make it slower please, with purple bananas and 3 lasers");
    expect(kinds("slower")).toEqual(
      plan.directives.map(({ phrase: _phrase, ...rest }) => {
        void _phrase;
        return rest;
      }),
    );
    expect(plan.unrecognizedWords).toEqual(["purple", "bananas", "lasers"]);
    // A part with no action is not understood either.
    expect(parseRemixDescription("the vocals").unrecognizedWords).toEqual(["vocals"]);
    // Duplicates are listed once.
    expect(parseRemixDescription("banana banana").unrecognizedWords).toEqual(["banana"]);
  });

  it("explains understood-but-unsupported asks instead of guessing", () => {
    const unvibe = parseRemixDescription("not lo-fi");
    expect(unvibe.directives).toEqual([]);
    expect(unvibe.notes[0]).toContain('"no effects"');
  });

  it("caps runaway phrasing: many directives parse in order", () => {
    expect(
      kinds("faster, brighter, warm, club, shorter").map((directive) => directive.kind),
    ).toEqual(["speed", "tone", "warmth", "vibe", "shape"]);
  });
});

// ---------------------------------------------------------------------------

const grid: RemixSectionGrid = {
  kind: "bars",
  sections: [0, 16, 32, 48].map((startSec) => ({ startSec, endSec: startSec + 16 })),
  sectionSeconds: 16,
  durationSeconds: 64,
  bpm: 120,
};

const STEMS: RemixDescribeStem[] = [
  { stemId: "vox", type: "vocals", name: "Vocals", reference: false },
  { stemId: "drm", type: "drums", name: "Drums", reference: false },
  { stemId: "bas", type: "bass", name: "Bass", reference: false },
  { stemId: "oth", type: "other", name: "Other", reference: false },
  { stemId: "ref", type: "original", name: "Original", reference: true },
];

function editsFor(
  overrides: Partial<RemixDescribeEdits> = {},
  stems: RemixDescribeStem[] = STEMS,
): RemixDescribeEdits & { title: string } {
  const stemEdits: RemixDescribeEdits["stems"] = {};
  for (const stem of stems) {
    stemEdits[stem.stemId] = { gainDb: null, muted: stem.reference, sections: null };
  }
  return { title: "Keep me", stems: stemEdits, effects: null, structure: null, ...overrides };
}

function context(
  overrides: Partial<RemixDescribeEdits> = {},
  extra: Partial<RemixDescribeContext> = {},
): RemixDescribeContext<RemixDescribeEdits & { title: string }> {
  return {
    edits: editsFor(overrides, extra.stems ?? STEMS),
    stems: STEMS,
    grid,
    ...extra,
  } as RemixDescribeContext<RemixDescribeEdits & { title: string }>;
}

function fx(master: RemixFxRecipe["master"]): RemixFxRecipe {
  return { schemaVersion: REMIX_FX_SCHEMA_VERSION, master };
}

describe("planToEdits (#1900)", () => {
  it("turns the headline example into a readable diff", () => {
    const ctx = context();
    const result = describeRemix("slower and dreamy, no drums, make it longer", ctx);
    expect(lines(result.changes)).toEqual([
      { label: "Speed", from: "1.00×", to: "0.85×" },
      { label: "Space", from: "0%", to: "40%" },
      { label: "Tone", from: "Neutral", to: "Darker 15%" },
      { label: "Drums", from: "on", to: "muted" },
      { label: "Song shape", from: "Original length", to: "Extended mix (1:04 → 1:36)" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.edits.effects).toEqual(fx({ speed: 0.85, space: 0.4, tone: -0.15 }));
    expect(result.edits.stems.drm.muted).toBe(true);
    expect(result.edits.structure).toEqual(
      extendedMix(grid, structureEditState(grid, null, {}))!.structure,
    );
    // Other fields ride along untouched.
    expect(result.edits.title).toBe("Keep me");
    // Pure: the input is not mutated.
    expect(ctx.edits.stems.drm.muted).toBe(false);
    expect(ctx.edits.effects).toBeNull();
  });

  it("maps the amount table from the defaults", () => {
    const master = (text: string) => remixFxMaster(describeRemix(text, context()).edits.effects);
    expect(REMIX_DESCRIBE_AMOUNTS.speedFactor.slower).toEqual({
      bit: 0.92,
      normal: 0.85,
      very: 0.78,
    });
    expect(master("a bit slower").speed).toBe(0.92);
    expect(master("slower").speed).toBe(0.85);
    expect(master("very slow").speed).toBe(0.78);
    expect(master("a bit faster").speed).toBe(1.07);
    expect(master("faster").speed).toBe(1.15);
    expect(master("very fast").speed).toBe(1.25);
    expect(master("a bit roomy").space).toBe(0.2);
    expect(master("roomy").space).toBe(0.4);
    expect(master("very roomy").space).toBe(0.6);
    expect(master("a bit darker").tone).toBe(-0.15);
    expect(master("darker").tone).toBe(-0.3);
    expect(master("super dark").tone).toBe(-0.45);
    expect(master("brighter").tone).toBe(0.3);
    expect(master("a bit warm").warmth).toBe(0.2);
    expect(master("warm").warmth).toBe(0.4);
    expect(master("very warm").warmth).toBe(0.6);
  });

  it("is relative to the current values and clamps to the ranges", () => {
    const slowed = context({ effects: fx({ speed: 0.85, space: 0.8, tone: -0.9 }) });
    const master = (text: string) => remixFxMaster(describeRemix(text, slowed).edits.effects);
    expect(master("slower").speed).toBe(0.75); // 0.7225 → clamped
    expect(master("very roomy").space).toBe(1);
    expect(master("darker").tone).toBe(-1);
    expect(master("not so slow").speed).toBe(1);
    expect(master("a bit less slow").speed).toBe(0.93); // halfway back
    expect(master("no reverb").space).toBe(0);
    expect(master("a bit less reverb").space).toBe(0.4);
    expect(master("not so dark").tone).toBe(0);
    // Taking away a quality that isn't there changes nothing.
    const plain = context();
    const nothing = describeRemix("not so dark, not so fast, no reverb", plain);
    expect(lines(nothing.changes)).toEqual([]);
    expect(nothing.edits).toBe(plain.edits);
  });

  it("applies the vibe first and lets explicit slider words refine it", () => {
    // Text order doesn't matter: the vibe lands first, then "faster".
    const club = describeRemix("faster, club", context());
    expect(remixFxMaster(club.edits.effects).speed).toBe(1.21); // 1.05 × 1.15
    const lofi = describeRemix("lo-fi but brighter", context());
    expect(remixFxMaster(lofi.edits.effects)).toEqual({
      speed: 0.95,
      space: 0.15,
      tone: -0.15, // −0.45 + 0.3
      warmth: 0.5,
    });
    // The last vibe named wins.
    expect(remixFxMaster(describeRemix("club, no wait, lofi", context()).edits.effects).warmth).toBe(
      0.5,
    );
    // "No effects" clears everything, stem fx included.
    const busy = context({
      effects: {
        schemaVersion: REMIX_FX_SCHEMA_VERSION,
        master: { speed: 1.2 },
        stems: { vox: { echo: 0.5 } },
      },
    });
    const cleared = describeRemix("no effects", busy);
    expect(cleared.edits.effects).toBeNull();
    expect(lines(cleared.changes)).toEqual([
      { label: "Speed", from: "1.20×", to: "1.00×" },
      { label: "Vocals echo", from: "50%", to: "0%" },
    ]);
  });

  it("an explicit tone word replaces the tone dreamy implies", () => {
    const result = describeRemix("dreamy but bright", context());
    expect(remixFxMaster(result.edits.effects)).toMatchObject({ space: 0.4, tone: 0.3 });
  });

  it("maps part words to stems by type and never touches reference stems", () => {
    const vocalType: RemixDescribeStem[] = [
      { stemId: "v1", type: "Vocal", name: "Lead Vocal", reference: false },
      { stemId: "d1", type: "drums", name: "Drums", reference: false },
      { stemId: "full", type: "original", name: "Original", reference: true },
    ];
    const ctx: RemixDescribeContext = {
      edits: {
        stems: {
          v1: { gainDb: -3, muted: false, sections: null },
          d1: { gainDb: null, muted: false, sections: null },
          // An unmuted reference (the listener is A/B-ing) stays unmuted.
          full: { gainDb: null, muted: false, sections: null },
        },
        effects: null,
        structure: null,
      },
      stems: vocalType,
      grid,
    };
    const muted = planToEdits(parseRemixDescription("no vocals"), ctx);
    expect(muted.edits.stems.v1).toEqual({ gainDb: -3, muted: true, sections: null });
    expect(lines(muted.changes)).toEqual([{ label: "Lead Vocal", from: "on", to: "muted" }]);
    for (const text of ["instrumental", "only drums", "acapella", "no effects, echo"]) {
      const result = planToEdits(parseRemixDescription(text), ctx);
      expect(result.edits.stems.full).toEqual(ctx.edits.stems.full);
      expect(result.edits.effects?.stems?.full).toBeUndefined();
    }
  });

  it("reports missing parts in plain words", () => {
    const result = describeRemix("no guitar, only piano, slower", context());
    expect(result.skipped).toEqual([
      "This track has no piano stem",
      "This track has no guitar stem",
    ]);
    // The rest still applies.
    expect(lines(result.changes)).toEqual([{ label: "Speed", from: "1.00×", to: "0.85×" }]);
  });

  it("only / acapella / instrumental reuse the one-click arrangements", () => {
    const masked = context({
      stems: {
        ...editsFor().stems,
        vox: { gainDb: 2, muted: true, sections: [true, false, true, true] },
      },
    });
    const acapella = describeRemix("vocals only", masked);
    expect(acapella.edits.stems.vox).toEqual({ gainDb: 2, muted: false, sections: null });
    expect(acapella.edits.stems.drm.muted).toBe(true);
    expect(acapella.edits.stems.bas.muted).toBe(true);
    expect(acapella.edits.stems.oth.muted).toBe(true);
    expect(lines(acapella.changes)).toEqual([
      { label: "Vocals", from: "muted", to: "on" },
      { label: "Drums", from: "on", to: "muted" },
      { label: "Bass", from: "on", to: "muted" },
      { label: "Other", from: "on", to: "muted" },
    ]);

    const rhythm = describeRemix("just the drums and bass", context());
    expect(
      Object.fromEntries(Object.entries(rhythm.edits.stems).map(([id, edit]) => [id, edit.muted])),
    ).toEqual({ vox: true, drm: false, bas: false, oth: true, ref: true });

    const karaoke = describeRemix("karaoke", context());
    expect(lines(karaoke.changes)).toEqual([{ label: "Vocals", from: "on", to: "muted" }]);

    // Other part sets keep exactly the named parts.
    const otherOnly = describeRemix("only other", context());
    expect(otherOnly.changes.map((change) => change.label)).toEqual(["Vocals", "Drums", "Bass"]);

    // The last arrangement word wins.
    expect(describeRemix("only vocals, no, instrumental", context()).edits.stems.vox.muted).toBe(
      true,
    );
  });

  it("instrumental without a vocal stem says so", () => {
    const noVocals = STEMS.filter((stem) => stem.type !== "vocals");
    const ctx = context({}, { stems: noVocals });
    const result = describeRemix("instrumental", ctx);
    expect(lines(result.changes)).toEqual([]);
    expect(result.skipped).toEqual(["This track has no vocal stem"]);
  });

  it("echo goes to the vocals by default and 'no echo' clears every part", () => {
    const added = describeRemix("add some echo", context());
    expect(added.edits.effects?.stems).toEqual({ vox: { echo: 0.4 } });
    expect(lines(added.changes)).toEqual([{ label: "Vocals echo", from: "0%", to: "40%" }]);

    const echoed = context({
      effects: {
        schemaVersion: REMIX_FX_SCHEMA_VERSION,
        stems: { vox: { echo: 0.6 }, drm: { echo: 0.2, tone: 0.3 } },
      },
    });
    const cleared = describeRemix("no echo", echoed);
    expect(cleared.edits.effects?.stems).toEqual({ drm: { tone: 0.3 } });
    expect(describeRemix("a bit less vocal echo", echoed).edits.effects?.stems?.vox).toEqual({
      echo: 0.3,
    });
    expect(describeRemix("echo on the guitar", context()).skipped).toEqual([
      "This track has no guitar stem",
    ]);
  });

  it("reshapes through the shared structure operations", () => {
    const short = describeRemix("radio edit", context());
    expect(short.edits.structure).toEqual(
      shortEdit(grid, structureEditState(grid, null, {}))!.structure,
    );
    expect(lines(short.changes)).toEqual([
      { label: "Song shape", from: "Original length", to: "Short edit (1:04 → 0:48)" },
    ]);
    // Back to the original.
    const back = describeRemix("original length", context({ structure: short.edits.structure }));
    expect(back.edits.structure).toBeNull();
    expect(lines(back.changes)[0]).toEqual({
      label: "Song shape",
      from: "Short edit",
      to: "Original length (0:48 → 1:04)",
    });
    // Asking for the shape it already has changes nothing.
    expect(lines(describeRemix("shorter", context({ structure: short.edits.structure })).changes)).toEqual(
      [],
    );
  });

  it("moves stem masks with the reshaped blocks", () => {
    const masked = context({
      stems: { ...editsFor().stems, drm: { gainDb: null, muted: false, sections: [false, true, true, true] } },
    });
    const result = describeRemix("longer", masked);
    // Extended: blocks 0,0,1,2,3,3 — section 0 is off in both of its blocks.
    expect(result.edits.stems.drm.sections).toEqual([false, false, true, true, true, true]);
  });

  it("reports the length cap when an extended mix is refused", () => {
    const tight = { ...grid, durationSeconds: 40 }; // cap 80 s < 96 s
    const result = describeRemix("longer and slower", context({}, { grid: tight }));
    expect(result.skipped).toEqual([structureTooLongReason(tight)]);
    expect(result.edits.structure).toBeNull();
    expect(result.changes.map((change) => change.label)).toEqual(["Speed"]);
  });

  it("says so when there is no section grid to reshape", () => {
    const result = describeRemix("longer", context({}, { grid: null }));
    expect(result.skipped).toEqual(["This song has no sections to reshape yet"]);
    expect(lines(result.changes)).toEqual([]);
  });

  it("is deterministic", () => {
    const text = "a bit slower, dreamy, no drums, vocal echo, radio edit";
    expect(describeRemix(text, context())).toEqual(describeRemix(text, context()));
  });

  it("returns the input edits when nothing was understood", () => {
    const ctx = context();
    const result = describeRemix("purple bananas", ctx);
    expect(result.edits).toBe(ctx.edits);
    expect(lines(result.changes)).toEqual([]);
    expect(result.plan.unrecognizedWords).toEqual(["purple", "bananas"]);
  });
});

describe("describeShapeLabel / sameDescribeEdits (#1900)", () => {
  it("formats song lengths as m:ss", () => {
    expect(formatSongLength(216)).toBe("3:36");
    expect(formatSongLength(288.4)).toBe("4:48");
    expect(formatSongLength(59.6)).toBe("1:00");
    expect(formatSongLength(-1)).toBe("0:00");
    expect(formatSongLength(Number.NaN)).toBe("0:00");
  });


  it("names the three shapes and anything else as custom", () => {
    const state = structureEditState(grid, null, {});
    expect(describeShapeLabel(grid, null)).toBe(REMIX_DESCRIBE_SHAPE_LABELS.original);
    expect(describeShapeLabel(grid, extendedMix(grid, state)!.structure)).toBe("Extended mix");
    expect(describeShapeLabel(grid, shortEdit(grid, state)!.structure)).toBe("Short edit");
    expect(
      describeShapeLabel(grid, {
        schemaVersion: "remix-structure/v1",
        blocks: [{ section: 3 }, { section: 0 }],
      }),
    ).toBe("Custom shape");
  });

  it("compares only what a description changes", () => {
    const base = editsFor();
    expect(sameDescribeEdits(base, { ...base, stems: { ...base.stems } })).toBe(true);
    const gain = { ...base, stems: { ...base.stems, vox: { ...base.stems.vox, gainDb: 4 } } };
    expect(sameDescribeEdits(base, gain)).toBe(true);
    // Volumes count once the description itself changed one (#3148).
    expect(sameDescribeEdits(base, gain, { volume: true })).toBe(false);
    const muted = { ...base, stems: { ...base.stems, vox: { ...base.stems.vox, muted: true } } };
    expect(sameDescribeEdits(base, muted)).toBe(false);
    expect(sameDescribeEdits(base, { ...base, effects: fx({ speed: 0.9 }) })).toBe(false);
  });
});

describe("Describe it keeps the tempo/key choices (#1898)", () => {
  const pitched = fx({ speed: 0.9, keepPitch: true, semitones: 2 });

  it("applies a diff without touching Keep original pitch or the key", () => {
    const result = describeRemix(
      "slower and dreamy, echo on the vocals, no drums",
      context({ effects: pitched }),
    );
    expect(result.changes.length).toBeGreaterThan(0);
    expect(remixFxPitch(result.edits.effects)).toEqual({ keepPitch: true, semitones: 2 });
    expect(result.edits.effects?.schemaVersion).toBe(REMIX_FX_SCHEMA_VERSION);
    for (const text of ["club", "a bit faster", "warm and roomy", "lo-fi but brighter"]) {
      expect(
        remixFxPitch(describeRemix(text, context({ effects: pitched })).edits.effects),
      ).toEqual({ keepPitch: true, semitones: 2 });
    }
  });

  it('"no effects" clears the sound but keeps the pitch fields', () => {
    const result = describeRemix("no effects", context({ effects: pitched }));
    expect(result.edits.effects).toEqual(fx({ keepPitch: true, semitones: 2 }));
    // A pitch-only recipe already has no effects: nothing to change.
    const pitchOnly = context({ effects: fx({ semitones: -2 }) });
    const nothing = describeRemix("no effects", pitchOnly);
    expect(lines(nothing.changes)).toEqual([]);
    expect(nothing.edits).toBe(pitchOnly.edits);
  });
});


describe("wider vocabulary (#3148)", () => {
  it("reads everyday mood words as moves of the existing controls", () => {
    // The word from the report: "heavy" used to be refused.
    expect(kinds("heavy")).toEqual([
      { kind: "tone", direction: "darker", intensity: "bit" },
      { kind: "warmth", direction: "more", intensity: "normal" },
    ]);
    expect(kinds("calm")).toEqual([
      { kind: "speed", direction: "slower", intensity: "bit" },
      { kind: "tone", direction: "darker", intensity: "bit" },
    ]);
    expect(kinds("energetic")).toEqual([
      { kind: "speed", direction: "faster", intensity: "bit" },
      { kind: "tone", direction: "brighter", intensity: "bit" },
    ]);
    expect(kinds("epic")).toEqual([{ kind: "space", direction: "more", intensity: "very" }]);
    expect(kinds("ambient")).toEqual([{ kind: "vibe", id: "dreamy" }]);
    expect(kinds("half speed")).toEqual([
      { kind: "speed", direction: "slower", intensity: "very" },
    ]);
    expect(kinds("lower the tempo")).toEqual([
      { kind: "speed", direction: "slower", intensity: "normal" },
    ]);
    for (const text of ["sad", "happy", "underwater", "gritty", "haunting", "intimate", "light"]) {
      const plan = parseRemixDescription(text);
      expect(plan.directives.length, text).toBeGreaterThan(0);
      expect(plan.unrecognizedWords, text).toEqual([]);
    }
  });

  it("lets the listener's own amount and negation win over a mood word's", () => {
    expect(kinds("very heavy")).toEqual([
      { kind: "tone", direction: "darker", intensity: "very" },
      { kind: "warmth", direction: "more", intensity: "very" },
    ]);
    expect(kinds("not so heavy")).toEqual([
      { kind: "tone", direction: "less_dark", intensity: "bit" },
      { kind: "warmth", direction: "less", intensity: "normal" },
    ]);
    expect(first("make it a bit heavier")?.phrase).toBe("a bit heavier");
  });

  it("reads part volume in the ways people say it", () => {
    const vol = (
      stemType: string,
      direction: "louder" | "quieter",
      intensity = "normal",
    ) => ({ kind: "stemVolume", stemType, direction, intensity });
    expect(kinds("more bass")).toEqual([vol("bass", "louder")]);
    expect(first("more bass")?.phrase).toBe("more bass");
    expect(kinds("louder vocals")).toEqual([vol("vocals", "louder")]);
    expect(kinds("vocals a bit louder")).toEqual([vol("vocals", "louder", "bit")]);
    expect(kinds("less drums and vocals")).toEqual([
      vol("drums", "quieter"),
      vol("vocals", "quieter"),
    ]);
    expect(kinds("too much bass")).toEqual([vol("bass", "quieter")]);
    expect(kinds("turn the drums down")).toEqual([vol("drums", "quieter")]);
    expect(kinds("bassy")).toEqual([vol("bass", "louder")]);
    // A mute and a volume in one clause stay apart.
    expect(kinds("no drums and more bass")).toEqual([
      { kind: "stemMute", stemType: "drums" },
      vol("bass", "louder"),
    ]);
    // "more reverb on the vocals" is still about reverb.
    expect(kinds("more reverb")).toEqual([
      { kind: "space", direction: "more", intensity: "normal" },
    ]);
    // "louder" with no part cannot be done from here, and says so.
    const bare = parseRemixDescription("louder");
    expect(bare.directives).toEqual([]);
    expect(bare.notes).toEqual([REMIX_DESCRIBE_CANT_NOTES.volume]);
    expect(bare.unrecognizedWords).toEqual([]);
  });

  it("says plainly what no control can do", () => {
    const style = parseRemixDescription("jazz version with a trumpet");
    expect(style.directives).toEqual([]);
    expect(style.notes).toEqual([REMIX_DESCRIBE_CANT_NOTES.style]);
    expect(style.unrecognizedWords).toEqual([]);
    // A part named with a style ask is not reported as "not understood".
    expect(parseRemixDescription("funky bass").unrecognizedWords).toEqual([]);
    const key = parseRemixDescription("lower the key");
    expect(key.directives).toEqual([]);
    expect(key.notes).toEqual([REMIX_DESCRIBE_CANT_NOTES.pitch]);
    // What it can do still applies next to what it cannot.
    expect(kinds("slower jazz")).toEqual([
      { kind: "speed", direction: "slower", intensity: "normal" },
    ]);
  });

  it("reads French, with or without accents", () => {
    expect(kinds("plus lent et rêveur, sans batterie, plus long")).toEqual(
      kinds("slower and dreamy, no drums, longer"),
    );
    expect(kinds("un peu plus sombre")).toEqual([
      { kind: "tone", direction: "darker", intensity: "bit" },
    ]);
    expect(kinds("tres lourd")).toEqual(kinds("very heavy"));
    expect(kinds("très lourd")).toEqual(kinds("very heavy"));
    expect(kinds("l'écho sur la voix")).toEqual([
      { kind: "stemEcho", stemType: "vocals", direction: "more", intensity: "normal" },
    ]);
    expect(kinds("moins de basse")).toEqual(kinds("less bass"));
    expect(kinds("voix plus forte")).toEqual(kinds("louder vocals"));
    expect(kinds("voix seule")).toEqual([{ kind: "only", stemType: "vocals" }]);
    expect(kinds("pas trop sombre")).toEqual(kinds("not too dark"));
    expect(parseRemixDescription("je voudrais un morceau plus calme").unrecognizedWords).toEqual(
      [],
    );
    // English contractions still read as before.
    expect(kinds("don't want drums")).toEqual([{ kind: "stemMute", stemType: "drums" }]);
  });

  it("every idea chip reads fully, in every language (#3148)", () => {
    for (const [locale, catalog] of [
      ["en", en],
      ["fr", fr],
    ] as const) {
      const create = catalog.Remix.create as Record<string, string>;
      const ideas = Object.keys(create).filter((key) => key.startsWith("idea"));
      expect(ideas.length).toBeGreaterThanOrEqual(8);
      for (const key of ideas) {
        const plan = parseRemixDescription(create[key]);
        expect(plan.directives.length, `${locale} ${key}`).toBeGreaterThan(0);
        expect(plan.unrecognizedWords, `${locale} ${key}`).toEqual([]);
        expect(plan.notes, `${locale} ${key}`).toEqual([]);
      }
      // The placeholder is an example that works, too.
      const example = parseRemixDescription(create.describePlaceholder.replace(/^(e\.g\.|p\. ex\.)\s*/, ""));
      expect(example.unrecognizedWords, locale).toEqual([]);
      expect(example.directives.length, locale).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("part volume in the plan (#3148)", () => {
  it("moves the part's volume by the table's step, inside its range", () => {
    const ctx = context();
    const result = describeRemix("louder vocals, a bit less drums", ctx);
    expect(lines(result.changes)).toEqual([
      { label: "Vocals volume", from: "0 dB", to: "+4 dB" },
      { label: "Drums volume", from: "0 dB", to: "\u22122 dB" },
    ]);
    expect(result.edits.stems.vox.gainDb).toBe(4);
    expect(result.edits.stems.drm.gainDb).toBe(-2);
    // Twice more hits the ceiling and stays there.
    const again = describeRemix("much louder vocals", { ...ctx, edits: result.edits });
    expect(again.edits.stems.vox.gainDb).toBe(6);
    const top = describeRemix("louder vocals", { ...ctx, edits: again.edits });
    expect(top.changes).toEqual([]);
    // A missing part is reported, not guessed.
    expect(describeRemix("more guitar", ctx).skipped).toEqual(["This track has no guitar stem"]);
  });

  it("removes a volume chip on its own, and puts volumes back on demand", () => {
    const ctx = context();
    const result = describeRemix("slower, louder vocals", ctx);
    const index = result.changes.findIndex((change) => change.target.kind === "stemGain");
    const removed = removeDescribeChange(
      { before: ctx.edits, after: result.edits, changes: result.changes },
      index,
    );
    expect(removed.edits.stems.vox.gainDb).toBeNull();
    expect(remixFxMaster(removed.edits.effects).speed).toBe(0.85);
    expect(lines(removed.changes)).toEqual([{ label: "Speed", from: "1.00×", to: "0.85×" }]);
    // The listener's own slider move survives an Undo of a description
    // that did not touch volumes.
    const moved = {
      ...result.edits,
      stems: { ...result.edits.stems, drm: { ...result.edits.stems.drm, gainDb: -9 } },
    };
    expect(withStemVolumesOf(ctx.edits, moved).stems.drm.gainDb).toBe(-9);
    expect(withStemVolumesOf(ctx.edits, moved).effects).toBe(ctx.edits.effects);
  });
});
