import { describe, expect, it } from "vitest";
import { REMIX_FX_SCHEMA_VERSION, REMIX_VIBES } from "../../lib/remixFx";
import {
  canRedo,
  canUndo,
  describeMixChange,
  HISTORY_LIMIT,
  jumpTo,
  mixKey,
  recordStep,
  redoLabel,
  replaceCurrent,
  startHistory,
  undoLabel,
  type MixEdits,
} from "./remixEditHistory";
import { studioShortcutAction } from "./RemixStudioEditor";

const NAMES = { drums: "Drums", vocals: "Vocals" };

function mix(overrides: Partial<MixEdits> = {}): MixEdits {
  return {
    stems: {
      drums: { gainDb: null, muted: false, sections: null },
      vocals: { gainDb: null, muted: false, sections: null },
    },
    effects: null,
    structure: null,
    beat: null,
    parts: null,
    ...overrides,
  };
}

function withStem(base: MixEdits, id: "drums" | "vocals", change: Partial<MixEdits["stems"][string]>) {
  return { ...base, stems: { ...base.stems, [id]: { ...base.stems[id], ...change } } };
}

describe("edit history (#2942)", () => {
  it("records named steps, undoes and redoes them", () => {
    let history = startHistory(mix());
    expect(canUndo(history)).toBe(false);
    const muted = withStem(mix(), "drums", { muted: true });
    history = recordStep(history, muted, NAMES);
    expect(undoLabel(history)).toBe("Drums muted");
    const lofi = REMIX_VIBES.find((vibe) => vibe.id === "lofi")!;
    const vibed = { ...muted, effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: lofi.master! } };
    history = recordStep(history, vibed, NAMES);
    expect(undoLabel(history)).toBe(`${lofi.label} vibe`);

    history = jumpTo(history, history.index - 1);
    expect(history.steps[history.index].key).toBe(mixKey(muted));
    expect(canRedo(history)).toBe(true);
    expect(redoLabel(history)).toBe(`${lofi.label} vibe`);
    history = jumpTo(history, history.index + 1);
    expect(history.steps[history.index].key).toBe(mixKey(vibed));
  });

  it("drops redo steps on a new edit", () => {
    let history = startHistory(mix());
    history = recordStep(history, withStem(mix(), "drums", { muted: true }), NAMES);
    history = jumpTo(history, 0);
    history = recordStep(history, withStem(mix(), "vocals", { muted: true }), NAMES);
    expect(history.steps.map((step) => step.label)).toEqual(["Opened", "Vocals muted"]);
    expect(canRedo(history)).toBe(false);
  });

  it("merges a slider drag into one step", () => {
    let history = startHistory(mix());
    for (const gainDb of [-1, -2, -3]) {
      history = recordStep(history, withStem(mix(), "drums", { gainDb }), NAMES);
    }
    expect(history.steps.map((step) => step.label)).toEqual(["Opened", "Drums level"]);
    history = jumpTo(history, 0);
    expect(history.steps[0].key).toBe(mixKey(mix()));
  });

  it("keeps separate clicks as separate steps", () => {
    let history = startHistory(mix());
    history = recordStep(history, withStem(mix(), "drums", { sections: [false, true] }), NAMES);
    history = recordStep(history, withStem(mix(), "drums", { sections: [false, false] }), NAMES);
    expect(history.steps.map((step) => step.label)).toEqual(["Opened", "Drums sections", "Drums sections"]);
  });

  it("re-bases on what the server returned without adding a step or losing redo", () => {
    let history = startHistory(mix());
    history = recordStep(history, withStem(mix(), "drums", { muted: true }), NAMES);
    history = jumpTo(history, 0);
    expect(replaceCurrent(history, mix())).toBe(history);
    const saved = withStem(mix(), "vocals", { sections: [true, true] });
    const rebased = replaceCurrent(history, saved);
    expect(rebased.steps.map((step) => step.label)).toEqual(["Opened"]);
    expect(rebased.steps[0].key).toBe(mixKey(saved));
  });

  it("ignores a state equal to the current one, whatever its key order", () => {
    const history = startHistory(mix({ effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: { speed: 0.9, space: 0.2 } } }));
    const reordered = mix({ effects: { master: { space: 0.2, speed: 0.9 }, schemaVersion: REMIX_FX_SCHEMA_VERSION } });
    expect(recordStep(history, reordered, NAMES)).toBe(history);
  });

  it("keeps at most the history limit", () => {
    let history = startHistory(mix());
    for (let step = 0; step < HISTORY_LIMIT + 10; step += 1) {
      const id = step % 2 === 0 ? "drums" : "vocals";
      history = recordStep(history, withStem(history.steps[history.index].mix, id, { muted: !history.steps[history.index].mix.stems[id].muted }), NAMES);
    }
    expect(history.steps).toHaveLength(HISTORY_LIMIT);
    expect(history.index).toBe(HISTORY_LIMIT - 1);
  });

  it("names changes in plain words", () => {
    const base = mix();
    expect(describeMixChange(base, base)).toBeNull();
    expect(describeMixChange(base, withStem(base, "vocals", { sections: [true, false] }), NAMES)).toBe(
      "Vocals sections",
    );
    expect(
      describeMixChange(base, { ...base, effects: { schemaVersion: REMIX_FX_SCHEMA_VERSION, master: { speed: 0.9 } } }),
    ).toBe("Speed");
    expect(describeMixChange(base, { ...base, structure: { schemaVersion: "remix-structure/v1", blocks: [] } as never })).toBe(
      "Song shape",
    );
    expect(describeMixChange(base, { ...base, beat: {} as never })).toBe("Beat added");
    expect(describeMixChange({ ...base, beat: {} as never }, base)).toBe("Beat removed");
    const { vocals: _dropped, ...withoutVocals } = base.stems;
    void _dropped;
    expect(describeMixChange(base, { ...base, stems: withoutVocals }, NAMES)).toBe("Vocals removed");
    expect(
      describeMixChange(base, {
        ...withStem(withStem(base, "drums", { muted: true }), "vocals", { muted: true }),
        beat: {} as never,
        structure: { blocks: [] } as never,
      }),
    ).toBe("Several changes");
  });
});

describe("undo / redo shortcuts (#2942)", () => {
  const base = {
    key: "z",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    repeat: false,
    targetTag: "BODY",
    targetEditable: false,
    focusedStemId: null,
    published: false,
  };

  it("maps Ctrl/Cmd+Z, Shift+Z and Ctrl+Y", () => {
    expect(studioShortcutAction(base)).toEqual({ kind: "undo" });
    expect(studioShortcutAction({ ...base, ctrlKey: false, metaKey: true })).toEqual({ kind: "undo" });
    expect(studioShortcutAction({ ...base, key: "Z", shiftKey: true })).toEqual({ kind: "redo" });
    expect(studioShortcutAction({ ...base, key: "y" })).toEqual({ kind: "redo" });
  });

  it("leaves typing and published remixes alone, but works on a slider", () => {
    expect(studioShortcutAction({ ...base, targetTag: "TEXTAREA" })).toBeNull();
    expect(studioShortcutAction({ ...base, targetTag: "INPUT", targetInputType: "text" })).toBeNull();
    expect(studioShortcutAction({ ...base, targetTag: "INPUT", targetInputType: "range" })).toEqual({ kind: "undo" });
    expect(studioShortcutAction({ ...base, published: true })).toBeNull();
  });
});
