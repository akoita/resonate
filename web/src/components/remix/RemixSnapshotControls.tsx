"use client";

import { useTranslations } from "next-intl";
import { SNAPSHOT_SLOTS, type SnapshotSet, type SnapshotSlot } from "./remixSnapshots";

/**
 * Snapshots A to D (#2943): a filled slot recalls its mix with one tap (keys
 * 1 to 4 too), an empty one saves the current mix. "Save" arms the slots so
 * the next tap stores the current mix there, over what it held. × clears.
 */
export function RemixSnapshotControls({
  snapshots,
  active,
  disabled,
  saving,
  onSavingChange,
  onSave,
  onRecall,
  onClear,
}: {
  snapshots: SnapshotSet;
  active: SnapshotSlot | null;
  disabled: boolean;
  /** "Save" armed: the next tap (or key 1 to 4) stores the mix there. */
  saving: boolean;
  onSavingChange(saving: boolean): void;
  onSave(slot: SnapshotSlot): void;
  onRecall(slot: SnapshotSlot): void;
  onClear(slot: SnapshotSlot): void;
}) {
  const t = useTranslations("Remix");
  const anyFilled = SNAPSHOT_SLOTS.some((slot) => snapshots[slot]);
  return (
    <div className="flex items-center gap-1 remix-snapshots" role="group" aria-label={t("snapshot.aria")}>
      {SNAPSHOT_SLOTS.map((slot, index) => {
        const filled = snapshots[slot] !== null;
        const isActive = active === slot;
        const willSave = saving || !filled;
        const label = willSave
          ? t("snapshot.saveTo", { slot, isFilled: (filled) ? "yes" : "no" })
          : t("snapshot.saved", { slot, isIsActive: (isActive) ? "yes" : "no" });
        return (
          <span key={slot} className="relative inline-flex">
            <button
              type="button"
              disabled={disabled}
              aria-pressed={filled && !saving ? isActive : undefined}
              aria-label={label}
              title={t("snapshot.keyTitle", { label, index: index + 1 })}
              className={`flex h-7 w-7 items-center justify-center rounded-md border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 remix-snapshot remix-snapshot-${slot} ${
                saving
                  ? "border-dashed border-amber-400/70 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20"
                  : isActive
                    ? "border-ds-primary bg-ds-primary-container/40 text-white"
                    : filled
                      ? "border-ds-primary/50 bg-ds-primary-container/15 text-ds-primary hover:bg-ds-primary-container/25"
                      : "border-dashed border-zinc-600 bg-transparent text-zinc-500 hover:border-zinc-400 hover:text-zinc-200"
              }`}
              onClick={() => {
                if (willSave) {
                  onSave(slot);
                  onSavingChange(false);
                } else {
                  onRecall(slot);
                }
              }}
            >
              {slot}
            </button>
            {filled && !saving && !disabled && (
              <button
                type="button"
                aria-label={t("snapshot.clear", { slot })}
                title={t("snapshot.clear", { slot })}
                className="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border-0 bg-zinc-700 text-[9px] leading-none text-zinc-200 hover:bg-red-500/80 remix-snapshot-clear"
                onClick={() => onClear(slot)}
              >
                ×
              </button>
            )}
          </span>
        );
      })}
      <button
        type="button"
        disabled={disabled || !anyFilled}
        aria-pressed={saving}
        title={saving ? t("snapshot.pickSlot") : t("snapshot.saveOver")}
        className={`ml-0.5 h-7 rounded-md border px-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 remix-snapshot-save ${
          saving
            ? "border-amber-400/70 bg-amber-500/15 text-amber-100"
            : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
        }`}
        onClick={() => onSavingChange(!saving)}
      >
        {saving ? t("cancel") : t("save")}
      </button>
    </div>
  );
}
