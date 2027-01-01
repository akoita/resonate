"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslations } from "next-intl";
import { clampGainDb, GAIN_DB_MAX, GAIN_DB_MIN } from "../../lib/remixGain";
import { REMIX_BEAT_LANE_ID } from "../../lib/remixBeat";
import { partLaneId } from "../../lib/remixParts";
import {
  type LaneBeat,
  type LaneBlockAction,
  type LaneBlockMenuEntry,
  type LanePart,
  STRIP_WIDTH,
  formatGainDb,
  fractionOf,
  nextMenuIndex,
  peaksToSvgPath,
  percent,
  tilePeaks,
} from "./remixLaneModel";

/**
 * The beat's lane (#1902): a channel strip (name, kit, mute, solo, level —
 * no FX toggle) next to the beat's waveform across the timeline and its
 * per-block cells.
 */
export function BeatLaneRow({
  beat,
  name,
  disabled,
  timelineStyle,
  totalSec,
  onToggleMute,
  onToggleSolo,
  onGainChange,
  cells,
}: {
  beat: LaneBeat;
  name: string;
  disabled: boolean;
  timelineStyle: CSSProperties | undefined;
  totalSec: number | null;
  onToggleMute(): void;
  onToggleSolo(): void;
  onGainChange(gainDb: number): void;
  cells: ReactNode;
}) {
  const t = useTranslations("Remix");
  const dimmed = beat.muted || beat.soloedOut;
  const waveformWidth =
    totalSec !== null && beat.durationSec !== null
      ? `${fractionOf(beat.durationSec, totalSec) * 100}%`
      : "100%";
  return (
    <div
      data-stem-id={REMIX_BEAT_LANE_ID}
      className={`remix-lane-row remix-lane-beat flex border-t border-zinc-800 ${
        dimmed ? "remix-lane-row-dimmed" : ""
      }`}
    >
      <div
        className={`sticky left-0 z-20 ${STRIP_WIDTH} shrink-0 bg-zinc-900 border-r border-zinc-800 px-2 py-2 flex flex-col gap-1`}
      >
        <div
          className={`truncate text-xs font-medium ${
            dimmed ? "text-zinc-500" : "text-zinc-200"
          }`}
        >
          {name}
        </div>
        <div className="truncate text-[10px] text-zinc-500 remix-lane-beat-kit">
          {t("lanes.kit", { kitLabel: beat.kitLabel, isSoloedOut: (beat.soloedOut) ? "yes" : "no" })}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={beat.muted}
            aria-label={t("lanes.muteName", { name })}
            title={beat.muted ? t("lanes.unmute") : t("lanes.mute")}
            disabled={disabled}
            className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold disabled:opacity-50 remix-lane-mute ${
              beat.muted
                ? "bg-red-500/25 text-red-200 border-red-500/50"
                : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
            }`}
            onClick={onToggleMute}
          >
            M
          </button>
          <button
            type="button"
            aria-pressed={beat.soloed}
            aria-label={t("lanes.soloName", { name })}
            title={beat.soloed ? t("lanes.clearSolo") : t("lanes.soloTitle")}
            className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold remix-lane-solo ${
              beat.soloed
                ? "bg-ds-primary-container/30 text-ds-primary border-ds-primary/60"
                : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
            }`}
            onClick={onToggleSolo}
          >
            S
          </button>
          <input
            type="range"
            min={GAIN_DB_MIN}
            max={GAIN_DB_MAX}
            step={0.5}
            value={beat.gainDb}
            disabled={disabled}
            aria-label={t("lanes.levelDb", { name })}
            className="h-1 min-w-0 flex-1 cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50 remix-lane-gain"
            onChange={(event) =>
              onGainChange(clampGainDb(parseFloat(event.target.value)))
            }
          />
          <span className="w-12 shrink-0 text-right text-[10px] tabular-nums text-zinc-300">
            {formatGainDb(beat.gainDb)}
          </span>
        </div>
      </div>
      <div
        className={`remix-lane relative flex-1 min-h-[4.5rem] select-none ${
          dimmed ? "opacity-40" : ""
        }`}
        style={timelineStyle}
      >
        {beat.peaks === null ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-2 top-1/2 h-1.5 -translate-y-1/2 animate-pulse rounded-full bg-zinc-700/70 remix-lane-waveform-loading"
          />
        ) : (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 h-full remix-lane-waveform remix-lane-beat-waveform"
            style={{ width: waveformWidth }}
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
          >
            <line
              x1={0}
              x2={1000}
              y1={50}
              y2={50}
              className="stroke-zinc-700"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={peaksToSvgPath(beat.peaks, 1000, 100)}
              className="fill-amber-200/70"
            />
          </svg>
        )}
        {cells}
      </div>
    </div>
  );
}

