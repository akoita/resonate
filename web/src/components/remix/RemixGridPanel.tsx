"use client";

/**
 * Grid correction (#2539, Remix Studio Pro, S6c of #1903). When the measured
 * tempo or first downbeat is off, the artist taps the tempo and nudges the
 * downbeat by ear, then applies it. The correction is saved on the project;
 * the measured analysis stays as it was and "Use measured" returns to it.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import type { RemixGridOverride, RemixSectionGrid } from "../../lib/api";
import {
  GRID_MAX_BPM,
  GRID_MIN_BPM,
  NUDGE_FINE_MS,
  addTap,
  formatBpm,
  formatSeconds,
  gridDraftChanged,
  gridDraftFrom,
  gridOverridePayload,
  nudgeFirstBeat,
  tapTempoBpm,
  type GridDraft,
} from "../../lib/remixGridCorrection";

const btn =
  "rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-700 disabled:opacity-50 disabled:cursor-not-allowed";

export function RemixGridPanel({
  grid,
  disabled,
  disabledReason,
  saving,
  error,
  onApply,
}: {
  grid: RemixSectionGrid;
  disabled?: boolean;
  disabledReason?: string | null;
  saving?: boolean;
  error?: string | null;
  onApply(override: RemixGridOverride | null): void;
}) {
  const t = useTranslations("Remix");
  const initial = gridDraftFrom(grid);
  const [draft, setDraft] = useState<GridDraft | null>(initial);
  const [bpmText, setBpmText] = useState(initial ? String(initial.tempoBpm) : "");
  const [taps, setTaps] = useState<number[]>([]);
  // Re-sync when the served grid changes (after Apply or Use measured).
  const [syncedFrom, setSyncedFrom] = useState(grid);
  if (syncedFrom !== grid) {
    setSyncedFrom(grid);
    const next = gridDraftFrom(grid);
    setDraft(next);
    setBpmText(next ? String(next.tempoBpm) : "");
    setTaps([]);
  }

  if (!draft) {
    return (
      <p className="text-xs text-zinc-500 remix-grid-panel">
        {t("grid.none")}
      </p>
    );
  }

  const measured = grid.measured;
  const tapped = tapTempoBpm(taps);
  const setTempo = (bpm: number) => {
    setDraft({ ...draft, tempoBpm: bpm });
    setBpmText(String(bpm));
  };
  const nudge = (beats: number, ms: number) =>
    setDraft({ ...draft, firstBeatSec: nudgeFirstBeat(draft.firstBeatSec, draft.tempoBpm, beats, ms) });
  const payload = gridOverridePayload(draft);
  const changed = gridDraftChanged(grid, draft);
  const locked = disabled || saving;

  return (
    <div className="mt-3 rounded-md border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-300 remix-grid-panel" role="group" aria-label={t("grid.aria")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold text-zinc-100">{t("grid.title")}</span>
        <span>
          {t("grid.summary", { bpm: formatBpm(grid.bpm ?? draft.tempoBpm), seconds: formatSeconds(grid.firstBeatSec ?? 0), isOverridden: (grid.overridden) ? "yes" : "no" })}
        </span>
        {grid.overridden && measured?.bpm ? (
          <span className="text-zinc-500">
            {t("grid.measured", { bpm: formatBpm(measured.bpm), seconds: formatSeconds(measured.firstBeatSec ?? 0) })}
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          <span>{t("grid.tempo")}</span>
          <input
            type="number"
            inputMode="decimal"
            step={0.1}
            min={GRID_MIN_BPM}
            max={GRID_MAX_BPM}
            value={bpmText}
            disabled={locked}
            onChange={(e) => {
              setBpmText(e.target.value);
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n > 0) setDraft({ ...draft, tempoBpm: n });
            }}
            className="w-20 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            aria-label={t("grid.tempoAria")}
          />
          <span>{t("grid.bpm")}</span>
        </label>
        <button
          type="button"
          className={btn}
          disabled={locked}
          onClick={() => {
            const next = addTap(taps, performance.now());
            setTaps(next);
            const bpm = tapTempoBpm(next);
            if (bpm) setTempo(bpm);
          }}
          title={t("grid.tapTitle")}
        >
          {t("grid.tap")}
        </button>
        <span aria-live="polite" className="text-zinc-500">
          {taps.length === 0
            ? t("grid.tapAlong")
            : tapped
              ? t("grid.tapped", { bpm: formatBpm(tapped) })
              : t("grid.taps", { count: taps.length })}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span>{t("grid.firstDownbeat", { seconds: formatSeconds(draft.firstBeatSec) })}</span>
        <button type="button" className={btn} disabled={locked} onClick={() => nudge(-1, 0)}>{t("grid.minusBeat")}</button>
        <button type="button" className={btn} disabled={locked} onClick={() => nudge(0, -NUDGE_FINE_MS)}>{t("grid.minusMs", { NUDGE_FINE_MS })}</button>
        <button type="button" className={btn} disabled={locked} onClick={() => nudge(0, NUDGE_FINE_MS)}>{t("grid.plusMs", { NUDGE_FINE_MS })}</button>
        <button type="button" className={btn} disabled={locked} onClick={() => nudge(1, 0)}>{t("grid.plusBeat")}</button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded-md border border-ds-primary/60 bg-ds-primary-container px-3 py-1 text-xs font-semibold text-white hover:bg-ds-primary-hover disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={locked || !changed || !payload}
          onClick={() => payload && onApply(payload)}
        >
          {saving ? t("grid.applying") : t("grid.apply")}
        </button>
        {grid.overridden && (
          <button type="button" className={btn} disabled={locked} onClick={() => onApply(null)}>
            {t("grid.useMeasured")}
          </button>
        )}
        {changed && !locked && (
          <button
            type="button"
            className="border-0 bg-transparent text-xs text-zinc-400 hover:text-zinc-200"
            onClick={() => {
              setDraft(initial);
              setBpmText(initial ? String(initial.tempoBpm) : "");
              setTaps([]);
            }}
          >
            {t("undoChanges")}
          </button>
        )}
      </div>
      <p className="mt-2 text-zinc-500">
        {t("grid.note")}
      </p>
      {disabledReason && <p className="mt-1 text-zinc-500">{disabledReason}</p>}
      {!payload && <p className="mt-1 text-red-300">{t("grid.range", { GRID_MIN_BPM, GRID_MAX_BPM })}</p>}
      {error && <p className="mt-1 text-red-300" role="alert">{error}</p>}
    </div>
  );
}
