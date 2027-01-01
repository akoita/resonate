import { describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BEAT_PRESETS,
  defaultBeat,
  type RemixBeatRecipe,
} from "../../lib/remixBeat";
import { REMIX_PROMPT_PRESETS } from "../../lib/remixPromptPresets";
import { REMIX_RECIPES } from "../../lib/remixRecipes";
import { REMIX_AI_INTENTS } from "../../lib/remixIntent";
import { REMIX_FX_SCHEMA_VERSION, REMIX_VIBES } from "../../lib/remixFx";
import {
  identityBlocks,
  structureEditState,
  type RemixStructureBlock,
} from "../../lib/remixStructure";
import type { RemixSectionGrid } from "../../lib/api";
import {
  parseRemixDescription,
  removeDescribeChange,
  revertDescribeChange,
  type RemixDescribeContext,
} from "../../lib/remixDescribe";
import {
  BEAT_NEEDS_TEMPO_NOTE,
  beatAfterPreset,
  BeatMakerView,
  type BeatMakerViewProps,
  formatBeatGroove,
} from "./RemixBeatMaker";
import {
  DESCRIBE_APPLIED_NOTE,
  DESCRIBE_IDEA_KEYS,
  DESCRIBE_PRIVACY_NOTE,
  DescribeRemixView,
  describeProposal,
  type DescribeRemixViewProps,
} from "./RemixDescribe";
import {
  formatSongLength,
  primaryActionable,
  primaryClickHandler,
  REMIX_STUDIO_LOCKED_NOTE,
  RemixCreatePanel,
  CARD_UNCHANGED,
  createCardSummaries,
  STEM_MIX_FREE_NOTE,
  EXPERIMENTAL_AI_LABEL,
  EXPERIMENTAL_AI_NOTE,
  PARTS_RENDER_NOTE,
  switchCreateSide,
  type RemixCreatePanelProps,
} from "./RemixCreatePanel";
import { structureShapeOptions, structureShapeResult } from "./RemixShapeSection";
import {
  KEEP_PITCH_HINT,
  KEY_HIGHEST_TITLE,
  KEY_LOWEST_TITLE,
  TEMPO_KEY_FAILED_NOTE,
  tempoKeyPreparingLabel,
  TempoKeyView,
  type TempoKeyViewProps,
} from "./RemixTempoKey";

const noop = () => undefined;

/** The opening tag of the first button carrying `className`. */
function buttonTag(html: string, className: string): string {
  const match = html.match(new RegExp(`<button[^>]*${className}[^>]*>`));
  return match?.[0] ?? "";
}

function props(overrides: Partial<RemixCreatePanelProps> = {}): RemixCreatePanelProps {
  return {
    intent: "mix",
    onIntentChange: noop,
    prompt: "",
    onPromptChange: noop,
    presets: [],
    activePresetLabel: null,
    replaceStemOptions: [
      { stemId: "stem-vox", name: "Vocals" },
      { stemId: "stem-drums", name: "Drums" },
    ],
    replaceStemId: null,
    onReplaceStemChange: noop,
    recipes: [...REMIX_RECIPES],
    onApplyRecipe: noop,
    effects: null,
    onApplyVibe: noop,
    onMasterFxChange: noop,
    primary: {
      label: "Render mix",
      enabled: true,
      reason: null,
      busy: false,
      onClick: noop,
    },
    creditMeter: <div className="test-credit-meter">credits</div>,
    attribution: <p className="test-attribution">Powered by</p>,
    locked: false,
    ...overrides,
  };
}

function render(overrides: Partial<RemixCreatePanelProps> = {}): string {
  return renderToStaticMarkup(<RemixCreatePanel {...props(overrides)} />);
}

describe("RemixCreatePanel — Mix stems", () => {
  it("shows the switch with Mix stems active, the free note and recipes", () => {
    const html = render();
    expect(html).toMatch(/aria-pressed="true"[^>]*remix-create-switch-mix/);
    expect(html).toMatch(/aria-pressed="false"[^>]*remix-create-switch-ai/);
    expect(html).toContain(STEM_MIX_FREE_NOTE);
    for (const recipe of REMIX_RECIPES) {
      expect(html).toContain(recipe.label.replaceAll("&", "&amp;"));
    }
    expect(html).toContain("One-click arrangements");
  });

  it("does not render AI-only controls", () => {
    const html = render();
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Uses generation credits");
    expect(html).not.toContain("test-credit-meter");
    expect(html).not.toContain("test-attribution");
  });

  it("omits the recipe block when no recipe applies", () => {
    const html = render({ recipes: [] });
    expect(html).not.toContain("One-click arrangements");
    expect(html).toContain(STEM_MIX_FREE_NOTE);
  });
});

