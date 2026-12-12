/**
 * Undo and redo for the Remix Studio (#2942). The history holds the mix part
 * of the project edits (stems, effects, structure, beat, AI part lanes), not
 * the title or prompt, which are text fields with their own undo. Each step
 * has a plain-language name from the difference between two states. Pure, so
 * tests can walk it; the studio keeps one in state for the session only.
 */
import {
  activeVibeId,
  REMIX_VIBES,
  type RemixFxRecipe,
} from "../../lib/remixFx";
import type { ProjectEdits } from "./RemixStudioEditor";

/** The edits undo and redo restore. */
export type MixEdits = Pick<ProjectEdits, "stems" | "effects" | "structure" | "beat" | "parts">;

export const HISTORY_LIMIT = 100;

export type HistoryStep = {
  /** The mix after this step. */
  mix: MixEdits;
  /** Stable comparison key for `mix`. */
  key: string;
  /** What the step did, e.g. "Drums muted"; the first entry is "Opened". */
  label: string;
};

export type EditHistory = {
  /** Every state, oldest first; `index` is the current one. */
  steps: HistoryStep[];
  index: number;
};

export function mixOf(edits: MixEdits): MixEdits {
  return {
    stems: edits.stems,
    effects: edits.effects,
    structure: edits.structure,
    beat: edits.beat,
    parts: edits.parts,
  };
}

/** JSON with object keys sorted, so key order never makes two states differ. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (!inner || typeof inner !== "object" || Array.isArray(inner)) return inner;
    const record = inner as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => [key, record[key]]),
    );
  });
}

/** Key that is equal exactly when two mixes are equal. */
export function mixKey(edits: MixEdits): string {
  return stableJson(mixOf(edits));
}

export function startHistory(edits: MixEdits): EditHistory {
  const mix = mixOf(edits);
  return { steps: [{ mix, key: mixKey(mix), label: "Opened" }], index: 0 };
}

export function currentKey(history: EditHistory): string {
  return history.steps[history.index].key;
}

/**
 * Records `edits` as a new step after the current one (redo steps are
 * dropped). Consecutive slider steps with the same name ("Drums level",
 * "Speed") merge, so a drag is one step; clicks never merge. A change with no name (a server round trip that changed nothing
 * a person did) replaces the current state without a step.
 */
export function recordStep(
  history: EditHistory,
  edits: MixEdits,
  stemNames: Readonly<Record<string, string>> = {},
  /** Names the step instead of the diff, e.g. "Snapshot B" (#2943). */
  labelOverride: string | null = null,
): EditHistory {
  const mix = mixOf(edits);
  const key = mixKey(mix);
  const current = history.steps[history.index];
  if (key === current.key) return history;
  const label = labelOverride ?? describeMixChange(current.mix, mix, stemNames);
  const kept = history.steps.slice(0, history.index + 1);
  if (label === null) {
    kept[kept.length - 1] = { ...current, mix, key };
    return { steps: kept, index: kept.length - 1 };
  }
  if (history.index > 0 && current.label === label && isDragLabel(label)) {
    kept[kept.length - 1] = { mix, key, label };
    return { steps: kept, index: kept.length - 1 };
  }
  kept.push({ mix, key, label });
  const overflow = Math.max(0, kept.length - HISTORY_LIMIT);
  const steps = overflow > 0 ? kept.slice(overflow) : kept;
  return { steps, index: steps.length - 1 };
}

/**
 * Re-bases the current step on `edits` without adding a step (#2942): the
 * project the server returned after a save, an added stem or a render. Redo
 * steps are kept only when nothing changed.
 */
export function replaceCurrent(history: EditHistory, edits: MixEdits): EditHistory {
  const mix = mixOf(edits);
  const key = mixKey(mix);
  const current = history.steps[history.index];
  if (key === current.key) return history;
  const steps = history.steps.slice(0, history.index + 1);
  steps[steps.length - 1] = { ...current, mix, key };
  return { steps, index: steps.length - 1 };
}

/** Steps a slider drag produces many of; only these merge (#2942). */
const DRAG_LABELS = new Set(["Speed", "Space", "Tone", "Warmth"]);
function isDragLabel(label: string): boolean {
  return DRAG_LABELS.has(label) || / (level|effects)$/.test(label);
}

export function canUndo(history: EditHistory): boolean {
  return history.index > 0;
}

export function canRedo(history: EditHistory): boolean {
  return history.index < history.steps.length - 1;
}

