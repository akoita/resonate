/**
 * Snapshots A to D (#2943): up to four mix states kept on this device per
 * project, recalled with one tap while playing. Pure helpers plus guarded
 * localStorage access; recalling goes through the edit history (#2942), so it
 * is one undoable step.
 */
import { mixKey, mixOf, type MixEdits } from "./remixEditHistory";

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

/**
 * The edits after recalling `snapshot` (#2943): its mix, with stems no longer
 * in the project dropped and stems added since keeping their current edit.
 */
export function recallSnapshot(current: MixEdits, snapshot: Snapshot, stemIds: readonly string[]): MixEdits {
  const known = new Set(stemIds);
  const stems = { ...current.stems };
  for (const [id, edit] of Object.entries(snapshot.mix.stems)) {
    if (known.has(id)) stems[id] = edit;
  }
  for (const id of Object.keys(stems)) {
    if (!known.has(id)) delete stems[id];
  }
  return { ...snapshot.mix, stems };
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