describe("RemixCreatePanel — Add a part first (#1901)", () => {
  const partsModel: NonNullable<RemixCreatePanelProps["parts"]> = {
    role: "bass",
    bars: 4,
    style: "",
    onRoleChange: noop,
    onBarsChange: noop,
    onStyleChange: noop,
    bpm: 120,
    credits: { balanceCents: 70, priceCentsPer30s: 10 },
    creditRequest: "idle",
    onRequestCredits: noop,
    unavailableReason: null,
    generating: false,
    error: null,
    onGenerate: noop,
    takes: [],
    parts: [],
    inUseTakeIds: new Set(),
    targetPartId: null,
    onClearTarget: noop,
    auditionTakeId: null,
    auditionLoadingTakeId: null,
    onAudition: noop,
    onUseTake: noop,
    onDeleteTake: noop,
    takePeaks: () => null,
  };
  const withParts = (overrides: Partial<RemixCreatePanelProps> = {}) =>
    render({ parts: partsModel, onAiSideChange: noop, aiSide: true, ...overrides });

  it("opens the Add AI side on Add a part, with the whole-track intents folded away", () => {
    const html = withParts();
    expect(html).toMatch(/aria-pressed="true"[^>]*remix-create-switch-ai/);
    expect(html).toContain("Add a part");
    expect(html).toContain("Generate 3 takes");
    expect(html).toContain("3 takes · 30¢ · you have 70¢");
    expect(html).toContain(EXPERIMENTAL_AI_LABEL);
    expect(html).toMatch(/aria-expanded="false"[^>]*remix-experimental-toggle/);
    expect(html).not.toContain('aria-label="AI intent"');
    // The free mix render (AI parts included) stays the panel's action.
    expect(html).toContain(PARTS_RENDER_NOTE);
    expect(html).toMatch(/remix-generate-btn[^>]*>Render mix</);
  });

  it("stays on Mix stems until the switch is pressed", () => {
    const html = withParts({ aiSide: false });
    expect(html).toMatch(/aria-pressed="true"[^>]*remix-create-switch-mix/);
    expect(html).not.toContain("Generate 3 takes");
  });

  it("opens the disclosure with a saved whole-track intent selected", () => {
    const html = withParts({
      aiSide: false,
      intent: "replace_stem",
      primary: { label: "Generate AI draft", enabled: true, reason: null, busy: false, onClick: noop },
    });
    expect(html).toMatch(/aria-pressed="true"[^>]*remix-create-switch-ai/);
    expect(html).toMatch(/aria-expanded="true"[^>]*remix-experimental-toggle/);
    expect(html).toContain(EXPERIMENTAL_AI_NOTE);
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="replace_stem"/);
    // The whole-track Generate lives inside the disclosure.
    const body = html.slice(html.indexOf("remix-experimental-body"));
    expect(body).toContain("Generate AI draft");
    expect(html.indexOf("Add a part")).toBeLessThan(html.indexOf("remix-experimental-body"));
  });

  it("switches sides without touching the saved mode, except to leave a whole-track intent", () => {
    const onIntentChange = vi.fn();
    const onAiSideChange = vi.fn();
    switchCreateSide("ai", "mix", { onIntentChange, onAiSideChange });
    expect(onAiSideChange).toHaveBeenLastCalledWith(true);
    expect(onIntentChange).not.toHaveBeenCalled();
    switchCreateSide("mix", "mix", { onIntentChange, onAiSideChange });
    expect(onAiSideChange).toHaveBeenLastCalledWith(false);
    expect(onIntentChange).not.toHaveBeenCalled();
    switchCreateSide("mix", "extend", { onIntentChange, onAiSideChange });
    expect(onIntentChange).toHaveBeenCalledWith("mix");
    // Without the part flow, the switch picks an intent as before.
    const legacy = vi.fn();
    switchCreateSide("ai", "mix", { onIntentChange: legacy });
    expect(legacy).toHaveBeenCalledWith("reimagine");
  });
});

describe("RemixCreatePanel — Add AI", () => {
  it("renders the intents as a radio group with the active one checked", () => {
    const html = render({ intent: "add_part" });
    expect(html).toMatch(/aria-pressed="true"[^>]*remix-create-switch-ai/);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Reimagine the track");
    expect(html).toContain("Add a layer to the whole track");
    expect(html).toContain("Replace a stem");
    expect(html).toContain("Extend the track");
    const checked = html.match(/<input[^>]*checked=""[^>]*>/g) ?? [];
    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain('value="add_part"');
    expect(html).toContain(
      "The AI generates one new layer across the whole song that sits on top of your arranged stems.",
    );
    expect(html).not.toContain(STEM_MIX_FREE_NOTE);
  });

  it("shows the prompt textarea, presets, credit meter and attribution", () => {
    const html = render({
      intent: "reimagine",
      prompt: REMIX_PROMPT_PRESETS.variation[1].prompt,
      presets: REMIX_PROMPT_PRESETS.variation,
      activePresetLabel: "Club remix",
    });
    expect(html).toContain("<textarea");
    expect(html).toContain('aria-label="Prompt presets"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Club remix</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Lo-fi chill</);
    expect(html).toContain("test-credit-meter");
    expect(html).toContain("test-attribution");
  });

  it("shows the stem picker only for replace_stem", () => {
    expect(render({ intent: "reimagine" })).not.toContain("<select");
    expect(render({ intent: "extend" })).not.toContain("<select");
    const html = render({ intent: "replace_stem", replaceStemId: "stem-drums" });
    expect(html).toContain("<select");
    expect(html).toContain("Stem to replace");
    expect(html).toContain("Choose stem…");
    expect(html).toMatch(/<option value="stem-drums" selected="">Drums<\/option>/);
  });

  it("shows exactly one intent description — the selected one — as helper text", () => {
    for (const selected of REMIX_AI_INTENTS) {
      const html = render({ intent: selected.intent });
      const shown = REMIX_AI_INTENTS.filter((entry) =>
        html.includes(entry.description.replaceAll("'", "&#x27;")),
      );
      expect(shown.map((entry) => entry.intent)).toEqual([selected.intent]);
      expect(html.match(/remix-intent-description/g) ?? []).toHaveLength(1);
      // The radiogroup points at the helper text.
      const describedBy = html.match(
        /role="radiogroup"[^>]*aria-describedby="([^"]+)"/,
      )?.[1];
      expect(describedBy).toBeTruthy();
      expect(html).toContain(`id="${describedBy}"`);
      expect(html).toMatch(
        new RegExp(`id="${describedBy}"[^>]*>${selected.description.replaceAll("'", "&#x27;")}<`),
      );
    }
  });

  it("renders each intent as a compact label-only line", () => {
    const html = render({ intent: "reimagine" });
    const labels = html.match(/<label[^>]*remix-intent remix-intent-[^>]*>/g) ?? [];
    expect(labels).toHaveLength(4);
    for (const label of labels) expect(label).toContain("min-h-9");
    expect(html).toMatch(/remix-intent-reimagine[^"]*border-ds-primary\/60/);
  });

  it("leaves the price to the credit meter (no standalone price line)", () => {
    const html = render({ intent: "extend" });
    expect(html).not.toContain("Uses generation credits");
    expect(html).not.toContain("remix-create-price");
  });
});

describe("RemixCreatePanel — primary action", () => {
  it("renders an enabled primary without aria-disabled", () => {
    const html = render();
    expect(html).toMatch(/<button[^>]*remix-generate-btn[^>]*>Render mix<\/button>/);
    expect(buttonTag(html, "remix-generate-btn")).not.toContain("aria-disabled");
  });

  it("marks a disabled primary aria-disabled and shows its reason", () => {
    const reason = "Write a prompt first — generation follows your direction.";
    const html = render({
      intent: "reimagine",
      primary: { label: "Generate AI draft", enabled: false, reason, busy: false, onClick: noop },
    });
    expect(buttonTag(html, "remix-generate-btn")).toContain('aria-disabled="true"');
    expect(html).toContain(reason);
    // aria-disabled, not a dead native-disabled button.
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*remix-generate-btn/);
  });

  it("never runs the action while disabled, busy or locked", () => {
    const onClick = vi.fn();
    const preventDefault = vi.fn();
    const base = { label: "Go", enabled: true, reason: null, busy: false, onClick };

    primaryClickHandler({ ...base, enabled: false }, false)({ preventDefault });
    primaryClickHandler({ ...base, busy: true }, false)({ preventDefault });
    primaryClickHandler(base, true)({ preventDefault });
    expect(onClick).not.toHaveBeenCalled();
    expect(preventDefault).toHaveBeenCalledTimes(3);

    primaryClickHandler(base, false)({ preventDefault });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(primaryActionable(base, false)).toBe(true);
  });
});

