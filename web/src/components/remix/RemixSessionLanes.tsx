"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  columnCueKinds,
  columnSectionKinds,
  guessSectionKinds,
  REMIX_SECTION_KIND_STYLES,
  REMIX_SECTION_KINDS,
  type SectionInterval,
} from "../../lib/remixSectionKinds";
import { useTranslations } from "next-intl";
import type { RemixSectionGrid } from "../../lib/api";
import { sectionGridSummaryLabel, sectionStartLabel } from "../../lib/remixArrangement";
import { clampGainDb, GAIN_DB_MAX, GAIN_DB_MIN } from "../../lib/remixGain";
import { REMIX_BEAT_LANE_ID } from "../../lib/remixBeat";
import { partIdFromLaneId, partLaneId } from "../../lib/remixParts";
import { stemFxHasPro, type RemixFxStem, type RemixFxStemPro } from "../../lib/remixFx";
import { PRO_BADGE_LABEL } from "../../lib/remixProMode";
import "../../styles/remix-studio-quiet.css";
import {
  isIdentityTimeline,
  type RemixStructureEditState,
  type RemixStructureTimeline,
} from "../../lib/remixStructure";
import {
  BLOCK_MENU_WIDTH_PX,
  LANE_MIN_SECTION_PX,
  type LaneBeat,
  type LaneBlockAction,
  type LanePart,
  type LaneStem,
  OFF_CELL_STYLE,
  type OpenBlockMenu,
  type PaintState,
  STRIP_OFFSET,
  STRIP_WIDTH,
  applyPaint,
  blockMenuEntries,
  boldStemPeaksFor,
  formatGainDb,
  fractionOf,
  isRepeatBlock,
  kindNote,
  laneColumns,
  laneHasFx,
  normalizeSections,
  peaksToSvgPath,
  percent,
  sectionColumnLabels,
  sectionMask,
  sectionPlaceLabel,
  slicePeaks,
  stemTypeNote,
  timelineSeconds,
  toggleInSet,
} from "./remixLaneModel";
import { BeatLaneRow, LaneBlockMenu, PartLaneRow } from "./RemixLaneRows";
import { LaneFxRow, LanePlayhead } from "./RemixLaneTools";

export type RemixSessionLanesProps = {
  stems: LaneStem[];
  /**
   * The artist's intro and outro cue loops in timeline seconds (#2941):
   * blocks they cover read as Intro and Outro, whatever the guess says.
   */
  cueSpans?: { intro: SectionInterval | null; outro: SectionInterval | null } | null;
  /** null → lanes show the waveform only, no cells and no section ruler. */
  grid: RemixSectionGrid | null;
  /** Timeline length; falls back to grid.durationSeconds. */
  durationSec: number | null;
  /** Polled once per animation frame by the playhead only. */
  getPositionSec: () => number | null;
  playing: boolean;
  loopSectionIndex: number | null;
  /** Saving / published → no edits (solo, loop and seek stay available). */
  disabled: boolean;
  onToggleMute(stemId: string): void;
  onToggleSolo(stemId: string): void;
  onGainChange(stemId: string, gainDb: number): void;
  /** Receives null when the resulting mask is all-on. */
  onSetSections(stemId: string, sections: boolean[] | null): void;
  onSeek(sec: number): void;
  onLoopSection(index: number | null): void;
  /** Per-stem effects edits (#1897); absent = no FX toggle. */
  onFxChange?(stemId: string, key: keyof RemixFxStem, value: number): void;
  /**
   * Pro mode (#1903): the FX row adds the Pro channel strip (EQ, pan).
   * Off: a stem with saved Pro settings shows a "Pro" badge instead.
   */
  proMode?: boolean;
  /** Pro EQ/pan edits (#1903); needed for the Pro channel strip. */
  onProChange?(stemId: string, key: keyof RemixFxStemPro, value: number): void;
  /**
   * Structure timeline (#1899): the columns are its blocks, sized by their
   * timeline duration. Absent/null = the grid's sections in order.
   */
  timeline?: RemixStructureTimeline | null;
  /**
   * Structure edit state (#1899) behind each block's "⋯" menu; the menu
   * shows only with `onBlockAction`.
   */
  structureState?: RemixStructureEditState | null;
  onBlockAction?(index: number, action: LaneBlockAction): void;
  /** Beat lane (#1902); absent/null = no lane. No FX toggle. */
  beat?: LaneBeat | null;
  onToggleBeatMute?(): void;
  onToggleBeatSolo?(): void;
  onBeatGainChange?(gainDb: number): void;
  /** Receives null when every block is on. */
  onSetBeatBlocks?(blocks: boolean[] | null): void;
  /** AI part lanes (#1901), under the beat; absent/empty = none. */
  parts?: LanePart[];
  onTogglePartMute?(partId: string): void;
  onTogglePartSolo?(partId: string): void;
  onPartGainChange?(partId: string, gainDb: number): void;
  /** Receives null when every block is on. */
  onSetPartBlocks?(partId: string, blocks: boolean[] | null): void;
  /** Opens the takes tray for that lane's instrument. */
  onTryOtherTakes?(partId: string): void;
  /** Asks to remove the lane (the editor confirms). */
  onRemovePart?(partId: string): void;
};

