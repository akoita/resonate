"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  formatFxEqGain,
  formatFxPan,
  formatFxPunch,
  REMIX_FX_STEM_PRO_RANGES,
  REMIX_FX_STEM_RANGES,
  type RemixFxStem,
  type RemixFxStemPro,
} from "../../lib/remixFx";
import { punchPreviewSupported } from "../../lib/remixAudioPreview";
import { LANE_FX_CONTROLS, type LaneStem, percent } from "./remixLaneModel";

/**
 * The compact per-stem effects row revealed by a lane's FX toggle (#1897):
 * Space, Echo and Tone sliders with plain labels.
 */
export function LaneFxRow({
  id,
  stem,
  disabled,
  onFxChange,
  onProChange,
}: {
  id: string;
  stem: Pick<LaneStem, "stemId" | "name" | "fx" | "pro">;
  disabled: boolean;
  onFxChange(stemId: string, key: keyof RemixFxStem, value: number): void;
  /** Pro mode on (#1903): adds the Pro channel strip. */
  onProChange?(stemId: string, key: keyof RemixFxStemPro, value: number): void;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  return (
    <div
      id={id}
      role="group"
      aria-label={t("lanes.fxAria", { name: stem.name })}
      className="mt-1 flex flex-col gap-1 border-t border-zinc-800 pt-1 remix-lane-fx"
    >
      {LANE_FX_CONTROLS.map((control) => {
        const range = REMIX_FX_STEM_RANGES[control.key];
        const value = stem.fx?.[control.key] ?? range.default;
        return (
          <div
            key={control.key}
            className={`flex items-center gap-1.5 remix-lane-fx-${control.key}`}
          >
            <span
              className="w-9 shrink-0 text-[10px] text-zinc-400"
              title={`${say(control.low)} … ${say(control.high)}`}
            >
              {say(control.label)}
            </span>
            <input
              type="range"
              min={range.min}
              max={range.max}
              step={0.01}
              value={value}
              disabled={disabled}
              aria-label={t("lanes.fxControl", { name: stem.name, label: say(control.label).toLowerCase(), low: say(control.low), high: say(control.high) })}
              aria-valuetext={control.format(value)}
              className="h-1 min-w-0 flex-1 cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50"
              onChange={(event) =>
                onFxChange(stem.stemId, control.key, parseFloat(event.target.value))
              }
            />
            <span className="w-12 shrink-0 truncate text-right text-[10px] tabular-nums text-zinc-300">
              {control.short(value)}
            </span>
          </div>
        );
      })}
      {onProChange && (
        <LaneProStrip stem={stem} disabled={disabled} onProChange={onProChange} />
      )}
    </div>
  );
}

type LaneProControl = {
  key: keyof RemixFxStemPro;
  label: string;
  /** Accessible name suffix after the stem name. */
  name: string;
  format(value: number): string;
};

/** Pro channel strip controls (#1903), in chain order. */
export const LANE_PRO_CONTROLS: readonly LaneProControl[] = [
  { key: "eqLow", label: "Low 200 Hz", name: "EQ Low 200 Hz", format: formatFxEqGain },
  { key: "eqMid", label: "Mid 1 kHz", name: "EQ Mid 1 kHz", format: formatFxEqGain },
  { key: "eqHigh", label: "High 4 kHz", name: "EQ High 4 kHz", format: formatFxEqGain },
  { key: "pan", label: "Pan", name: "pan", format: formatFxPan },
  { key: "punch", label: "Punch", name: "punch compressor", format: formatFxPunch },
];

/**
 * The compact Pro channel strip (#1903 S6a/S6b) inside a lane's FX row: a
 * 3-band EQ (dB readouts), a pan slider ("L 30" / "C" / "R 30") and a punch
 * compressor ("Off" / "40%"). Double-click a slider to reset it to 0; edits
 * autosave like the other effects. Where the browser has no AudioWorklet,
 * a set punch is bypassed in the preview and a note says so.
 */
export function LaneProStrip({
  stem,
  disabled,
  onProChange,
}: {
  stem: Pick<LaneStem, "stemId" | "name" | "pro">;
  disabled: boolean;
  onProChange(stemId: string, key: keyof RemixFxStemPro, value: number): void;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  return (
    <div
      role="group"
      aria-label={t("lanes.proStrip", { name: stem.name })}
      className="mt-1 flex flex-col gap-1 border-t border-ds-primary/30 pt-1 remix-lane-pro"
    >
      <span className="text-[10px] font-semibold uppercase tracking-wide text-ds-primary">
        {t("lanes.pro")}
      </span>
      {(stem.pro?.punch ?? 0) > 0 && !punchPreviewSupported() && (
        <span className="text-[10px] text-amber-300 remix-lane-pro-punch-note">
          {t("lanes.punchNote")}
        </span>
      )}
      {LANE_PRO_CONTROLS.map((control) => {
        const range = REMIX_FX_STEM_PRO_RANGES[control.key];
        const value = stem.pro?.[control.key] ?? range.default;
        return (
          <div
            key={control.key}
            className={`flex items-center gap-1.5 remix-lane-pro-${control.key}`}
          >
            <span className="w-16 shrink-0 whitespace-nowrap text-[10px] text-zinc-400">
              {say(control.label)}
            </span>
            <input
              type="range"
              min={range.min}
              max={range.max}
              step={range.step}
              value={value}
              disabled={disabled}
              title={t("lanes.reset")}
              aria-label={`${stem.name} ${say(control.name)}`}
              aria-valuetext={control.format(value)}
              className="h-1 min-w-0 flex-1 cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50"
              onChange={(event) =>
                onProChange(stem.stemId, control.key, parseFloat(event.target.value))
              }
              onDoubleClick={() => {
                if (!disabled && value !== range.default) {
                  onProChange(stem.stemId, control.key, range.default);
                }
              }}
            />
            <span className="w-12 shrink-0 truncate text-right text-[10px] tabular-nums text-zinc-300">
              {control.format(value)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Playhead line. Polls the position every animation frame and writes its
 * own `left` directly, so playback never re-renders the lanes.
 */
export function LanePlayhead({
  getPositionSec,
  totalSec,
  playing,
}: {
  getPositionSec: () => number | null;
  totalSec: number;
  playing: boolean;
}) {
  const lineRef = useRef<HTMLDivElement>(null);
  const getPositionRef = useRef(getPositionSec);

  useEffect(() => {
    getPositionRef.current = getPositionSec;
  }, [getPositionSec]);

  useEffect(() => {
    let frame = 0;
    let last: string | null = null;
    const tick = () => {
      const line = lineRef.current;
      const position = getPositionRef.current();
      const next =
        position === null || !Number.isFinite(position)
          ? ""
          : percent(position, totalSec);
      if (line && next !== last) {
        if (next === "") {
          line.style.display = "none";
        } else {
          line.style.display = "block";
          line.style.left = next;
        }
        last = next;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [totalSec]);

  return (
    <div
      ref={lineRef}
      className={`remix-lane-playhead absolute inset-y-0 -ml-px w-0.5 ${
        playing ? "bg-white" : "bg-zinc-300/70"
      }`}
      style={{ display: "none", left: "0%" }}
    >
      <span
        className={`absolute -left-1 top-0 h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent ${
          playing ? "border-t-white" : "border-t-zinc-300/70"
        }`}
      />
    </div>
  );
}