/**
 * An AI part's lane (#1901): a channel strip (the AI-labelled name, the
 * take, mute, solo, level, "Try other takes" and Remove) next to the take's
 * loop tiled over the spans it plays and the per-block cells.
 */
export function PartLaneRow({
  part,
  disabled,
  timelineStyle,
  totalSec,
  onToggleMute,
  onToggleSolo,
  onGainChange,
  onTryOtherTakes,
  onRemove,
  cells,
}: {
  part: LanePart;
  disabled: boolean;
  timelineStyle: CSSProperties | undefined;
  totalSec: number | null;
  onToggleMute(): void;
  onToggleSolo(): void;
  onGainChange(gainDb: number): void;
  onTryOtherTakes?(): void;
  onRemove?(): void;
  cells: ReactNode;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const dimmed = part.muted || part.soloedOut;
  const name = say(part.name);
  return (
    <div
      data-stem-id={partLaneId(part.partId)}
      className={`remix-lane-row remix-lane-part flex border-t border-zinc-800 ${
        dimmed ? "remix-lane-row-dimmed" : ""
      }`}
    >
      <div
        className={`sticky left-0 z-20 ${STRIP_WIDTH} shrink-0 bg-zinc-900 border-r border-zinc-800 px-2 py-2 flex flex-col gap-1`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`truncate text-xs font-medium ${
              dimmed ? "text-zinc-500" : "text-zinc-200"
            }`}
            title={name}
          >
            {name}
          </span>
          <span
            className="shrink-0 rounded border border-sky-400/50 bg-sky-500/15 px-1 text-[9px] font-semibold text-sky-200 remix-lane-ai-badge"
            title={t("lanes.aiPart")}
          >
            {t("lanes.ai")}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-[10px] text-zinc-500 flex-1 min-w-0 remix-lane-part-take">
            {part.takeLabel ? say(part.takeLabel) : t("lanes.takeUnavailable")}
            {part.soloedOut ? ` · ${t("lanes.mutedBySolo")}` : ""}
          </span>
          {onTryOtherTakes && (
            <button
              type="button"
              disabled={disabled}
              title={
                disabled
                  ? t("lanes.locked")
                  : t("lanes.otherTakesTitle", { name })
              }
              className="shrink-0 rounded border border-zinc-700 bg-transparent px-1.5 text-[10px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-40 remix-lane-part-takes"
              onClick={onTryOtherTakes}
            >
              {t("lanes.otherTakes")}
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              disabled={disabled}
              aria-label={t("lanes.removeName", { name })}
              title={disabled ? t("lanes.locked") : t("lanes.removeName", { name })}
              className="shrink-0 rounded border border-zinc-700 bg-transparent px-1.5 text-[10px] text-zinc-400 hover:border-red-500/60 hover:text-red-200 disabled:opacity-40 remix-lane-part-remove"
              onClick={onRemove}
            >
              {t("lanes.remove")}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={part.muted}
            aria-label={t("lanes.muteName", { name })}
            title={part.muted ? t("lanes.unmute") : t("lanes.mute")}
            disabled={disabled}
            className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold disabled:opacity-50 remix-lane-mute ${
              part.muted
                ? "bg-red-500/25 text-red-200 border-red-500/50"
                : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
            }`}
            onClick={onToggleMute}
          >
            M
          </button>
          <button
            type="button"
            aria-pressed={part.soloed}
            aria-label={t("lanes.soloName", { name })}
            title={part.soloed ? t("lanes.clearSolo") : t("lanes.soloTitle")}
            className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold remix-lane-solo ${
              part.soloed
                ? "bg-ds-primary-container/30 text-ds-primary border-ds-primary/60"
                : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
            }`}
            onClick={onToggleSolo}
          >
            S
          </button>
          <input
            type="range"
            min={GAIN_DB_MIN}
            max={GAIN_DB_MAX}
            step={0.5}
            value={part.gainDb}
            disabled={disabled}
            aria-label={t("lanes.levelDb", { name })}
            className="h-1 min-w-0 flex-1 cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50 remix-lane-gain"
            onChange={(event) =>
              onGainChange(clampGainDb(parseFloat(event.target.value)))
            }
          />
          <span className="w-12 shrink-0 text-right text-[10px] tabular-nums text-zinc-300">
            {formatGainDb(part.gainDb)}
          </span>
        </div>
      </div>
      <div
        className={`remix-lane relative flex-1 min-h-[4.5rem] select-none ${
          dimmed ? "opacity-40" : ""
        }`}
        style={timelineStyle}
      >
        {totalSec !== null &&
          part.spans.map((span, index) => {
            const spanSec = span.outEndSec - span.outStartSec;
            const style = {
              left: percent(span.outStartSec, totalSec),
              width: `${fractionOf(spanSec, totalSec) * 100}%`,
            };
            return part.peaks && part.loopSec ? (
              <svg
                key={index}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 h-full remix-lane-waveform remix-lane-part-waveform"
                style={style}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                <path
                  d={peaksToSvgPath(
                    tilePeaks(part.peaks, spanSec, part.loopSec),
                    100,
                    100,
                  )}
                  className="fill-sky-200/70"
                />
              </svg>
            ) : (
              <div
                key={index}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-sky-400/25 remix-lane-part-span"
                style={style}
              />
            );
          })}
        {cells}
      </div>
    </div>
  );
}

/**
 * A block's section menu (#1899): `role="menu"`, arrow keys move between
 * entries, Esc closes (focus returns to the trigger), Tab closes. Refused
 * entries stay focusable but inert (`aria-disabled`) and say why.
 */
export function LaneBlockMenu({
  ref,
  id,
  label,
  entries,
  initialFocus = "first",
  style,
  onSelect,
  onClose,
}: {
  ref?: Ref<HTMLDivElement>;
  id: string;
  label: string;
  entries: LaneBlockMenuEntry[];
  initialFocus?: "first" | "last";
  style?: CSSProperties;
  onSelect(action: LaneBlockAction): void;
  /** `returnFocus`: Esc (true) vs Tab away (false). */
  onClose(returnFocus: boolean): void;
}) {
  const say = useKnownText();
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusRef = useRef(initialFocus);
  useEffect(() => {
    const items = itemRefs.current;
    const start = initialFocusRef.current === "last" ? items.length - 1 : 0;
    items[start]?.focus({ preventScroll: true });
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current;
    const current = items.findIndex((item) => item === document.activeElement);
    const next = nextMenuIndex(event.key, current, entries.length);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === "Tab") onClose(false);
  };

  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label={label}
      style={style}
      className="fixed z-50 w-48 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-lg shadow-black/50 remix-lane-block-menu"
      onKeyDown={onKeyDown}
    >
      {entries.map((entry, index) => {
        const checkable = entry.checked !== undefined;
        return (
          <button
            key={entry.action}
            ref={(element) => {
              itemRefs.current[index] = element;
            }}
            type="button"
            role={checkable ? "menuitemcheckbox" : "menuitem"}
            aria-checked={checkable ? entry.checked : undefined}
            aria-disabled={entry.enabled ? undefined : true}
            tabIndex={-1}
            title={entry.reason ? say(entry.reason) : undefined}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs focus-visible:outline-none remix-lane-block-menu-item remix-lane-block-menu-${entry.action} ${
              entry.enabled
                ? "bg-transparent text-zinc-200 hover:bg-ds-primary-container/15 focus:bg-ds-primary-container/15"
                : "cursor-not-allowed bg-transparent text-zinc-500 focus:bg-zinc-800"
            }`}
            onClick={() => {
              if (entry.enabled) onSelect(entry.action);
            }}
          >
            <span aria-hidden="true" className="w-3 shrink-0 text-ds-primary">
              {checkable && entry.checked ? "✓" : ""}
            </span>
            <span>{say(entry.label)}</span>
            {entry.reason && <span className="sr-only">{` — ${say(entry.reason)}`}</span>}
          </button>
        );
      })}
    </div>
  );
}