/** Moves to step `index`; the caller applies `steps[index].mix` to the edits. */
export function jumpTo(history: EditHistory, index: number): EditHistory {
  const clamped = Math.max(0, Math.min(history.steps.length - 1, index));
  return clamped === history.index ? history : { ...history, index: clamped };
}

/** The step undo would take back, e.g. "Undo: Drums muted"; null when none. */
export function undoLabel(history: EditHistory): string | null {
  return canUndo(history) ? history.steps[history.index].label : null;
}

/** The step redo would bring back; null when none. */
export function redoLabel(history: EditHistory): string | null {
  return canRedo(history) ? history.steps[history.index + 1].label : null;
}

const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);

function vibeName(effects: RemixFxRecipe | null): string | null {
  const id = activeVibeId(effects);
  if (id === null) return null;
  return REMIX_VIBES.find((vibe) => vibe.id === id)?.label ?? null;
}

const MASTER_NAMES: Record<string, string> = {
  speed: "Speed",
  space: "Space",
  tone: "Tone",
  warmth: "Warmth",
  semitones: "Key",
  keepPitch: "Keep original pitch",
};

function effectsLabel(
  before: RemixFxRecipe | null,
  after: RemixFxRecipe | null,
  stemNames: Readonly<Record<string, string>>,
): string {
  if (after === null) return "No effects";
  const vibeBefore = vibeName(before);
  const vibeAfter = vibeName(after);
  const masterBefore = (before?.master ?? {}) as Record<string, unknown>;
  const masterAfter = (after.master ?? {}) as Record<string, unknown>;
  const masterChanged = Object.keys(MASTER_NAMES).filter(
    (key) => masterBefore[key] !== masterAfter[key],
  );
  if (vibeAfter && vibeAfter !== vibeBefore && masterChanged.length > 0) {
    return vibeAfter === "No effects" ? "No effects" : `${vibeAfter} vibe`;
  }
  if (masterChanged.length === 1) return MASTER_NAMES[masterChanged[0]];
  if (masterChanged.length > 1) return "Whole-song effects";
  const stemsBefore = before?.stems ?? {};
  const stemsAfter = after.stems ?? {};
  const changed = [...new Set([...Object.keys(stemsBefore), ...Object.keys(stemsAfter)])].filter(
    (id) => !same(stemsBefore[id], stemsAfter[id]),
  );
  if (changed.length === 1) return `${stemNames[changed[0]] ?? "Part"} effects`;
  return "Effects";
}

/**
 * Plain-language name of the change from `before` to `after`, e.g. "Drums
 * muted", "Lo-fi vibe", "Song shape", "Beat added"; null when nothing a
 * person did changed.
 */
export function describeMixChange(
  before: MixEdits,
  after: MixEdits,
  stemNames: Readonly<Record<string, string>> = {},
): string | null {
  const parts: string[] = [];
  const ids = [...new Set([...Object.keys(before.stems), ...Object.keys(after.stems)])];
  const stemChanges = ids.filter((id) => !same(before.stems[id], after.stems[id]));
  if (stemChanges.length === 1) {
    const id = stemChanges[0];
    const name = stemNames[id] ?? "Part";
    const a = before.stems[id];
    const b = after.stems[id];
    if (!a || !b) parts.push(`${name} ${a ? "removed" : "added"}`);
    else if (a.muted !== b.muted) parts.push(`${name} ${b.muted ? "muted" : "unmuted"}`);
    else if (a.gainDb !== b.gainDb) parts.push(`${name} level`);
    else parts.push(`${name} sections`);
  } else if (stemChanges.length > 1) {
    const mutes = stemChanges.filter(
      (id) => before.stems[id] && after.stems[id] && before.stems[id].muted !== after.stems[id].muted,
    );
    parts.push(mutes.length === stemChanges.length ? "Arrangement" : "Parts changed");
  }
  if (!same(before.effects, after.effects)) {
    parts.push(effectsLabel(before.effects, after.effects, stemNames));
  }
  if (!same(before.structure, after.structure)) {
    parts.push(after.structure === null ? "Original song shape" : "Song shape");
  }
  if (!same(before.beat, after.beat)) {
    if (!before.beat) parts.push("Beat added");
    else if (!after.beat) parts.push("Beat removed");
    else parts.push("Beat");
  }
  if (!same(before.parts, after.parts)) {
    const countBefore = before.parts?.parts.length ?? 0;
    const countAfter = after.parts?.parts.length ?? 0;
    parts.push(
      countAfter > countBefore ? "AI part added" : countAfter < countBefore ? "AI part removed" : "AI part",
    );
  }
  if (parts.length === 0) return null;
  if (parts.length > 2) return "Several changes";
  return parts.join(" · ");
}
