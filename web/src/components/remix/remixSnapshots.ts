/**
 * Snapshots A to D (#2943): up to four mix states kept on this device per
 * project, recalled with one tap while playing. Pure helpers plus guarded
 * localStorage access; recalling goes through the edit history (#2942), so it
 * is one undoable step.
 */
import { mixKey, mixOf, type MixEdits } from "./remixEditHistory";
import { normalizeRemixBeat } from "../../lib/remixBeat";
import { normalizeRemixFx } from "../../lib/remixFx";
import { normalizeRemixParts } from "../../lib/remixParts";
import { normalizeRemixStructure } from "../../lib/remixStructure";

export const SNAPSHOT_SLOTS = ["A", "B", "C", "D"] as const;
export type SnapshotSlot = (typeof SNAPSHOT_SLOTS)[number];

export type Snapshot = { mix: MixEdits; key: string; savedAt: string };
export type SnapshotSet = Record<SnapshotSlot, Snapshot | null>;

const STORAGE_PREFIX = "resonate.remix.snapshots.v1.";

export function emptySnapshots(): SnapshotSet {
  return { A: null, B: null, C: null, D: null };
}

export function saveSnapshot(
  set: SnapshotSet,
  slot: SnapshotSlot,
  edits: MixEdits,
  savedAt: string,
): SnapshotSet {
  const mix = mixOf(edits);
  return { ...set, [slot]: { mix, key: mixKey(mix), savedAt } };
}

export function clearSnapshot(set: SnapshotSet, slot: SnapshotSlot): SnapshotSet {
  return { ...set, [slot]: null };
}

/** The slot whose mix is the current one, if any. */
export function activeSnapshot(set: SnapshotSet, edits: MixEdits): SnapshotSlot | null {
  const key = mixKey(edits);
  return SNAPSHOT_SLOTS.find((slot) => set[slot]?.key === key) ?? null;
}

/** What the project holds now, which a recalled snapshot must fit. */
export type SnapshotProject = {
  stemIds: readonly string[];
  /** Sections in the song's grid; 0 when there is no grid yet. */
  sectionCount: number;
  /** Takes AI part lanes may still use. */
  takeIds: ReadonlySet<string>;
};

function fitMask(mask: unknown, blockCount: number): boolean[] | null {
  if (!Array.isArray(mask) || blockCount <= 0 || mask.length !== blockCount) return null;
  return mask.every((on) => typeof on === "boolean") ? (mask as boolean[]) : null;
}

/**
 * The edits after recalling `snapshot` (#2943): its mix, fitted to the project
 * as it is now. Stems no longer in the project are dropped, stems added since
 * keep their current edit, every recipe is normalized again, section masks
 * that don't match the recalled block count turn back to "on everywhere", and
 * part lanes whose take was deleted are left out (the server would refuse
 * them on save).
 */
export function recallSnapshot(
  current: MixEdits,
  snapshot: Snapshot,
  project: SnapshotProject,
): MixEdits {
  const known = new Set(project.stemIds);
  const { sectionCount } = project;
  const structure =
    sectionCount > 0 ? normalizeRemixStructure(snapshot.mix.structure, sectionCount) : null;
  const blockCount = sectionCount > 0 ? (structure?.blocks.length ?? sectionCount) : 0;
  const stems: MixEdits["stems"] = {};
  for (const id of project.stemIds) {
    const edit = snapshot.mix.stems[id] ?? current.stems[id];
    if (!edit) continue;
    stems[id] = {
      gainDb: typeof edit.gainDb === "number" ? edit.gainDb : null,
      muted: edit.muted === true,
      sections: fitMask(edit.sections, blockCount),
    };
  }
  const blocks = blockCount > 0 ? blockCount : null;
  const parts = normalizeRemixParts(snapshot.mix.parts, blocks);
  const keptParts = parts?.parts.filter((part) => project.takeIds.has(part.takeId)) ?? [];
  return {
    stems,
    effects: normalizeRemixFx(snapshot.mix.effects, known),
    structure,
    beat: normalizeRemixBeat(snapshot.mix.beat, blocks),
    parts: parts && keptParts.length > 0 ? { ...parts, parts: keptParts } : null,
  };
}

/** Keys 1 to 4 recall A to D. */
export function snapshotSlotForKey(key: string): SnapshotSlot | null {
  const index = ["1", "2", "3", "4"].indexOf(key);
  return index < 0 ? null : SNAPSHOT_SLOTS[index];
}

function isSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const mix = record.mix as Record<string, unknown> | undefined;
  return (
    !!mix &&
    typeof mix === "object" &&
    typeof mix.stems === "object" &&
    mix.stems !== null &&
    typeof record.savedAt === "string"
  );
}

/** Reads the project's snapshots; anything unreadable is an empty slot. */
export function parseSnapshots(raw: string | null): SnapshotSet {
  const set = emptySnapshots();
  if (!raw) return set;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const slot of SNAPSHOT_SLOTS) {
      const value = parsed?.[slot];
      if (isSnapshot(value)) {
        const mix = mixOf(value.mix);
        set[slot] = { mix, key: mixKey(mix), savedAt: value.savedAt };
      }
    }
  } catch {
    return emptySnapshots();
  }
  return set;
}

export function loadSnapshots(projectId: string): SnapshotSet {
  try {
    return parseSnapshots(window.localStorage.getItem(STORAGE_PREFIX + projectId));
  } catch {
    return emptySnapshots();
  }
}

export function storeSnapshots(projectId: string, set: SnapshotSet): void {
  try {
    const kept = Object.fromEntries(
      SNAPSHOT_SLOTS.filter((slot) => set[slot]).map((slot) => [
        slot,
        { mix: set[slot]!.mix, savedAt: set[slot]!.savedAt },
      ]),
    );
    if (Object.keys(kept).length === 0) {
      window.localStorage.removeItem(STORAGE_PREFIX + projectId);
    } else {
      window.localStorage.setItem(STORAGE_PREFIX + projectId, JSON.stringify(kept));
    }
  } catch {
    // Storage full or blocked: the snapshots stay for this visit only.
  }
}