describe("RemixCreatePanel — locked", () => {
  it("disables every control and explains the lock", () => {
    const html = render({ intent: "replace_stem", locked: true });
    expect(html).toContain(REMIX_STUDIO_LOCKED_NOTE);
    expect(buttonTag(html, "remix-generate-btn")).toContain('aria-disabled="true"');
    expect(html).toMatch(/<textarea[^>]*disabled=""/);
    expect(html).toMatch(/<select[^>]*disabled=""/);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(4);
    for (const radio of radios) expect(radio).toContain('disabled=""');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*remix-create-switch-mix/);
  });

  it("disables recipes when locked", () => {
    const html = render({ locked: true });
    const recipes = html.match(/<button[^>]*remix-recipe-btn[^>]*>/g) ?? [];
    expect(recipes.length).toBeGreaterThan(0);
    for (const recipe of recipes) expect(recipe).toContain('disabled=""');
  });
});

describe("RemixCreatePanel — Vibe (#1897)", () => {
  it("shows the vibe starters above the arrangements, No effects active by default", () => {
    const html = render();
    for (const vibe of REMIX_VIBES) {
      expect(html).toContain(vibe.label);
    }
    expect(html.indexOf("remix-vibe")).toBeLessThan(
      html.indexOf("One-click arrangements"),
    );
    expect(buttonTag(html, "remix-vibe-none")).toContain(
      'aria-pressed="true"',
    );
    expect(buttonTag(html, "remix-vibe-lofi")).toContain('aria-pressed="false"');
  });

  it("shows the four plain-language master controls", () => {
    const html = render();
    for (const label of [
      "Speed",
      "Space",
      "Tone",
      "Warmth",
      "Slowed",
      "Sped up",
      "Dry",
      "Roomy",
      "Darker",
      "Brighter",
      "Clean",
      "Warm",
    ]) {
      expect(html).toContain(`>${label}<`);
    }
    expect(html).toMatch(/type="range" min="0.75" max="1.25" step="0.01"/);
    expect(html).toContain('aria-valuetext="1.00×"');
  });

  it("marks the active vibe when the controls match it exactly", () => {
    const slowed = render({
      effects: {
        schemaVersion: REMIX_FX_SCHEMA_VERSION,
        master: { speed: 0.85, space: 0.45, tone: -0.15 },
      },
    });
    expect(buttonTag(slowed, "remix-vibe-slowed_reverb")).toContain(
      'aria-pressed="true"',
    );
    expect(slowed).toContain('aria-valuetext="0.85×"');
    expect(slowed).toContain('aria-valuetext="45%"');
    expect(slowed).toContain('aria-valuetext="Darker 15%"');

    const custom = render({
      effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: { speed: 0.86 } },
    });
    expect(custom).not.toMatch(/aria-pressed="true"[^>]*remix-vibe-btn/);
    expect(custom).toContain(">Custom<");
  });

  it("locks the vibe controls on a published remix", () => {
    const html = render({ locked: true });
    expect(buttonTag(html, "remix-vibe-dreamy")).toContain('disabled=""');
    expect(countRanges(html, true)).toBe(4);
  });

  it("is not part of the AI side", () => {
    expect(render({ intent: "reimagine" })).not.toContain("remix-vibe");
  });
});

function countRanges(html: string, disabled: boolean): number {
  const ranges = html.match(/<input[^>]*type="range"[^>]*>/g) ?? [];
  return ranges.filter((tag) => tag.includes('disabled=""') === disabled).length;
}

