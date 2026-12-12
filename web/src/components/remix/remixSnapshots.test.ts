import { describe, expect, it } from "vitest";
import { mixKey, type MixEdits } from "./remixEditHistory";
import {
  activeSnapshot,
  clearSnapshot,
  emptySnapshots,
  parseSnapshots,
  recallSnapshot,
  saveSnapshot,
  snapshotSlotForKey,
} from "./remixSnapshots";
import { studioShortcutAction } from "./RemixStudioEditor";

const edit = (muted: boolean) => ({ gainDb: null, muted, sections: null });

function mix(stems: MixEdits["stems"]): MixEdits {
  return { stems, effects: null, structure: null, beat: null, parts: null };
}

describe("snapshots A to D (#2943)", () => {
  it("saves, finds the active slot and clears", () => {
    const a = mix({ drums: edit(true) });
    let set = saveSnapshot(emptySnapshots(), "A", a, "2026-12-12T00:00:00Z");
    expect(activeSnapshot(set, a)).toBe("A");
    expect(activeSnapshot(set, mix({ drums: edit(false) }))).toBeNull();
    set = clearSnapshot(set, "A");
    expect(set.A).toBeNull();
  });

  it("drops stems no longer in the project and keeps ones added since", () => {
    const saved = saveSnapshot(emptySnapshots(), "B", mix({ drums: edit(true), gone: edit(true) }), "t").B!;
    const current = mix({ drums: edit(false), vocals: edit(true) });
    const recalled = recallSnapshot(current, saved, {
      stemIds: ["drums", "vocals"],
      sectionCount: 0,
      takeIds: new Set(),
    });
    expect(recalled.stems).toEqual({ drums: edit(true), vocals: edit(true) });
  });

  it("fits a recall to the project as it is now", () => {
    const saved = saveSnapshot(
      emptySnapshots(),
      "A",
      {
        ...mix({ drums: { gainDb: null, muted: false, sections: [true, false, true, true] } }),
        parts: {
          schemaVersion: "remix-parts/v1",
          parts: [
            { id: "p1", role: "keys", takeId: "kept" },
            { id: "p2", role: "bass", takeId: "deleted" },
          ],
        },
      } as MixEdits,
      "t",
    ).A!;
    // A stem added since with a mask for a longer (extended) structure.
    const current = mix({ drums: edit(false), pads: { gainDb: null, muted: false, sections: Array(6).fill(true) } });
    const recalled = recallSnapshot(current, saved, {
      stemIds: ["drums", "pads"],
      sectionCount: 4,
      takeIds: new Set(["kept"]),
    });
    expect(recalled.stems.drums.sections).toEqual([true, false, true, true]);
    expect(recalled.stems.pads.sections).toBeNull();
    expect(recalled.parts?.parts.map((part) => part.takeId)).toEqual(["kept"]);
  });

  it("reads stored snapshots and ignores anything unreadable", () => {
    const stored = JSON.stringify({ C: { mix: mix({ drums: edit(true) }), savedAt: "t" }, D: { nope: 1 } });
    const set = parseSnapshots(stored);
    expect(set.C?.key).toBe(mixKey(mix({ drums: edit(true) })));
    expect(set.D).toBeNull();
    expect(parseSnapshots("{not json")).toEqual(emptySnapshots());
  });

  it("maps keys 1 to 4 to A to D", () => {
    expect(["1", "2", "3", "4", "5"].map(snapshotSlotForKey)).toEqual(["A", "B", "C", "D", null]);
    const base = {
      key: "2",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      repeat: false,
      targetTag: "BODY",
      targetEditable: false,
      focusedStemId: null,
      published: false,
    };
    expect(studioShortcutAction(base)).toEqual({ kind: "recall_snapshot", slot: "B" });
    expect(studioShortcutAction({ ...base, targetTag: "INPUT" })).toBeNull();
    expect(studioShortcutAction({ ...base, published: true })).toBeNull();
  });
});