export function RemixSessionLanes({
  stems,
  cueSpans,
  grid,
  durationSec,
  getPositionSec,
  playing,
  loopSectionIndex,
  disabled,
  onToggleMute,
  onToggleSolo,
  onGainChange,
  onSetSections,
  onSeek,
  onLoopSection,
  onFxChange,
  proMode = false,
  onProChange,
  timeline,
  structureState,
  onBlockAction,
  beat,
  onToggleBeatMute,
  onToggleBeatSolo,
  onBeatGainChange,
  onSetBeatBlocks,
  parts,
  onTogglePartMute,
  onTogglePartSolo,
  onPartGainChange,
  onSetPartBlocks,
  onTryOtherTakes,
  onRemovePart,
}: RemixSessionLanesProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const fxIdPrefix = useId();
  // Which stems show their FX row: view state only, never saved.
  const [openFx, setOpenFx] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFx = (stemId: string) =>
    setOpenFx((open) => toggleInSet(open, stemId));
  // Columns are timeline blocks (#1899); without a structure, the sections.
  const columns = grid ? laneColumns(grid, timeline) : [];
  const structured = grid !== null && !isIdentityTimeline({ segments: columns });
  const totalSec = structured
    ? columns[columns.length - 1].outEndSec
    : timelineSeconds(durationSec, grid);
  const blockCount = columns.length;
  const labels = grid ? sectionColumnLabels(grid) : [];
  // Section kinds (#2941): a loudness guess per source section, cues win.
  const sectionKinds = grid
    ? guessSectionKinds({
        sections: grid.sections,
        durationSeconds: grid.durationSeconds,
        stems,
      })
    : [];
  const columnKinds = columnSectionKinds(columns, sectionKinds, cueSpans);
  const cueKinds = columnCueKinds(columns, cueSpans);
  const kindsShown = REMIX_SECTION_KINDS.filter(
    (kind) => kind !== "section" && columnKinds.includes(kind),
  );
  const anyGuessed = columnKinds.some(
    (kind, index) => kind !== "section" && cueKinds[index] === null,
  );
  const boldStemPeaks = boldStemPeaksFor(stems);
  const timelineStyle =
    grid && blockCount > 0
      ? { minWidth: `${blockCount * LANE_MIN_SECTION_PX}px` }
      : undefined;
  const loopColumn =
    loopSectionIndex !== null ? (columns[loopSectionIndex] ?? null) : null;
  const menuAvailable =
    grid !== null &&
    onBlockAction !== undefined &&
    !!structureState &&
    structureState.blocks.length === blockCount;

  // Section "⋯" menu (#1899): one open at a time, placed under its trigger.
  const [menu, setMenu] = useState<OpenBlockMenu | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef(new Map<number, HTMLButtonElement>());
  // Block whose trigger takes focus back after the menu closes.
  const pendingFocusRef = useRef<number | null>(null);
  const openMenu =
    menuAvailable && !disabled && menu && menu.index < blockCount ? menu : null;

  useEffect(() => {
    const index = pendingFocusRef.current;
    if (index === null) return;
    pendingFocusRef.current = null;
    const triggers = triggerRefs.current;
    const target =
      triggers.get(index) ?? triggers.get(Math.min(index, triggers.size - 1));
    target?.focus();
  });

  useEffect(() => {
    if (!openMenu) return;
    const index = openMenu.index;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (
        target &&
        (menuRef.current?.contains(target) ||
          triggerRefs.current.get(index)?.contains(target))
      ) {
        return;
      }
      setMenu(null);
    };
    const close = () => setMenu(null);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [openMenu]);

  const toggleBlockMenu = (
    index: number,
    trigger: HTMLButtonElement,
    focus: "first" | "last",
    forceOpen = false,
  ) => {
    if (disabled || !menuAvailable) return;
    if (!forceOpen && menu?.index === index) {
      setMenu(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - BLOCK_MENU_WIDTH_PX - 8);
    setMenu({
      index,
      top: rect.bottom + 4,
      left: Math.min(maxLeft, Math.max(8, rect.right - BLOCK_MENU_WIDTH_PX)),
      focus,
    });
  };

  const closeBlockMenu = (returnFocusTo: number | null) => {
    pendingFocusRef.current = returnFocusTo;
    setMenu(null);
  };

  const selectBlockAction = (index: number, action: LaneBlockAction) => {
    const target =
      action === "remove"
        ? Math.max(0, Math.min(index, blockCount - 2))
        : action === "earlier"
          ? index - 1
          : action === "later"
            ? index + 1
            : index;
    closeBlockMenu(target);
    onBlockAction?.(index, action);
  };

  // The beat lane's cells (#1902) paint like a stem's, into beat.blocks.
  // AI part cells (#1901) too, into the part's blocks by lane id.
  const setSections = (stemId: string, sections: boolean[] | null) => {
    const partId = partIdFromLaneId(stemId);
    if (stemId === REMIX_BEAT_LANE_ID) onSetBeatBlocks?.(sections);
    else if (partId !== null) onSetPartBlocks?.(partId, sections);
    else onSetSections(stemId, sections);
  };
  const beatLaneStem: LaneStem | null = beat
    ? {
        stemId: REMIX_BEAT_LANE_ID,
        name: t("lanes.beat"),
        type: "beat",
        muted: beat.muted,
        soloed: beat.soloed,
        soloedOut: beat.soloedOut,
        gainDb: beat.gainDb,
        sections: beat.blocks,
        peaks: beat.peaks,
      }
    : null;

  // Drag-to-paint state lives in refs: it only matters inside event handlers.
  const paintRef = useRef<PaintState | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const end = () => {
      if (!paintRef.current) return;
      paintRef.current = null;
      // The click that follows this pointerup was already applied on
      // pointerdown; release the guard once that click has been dispatched.
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
    };
  }, []);

  const seekFromClick = (event: MouseEvent<HTMLElement>) => {
    if (totalSec === null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    onSeek(fraction * totalSec);
  };

  const handleCellPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    stem: LaneStem,
    index: number,
  ) => {
    // Touch keeps native horizontal scrolling; a tap still toggles via click.
    if (disabled || !grid || event.pointerType === "touch") return;
    if (event.button !== 0) return;
    const target = event.currentTarget;
    if (target.hasPointerCapture?.(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
    const mask = sectionMask(stem.sections, blockCount);
    const value = !mask[index];
    mask[index] = value;
    paintRef.current = { stemId: stem.stemId, value, mask };
    suppressClickRef.current = true;
    setSections(stem.stemId, normalizeSections(mask));
  };

  const handleCellPointerEnter = (
    event: PointerEvent<HTMLButtonElement>,
    stemId: string,
    index: number,
  ) => {
    const paint = paintRef.current;
    if (!paint || paint.stemId !== stemId) return;
    if ((event.buttons & 1) === 0) {
      // The button was released outside the window; stop painting.
      paintRef.current = null;
      suppressClickRef.current = false;
      return;
    }
    if (paint.mask[index] === paint.value) return;
    paint.mask[index] = paint.value;
    setSections(stemId, normalizeSections(paint.mask));
  };

  const handleCellClick = (
    event: MouseEvent<HTMLButtonElement>,
    stem: LaneStem,
    index: number,
  ) => {
    event.stopPropagation();
    if (suppressClickRef.current) return;
    if (disabled || !grid) return;
    const current = sectionMask(stem.sections, blockCount);
    setSections(
      stem.stemId,
      applyPaint(stem.sections, blockCount, index, !current[index]),
    );
  };

  /**
   * A lane's per-block on/off cells (stems, the beat and AI parts). A cell
   * with a note (an AI part's pickup block) is inert and says why.
   */
  const cellButtons = (
    stem: LaneStem,
    mask: boolean[],
    notes?: readonly (string | null)[],
  ) =>
    grid &&
    totalSec !== null &&
    columns.map((column, index) => {
      const on = mask[index];
      const note = say(notes?.[index] ?? null);
      if (note) {
        return (
          <button
            key={index}
            type="button"
            aria-disabled="true"
            aria-label={t("lanes.cellNote", { name: stem.name, index: index + 1, note })}
            title={note}
            className="remix-lane-cell remix-lane-cell-inert absolute inset-y-1 cursor-not-allowed rounded-sm border border-dashed border-zinc-700 bg-zinc-950/60 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary"
            style={{
              left: `calc(${percent(column.outStartSec, totalSec)} + 1px)`,
              width: `calc(${fractionOf(column.outEndSec - column.outStartSec, totalSec) * 100}% - 2px)`,
            }}
            onClick={(event) => event.stopPropagation()}
          />
        );
      }
      return (
        <button
          key={index}
          type="button"
          aria-pressed={on}
          aria-label={t("lanes.cell", { name: stem.name, index: index + 1, isOn: (on) ? "yes" : "no" })}
          disabled={disabled}
          className={`remix-lane-cell absolute inset-y-1 rounded-sm border focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary disabled:cursor-not-allowed ${
            on
              ? `remix-lane-cell-on ${REMIX_SECTION_KIND_STYLES[columnKinds[index] ?? "section"].cell}`
              : "remix-lane-cell-off bg-zinc-950/85 border-zinc-700 hover:bg-zinc-900/80"
          }`}
          style={{
            left: `calc(${percent(column.outStartSec, totalSec)} + 1px)`,
            width: `calc(${fractionOf(column.outEndSec - column.outStartSec, totalSec) * 100}% - 2px)`,
            ...(on ? {} : OFF_CELL_STYLE),
          }}
          onPointerDown={(event) => handleCellPointerDown(event, stem, index)}
          onPointerEnter={(event) =>
            handleCellPointerEnter(event, stem.stemId, index)
          }
          onClick={(event) => handleCellClick(event, stem, index)}
        />
      );
    });

  return (
    <div className="remix-session-lanes overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950">
      <div className="relative min-w-full w-max">
        {grid && (
          <div className="flex remix-lane-ruler">
            <div
              className={`sticky left-0 z-20 ${STRIP_WIDTH} shrink-0 bg-zinc-900 border-r border-zinc-800 px-2 py-1 flex items-end`}
            >
              <span
                className="text-[10px] uppercase tracking-wide leading-tight text-zinc-500"
                title={say(sectionGridSummaryLabel(grid))}
              >
                {grid.kind === "bars" ? t("lanes.barLoop") : t("lanes.timeLoop")}
              </span>
            </div>
            <div className="relative flex-1 bg-zinc-900" style={timelineStyle}>
              <div className="relative h-6">
                {columns.map((column, index) => {
                  const looped = loopSectionIndex === index;
                  const span = totalSec
                    ? column.outEndSec - column.outStartSec
                    : 0;
                  const start = sectionStartLabel({
                    startSec: column.outStartSec,
                    endSec: column.outEndSec,
                  });
                  const place = say(sectionPlaceLabel(grid, column.section));
                  const repeat = isRepeatBlock(columns, index);
                  const notes = [
                    repeat ? t("lanes.repeatOfNote", { place }) : null,
                    column.fadeIn ? t("lanes.fadesInNote") : null,
                    column.fadeOut ? t("lanes.fadesOutNote") : null,
                    column.buildUp ? t("lanes.buildsUpNote") : null,
                    kindNote(columnKinds[index], t, cueKinds[index] !== null),
                  ].filter((note): note is string => note !== null);
                  const kind = columnKinds[index] ?? "section";
                  const menuOpen = openMenu?.index === index;
                  const menuId = `${fxIdPrefix}-block-menu-${index}`;
                  return (
                    <div
                      key={index}
                      className="remix-lane-block-header absolute inset-y-0 flex"
                      style={{
                        left: totalSec ? percent(column.outStartSec, totalSec) : "0%",
                        width: totalSec ? `${fractionOf(span, totalSec) * 100}%` : "0%",
                      }}
                    >
                      <button
                        type="button"
                        aria-pressed={looped}
                        aria-label={t("lanes.loopSection", { index: index + 1, start, notes: notes.map((note) => `, ${note}`).join("") })}
                        title={t("lanes.sectionTitle", { index: index + 1, start, notes: notes.map((note) => ` · ${note.charAt(0).toUpperCase()}${note.slice(1)}`).join("") })}
                        data-section-kind={kind}
                        className={`remix-lane-section-header relative min-w-0 flex-1 overflow-hidden whitespace-nowrap text-ellipsis border-y-0 border-r-0 border-l px-1 pb-1 text-left text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ds-primary ${
                          looped
                            ? "bg-ds-primary-container/25 text-ds-primary border-ds-primary/60"
                            : "bg-transparent text-zinc-400 border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
                        }`}
                        onClick={() => onLoopSection(looped ? null : index)}
                      >
                        {repeat && (
                          <span
                            aria-hidden="true"
                            title={t("lanes.repeatOf", { place })}
                            className="mr-0.5 text-ds-primary remix-lane-repeat-mark"
                          >
                            ↺
                          </span>
                        )}
                        {column.fadeIn && (
                          <span
                            aria-hidden="true"
                            title={t("lanes.fadesIn")}
                            className="mr-0.5 text-sky-300 remix-lane-fade-in-mark"
                          >
                            ◢
                          </span>
                        )}
                        {column.buildUp && (
                          <span
                            aria-hidden="true"
                            title={t("lanes.buildsUp")}
                            className="mr-0.5 text-amber-300 remix-lane-build-up-mark"
                          >
                            ↗
                          </span>
                        )}
                        <span className={kind === "section" || looped ? undefined : "text-zinc-400"}>
                          {say(labels[column.section] ?? "")}
                        </span>
                        {kind !== "section" && (
                          <span
                            className={`ml-1 font-semibold remix-lane-section-kind ${REMIX_SECTION_KIND_STYLES[kind].text}`}
                          >
                            {t("lanes.kind", { kind })}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-x-0 bottom-0 h-1 opacity-80 remix-lane-section-bar ${REMIX_SECTION_KIND_STYLES[kind].bar}`}
                        />
                        {column.fadeOut && (
                          <span
                            aria-hidden="true"
                            title={t("lanes.fadesOut")}
                            className="ml-0.5 text-sky-300 remix-lane-fade-out-mark"
                          >
                            ◣
                          </span>
                        )}
                      </button>
                      {menuAvailable && (
                        <button
                          ref={(element) => {
                            if (!element) return;
                            triggerRefs.current.set(index, element);
                            return () => {
                              if (triggerRefs.current.get(index) === element) {
                                triggerRefs.current.delete(index);
                              }
                            };
                          }}
                          type="button"
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          aria-controls={menuOpen ? menuId : undefined}
                          aria-label={t("lanes.sectionOptionsFor", { place, isRepeat: (repeat) ? "yes" : "no" })}
                          title={
                            disabled
                              ? t("lanes.sectionLocked")
                              : t("lanes.sectionOptions")
                          }
                          disabled={disabled}
                          className={`shrink-0 border-0 px-0.5 text-[11px] leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ds-primary disabled:cursor-not-allowed disabled:opacity-40 remix-lane-block-menu-trigger ${
                            menuOpen
                              ? "bg-ds-primary-container/25 text-ds-primary"
                              : "bg-transparent text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100"
                          }`}
                          onClick={(event) =>
                            toggleBlockMenu(index, event.currentTarget, "first")
                          }
                          onKeyDown={(event) => {
                            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                              return;
                            }
                            event.preventDefault();
                            toggleBlockMenu(
                              index,
                              event.currentTarget,
                              event.key === "ArrowUp" ? "last" : "first",
                              true,
                            );
                          }}
                        >
                          ⋯
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                title={t("lanes.movePlayhead")}
                className="remix-lane-seek-strip relative h-2.5 cursor-pointer border-y border-zinc-800 bg-zinc-800/50 hover:bg-zinc-700/50"
                onClick={seekFromClick}
              >
                {totalSec !== null &&
                  columns.map((column, index) => (
                    <span
                      key={index}
                      className="absolute inset-y-0 w-px bg-zinc-600"
                      style={{ left: percent(column.outStartSec, totalSec) }}
                    />
                  ))}
              </div>
            </div>
          </div>
        )}

        {stems.map((stem, stemIndex) => {
          const dimmed = stem.muted || stem.soloedOut;
          const fxOpen = onFxChange !== undefined && openFx.has(stem.stemId);
          const proActive = stemFxHasPro(stem.pro);
          const fxActive = laneHasFx(stem.fx) || (proMode && proActive);
          const fxRowId = `${fxIdPrefix}-fx-${stemIndex}`;
          const gainDb = stem.gainDb ?? 0;
          const mask = grid ? sectionMask(stem.sections, blockCount) : [];
          const allOn = mask.every(Boolean);
          const allOff = mask.length > 0 && mask.every((on) => !on);
          return (
            <div
              key={stem.stemId}
              data-stem-id={stem.stemId}
              className={`remix-lane-row flex border-t border-zinc-800 ${
                dimmed ? "remix-lane-row-dimmed" : ""
              }`}
            >
              {/* Channel strip */}
              <div
                className={`sticky left-0 z-20 ${STRIP_WIDTH} shrink-0 bg-zinc-900 border-r border-zinc-800 px-2 py-2 flex flex-col gap-1`}
              >
                <div
                  className={`truncate text-xs font-medium ${
                    dimmed ? "text-zinc-500" : "text-zinc-200"
                  }`}
                  title={stem.name}
                >
                  {stem.name}
                </div>
                <div className="flex items-center gap-1 min-w-0">
                  <span className="truncate text-[10px] text-zinc-500 flex-1 min-w-0">
                    {[stemTypeNote(stem.name, stem.type), stem.soloedOut ? t("lanes.mutedBySolo") : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {onFxChange && (
                    <button
                      type="button"
                      aria-expanded={fxOpen}
                      aria-controls={fxOpen ? fxRowId : undefined}
                      aria-label={t("lanes.fxFor", { name: stem.name, isFxActive: (fxActive) ? "yes" : "no" })}
                      title={fxActive ? t("lanes.fxOn") : t("lanes.fxShow")}
                      disabled={disabled}
                      className={`relative shrink-0 rounded border px-1.5 text-[10px] disabled:opacity-40 remix-lane-fx-toggle ${
                        fxOpen || fxActive ? "" : "remix-lane-quiet"
                      } ${
                        fxOpen
                          ? "bg-ds-primary-container/20 border-ds-primary/60 text-ds-primary"
                          : "bg-transparent border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-100"
                      }`}
                      onClick={() => toggleFx(stem.stemId)}
                    >
                      {/* Spelled out (#1905): staging readers didn't know "FX". */}
                      {t("lanes.fx")}
                      {fxActive && (
                        <span
                          aria-hidden="true"
                          className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-ds-primary-container remix-lane-fx-dot"
                        />
                      )}
                    </button>
                  )}
                  {!proMode && proActive && (
                    // Saved Pro settings stay audible with Pro off: say so.
                    <span
                      title={PRO_BADGE_LABEL}
                      className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1 text-[10px] font-semibold text-amber-200 remix-lane-pro-badge"
                    >
                      {t("lanes.pro")}
                      <span className="sr-only"> — {PRO_BADGE_LABEL}</span>
                    </span>
                  )}
                  {grid && (
                    <>
                      <button
                        type="button"
                        disabled={disabled || allOn}
                        title={t("lanes.allOnTitle", { name: stem.name })}
                        className="shrink-0 rounded border border-zinc-700 bg-transparent px-1.5 text-[10px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:text-zinc-400 remix-lane-all-on remix-lane-quiet"
                        onClick={() => onSetSections(stem.stemId, null)}
                      >
                        {t("lanes.allOn")}
                      </button>
                      <button
                        type="button"
                        disabled={disabled || allOff}
                        title={t("lanes.allOffTitle", { name: stem.name })}
                        className="shrink-0 rounded border border-zinc-700 bg-transparent px-1.5 text-[10px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:text-zinc-400 remix-lane-all-off remix-lane-quiet"
                        onClick={() =>
                          onSetSections(
                            stem.stemId,
                            new Array<boolean>(blockCount).fill(false),
                          )
                        }
                      >
                        {t("lanes.allOff")}
                      </button>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={stem.muted}
                    aria-label={t("lanes.muteName", { name: stem.name })}
                    title={stem.muted ? t("lanes.unmute") : t("lanes.mute")}
                    disabled={disabled}
                    className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold disabled:opacity-50 remix-lane-mute ${
                      stem.muted
                        ? "bg-red-500/25 text-red-200 border-red-500/50"
                        : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
                    }`}
                    onClick={() => onToggleMute(stem.stemId)}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    aria-pressed={stem.soloed}
                    aria-label={t("lanes.soloName", { name: stem.name })}
                    title={
                      stem.soloed
                        ? t("lanes.clearSolo")
                        : t("lanes.soloTitle")
                    }
                    className={`h-5 w-5 shrink-0 rounded border text-[10px] font-semibold remix-lane-solo ${
                      stem.soloed
                        ? "bg-ds-primary-container/30 text-ds-primary border-ds-primary/60"
                        : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-100"
                    }`}
                    onClick={() => onToggleSolo(stem.stemId)}
                  >
                    S
                  </button>
                  <input
                    type="range"
                    min={GAIN_DB_MIN}
                    max={GAIN_DB_MAX}
                    step={0.5}
                    value={gainDb}
                    disabled={disabled}
                    aria-label={t("lanes.gainDb", { name: stem.name })}
                    className="h-1 min-w-0 flex-1 cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50 remix-lane-gain"
                    onChange={(event) =>
                      onGainChange(
                        stem.stemId,
                        clampGainDb(parseFloat(event.target.value)),
                      )
                    }
                  />
                  <span className="w-12 shrink-0 text-right text-[10px] tabular-nums text-zinc-300">
                    {formatGainDb(gainDb)}
                  </span>
                </div>
                {fxOpen && onFxChange && (
                  <LaneFxRow
                    id={fxRowId}
                    stem={stem}
                    disabled={disabled}
                    onFxChange={onFxChange}
                    onProChange={proMode ? onProChange : undefined}
                  />
                )}
              </div>

              {/* Lane */}
              <div
                className={`remix-lane relative flex-1 min-h-[4.5rem] select-none ${
                  dimmed ? "opacity-40" : ""
                }`}
                style={timelineStyle}
              >
                {!grid && totalSec !== null && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 cursor-pointer remix-lane-seek"
                    onClick={seekFromClick}
                  />
                )}
                {stem.peaks === null ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 top-1/2 h-1.5 -translate-y-1/2 animate-pulse rounded-full bg-zinc-700/70 remix-lane-waveform-loading"
                  />
                ) : structured && grid && totalSec !== null ? (
                  // Structure (#1899): each block draws the slice of the
                  // source waveform it plays.
                  columns.map((column, index) => (
                    <svg
                      key={index}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 h-full remix-lane-waveform remix-lane-block-waveform"
                      style={{
                        left: percent(column.outStartSec, totalSec),
                        width: `${fractionOf(column.outEndSec - column.outStartSec, totalSec) * 100}%`,
                      }}
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                    >
                      <line
                        x1={0}
                        x2={100}
                        y1={50}
                        y2={50}
                        className="stroke-zinc-700"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d={peaksToSvgPath(
                          slicePeaks(
                            boldStemPeaks.get(stem.stemId) ?? [],
                            grid.durationSeconds,
                            column.srcStartSec,
                            column.srcEndSec,
                          ),
                          100,
                          100,
                        )}
                        className="fill-white/60"
                      />
                    </svg>
                  ))
                ) : (
                  <svg
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full remix-lane-waveform"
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
                      d={peaksToSvgPath(boldStemPeaks.get(stem.stemId) ?? stem.peaks, 1000, 100)}
                      className={grid ? "fill-white/60" : "fill-neutral-200/90"}
                    />
                  </svg>
                )}
                {cellButtons(stem, mask)}
              </div>
            </div>
          );
        })}

        {beat && beatLaneStem && (
          <BeatLaneRow
            beat={beat}
            name={beatLaneStem.name}
            disabled={disabled}
            timelineStyle={timelineStyle}
            totalSec={totalSec}
            onToggleMute={() => onToggleBeatMute?.()}
            onToggleSolo={() => onToggleBeatSolo?.()}
            onGainChange={(gainDb) => onBeatGainChange?.(gainDb)}
            cells={cellButtons(
              beatLaneStem,
              grid ? sectionMask(beat.blocks, blockCount) : [],
            )}
          />
        )}

        {(parts ?? []).map((part) => {
          const laneStem: LaneStem = {
            stemId: partLaneId(part.partId),
            name: say(part.name),
            type: "ai part",
            muted: part.muted,
            soloed: part.soloed,
            soloedOut: part.soloedOut,
            gainDb: part.gainDb,
            sections: part.blocks,
            peaks: part.peaks,
          };
          return (
            <PartLaneRow
              key={part.partId}
              part={part}
              disabled={disabled}
              timelineStyle={timelineStyle}
              totalSec={totalSec}
              onToggleMute={() => onTogglePartMute?.(part.partId)}
              onToggleSolo={() => onTogglePartSolo?.(part.partId)}
              onGainChange={(gainDb) => onPartGainChange?.(part.partId, gainDb)}
              onTryOtherTakes={
                onTryOtherTakes ? () => onTryOtherTakes(part.partId) : undefined
              }
              onRemove={onRemovePart ? () => onRemovePart(part.partId) : undefined}
              cells={cellButtons(
                laneStem,
                grid ? sectionMask(part.blocks, blockCount) : [],
                part.cellNotes,
              )}
            />
          );
        })}

        {/* Loop band + playhead overlay (spans ruler and lanes) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 ${STRIP_OFFSET} z-10`}
        >
          {loopColumn && totalSec !== null && (
            <div
              className="remix-lane-loop-band absolute inset-y-0 border-x border-ds-primary/60 bg-ds-primary-container/10"
              style={{
                left: percent(loopColumn.outStartSec, totalSec),
                width: `${fractionOf(loopColumn.outEndSec - loopColumn.outStartSec, totalSec) * 100}%`,
              }}
            />
          )}
          {totalSec !== null && (
            <LanePlayhead
              getPositionSec={getPositionSec}
              totalSec={totalSec}
              playing={playing}
            />
          )}
        </div>
      </div>
      {openMenu && grid && structureState && (
        <LaneBlockMenu
          key={openMenu.index}
          ref={menuRef}
          id={`${fxIdPrefix}-block-menu-${openMenu.index}`}
          label={t("lanes.optionsFor", { sectionPlaceLabel: say(sectionPlaceLabel(grid, columns[openMenu.index].section)) })}
          entries={blockMenuEntries(structureState, openMenu.index, grid)}
          initialFocus={openMenu.focus}
          style={{ top: openMenu.top, left: openMenu.left }}
          onSelect={(action) => selectBlockAction(openMenu.index, action)}
          onClose={(returnFocus) =>
            closeBlockMenu(returnFocus ? openMenu.index : null)
          }
        />
      )}
      {kindsShown.length > 0 && (
        <div
          className="sticky left-0 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-800 px-2 py-1.5 text-[11px] text-zinc-400 remix-lane-section-legend"
          role="note"
          aria-label={t("lanes.colours")}
        >
          <span className="text-zinc-400">
            {anyGuessed ? t("lanes.guessed") : t("lanes.fromCues")}
          </span>
          {kindsShown.map((kind) => (
            <span key={kind} className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className={`inline-block h-2 w-2 rounded-full ${REMIX_SECTION_KIND_STYLES[kind].swatch}`}
              />
              {t("lanes.kind", { kind })}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