describe("RemixCreatePanel — Song length & shape (#1899)", () => {
  // Four 16 s sections: 1:04, no pickup.
  const grid: RemixSectionGrid = {
    kind: "bars",
    sections: [0, 16, 32, 48].map((startSec) => ({ startSec, endSec: startSec + 16 })),
    sectionSeconds: 16,
    durationSeconds: 64,
    bpm: 120,
  };
  const stateFor = (blocks: RemixStructureBlock[] | null) =>
    structureEditState(grid, blocks ? { blocks } : null, {});

  it("offers three shapes with the length change spelled out", () => {
    const options = structureShapeOptions(grid, stateFor(null));
    expect(options.map((option) => option.label)).toEqual([
      "Original length",
      "Extended mix",
      "Short edit",
    ]);
    expect(options[0]).toMatchObject({ pressed: true, lengthLabel: "1:04" });
    // Extended: 0,0,1,2,3,3 = 96 s. Short: ceil(0.6 × 4) = 3 sections.
    expect(options[1]).toMatchObject({ pressed: false, lengthLabel: "1:04 → 1:36" });
    expect(options[2]).toMatchObject({ pressed: false, lengthLabel: "1:04 → 0:48" });
    expect(options[1].description).toBe("Longer intro and outro — handy for DJs");
    expect(options[2].description).toBe("About a third shorter, fades out");
  });

  it("presses the shape the structure already has", () => {
    const short = structureShapeResult(grid, stateFor(null), "short")!;
    const options = structureShapeOptions(grid, stateFor(short.blocks));
    expect(options.map((option) => option.pressed)).toEqual([false, false, true]);
    expect(options[0].lengthLabel).toBe("0:48 → 1:04");
    // Re-pressing an applied shape changes nothing.
    expect(structureShapeResult(grid, stateFor(short.blocks), "short")).toBeNull();
    expect(structureShapeResult(grid, stateFor(null), "original")).toBeNull();
  });

  it("disables the extended mix past the length cap, saying why", () => {
    const tight = { ...grid, durationSeconds: 40 }; // cap 80 s < 96 s
    const options = structureShapeOptions(
      tight,
      structureEditState(tight, null, {}),
    );
    expect(options[1]).toMatchObject({
      enabled: false,
      reason: "That would make the remix more than twice as long as the original.",
      lengthLabel: null,
    });
  });

  it("renders the section between Vibe and One-click arrangements", () => {
    const html = render({
      structureOptions: structureShapeOptions(grid, stateFor(null)),
      onApplyStructure: noop,
    });
    expect(html).toContain("Song length &amp; shape");
    expect(html.indexOf("remix-vibe-controls")).toBeLessThan(
      html.indexOf("remix-structure-shapes"),
    );
    expect(html.indexOf("remix-structure-shapes")).toBeLessThan(
      html.indexOf("One-click arrangements"),
    );
    expect(buttonTag(html, "remix-structure-shape-original")).toContain(
      'aria-pressed="true"',
    );
    expect(buttonTag(html, "remix-structure-shape-extended")).toContain(
      'aria-pressed="false"',
    );
    expect(html).toContain("1:04 → 1:36");
    expect(html).toContain("Longer intro and outro — handy for DJs");
    expect(buttonTag(html, "remix-structure-shape-short")).not.toContain('disabled=""');
  });

  it("locks the shapes on a published remix and hides them without a grid", () => {
    const locked = render({
      structureOptions: structureShapeOptions(grid, stateFor(identityBlocks(4))),
      onApplyStructure: noop,
      locked: true,
    });
    for (const id of ["original", "extended", "short"]) {
      expect(buttonTag(locked, `remix-structure-shape-${id}`)).toContain('disabled=""');
    }
    expect(render({ structureOptions: [], onApplyStructure: noop })).not.toContain(
      "remix-structure-shapes",
    );
    expect(render()).not.toContain("Song length");
    expect(render({ intent: "reimagine" })).not.toContain("remix-structure-shapes");
  });

  it("formats song lengths as m:ss", () => {
    expect(formatSongLength(216)).toBe("3:36");
    expect(formatSongLength(288.4)).toBe("4:48");
    expect(formatSongLength(-1)).toBe("0:00");
  });
});

describe("RemixCreatePanel — Describe it (#1900)", () => {
  const grid: RemixSectionGrid = {
    kind: "bars",
    sections: [0, 16, 32, 48].map((startSec) => ({ startSec, endSec: startSec + 16 })),
    sectionSeconds: 16,
    durationSeconds: 64,
    bpm: 120,
  };
  const describeContext: RemixDescribeContext = {
    edits: {
      stems: {
        "stem-vox": { gainDb: null, muted: false, sections: null },
        "stem-drums": { gainDb: null, muted: false, sections: null },
      },
      effects: null,
      structure: null,
    },
    stems: [
      { stemId: "stem-vox", type: "vocals", name: "Vocals", reference: false },
      { stemId: "stem-drums", type: "drums", name: "Drums", reference: false },
    ],
    grid,
  };
  const proposalFor = (text: string) =>
    describeProposal(parseRemixDescription(text), describeContext);
  const view = (overrides: Partial<DescribeRemixViewProps> = {}) =>
    renderToStaticMarkup(
      <DescribeRemixView
        text=""
        onTextChange={noop}
        onSubmit={noop}
        result={null}
        liveChanges={[]}
        onRemoveChange={noop}
        onUndo={noop}
        onDismiss={noop}
        locked={false}
        {...overrides}
      />,
    );

  it("renders the box at the top of Mix stems, above the Vibe", () => {
    const html = render({ describeContext, onApplyEdits: noop });
    expect(html).toContain("Say how it should sound");
    expect(html).toContain('placeholder="e.g. slower and dreamy, no drums, more bass"');
    // What the box can change, said before the first try (#3148).
    expect(html).toContain("Changes speed, space, tone, warmth, parts and length.");
    // A tappable idea per key, so the box shows what it can do.
    expect(html.match(/remix-describe-idea"/g)).toHaveLength(DESCRIBE_IDEA_KEYS.length);
    expect(html).toMatch(/<ul aria-label="Ideas to try"/);
    expect(html).toContain(">More bass</button>");
    expect(html).toMatch(/<input[^>]*maxLength="200"[^>]*remix-describe-input/);
    expect(html).toContain('aria-live="polite" class="remix-describe-proposal"');
    // Honest about where the words go, and tied to the input.
    expect(html).toContain(DESCRIBE_PRIVACY_NOTE);
    const privacyId = html.match(/id="([^"]*)" class="[^"]*remix-describe-privacy/)?.[1];
    expect(privacyId).toBeTruthy();
    expect(html).toMatch(
      new RegExp(`<input[^>]*aria-describedby="${privacyId}"[^>]*remix-describe-input`),
    );
    expect(html.indexOf("remix-describe")).toBeLessThan(html.indexOf("remix-vibe"));
    // One live step (#2948): no separate preview.
    expect(html).not.toContain("Preview changes");
    expect(html).not.toContain("remix-describe-changes");
    // Empty input: Try it waits for words.
    expect(buttonTag(html, "remix-describe-submit")).toContain('disabled=""');
    expect(buttonTag(html, "remix-describe-submit")).toContain('type="submit"');
  });

  it("is hidden without a context and on the Add AI side", () => {
    expect(render()).not.toContain("remix-describe");
    expect(render({ describeContext })).not.toContain("remix-describe");
    expect(
      render({ intent: "reimagine", describeContext, onApplyEdits: noop }),
    ).not.toContain("remix-describe");
  });

  it("shows applied changes as removable chips with Undo all (#2948)", () => {
    const proposal = proposalFor("slower, no drums, no guitar, purple");
    expect(proposal.understood).toBe(true);
    const html = view({
      text: "slower, no drums, no guitar, purple",
      result: proposal,
      liveChanges: proposal.changes,
    });
    expect(html).toContain(DESCRIBE_APPLIED_NOTE.replaceAll("'", "&#x27;"));
    expect(html).toMatch(/Speed<\/span>.*1\.00×.*→.*0\.85×/);
    expect(html).toMatch(/Drums<\/span>.*on.*→.*muted/);
    expect(html).toContain('aria-label="Remove Speed change"');
    expect(html).toContain('aria-label="Remove Drums change"');
    expect(html).toContain("This track has no guitar stem");
    expect(html).toContain("Not understood: purple");
    expect(buttonTag(html, "remix-describe-undo")).not.toContain('disabled=""');
    // The shape chip carries the length change.
    const longer = proposalFor("longer");
    expect(view({ result: longer, liveChanges: longer.changes })).toMatch(
      /Song shape<\/span>.*Original length.*→.*Extended mix \(1:04 → 1:36\)/,
    );
  });

  it("says when nothing was understood", () => {
    const proposal = proposalFor("purple bananas");
    expect(proposal.understood).toBe(false);
    const html = view({ text: "purple bananas", result: proposal });
    // The unknown words are named, with what to try instead (#3148).
    expect(html).toContain("I don&#x27;t know &quot;purple&quot;, &quot;bananas&quot; yet.");
    expect(html).toContain("Try words about speed, space, tone, warmth, parts or length.");
    expect(view({ text: "purple", result: proposalFor("purple"), onIdea: noop })).toContain(
      "Tap an idea above",
    );
    expect(html).not.toContain("remix-describe-changes");
    expect(html).not.toContain("Not understood:");
    expect(html).toContain("remix-describe-dismiss");
  });

  it("says when there is nothing to change", () => {
    const html = view({ text: "not so dark", result: proposalFor("not so dark") });
    expect(html).toContain("Nothing to change — it already sounds like that.");
    expect(html).not.toContain("remix-describe-undo");
    const missing = view({ text: "no guitar", result: proposalFor("no guitar") });
    // The reason stands in the box, in place of a bare "Nothing to change."
    expect(missing).not.toContain("Nothing to change.");
    expect(missing).toMatch(/remix-describe-nothing">.*This track has no guitar stem/);
    expect(missing.match(/This track has no guitar stem/g)).toHaveLength(1);
    // Asks no control can do explain themselves (#3148).
    const style = view({ text: "make it jazz", result: proposalFor("make it jazz") });
    expect(style).toContain("I can&#x27;t change the style or add an instrument from here.");
    expect(style).not.toContain("remix-describe-not-understood");
  });

  it("turns a part up or down as a removable chip (#3148)", () => {
    const proposal = proposalFor("less drums, louder vocals");
    const html = view({ result: proposal, liveChanges: proposal.changes });
    expect(html).toMatch(/Vocals volume<\/span>.*0 dB.*→.*\+4 dB/);
    expect(html).toMatch(/Drums volume<\/span>.*0 dB.*→.*−4 dB/);
    expect(html).toContain('aria-label="Remove Drums volume change"');
  });

  it("says where the words go: the device, or a model when that reader is on (#3148)", () => {
    const device = view();
    expect(device).toContain(DESCRIBE_PRIVACY_NOTE);
    expect(device).not.toContain("AI model");
    const assisted = view({ assisted: true });
    expect(assisted).not.toContain(DESCRIBE_PRIVACY_NOTE);
    expect(assisted).toContain(
      "A sentence your device can&#x27;t fully read is sent to an AI model to be read. Nothing is kept.",
    );
    // While a reading is in flight the box waits.
    const reading = view({ text: "groovy", assisted: true, reading: true, onIdea: noop });
    expect(buttonTag(reading, "remix-describe-submit")).toContain('disabled=""');
    expect(reading).toContain("Reading…");
    expect(buttonTag(reading, "remix-describe-idea")).toContain('disabled=""');
  });

  it("says when the changes were overtaken by other edits", () => {
    const proposal = proposalFor("slower");
    const html = view({ result: proposal, liveChanges: [] });
    expect(html).toContain("Those changes are no longer in place.");
    expect(html).not.toContain("remix-describe-undo");
  });

  it("locks the box on a published remix", () => {
    const proposal = proposalFor("slower");
    const html = view({ text: "slower", result: proposal, liveChanges: proposal.changes, locked: true });
    expect(html).toMatch(/<input[^>]*disabled=""[^>]*remix-describe-input/);
    expect(buttonTag(html, "remix-describe-submit")).toContain('disabled=""');
    expect(buttonTag(html, "remix-describe-undo")).toContain('disabled=""');
    expect(buttonTag(html, "remix-describe-remove")).toContain('disabled=""');
    const panel = render({ describeContext, onApplyEdits: noop, locked: true });
    expect(panel).toMatch(/<input[^>]*disabled=""[^>]*remix-describe-input/);
  });

  it("removes one change and keeps the others (#2948)", () => {
    const before = describeContext.edits;
    const proposal = proposalFor("slower, no drums");
    const speed = proposal.changes.find((change) => change.label === "Speed");
    const drums = proposal.changes.find((change) => change.label === "Drums");
    expect(speed?.target).toEqual({ kind: "master", key: "speed" });
    expect(drums?.target).toEqual({ kind: "stem", stemId: "stem-drums" });
    const withoutSpeed = revertDescribeChange(proposal.edits, before, speed!.target);
    expect(withoutSpeed.effects?.master?.speed).toBeUndefined();
    expect(withoutSpeed.stems["stem-drums"].muted).toBe(true);
    const withoutDrums = revertDescribeChange(proposal.edits, before, drums!.target);
    expect(withoutDrums.stems["stem-drums"].muted).toBe(false);
    expect(withoutDrums.effects?.master?.speed).toBe(0.85);
  });

  it("puts the song shape and its blocks back together", () => {
    const before = describeContext.edits;
    const proposal = proposalFor("longer");
    const shape = proposal.changes.find((change) => change.label === "Song shape");
    expect(shape?.target).toEqual({ kind: "shape" });
    const reverted = revertDescribeChange(proposal.edits, before, shape!.target);
    expect(reverted.structure).toEqual(before.structure);
    expect(reverted.stems["stem-vox"].sections).toEqual(before.stems["stem-vox"].sections);
  });

  it("removes the song shape together with the part changes made on it", () => {
    const before = describeContext.edits;
    const proposal = proposalFor("longer, slower, no drums");
    const labels = proposal.changes.map((change) => change.label);
    expect(labels).toContain("Song shape");
    expect(labels).toContain("Drums");
    const applied = { before, after: proposal.edits, changes: proposal.changes };
    const drumsAt = labels.indexOf("Drums");
    const result = removeDescribeChange(applied, drumsAt);
    expect(result.edits.structure).toEqual(before.structure);
    expect(result.edits.stems["stem-drums"].muted).toBe(before.stems["stem-drums"].muted);
    expect(result.edits.effects?.master?.speed).toBe(0.85);
    expect(result.changes.map((change) => change.label)).toEqual(["Speed"]);
  });

  it("computes the proposal live from the current edits", () => {
    const slowed: RemixDescribeContext = {
      ...describeContext,
      edits: {
        ...describeContext.edits,
        effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: { speed: 0.85 } },
      },
    };
    const plan = parseRemixDescription("not so slow");
    expect(describeProposal(plan, describeContext).changes).toEqual([]);
    expect(describeProposal(plan, slowed).changes).toEqual([
      { label: "Speed", from: "0.85×", to: "1.00×", target: { kind: "master", key: "speed" } },
    ]);
  });
});

// ---------------------------------------------------------------------------
// "Add a beat" (#1902)

type HostElement = ReactElement<Record<string, unknown>>;

/** Host elements of a hook-free tree, expanding function components. */
function hostElements(node: ReactNode): HostElement[] {
  if (Array.isArray(node)) return node.flatMap(hostElements);
  if (!isValidElement(node)) return [];
  const element = node as HostElement;
  if (typeof element.type === "function") {
    return hostElements(
      (element.type as (props: unknown) => ReactNode)(element.props),
    );
  }
  return [element, ...hostElements(element.props.children as ReactNode)];
}

function beatView(overrides: Partial<BeatMakerViewProps> = {}) {
  const onChange = vi.fn();
  const props: BeatMakerViewProps = {
    idPrefix: "t",
    beat: null,
    available: true,
    onChange,
    locked: false,
    ...overrides,
  };
  const elements = hostElements(BeatMakerView(props));
  const byLabel = (label: string) =>
    elements.find(
      (element) =>
        element.type === "button" &&
        (element.props["aria-label"] === label ||
          element.props.children === label),
    );
  const click = (label: string) => {
    const button = byLabel(label);
    if (!button) throw new Error(`No button ${label}`);
    (button.props.onClick as () => void)();
  };
  const html = renderToStaticMarkup(<BeatMakerView {...props} />);
  return { elements, byLabel, click, onChange, html };
}

describe("RemixCreatePanel — Add a beat (#1902)", () => {
  it("shows after Song length & shape only with onBeatChange", () => {
    expect(render()).not.toContain("Add a beat");
    const html = render({
      onBeatChange: noop,
      beatAvailable: true,
      structureOptions: [
        {
          id: "original",
          label: "Original",
          description: "",
          pressed: true,
          enabled: true,
          reason: null,
          lengthLabel: null,
        },
      ],
      onApplyStructure: noop,
    });
    expect(html.indexOf("Add a beat")).toBeGreaterThan(
      html.indexOf("Song length &amp; shape"),
    );
    expect(html.indexOf("Add a beat")).toBeLessThan(
      html.indexOf("One-click arrangements"),
    );
  });

  it("offers the five presets and creates a Punchy beat from one", () => {
    const view = beatView();
    for (const preset of BEAT_PRESETS) expect(view.byLabel(preset.label)).toBeDefined();
    expect(view.html).not.toContain("remix-beat-kits");
    expect(view.html).not.toContain("remix-beat-grid");
    expect(view.html).not.toContain("Remove beat");
    view.click("Boom bap");
    expect(view.onChange).toHaveBeenCalledWith(defaultBeat("boom_bap", "punchy"));
  });

  it("with a beat: kit control, presets replace the pattern, grid, groove, remove", () => {
    const beat: RemixBeatRecipe = {
      ...defaultBeat("four_on_the_floor", "808"),
      swing: 0.3,
      gainDb: -4,
      blocks: [true, false],
    };
    const view = beatView({ beat });
    expect(view.html).toMatch(/aria-pressed="true"[^>]*remix-beat-kit-808/);
    expect(view.html).toMatch(/aria-pressed="true"[^>]*remix-beat-preset-four_on_the_floor/);
    // 5 × 16 steps, labeled per instrument, quarters grouped.
    const steps = view.elements.filter((element) =>
      String(element.props.className ?? "").includes("remix-beat-step"),
    );
    expect(steps).toHaveLength(80);
    expect(view.byLabel("Kick step 5")?.props["aria-pressed"]).toBe(true);
    expect(view.byLabel("Kick step 2")?.props["aria-pressed"]).toBe(false);
    expect(view.byLabel("Open hat step 16")).toBeDefined();
    for (const label of ["Kick", "Snare", "Clap", "Hat", "Open hat"]) {
      expect(view.html).toContain(`>${label}</span>`);
    }

    view.click("Kick step 2");
    expect(view.onChange.mock.calls[0][0].pattern.kick[1]).toBe(true);
    view.click("Lo-fi");
    expect(view.onChange.mock.calls[1][0]).toEqual({ ...beat, kit: "lofi" });
    view.click("Trap");
    expect(view.onChange.mock.calls[2][0]).toEqual({
      ...beat,
      pattern: BEAT_PRESETS[2].pattern,
    });
    view.click("Remove beat");
    expect(view.onChange.mock.calls[3][0]).toBeNull();

    const groove = view.elements.find(
      (element) => element.type === "input" && element.props.type === "range",
    )!;
    expect(groove.props.value).toBe(0.3);
    expect(groove.props["aria-valuetext"]).toBe("50% swung");
    (groove.props.onChange as (event: unknown) => void)({
      target: { value: "0.6" },
    });
    expect(view.onChange.mock.calls[4][0]).toEqual({ ...beat, swing: 0.6 });
    expect(view.html).toContain("Groove");
    expect(view.html).toContain("Straight");
    expect(view.html).toContain("Swung");
  });

  it("reads the groove in plain words", () => {
    expect(formatBeatGroove(0)).toBe("Straight");
    expect(formatBeatGroove(0.6)).toBe("100% swung");
  });

  it("keeps kit, groove, level and blocks when a preset replaces the pattern", () => {
    const beat = { ...defaultBeat("trap", "lofi"), swing: 0.2, blocks: [false, true] };
    expect(beatAfterPreset(beat, "half_time")).toEqual({
      ...beat,
      pattern: BEAT_PRESETS[4].pattern,
    });
  });

  it("disables everything when the remix is published", () => {
    const view = beatView({ beat: defaultBeat("trap"), locked: true });
    const buttons = view.elements.filter((element) => element.type === "button");
    expect(buttons.length).toBeGreaterThan(80);
    for (const button of buttons) expect(button.props.disabled).toBe(true);
    const inputs = view.elements.filter((element) => element.type === "input");
    for (const input of inputs) expect(input.props.disabled).toBe(true);
    view.click("Kick step 2");
    view.click("Remove beat");
    expect(view.onChange).not.toHaveBeenCalled();
    const empty = beatView({ locked: true });
    empty.click("Trap");
    expect(empty.onChange).not.toHaveBeenCalled();
  });

  it("explains honestly without a measured tempo", () => {
    const view = beatView({ available: false, beat: defaultBeat("trap") });
    expect(view.html).toContain(BEAT_NEEDS_TEMPO_NOTE.replaceAll("'", "&#x27;"));
    expect(view.elements.filter((element) => element.type === "button")).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Tempo & key (#1898)

function tempoKeyView(overrides: Partial<TempoKeyViewProps> = {}) {
  const onPitchChange = vi.fn();
  const viewProps: TempoKeyViewProps = {
    idPrefix: "t",
    effects: null,
    onPitchChange,
    locked: false,
    ...overrides,
  };
  const elements = hostElements(TempoKeyView(viewProps));
  const button = (predicate: (element: HostElement) => boolean) =>
    elements.find((element) => element.type === "button" && predicate(element));
  const byLabel = (label: string) =>
    button((element) => element.props["aria-label"] === label);
  const keepSwitch = button((element) => element.props.role === "switch");
  const html = renderToStaticMarkup(<TempoKeyView {...viewProps} />);
  return { elements, byLabel, keepSwitch, onPitchChange, html };
}

const pitchFx = (master: NonNullable<RemixCreatePanelProps["effects"]>["master"]) => ({
  schemaVersion: REMIX_FX_SCHEMA_VERSION,
  master,
});

describe("RemixCreatePanel — Tempo & key (#1898)", () => {
  it("sits directly under the Speed slider, only with onPitchChange", () => {
    expect(render()).not.toContain("remix-tempo-key");
    const html = render({ onPitchChange: noop });
    const speed = html.indexOf("remix-vibe-control-speed");
    const tempoKey = html.indexOf("remix-tempo-key");
    const space = html.indexOf("remix-vibe-control-space");
    expect(speed).toBeGreaterThan(-1);
    expect(tempoKey).toBeGreaterThan(speed);
    expect(tempoKey).toBeLessThan(space);
  });

  it("labels the switch and the key stepper in plain language", () => {
    const { html, keepSwitch, byLabel } = tempoKeyView();
    expect(html).toContain(">Keep original pitch<");
    expect(html).toContain(KEEP_PITCH_HINT);
    expect(html).toContain(">Key<");
    expect(html).toContain(">Original key<");
    expect(keepSwitch?.props["aria-checked"]).toBe(false);
    // Labelled by the visible text and described by the hint.
    expect(html).toMatch(/role="switch" aria-checked="false" aria-labelledby="t-keep" aria-describedby="t-keep-hint"/);
    expect(byLabel("Lower the key")?.props.disabled).toBe(false);
    expect(byLabel("Raise the key")?.props.disabled).toBe(false);
    expect(byLabel("Lower the key")?.props.children).toBe("\u2212");
  });

  it("is always toggleable, even at the original speed", () => {
    const { keepSwitch, onPitchChange } = tempoKeyView();
    expect(keepSwitch?.props.disabled).toBe(false);
    (keepSwitch?.props.onClick as () => void)();
    expect(onPitchChange).toHaveBeenCalledWith({ keepPitch: true });
    const on = tempoKeyView({ effects: pitchFx({ keepPitch: true }) });
    expect(on.keepSwitch?.props["aria-checked"]).toBe(true);
    (on.keepSwitch?.props.onClick as () => void)();
    expect(on.onPitchChange).toHaveBeenCalledWith({ keepPitch: false });
  });

  it("steps the key by one semitone and shows higher/lower with a real minus", () => {
    const up = tempoKeyView({ effects: pitchFx({ semitones: 2 }) });
    expect(up.html).toContain("+2 (higher)");
    (up.byLabel("Raise the key")?.props.onClick as () => void)();
    expect(up.onPitchChange).toHaveBeenCalledWith({ semitones: 3 });
    (up.byLabel("Lower the key")?.props.onClick as () => void)();
    expect(up.onPitchChange).toHaveBeenCalledWith({ semitones: 1 });
    const down = tempoKeyView({ effects: pitchFx({ semitones: -3 }) });
    expect(down.html).toContain("\u22123 (lower)");
  });

  it("disables the stepper at its bounds with a title saying why", () => {
    const top = tempoKeyView({ effects: pitchFx({ semitones: 6 }) });
    expect(top.byLabel("Raise the key")?.props.disabled).toBe(true);
    expect(top.byLabel("Raise the key")?.props.title).toBe(KEY_HIGHEST_TITLE);
    expect(top.byLabel("Lower the key")?.props.disabled).toBe(false);
    expect(top.byLabel("Lower the key")?.props.title).toBeUndefined();
    const bottom = tempoKeyView({ effects: pitchFx({ semitones: -6 }) });
    expect(bottom.byLabel("Lower the key")?.props.disabled).toBe(true);
    expect(bottom.byLabel("Lower the key")?.props.title).toBe(KEY_LOWEST_TITLE);
  });

  it("locks with the rest of the studio", () => {
    const { keepSwitch, byLabel } = tempoKeyView({ locked: true });
    expect(keepSwitch?.props.disabled).toBe(true);
    expect(byLabel("Raise the key")?.props.disabled).toBe(true);
    expect(byLabel("Lower the key")?.props.disabled).toBe(true);
  });

  it("shows the preview's preparing line, and a failure with a working retry", () => {
    expect(tempoKeyPreparingLabel(0.42)).toBe("Preparing tempo & key for the preview\u2026 42%");
    const idle = tempoKeyView({
      preview: { status: "ready", fraction: 1, onRetry: noop },
    });
    expect(idle.html).toContain('aria-live="polite"');
    expect(idle.html).not.toContain("Preparing");
    const preparing = tempoKeyView({
      preview: { status: "preparing", fraction: 0.42, onRetry: noop },
    });
    expect(preparing.html).toContain("Preparing tempo &amp; key for the preview\u2026 42%");
    const onRetry = vi.fn();
    const failed = tempoKeyView({
      preview: { status: "failed", fraction: 0, onRetry },
    });
    expect(failed.html).toContain(TEMPO_KEY_FAILED_NOTE.replaceAll("&", "&amp;").replaceAll("'", "&#x27;"));
    const retry = failed.elements.find(
      (element) => element.type === "button" && element.props.children === "Try again",
    );
    (retry?.props.onClick as () => void)();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("autosaves through the editor's pitch handler from the panel", () => {
    const onPitchChange = vi.fn();
    const html = render({
      onPitchChange,
      effects: pitchFx({ speed: 0.9, keepPitch: true, semitones: 2 }),
      tempoKeyPreview: { status: "preparing", fraction: 0.5, onRetry: noop },
    });
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("+2 (higher)");
    expect(html).toContain("50%");
    // Pitch-only differences don't change the active vibe label.
    expect(render({ effects: pitchFx({ semitones: 2 }) })).toMatch(
      /aria-pressed="true"[^>]*remix-vibe-none/,
    );
  });

  it("shows Also render stems on the mix side only when offered (#2550)", () => {
    expect(render()).not.toContain("Also render stems");
    const html = render({ renderStems: { checked: true, onChange: noop } });
    expect(html).toContain("Also render stems");
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
  });
});

describe("RemixCreatePanel — four cards (#2940)", () => {
  it("shows Vibe, Feel, Space & tone and Shape & beat, with only Vibe open", () => {
    const html = render();
    const order = ["Vibe", "Feel", "Space &amp; tone", "Shape &amp; beat"].map((label) =>
      html.indexOf(`>${label}<`),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const toggles = html.match(/<button[^>]*remix-create-card-toggle[^>]*>/g) ?? [];
    expect(toggles).toHaveLength(4);
    expect(toggles.filter((tag) => tag.includes('aria-expanded="true"'))).toHaveLength(1);
    expect(toggles[0]).toContain('aria-expanded="true"');
    const bodies = html.match(/<div id="[^"]*"( hidden="")? class="[^"]*remix-create-card-body/g) ?? [];
    expect(bodies).toHaveLength(4);
    expect(bodies.filter((tag) => tag.includes('hidden=""'))).toHaveLength(3);
  });

  it("puts speed and key under Feel, and space, tone, warmth under Space & tone", () => {
    const html = render();
    const feel = html.slice(html.indexOf("remix-create-card-feel"), html.indexOf("remix-create-card-space"));
    expect(feel).toContain("remix-vibe-control-speed");
    const space = html.slice(html.indexOf("remix-create-card-space"), html.indexOf("remix-create-card-shape"));
    for (const key of ["space", "tone", "warmth"]) {
      expect(space).toContain(`remix-vibe-control-${key}`);
    }
  });

  it("summarises an untouched remix as Original everywhere", () => {
    expect(createCardSummaries({ effects: null, beat: null })).toEqual({
      vibe: CARD_UNCHANGED,
      feel: CARD_UNCHANGED,
      space: CARD_UNCHANGED,
      shape: CARD_UNCHANGED,
    });
  });

  it("summarises each card in one line", () => {
    const summaries = createCardSummaries({
      effects: {
        schemaVersion: REMIX_FX_SCHEMA_VERSION,
        master: { speed: 0.85, space: 0.45, tone: -0.15, semitones: -1, keepPitch: true },
      },
      structureOptions: [
        { id: "original", label: "Original", pressed: false },
        { id: "extended", label: "Extended mix", pressed: true },
      ],
      beat: defaultBeat(BEAT_PRESETS[0].id, "punchy"),
    });
    expect(summaries.vibe).toBe("Slowed + reverb");
    expect(summaries.feel).toBe("Slowed 0.85\u00d7 \u00b7 pitch kept \u00b7 \u22121 key");
    expect(summaries.space).toBe("Space 45% \u00b7 Darker 15%");
    expect(summaries.shape).toBe(`Extended mix \u00b7 ${BEAT_PRESETS[0].label} beat`);
  });

  it("says Custom and Rearranged when nothing named matches", () => {
    const summaries = createCardSummaries({
      effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: { speed: 1.1, warmth: 0.2 } },
      structureOptions: [{ id: "original", label: "Original", pressed: false }],
      beat: { ...defaultBeat(BEAT_PRESETS[0].id, "punchy"), muted: true },
    });
    expect(summaries.vibe).toBe("Custom");
    expect(summaries.feel).toBe("Sped up 1.10\u00d7");
    expect(summaries.space).toBe("Warmth 20%");
    expect(summaries.shape).toBe(`Rearranged \u00b7 ${BEAT_PRESETS[0].label} beat (muted)`);
  });
});
