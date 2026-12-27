"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, MouseEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  intentForSwitch,
  isAiIntent,
  REMIX_AI_INTENTS,
  type RemixIntent,
} from "../../lib/remixIntent";
import type { RemixRecipe } from "../../lib/remixRecipes";
import {
  activeVibeId,
  formatFxAmount,
  formatFxKey,
  formatFxSpeed,
  formatFxTone,
  REMIX_FX_MASTER_RANGES,
  REMIX_FX_SEMITONES_RANGE,
  REMIX_VIBES,
  remixFxMaster,
  remixFxPitch,
  type RemixFxMaster,
  type RemixFxRecipe,
  type RemixVibeId,
} from "../../lib/remixFx";
import type { RemixSectionGrid } from "../../lib/api";
import {
  activeBeatPresetId,
  BEAT_PRESETS,
  beatPresetPattern,
  defaultBeat,
  REMIX_BEAT_INSTRUMENT_LABELS,
  REMIX_BEAT_INSTRUMENTS,
  REMIX_BEAT_KIT_IDS,
  REMIX_BEAT_KIT_LABELS,
  REMIX_BEAT_STEPS,
  REMIX_BEAT_SWING_RANGE,
  toggleBeatStep,
  type RemixBeatPresetId,
  type RemixBeatRecipe,
} from "../../lib/remixBeat";
import {
  formatSongLength,
  parseRemixDescription,
  planToEdits,
  REMIX_DESCRIBE_MAX_LENGTH,
  REMIX_DESCRIBE_SHAPE_LABELS,
  removeDescribeChange,
  sameDescribeEdits,
  withStemVolumesOf,
  type RemixDescribeChange,
  type RemixDescribeContext,
  type RemixDescribeEdits,
  type RemixIntentPlan,
} from "../../lib/remixDescribe";
import {
  mergeAssistedDirectives,
  sanitizeAssistedDirectives,
} from "../../lib/remixDescribeAssist";
import {
  extendedMix,
  normalizeRemixStructure,
  REMIX_STRUCTURE_SCHEMA_VERSION,
  resetStructure,
  shortEdit,
  structureTimeline,
  structureTooLongReason,
  type RemixStructureEditResult,
  type RemixStructureEditState,
} from "../../lib/remixStructure";
import type { StretchPreviewState } from "./useRemixTransport";
import { RemixPartsSection, type RemixPartsModel } from "./RemixPartsSection";

export const REMIX_STUDIO_LOCKED_NOTE =
  "This remix is published — the studio is locked.";

export const STEM_MIX_FREE_NOTE =
  "Free — renders your arrangement exactly as you hear it.";

/** Under "Render mix" on the Add AI side (#1901): parts render for free. */
export const PARTS_RENDER_NOTE =
  "Free — renders your arrangement, AI parts included, exactly as you hear it.";

export const EXPERIMENTAL_AI_LABEL = "Experimental: change the whole track";
export const EXPERIMENTAL_AI_NOTE =
  "These re-generate the whole song with AI in one go. They take longer, cost more and are harder to steer than adding a part.";

/** Under "Also render stems" (#2550). */
export const RENDER_STEMS_NOTE =
  "Each layer as its own 24-bit FLAC file, before the master, for a DAW or a DJ set. Download them with Export stems; that takes the artist's agreement to release outside Resonate.";

export type RemixCreatePrimaryAction = {
  label: string;
  enabled: boolean;
  /** Honest reason the action is unavailable, shown under the button. */
  reason: string | null;
  busy: boolean;
  onClick(): void;
};

export type RemixCreatePanelProps = {
  intent: RemixIntent;
  onIntentChange(intent: RemixIntent): void;
  prompt: string;
  onPromptChange(prompt: string): void;
  /** Prompt presets for the active intent's mode (presetsForMode). */
  presets: readonly { label: string; prompt: string }[];
  activePresetLabel: string | null;
  /** Separated stems the AI can replace (reference stems excluded). */
  replaceStemOptions: { stemId: string; name: string }[];
  replaceStemId: string | null;
  onReplaceStemChange(stemId: string | null): void;
  recipes: RemixRecipe[];
  onApplyRecipe(id: RemixRecipe["id"]): void;
  /** Effects recipe (#1897); the Vibe section edits its master controls. */
  effects: RemixFxRecipe | null;
  onApplyVibe(id: RemixVibeId): void;
  onMasterFxChange(key: keyof RemixFxMaster, value: number): void;
  /**
   * Tempo & key (#1898): sets Keep original pitch and/or the key shift;
   * absent = the pair is hidden.
   */
  onPitchChange?(pitch: { keepPitch?: boolean; semitones?: number }): void;
  /** The preview's tempo & key preparation and its retry (#1898). */
  tempoKeyPreview?: StretchPreviewState & { onRetry(): void };
  /**
   * One-click song length & shape options (#1899); absent/empty = the
   * section is hidden (no section grid).
   */
  structureOptions?: RemixStructureShapeOption[];
  onApplyStructure?(id: RemixStructureShapeId): void;
  /**
   * "Describe it" (#1900): the current edits, stems and grid the proposal
   * is computed from; absent = the box is hidden.
   */
  describeContext?: RemixDescribeContext;
  /**
   * Sets the described edits (Apply) or restores the previous ones (Undo).
   * Apply may return an opaque undo token (the studio's snapshot of the
   * lanes the slice does not carry, #1936); Undo hands it back in `undo`.
   */
  onApplyEdits?(edits: RemixDescribeEdits, undo?: { token: unknown }): unknown;
  /** Describe it's state, kept by the editor across Play and Studio. */
  describeState?: DescribeRemixState;
  onDescribeStateChange?(state: DescribeRemixState): void;
  /**
   * Beat maker (#1902): the current beat (null = none) and whether the
   * track has a bar grid with a measured tempo. The "Add a beat" section
   * shows only with `onBeatChange`; it receives null to remove the beat.
   */
  beat?: RemixBeatRecipe | null;
  beatAvailable?: boolean;
  onBeatChange?(beat: RemixBeatRecipe | null): void;
  primary: RemixCreatePrimaryAction;
  /**
   * "Also render stems" (#2550, Pro, Mix stems only): shown above Render
   * mix on the mix side; absent = hidden.
   */
  renderStems?: { checked: boolean; onChange(checked: boolean): void };
  creditMeter: ReactNode;
  attribution: ReactNode;
  /** Published remix: everything is read-only. */
  locked: boolean;
  /**
   * "Add a part" (#1901): with it, the Add AI side opens on the part flow
   * and the whole-track intents move under an "Experimental" disclosure.
   */
  parts?: RemixPartsModel;
  /** Private Lyria 4 accompaniment comparison trial (#2980); absent = hidden. */
  lyria4Pilot?: ReactNode;
  /**
   * The Add AI side is showing while the intent is still the free mix (the
   * part flow doesn't change the saved mode). With `onAiSideChange`, the
   * switch toggles this instead of asking for a whole-track intent.
   */
  aiSide?: boolean;
  onAiSideChange?(ai: boolean): void;
};

/**
 * A "Mix stems" | "Add AI" switch click. With the part flow (#1901) the AI
 * side opens on "Add a part" and keeps the saved (free mix) mode; leaving it
 * drops a whole-track intent back to the mix. Without it, the switch picks
 * an intent as before.
 */
export function switchCreateSide(
  side: "mix" | "ai",
  intent: RemixIntent,
  handlers: Pick<RemixCreatePanelProps, "onIntentChange" | "onAiSideChange">,
): void {
  if (!handlers.onAiSideChange) {
    handlers.onIntentChange(intentForSwitch(side, intent));
    return;
  }
  handlers.onAiSideChange(side === "ai");
  if (side === "mix" && isAiIntent(intent)) handlers.onIntentChange("mix");
}

/** Whether the primary Create action may run right now. */
export function primaryActionable(
  primary: Pick<RemixCreatePrimaryAction, "enabled" | "busy">,
  locked: boolean,
): boolean {
  return primary.enabled && !primary.busy && !locked;
}

/**
 * Click handler for the primary action: an aria-disabled button stays
 * focusable and explains itself, but a click never runs the action.
 */
export function primaryClickHandler(
  primary: RemixCreatePrimaryAction,
  locked: boolean,
): (event: Pick<MouseEvent, "preventDefault">) => void {
  return (event) => {
    if (!primaryActionable(primary, locked)) {
      event.preventDefault();
      return;
    }
    primary.onClick();
  };
}

/** One-click structure shapes (#1899). */
export type RemixStructureShapeId = "original" | "extended" | "short";

export type RemixStructureShapeOption = {
  id: RemixStructureShapeId;
  label: string;
  description: string;
  /** The current structure already is this shape. */
  pressed: boolean;
  enabled: boolean;
  /** Honest reason when the shape can't be applied. */
  reason: string | null;
  /** Plain length change, e.g. "3:36 → 4:48"; just "4:48" when pressed. */
  lengthLabel: string | null;
};

export const REMIX_STRUCTURE_SHAPES: readonly {
  id: RemixStructureShapeId;
  label: string;
  description: string;
}[] = [
  {
    id: "original",
    label: REMIX_DESCRIBE_SHAPE_LABELS.original,
    description: "The song as released, in its original order",
  },
  {
    id: "extended",
    label: REMIX_DESCRIBE_SHAPE_LABELS.extended,
    description: "Longer intro and outro — handy for DJs",
  },
  {
    id: "short",
    label: REMIX_DESCRIBE_SHAPE_LABELS.short,
    description: "About a third shorter, fades out",
  },
];

// m:ss song lengths live with the describe diff, which shows them too.
export { formatSongLength } from "../../lib/remixDescribe";

function shapeOp(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
  id: RemixStructureShapeId,
): RemixStructureEditResult | null {
  switch (id) {
    case "original":
      return resetStructure(state, grid);
    case "extended":
      return extendedMix(grid, state);
    case "short":
      return shortEdit(grid, state);
  }
}

function currentStructureKey(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
): string {
  return JSON.stringify(
    normalizeRemixStructure(
      { schemaVersion: REMIX_STRUCTURE_SCHEMA_VERSION, blocks: state.blocks },
      grid.sections.length,
    ),
  );
}

/**
 * The structure edit for a shape (#1899); null when the shape is refused or
 * already applied (so re-pressing it never reshuffles the masks).
 */
export function structureShapeResult(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
  id: RemixStructureShapeId,
): RemixStructureEditResult | null {
  const result = shapeOp(grid, state, id);
  if (!result) return null;
  return JSON.stringify(result.structure) === currentStructureKey(grid, state)
    ? null
    : result;
}

/** The three shape buttons for the current structure (#1899). */
export function structureShapeOptions(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
): RemixStructureShapeOption[] {
  const current = currentStructureKey(grid, state);
  const currentSec = structureTimeline(grid, state.blocks).durationSec;
  return REMIX_STRUCTURE_SHAPES.map((shape) => {
    const result = shapeOp(grid, state, shape.id);
    if (!result) {
      return {
        ...shape,
        pressed: false,
        enabled: false,
        // Only the extended mix can be refused on a real grid: the cap.
        reason:
          shape.id === "extended" && grid.sections.length > 0
            ? structureTooLongReason(grid)
            : "Not available for this song",
        lengthLabel: null,
      };
    }
    const pressed = JSON.stringify(result.structure) === current;
    const nextSec = structureTimeline(grid, result.blocks).durationSec;
    return {
      ...shape,
      pressed,
      enabled: true,
      reason: null,
      lengthLabel: pressed
        ? formatSongLength(nextSec)
        : `${formatSongLength(currentSec)} → ${formatSongLength(nextSec)}`,
    };
  });
}

/**
 * Song length & shape (#1899): one-click structure options with the length
 * change spelled out.
 */
function StructureShapeSection({
  options,
  onApply,
  locked,
}: {
  options: RemixStructureShapeOption[];
  onApply(id: RemixStructureShapeId): void;
  locked: boolean;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const labelId = `${useId()}-shape`;
  return (
    <div className="mt-4 remix-structure-shapes">
      <div className="text-xs text-zinc-500 mb-2" id={labelId}>
        {t("create.shape")}
      </div>
      <div className="grid gap-2" role="group" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.pressed}
            disabled={locked || !option.enabled}
            title={say(option.reason) ?? undefined}
            className={`text-left rounded-md border px-3 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60 remix-structure-shape-btn remix-structure-shape-${option.id} ${
              option.pressed
                ? "border-ds-primary/60 bg-ds-primary-container/15"
                : "border-zinc-700 bg-zinc-950 hover:border-ds-primary/60 hover:bg-ds-primary-container/10"
            }`}
            onClick={() => onApply(option.id)}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span
                className={`text-sm ${option.pressed ? "text-ds-primary" : "text-zinc-200"}`}
              >
                {say(option.label)}
              </span>
              {option.lengthLabel && (
                <span className="shrink-0 text-xs tabular-nums text-zinc-400 remix-structure-shape-length">
                  {option.lengthLabel}
                </span>
              )}
            </span>
            <span className="block text-xs text-zinc-500">{say(option.description)}</span>
            {option.reason && (
              <span className="block text-xs text-zinc-500 remix-structure-shape-reason">
                {say(option.reason)}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Add a beat" (#1902): a code-synthesized drum kit, pattern presets, a
// 16-step grid and a groove (swing) control.

export const BEAT_NEEDS_TEMPO_NOTE =
  "The beat maker needs a measured tempo, and this track doesn't have one yet.";

/** Groove (swing) in plain words. */
export function formatBeatGroove(swing: number): string {
  if (!(swing > 0)) return "Straight";
  return `${Math.round((swing / REMIX_BEAT_SWING_RANGE.max) * 100)}% swung`;
}

/**
 * A preset press: a new beat with the Punchy kit, or the current beat with
 * the preset's pattern (kit, groove, level and blocks kept).
 */
export function beatAfterPreset(
  beat: RemixBeatRecipe | null,
  presetId: RemixBeatPresetId,
): RemixBeatRecipe {
  return beat
    ? { ...beat, pattern: beatPresetPattern(presetId) }
    : defaultBeat(presetId, "punchy");
}

export type BeatMakerViewProps = {
  /** Prefix for element ids (from useId in `BeatMakerSection`). */
  idPrefix: string;
  beat: RemixBeatRecipe | null;
  available: boolean;
  onChange(beat: RemixBeatRecipe | null): void;
  locked: boolean;
};

/** "Add a beat" (#1902) section; hook-free, every state renders from props. */
export function BeatMakerSection(props: Omit<BeatMakerViewProps, "idPrefix">) {
  return <BeatMakerView idPrefix={useId()} {...props} />;
}

export function BeatMakerView({
  idPrefix,
  beat,
  available,
  onChange,
  locked,
}: BeatMakerViewProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const labelId = `${idPrefix}-beat`;
  const presetsLabelId = `${idPrefix}-beat-presets`;
  const grooveId = `${idPrefix}-beat-groove`;
  const activePreset = activeBeatPresetId(beat);
  const choosePreset = (presetId: RemixBeatPresetId) => {
    if (locked) return;
    onChange(beatAfterPreset(beat, presetId));
  };
  return (
    <div className="mt-4 remix-beat-maker">
      <div className="text-xs text-zinc-500 mb-2" id={labelId}>
        {t("create.addBeat")}
      </div>
      {!available ? (
        <p className="text-xs text-zinc-400 remix-beat-needs-tempo">
          {say(BEAT_NEEDS_TEMPO_NOTE)}
        </p>
      ) : (
        <div className="space-y-3" role="group" aria-labelledby={labelId}>
          {beat && (
            <div
              className="grid grid-cols-3 rounded-md border border-zinc-700 overflow-hidden remix-beat-kits"
              role="group"
              aria-label={t("create.drumKit")}
            >
              {REMIX_BEAT_KIT_IDS.map((kit) => {
                const active = beat.kit === kit;
                return (
                  <button
                    key={kit}
                    type="button"
                    aria-pressed={active}
                    disabled={locked}
                    className={`px-2 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 remix-beat-kit remix-beat-kit-${kit} ${
                      active
                        ? "bg-ds-primary-container/25 text-ds-primary"
                        : "bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                    }`}
                    onClick={() => {
                      if (!locked) onChange({ ...beat, kit });
                    }}
                  >
                    {REMIX_BEAT_KIT_LABELS[kit]}
                  </button>
                );
              })}
            </div>
          )}
          <div>
            {beat && (
              <div className="text-[11px] text-zinc-500 mb-1" id={presetsLabelId}>
                {t("create.startPattern")}
              </div>
            )}
            <div
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              role="group"
              aria-label={beat ? t("create.beatPatterns") : t("create.chooseBeat")}
            >
              {BEAT_PRESETS.map((preset) => {
                const active = preset.id === activePreset;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={beat ? active : undefined}
                    disabled={locked}
                    title={say(preset.description)}
                    className={`rounded-md border px-2 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 remix-beat-preset remix-beat-preset-${preset.id} ${
                      active
                        ? "border-ds-primary/60 bg-ds-primary-container/15 text-ds-primary"
                        : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-ds-primary/60 hover:bg-ds-primary-container/10"
                    }`}
                    onClick={() => choosePreset(preset.id)}
                  >
                    {say(preset.label)}
                  </button>
                );
              })}
            </div>
          </div>
          {beat && (
            <>
              <BeatStepGrid beat={beat} locked={locked} onChange={onChange} />
              <div className="remix-beat-groove">
                <div className="flex items-baseline justify-between text-xs">
                  <label htmlFor={grooveId} className="text-zinc-300">
                    {t("create.groove")}
                  </label>
                  <span className="tabular-nums text-zinc-400">
                    {say(formatBeatGroove(beat.swing))}
                  </span>
                </div>
                <input
                  id={grooveId}
                  type="range"
                  min={REMIX_BEAT_SWING_RANGE.min}
                  max={REMIX_BEAT_SWING_RANGE.max}
                  step={0.05}
                  value={beat.swing}
                  disabled={locked}
                  aria-valuetext={say(formatBeatGroove(beat.swing))}
                  className="mt-1 h-1 w-full cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50"
                  onChange={(event) => {
                    if (!locked) {
                      onChange({ ...beat, swing: parseFloat(event.target.value) });
                    }
                  }}
                />
                <div
                  aria-hidden="true"
                  className="mt-0.5 flex justify-between text-[10px] text-zinc-500"
                >
                  <span>{t("create.straight")}</span>
                  <span>{t("create.swung")}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={locked}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-sm text-zinc-300 transition-colors hover:border-red-500/60 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-50 remix-beat-remove"
                onClick={() => {
                  if (!locked) onChange(null);
                }}
              >
                {t("create.removeBeat")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The 5-row × 16-step grid; steps are grouped by beat (4 sixteenths). */
export function BeatStepGrid({
  beat,
  locked,
  onChange,
}: {
  beat: RemixBeatRecipe;
  locked: boolean;
  onChange(beat: RemixBeatRecipe): void;
}) {
  const t = useTranslations("Remix");
  const quarters = Array.from({ length: REMIX_BEAT_STEPS / 4 }, (_, quarter) =>
    Array.from({ length: 4 }, (_, step) => quarter * 4 + step),
  );
  return (
    <div
      className="space-y-1 overflow-x-auto remix-beat-grid"
      role="group"
      aria-label={t("create.beatSteps")}
    >
      {REMIX_BEAT_INSTRUMENTS.map((instrument) => {
        const label = REMIX_BEAT_INSTRUMENT_LABELS[instrument];
        const row = beat.pattern[instrument];
        return (
          <div
            key={instrument}
            className={`flex items-center gap-1.5 remix-beat-row remix-beat-row-${instrument}`}
          >
            <span className="w-14 shrink-0 text-[10px] text-zinc-400">{label}</span>
            <div className="flex flex-1 gap-1.5">
              {quarters.map((steps, quarter) => (
                <div key={quarter} className="flex flex-1 gap-0.5">
                  {steps.map((step) => {
                    const on = row[step] === true;
                    return (
                      <button
                        key={step}
                        type="button"
                        aria-pressed={on}
                        aria-label={t("create.beatStep", { label, step: step + 1 })}
                        disabled={locked}
                        className={`h-5 min-w-[0.75rem] flex-1 rounded-sm border transition-colors disabled:cursor-not-allowed disabled:opacity-50 remix-beat-step ${
                          on
                            ? "border-ds-primary/70 bg-ds-primary-container/60 hover:bg-ds-primary-container/70"
                            : quarter % 2 === 0
                              ? "border-zinc-700 bg-zinc-800 hover:bg-zinc-700"
                              : "border-zinc-700 bg-zinc-900 hover:bg-zinc-700"
                        }`}
                        onClick={() => {
                          if (!locked) onChange(toggleBeatStep(beat, instrument, step));
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Describe it" (#1900): plain words → a visible diff of control changes.

/**
 * Tappable ideas under the box (#3148): each chip's own label is what gets
 * read, in the listener's language, so the chips also show the vocabulary.
 * `remixDescribe.test.ts` checks every label parses in every catalog.
 */
export const DESCRIBE_IDEA_KEYS = [
  "ideaSlower",
  "ideaDreamy",
  "ideaDarker",
  "ideaHeavier",
  "ideaMoreBass",
  "ideaNoDrums",
  "ideaOnlyVocals",
  "ideaLonger",
] as const;

/**
 * The optional model reader (#3148), provided by the editor only when the
 * server says it is on. Null: words are read on the device and never sent.
 */
export type RemixDescribeAssist = { read(text: string): Promise<unknown> };
export const RemixDescribeAssistContext = createContext<RemixDescribeAssist | null>(null);

export const DESCRIBE_APPLIED_NOTE = "Applied. Remove any change you don't want.";
export const DESCRIBE_PRIVACY_NOTE = "Understood on your device — nothing is sent.";

/** What the words would change for a parsed description. */
export type DescribeProposal = {
  /** Proposed edits (unchanged when there is nothing to change). */
  edits: RemixDescribeEdits;
  changes: RemixDescribeChange[];
  /** Missing parts, refused shapes and unsupported asks, in plain words. */
  skipped: string[];
  unrecognizedWords: string[];
  /** Whether any word was understood (a directive or an honest note). */
  understood: boolean;
};

/** The proposal for a plan against the current edits (pure). */
export function describeProposal(
  plan: RemixIntentPlan,
  context: RemixDescribeContext,
): DescribeProposal {
  const result = planToEdits(plan, context);
  return {
    edits: result.edits,
    changes: result.changes,
    skipped: [...result.skipped, ...plan.notes],
    unrecognizedWords: plan.unrecognizedWords,
    understood: plan.directives.length > 0 || plan.notes.length > 0,
  };
}

export type DescribeRemixViewProps = {
  text: string;
  onTextChange(text: string): void;
  /** Understand the words and apply them to the live preview (#2948). */
  onSubmit(): void;
  /** The last description's outcome; null before any. */
  result: DescribeProposal | null;
  /**
   * The changes still in place from the last description, as removable
   * chips; empty once undone or overtaken by other edits.
   */
  liveChanges: RemixDescribeChange[];
  onRemoveChange(index: number): void;
  /** Puts back everything the last description changed. */
  onUndo(): void;
  onDismiss(): void;
  locked: boolean;
  /** Reads an idea chip's label as if it were typed. */
  onIdea?(text: string): void;
  /** The model reader is on: unread words are sent, and the note says so. */
  assisted?: boolean;
  /** A model reading is in flight. */
  reading?: boolean;
};

/** Stateless "Describe it" box; every state renders from props. */
export function DescribeRemixView({
  text,
  onTextChange,
  onSubmit,
  result,
  liveChanges,
  onRemoveChange,
  onUndo,
  onDismiss,
  locked,
  onIdea,
  assisted = false,
  reading = false,
}: DescribeRemixViewProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const id = useId();
  const inputId = `${id}-describe`;
  const privacyId = `${id}-describe-privacy`;
  const busy = locked || reading;
  const canSubmit = !busy && text.trim().length > 0;
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canSubmit) onSubmit();
  };
  const applied = liveChanges.length > 0;
  return (
    <form className="remix-describe" onSubmit={handleSubmit}>
      <label htmlFor={inputId} className="block text-xs text-zinc-500 mb-1">
        {t("create.describe")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          type="text"
          value={text}
          maxLength={REMIX_DESCRIBE_MAX_LENGTH}
          placeholder={t("create.describePlaceholder")}
          disabled={busy}
          autoComplete="off"
          enterKeyHint="go"
          aria-describedby={privacyId}
          className="min-w-[12rem] flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-ds-primary/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 remix-describe-input"
          onChange={(event) =>
            onTextChange(event.target.value.slice(0, REMIX_DESCRIBE_MAX_LENGTH))
          }
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className="shrink-0 rounded-md border border-ds-primary bg-ds-primary-container px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-ds-primary-hover disabled:cursor-not-allowed disabled:opacity-50 remix-describe-submit"
        >
          {reading ? t("create.describeReading") : t("create.tryIt")}
        </button>
      </div>
      {onIdea && (
        <ul
          aria-label={t("create.describeIdeas")}
          className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0 remix-describe-ideas"
        >
          {DESCRIBE_IDEA_KEYS.map((key) => {
            const label = t(`create.${key}`);
            return (
              <li key={key}>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-ds-primary/60 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 remix-describe-idea"
                  onClick={() => onIdea(label)}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p id={privacyId} className="mt-2 text-xs text-zinc-500 remix-describe-privacy">
        {t("create.describeScope")}{" "}
        {assisted ? t("create.describePrivacyAssisted") : say(DESCRIBE_PRIVACY_NOTE)}
      </p>
      <div aria-live="polite" className="remix-describe-proposal">
        {applied && (
          <div className="mt-2 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 remix-describe-applied">
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
              <span>{say(DESCRIBE_APPLIED_NOTE)}</span>
              <button
                type="button"
                disabled={locked}
                className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 remix-describe-undo"
                onClick={onUndo}
              >
                {t("create.undoAll")}
              </button>
            </div>
            <ul className="mt-2 flex flex-wrap gap-1.5 remix-describe-changes">
              {liveChanges.map((change, index) => (
                <li
                  key={`${change.label}-${index}`}
                  className="flex items-center gap-1 rounded-full border border-ds-primary/40 bg-ds-primary-container/10 py-0.5 pl-2.5 pr-1 text-xs remix-describe-change"
                >
                  <span className="text-zinc-200">{say(change.label)}</span>
                  <span className="tabular-nums text-zinc-400">
                    {say(change.from)} <span aria-hidden="true">→</span>
                    <span className="sr-only">{t("create.to")}</span>{" "}
                    <span className="text-ds-primary">{say(change.to)}</span>
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={t("create.removeChange", { label: say(change.label) })}
                    title={t("create.removeChangeTitle")}
                    className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full border-0 bg-transparent text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 remix-describe-remove"
                    onClick={() => onRemoveChange(index)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {result && !applied && (
          <div className="mt-2 flex items-start justify-between gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2">
            {result.understood ? (
              result.changes.length === 0 && result.skipped.length > 0 ? (
                // Why nothing changed (#3148): a missing part, or an ask no
                // control can do, said in the box itself.
                <div className="space-y-1 text-sm text-zinc-300 remix-describe-nothing">
                  {result.skipped.map((note) => (
                    <p key={note} className="remix-describe-skipped">
                      {say(note)}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-zinc-300 remix-describe-nothing">
                  {result.changes.length > 0 ? t("create.noLonger") : t("create.nothingAlready")}
                </p>
              )
            ) : (
              <p className="text-sm text-zinc-300 remix-describe-not-understood">
                {result.unrecognizedWords.length > 0
                  ? t("create.describeUnknownWords", {
                      words: result.unrecognizedWords
                        .slice(0, 4)
                        .map((word) => `"${word}"`)
                        .join(", "),
                    })
                  : t("create.describeUnknown")}{" "}
                {onIdea ? t("create.describeTryIdea") : t("create.describeTryWords")}
              </p>
            )}
            <button
              type="button"
              aria-label={t("create.dismiss")}
              className="shrink-0 rounded-md bg-transparent px-1.5 text-sm text-zinc-500 hover:text-zinc-200 remix-describe-dismiss"
              onClick={onDismiss}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}
        {result &&
          (applied || result.changes.length > 0) &&
          result.skipped.map((note) => (
            <p key={note} className="mt-1 text-xs text-zinc-500 remix-describe-skipped">
              {say(note)}
            </p>
          ))}
        {result?.understood && result.unrecognizedWords.length > 0 && (
          <p className="mt-1 text-xs text-zinc-500 remix-describe-unrecognized">
            {t("create.notUnderstood", { unrecognizedWords: result.unrecognizedWords.join(", ") })}
          </p>
        )}
      </div>
    </form>
  );
}

/**
 * "Describe it" (#1900, live since #2948): the words apply to the live
 * preview at once, like every other control. Each change shows as a chip
 * that removes just that change; Undo all puts back everything from before
 * the description while nothing else has changed since.
 */
/** Describe it's text, proposal and applied chips; the editor keeps it so
 * it survives a switch between the Play and Studio views. */
export type DescribeRemixState = {
  text: string;
  result: DescribeProposal | null;
  applied: {
    before: RemixDescribeEdits;
    after: RemixDescribeEdits;
    changes: RemixDescribeChange[];
    /** What the first apply returned, handed back on Undo all. */
    undoToken: unknown;
  } | null;
};

export const EMPTY_DESCRIBE_STATE: DescribeRemixState = {
  text: "",
  result: null,
  applied: null,
};

export function DescribeRemixSection({
  context,
  onApplyEdits,
  locked,
  state: controlled,
  onStateChange,
}: {
  context: RemixDescribeContext;
  onApplyEdits(edits: RemixDescribeEdits, undo?: { token: unknown }): unknown;
  locked: boolean;
  /** Optional lifted state (the editor's), else the section keeps its own. */
  state?: DescribeRemixState;
  onStateChange?(state: DescribeRemixState): void;
}) {
  const [own, setOwn] = useState<DescribeRemixState>(EMPTY_DESCRIBE_STATE);
  const state = controlled ?? own;
  const setState = onStateChange ?? setOwn;
  const { text, result, applied } = state;
  const assist = useContext(RemixDescribeAssistContext);
  const [reading, setReading] = useState(false);
  // A model reading takes a moment: apply it to what is on screen when it
  // comes back, not to the edits from when it was asked.
  const latest = useRef({ state, setState, context, onApplyEdits, locked });
  useEffect(() => {
    latest.current = { state, setState, context, onApplyEdits, locked };
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Chips and Undo stay only while the described edits are still in place.
  // Volumes count only when the description changed one (#3148); otherwise
  // they stay the listener's own, through Undo too.
  const touchesVolume =
    applied?.changes.some((change) => change.target.kind === "stemGain") ?? false;
  const live =
    !!applied && sameDescribeEdits(context.edits, applied.after, { volume: touchesVolume });
  const keepVolumes = <E extends RemixDescribeEdits>(edits: E): E =>
    touchesVolume ? edits : withStemVolumesOf(edits, context.edits);

  const applyPlan = (plan: RemixIntentPlan, words: string) => {
    const now = latest.current;
    if (now.locked) return;
    const proposal = describeProposal(plan, now.context);
    if (proposal.changes.length === 0) {
      now.setState({ ...now.state, text: words, result: proposal, applied: null });
      return;
    }
    const undoToken = now.onApplyEdits(proposal.edits);
    now.setState({
      ...now.state,
      text: words,
      result: proposal,
      applied: {
        before: now.context.edits,
        after: proposal.edits,
        changes: proposal.changes,
        undoToken,
      },
    });
  };
  const submit = (words: string) => {
    if (locked || reading || words.trim().length === 0) return;
    const plan = parseRemixDescription(words);
    // The device read every word, or the model reader is off: done here.
    if (!assist || plan.unrecognizedWords.length === 0) {
      latest.current = { state, setState, context, onApplyEdits, locked };
      applyPlan(plan, words);
      return;
    }
    setState({ ...state, text: words });
    setReading(true);
    assist
      .read(words)
      .then(
        (answer) => mergeAssistedDirectives(plan, sanitizeAssistedDirectives(answer)),
        // Any failure: the on-device reading stands.
        () => plan,
      )
      .then((read) => {
        if (!mounted.current) return;
        setReading(false);
        applyPlan(read, words);
      });
  };
  return (
    <DescribeRemixView
      text={text}
      onTextChange={(value) => setState({ ...state, text: value })}
      onSubmit={() => submit(text)}
      onIdea={submit}
      assisted={assist !== null}
      reading={reading}
      result={result}
      liveChanges={live && applied ? applied.changes : []}
      onRemoveChange={(index) => {
        if (locked || !applied || !live) return;
        const removed = removeDescribeChange(applied, index);
        const next = keepVolumes(removed.edits);
        const { changes } = removed;
        onApplyEdits(next);
        setState(
          changes.length > 0
            ? { ...state, applied: { ...applied, after: next, changes } }
            : { ...state, applied: null, result: null },
        );
      }}
      onUndo={() => {
        if (locked || !applied) return;
        onApplyEdits(keepVolumes(applied.before), { token: applied.undoToken });
        setState({ ...state, applied: null, result: null });
      }}
      onDismiss={() => setState({ ...state, result: null })}
      locked={locked}
    />
  );
}

type MasterControl = {
  key: keyof RemixFxMaster;
  label: string;
  step: number;
  low: string;
  high: string;
  /** Label under the default position (speed's "Original"). */
  center?: string;
  format(value: number): string;
};

/** The four master controls, in plain language (#1897). */
export const VIBE_MASTER_CONTROLS: readonly MasterControl[] = [
  {
    key: "speed",
    label: "Speed",
    step: 0.01,
    low: "Slowed",
    high: "Sped up",
    center: "Original",
    format: formatFxSpeed,
  },
  { key: "space", label: "Space", step: 0.01, low: "Dry", high: "Roomy", format: formatFxAmount },
  { key: "tone", label: "Tone", step: 0.01, low: "Darker", high: "Brighter", format: formatFxTone },
  { key: "warmth", label: "Warmth", step: 0.01, low: "Clean", high: "Warm", format: formatFxAmount },
];

export const KEEP_PITCH_HINT =
  "Change the tempo without making voices sound higher or lower.";
export const KEY_LOWEST_TITLE = "This is the lowest key (6 semitones down).";
export const KEY_HIGHEST_TITLE = "This is the highest key (6 semitones up).";
export const TEMPO_KEY_FAILED_NOTE =
  "The preview couldn't apply the tempo & key change. Your saved remix still will.";

/** The preview's preparing line, e.g. "Preparing tempo & key for the preview… 42%". */
export function tempoKeyPreparingLabel(fraction: number): string {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return `Preparing tempo & key for the preview\u2026 ${percent}%`;
}

export type TempoKeyViewProps = {
  /** Prefix for the element ids (the section passes a `useId`). */
  idPrefix: string;
  effects: RemixFxRecipe | null;
  onPitchChange(pitch: { keepPitch?: boolean; semitones?: number }): void;
  preview?: StretchPreviewState & { onRetry(): void };
  locked: boolean;
  /** Show the preparing/failed line here; the Create cards show it below instead. */
  showStatus?: boolean;
};

function TempoKeyControls(props: Omit<TempoKeyViewProps, "idPrefix">) {
  return <TempoKeyView idPrefix={useId()} {...props} />;
}

/**
 * Tempo & key (#1898), under the Speed slider: "Keep original pitch" (a
 * switch; always available — at speed 1 it simply has nothing to change
 * yet) and a whole-semitone Key stepper, plus the preview's honest
 * preparing / failed line. Hook-free, so tests can walk it.
 */
export function TempoKeyView({
  idPrefix: id,
  effects,
  onPitchChange,
  preview,
  locked,
  showStatus = true,
}: TempoKeyViewProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const keepLabelId = `${id}-keep`;
  const keepHintId = `${id}-keep-hint`;
  const keyLabelId = `${id}-key`;
  const { keepPitch, semitones } = remixFxPitch(effects);
  const { min, max } = REMIX_FX_SEMITONES_RANGE;
  const atLowest = semitones <= min;
  const atHighest = semitones >= max;
  const stepButton =
    "flex h-7 w-7 items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 text-sm text-zinc-200 transition-colors hover:border-ds-primary/60 hover:bg-ds-primary-container/10 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:bg-zinc-950";
  return (
    <div className="mt-2 space-y-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-2 remix-tempo-key">
      <div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span id={keepLabelId} className="text-zinc-300">
            {t("create.keepPitch")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={keepPitch}
            aria-labelledby={keepLabelId}
            aria-describedby={keepHintId}
            disabled={locked}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 remix-keep-pitch ${
              keepPitch
                ? "border-ds-primary/70 bg-ds-primary-container/60"
                : "border-zinc-600 bg-zinc-800"
            }`}
            onClick={() => onPitchChange({ keepPitch: !keepPitch })}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                keepPitch ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
        <p id={keepHintId} className="mt-0.5 text-[11px] text-zinc-500">
          {say(KEEP_PITCH_HINT)}
        </p>
      </div>
      <div
        className="flex items-center justify-between gap-2 text-xs remix-key"
        role="group"
        aria-labelledby={keyLabelId}
      >
        <span id={keyLabelId} className="text-zinc-300">
          {t("create.key")}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t("create.lowerKey")}
            disabled={locked || atLowest}
            title={atLowest ? say(KEY_LOWEST_TITLE) : undefined}
            className={`${stepButton} remix-key-lower`}
            onClick={() => onPitchChange({ semitones: semitones - 1 })}
          >
            {"\u2212"}
          </button>
          <output
            aria-live="polite"
            className="min-w-[6.5rem] text-center tabular-nums text-zinc-300 remix-key-value"
          >
            {formatFxKey(semitones)}
          </output>
          <button
            type="button"
            aria-label={t("create.raiseKey")}
            disabled={locked || atHighest}
            title={atHighest ? say(KEY_HIGHEST_TITLE) : undefined}
            className={`${stepButton} remix-key-raise`}
            onClick={() => onPitchChange({ semitones: semitones + 1 })}
          >
            +
          </button>
        </div>
      </div>
      {showStatus && <TempoKeyStatus preview={preview} />}
    </div>
  );
}

/**
 * The preview's honest tempo & key line (#1898): preparing, or failed with
 * Try again. The Create cards show it under the cards (#2940), so it stays
 * visible whichever card is open.
 */
export function TempoKeyStatus({ preview }: { preview?: TempoKeyViewProps["preview"] }) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  return (
    <div aria-live="polite" className="text-[11px] remix-tempo-key-status">
      {preview?.status === "preparing" && (
        <p className="text-zinc-400">{say(tempoKeyPreparingLabel(preview.fraction))}</p>
      )}
      {preview?.status === "failed" && (
        <p className="flex flex-wrap items-center gap-2 text-amber-200">
          <span>{say(TEMPO_KEY_FAILED_NOTE)}</span>
          <button
            type="button"
            className="rounded border border-amber-500/50 px-2 py-0.5 text-amber-100 hover:bg-amber-500/15 remix-tempo-key-retry"
            onClick={preview.onRetry}
          >
            {t("create.tryAgain")}
          </button>
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The mix side's four cards (#2940): Vibe, Feel, Space & tone, Shape & beat.
// One card is open at a time; a closed card shows what it changes in one line.

export type CreateCardId = "vibe" | "feel" | "space" | "shape";

export const CREATE_CARDS: readonly { id: CreateCardId; label: string }[] = [
  { id: "vibe", label: "Vibe" },
  { id: "feel", label: "Feel" },
  { id: "space", label: "Space & tone" },
  { id: "shape", label: "Shape & beat" },
];

/** What a card that changes nothing says. */
export const CARD_UNCHANGED = "Original";

/** "−1 key" / "+2 keys" (a real minus sign). */
function keyShiftLabel(semitones: number): string {
  const count = Math.abs(semitones);
  const sign = semitones > 0 ? "+" : "−";
  return `${sign}${count} ${count === 1 ? "key" : "keys"}`;
}

/**
 * One-line summary per card (#2940), e.g. Feel "Slowed 0.85× · −1 key".
 * A card that changes nothing reads "Original".
 */
export function createCardSummaries(input: {
  effects: RemixFxRecipe | null;
  structureOptions?: readonly Pick<RemixStructureShapeOption, "id" | "label" | "pressed">[];
  beat?: RemixBeatRecipe | null;
}): Record<CreateCardId, string> {
  const { effects, structureOptions, beat } = input;
  const join = (parts: string[]) => (parts.length > 0 ? parts.join(" · ") : CARD_UNCHANGED);

  const vibeId = activeVibeId(effects);
  const vibe =
    vibeId === "none"
      ? CARD_UNCHANGED
      : (REMIX_VIBES.find((entry) => entry.id === vibeId)?.label ?? "Custom");

  const master = remixFxMaster(effects);
  const { keepPitch, semitones } = remixFxPitch(effects);
  const feel: string[] = [];
  if (master.speed !== REMIX_FX_MASTER_RANGES.speed.default) {
    feel.push(
      `${master.speed < 1 ? "Slowed" : "Sped up"} ${formatFxSpeed(master.speed)}`,
    );
    if (keepPitch) feel.push("pitch kept");
  }
  if (semitones !== 0) feel.push(keyShiftLabel(semitones));

  const space: string[] = [];
  if (master.space > 0) space.push(`Space ${formatFxAmount(master.space)}`);
  const tone = formatFxTone(master.tone);
  if (tone !== "Neutral") space.push(tone);
  if (master.warmth > 0) space.push(`Warmth ${formatFxAmount(master.warmth)}`);

  const shape: string[] = [];
  if (structureOptions && structureOptions.length > 0) {
    const pressed = structureOptions.find((option) => option.pressed);
    if (!pressed) shape.push("Rearranged");
    else if (pressed.id !== "original") shape.push(pressed.label);
  }
  if (beat) {
    const presetId = activeBeatPresetId(beat);
    const preset = BEAT_PRESETS.find((entry) => entry.id === presetId);
    const name = preset ? `${preset.label} beat` : "Custom beat";
    shape.push(beat.muted ? `${name} (muted)` : name);
  }

  return { vibe, feel: join(feel), space: join(space), shape: join(shape) };
}

/**
 * A card header (#2940): a disclosure button with the card's name and its
 * one-line summary. Hook-free so tests can render it.
 */
export function CreateCardHeader({
  label,
  summary,
  unchanged,
  open,
  controls,
  onToggle,
}: {
  label: string;
  summary: string;
  /** The card changes nothing: the summary is shown dimmed. Defaults to comparing with "Original". */
  unchanged?: boolean;
  open: boolean;
  controls: string;
  onToggle(): void;
}) {
  return (
    <h3 className="m-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        className="flex w-full items-center justify-between gap-3 rounded-md border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-zinc-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-create-card-toggle"
        onClick={onToggle}
      >
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium text-zinc-100">{label}</span>
          <span
            aria-live="polite"
            className={`truncate text-xs remix-create-card-summary ${
              (unchanged ?? summary === CARD_UNCHANGED) ? "text-zinc-500" : "text-ds-primary"
            }`}
          >
            {summary}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`shrink-0 text-zinc-400 transition-transform motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        >
          {"▾"}
        </span>
      </button>
    </h3>
  );
}

type MasterControlKey = keyof RemixFxMaster;

/** One master slider (#1897), with its plain-language ends. */
function MasterSlider({
  control,
  effects,
  onMasterFxChange,
  locked,
  children,
}: {
  control: MasterControl;
  effects: RemixFxRecipe | null;
  onMasterFxChange: RemixCreatePanelProps["onMasterFxChange"];
  locked: boolean;
  children?: ReactNode;
}) {
  const say = useKnownText();
  const inputId = `${useId()}-${control.key}`;
  const range = REMIX_FX_MASTER_RANGES[control.key];
  const value = remixFxMaster(effects)[control.key];
  return (
    <div className={`remix-vibe-control remix-vibe-control-${control.key}`}>
      <div className="flex items-baseline justify-between text-xs">
        <label htmlFor={inputId} className="text-zinc-300">
          {say(control.label)}
        </label>
        <span className="tabular-nums text-zinc-400">{control.format(value)}</span>
      </div>
      <input
        id={inputId}
        type="range"
        min={range.min}
        max={range.max}
        step={control.step}
        value={value}
        disabled={locked}
        aria-valuetext={control.format(value)}
        className="mt-1 h-1 w-full cursor-pointer accent-ds-primary disabled:cursor-not-allowed disabled:opacity-50"
        onChange={(event) => onMasterFxChange(control.key, parseFloat(event.target.value))}
      />
      <div aria-hidden="true" className="mt-0.5 grid grid-cols-3 text-[10px] text-zinc-500">
        <span>{say(control.low)}</span>
        <span className="text-center">{say(control.center) ?? ""}</span>
        <span className="text-right">{say(control.high)}</span>
      </div>
      {children}
    </div>
  );
}

function masterControl(key: MasterControlKey): MasterControl {
  const control = VIBE_MASTER_CONTROLS.find((entry) => entry.key === key);
  if (!control) throw new Error(`Unknown master control ${key}`);
  return control;
}

type CreateCardsProps = Pick<
  RemixCreatePanelProps,
  | "effects"
  | "onApplyVibe"
  | "onMasterFxChange"
  | "onPitchChange"
  | "tempoKeyPreview"
  | "structureOptions"
  | "onApplyStructure"
  | "beat"
  | "beatAvailable"
  | "onBeatChange"
  | "recipes"
  | "onApplyRecipe"
  | "locked"
> & {
  /** The card open at first; Vibe by default. */
  initialOpen?: CreateCardId | null;
};

/** Whether the Shape & beat card has anything to hold. */
function showShapeCard(
  props: Pick<CreateCardsProps, "structureOptions" | "onApplyStructure" | "onBeatChange" | "recipes">,
): boolean {
  return (
    (!!props.structureOptions && props.structureOptions.length > 0 && !!props.onApplyStructure) ||
    !!props.onBeatChange ||
    props.recipes.length > 0
  );
}

/**
 * The mix side's four cards (#2940). Closed cards stay in the document
 * (hidden), so their controls keep their state and tests can read them.
 */
function CreateCards(props: CreateCardsProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const {
    effects,
    onApplyVibe,
    onMasterFxChange,
    onPitchChange,
    tempoKeyPreview,
    structureOptions,
    onApplyStructure,
    beat,
    beatAvailable,
    onBeatChange,
    recipes,
    onApplyRecipe,
    locked,
  } = props;
  const id = useId();
  const [openCard, setOpenCard] = useState<CreateCardId | null>(
    props.initialOpen === undefined ? "vibe" : props.initialOpen,
  );
  const summaries = createCardSummaries({ effects, structureOptions, beat });
  const cards = CREATE_CARDS.filter((card) => card.id !== "shape" || showShapeCard(props));
  // A card that isn't shown can't stay open; fall back to Vibe.
  const shownOpen =
    openCard && cards.some((card) => card.id === openCard) ? openCard : openCard && "vibe";
  const recipesLabelId = `${id}-recipes`;

  const body: Record<CreateCardId, ReactNode> = {
    vibe: <VibeStarters effects={effects} onApplyVibe={onApplyVibe} locked={locked} />,
    feel: (
      <div className="remix-vibe-controls">
        <MasterSlider
          control={masterControl("speed")}
          effects={effects}
          onMasterFxChange={onMasterFxChange}
          locked={locked}
        >
          {onPitchChange && (
            <TempoKeyControls
              effects={effects}
              onPitchChange={onPitchChange}
              preview={tempoKeyPreview}
              locked={locked}
              showStatus={false}
            />
          )}
        </MasterSlider>
      </div>
    ),
    space: (
      <div className="space-y-3 remix-vibe-controls">
        {(["space", "tone", "warmth"] as const).map((key) => (
          <MasterSlider
            key={key}
            control={masterControl(key)}
            effects={effects}
            onMasterFxChange={onMasterFxChange}
            locked={locked}
          />
        ))}
      </div>
    ),
    shape: (
      <div>
        {structureOptions && structureOptions.length > 0 && onApplyStructure && (
          <StructureShapeSection
            options={structureOptions}
            onApply={onApplyStructure}
            locked={locked}
          />
        )}
        {onBeatChange && (
          <BeatMakerSection
            beat={beat ?? null}
            available={beatAvailable ?? false}
            onChange={onBeatChange}
            locked={locked}
          />
        )}
        {recipes.length > 0 && (
          <div className="mt-4">
            <div className="text-xs text-zinc-500 mb-2" id={recipesLabelId}>
              {t("create.oneClick")}
            </div>
            <div className="grid gap-2 sm:grid-cols-2" role="group" aria-labelledby={recipesLabelId}>
              {recipes.map((recipe) => (
                <button
                  key={recipe.id}
                  type="button"
                  disabled={locked}
                  className="text-left rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 transition-colors hover:border-ds-primary/60 hover:bg-ds-primary-container/10 disabled:cursor-not-allowed disabled:opacity-60 remix-recipe-btn"
                  onClick={() => onApplyRecipe(recipe.id)}
                >
                  <span className="block text-sm text-zinc-200">{say(recipe.label)}</span>
                  <span className="block text-xs text-zinc-500">{say(recipe.description)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    ),
  };

  return (
    <div className="mt-4 space-y-2 remix-create-cards">
      {cards.map((card) => {
        const open = shownOpen === card.id;
        const bodyId = `${id}-${card.id}`;
        return (
          <div
            key={card.id}
            className={`rounded-lg border transition-colors remix-create-card remix-create-card-${card.id} ${
              open ? "border-ds-primary/40 bg-zinc-950/70" : "border-zinc-800 bg-zinc-950/30"
            }`}
          >
            <CreateCardHeader
              label={say(card.label)}
              summary={summaries[card.id]
                .split(" · ")
                .map((part) => say(part))
                .join(" · ")}
              unchanged={summaries[card.id] === CARD_UNCHANGED}
              open={open}
              controls={bodyId}
              onToggle={() => setOpenCard(open ? null : card.id)}
            />
            <div id={bodyId} hidden={!open} className="px-3 pb-3 remix-create-card-body">
              {body[card.id]}
            </div>
          </div>
        );
      })}
      {onPitchChange && <TempoKeyStatus preview={tempoKeyPreview} />}
    </div>
  );
}

/** The vibe starters (#1897): one click sets the master controls. */
function VibeStarters({
  effects,
  onApplyVibe,
  locked,
}: Pick<RemixCreatePanelProps, "effects" | "onApplyVibe" | "locked">) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const activeId = activeVibeId(effects);
  return (
    <div className="remix-vibe">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={t("create.vibe")}>
        {REMIX_VIBES.map((vibe) => {
          const active = vibe.id === activeId;
          return (
            <button
              key={vibe.id}
              type="button"
              disabled={locked}
              aria-pressed={active}
              title={say(vibe.description)}
              className={`rounded-md border px-2 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 remix-vibe-btn remix-vibe-${vibe.id} ${
                active
                  ? "border-ds-primary/60 bg-ds-primary-container/15 text-ds-primary"
                  : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-ds-primary/60 hover:bg-ds-primary-container/10"
              }`}
              onClick={() => onApplyVibe(vibe.id)}
            >
              {say(vibe.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SWITCH_BUTTON =
  "px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed";

export function RemixCreatePanel(props: RemixCreatePanelProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const {
    intent,
    onIntentChange,
    prompt,
    onPromptChange,
    presets,
    activePresetLabel,
    replaceStemOptions,
    replaceStemId,
    onReplaceStemChange,
    recipes,
    onApplyRecipe,
    effects,
    onApplyVibe,
    onMasterFxChange,
    onPitchChange,
    tempoKeyPreview,
    structureOptions,
    onApplyStructure,
    describeContext,
    onApplyEdits,
    describeState,
    onDescribeStateChange,
    beat,
    beatAvailable,
    onBeatChange,
    primary,
    renderStems,
    creditMeter,
    attribution,
    locked,
    parts,
    lyria4Pilot,
    aiSide,
    onAiSideChange,
  } = props;
  const experimentalIntent = isAiIntent(intent);
  const ai = experimentalIntent || (onAiSideChange !== undefined && aiSide === true);
  // The whole-track intents sit in a disclosure next to "Add a part" (#1901);
  // a saved whole-track intent opens it with that intent selected.
  const [experimentalOpen, setExperimentalOpen] = useState(experimentalIntent);
  const experimentalShown = !parts || experimentalOpen;
  // The primary button: in the disclosure for a whole-track intent, else
  // at the bottom (the mix render, AI parts included).
  const primaryInDisclosure = !!parts && ai && experimentalIntent;
  const id = useId();
  const headingId = `${id}-heading`;
  const lockedId = `${id}-locked`;
  const replaceId = `${id}-replace`;
  const promptId = `${id}-prompt`;
  const reasonId = `${id}-reason`;
  const intentDescriptionId = `${id}-intent-description`;
  const experimentalId = `${id}-experimental`;
  const activeIntent = REMIX_AI_INTENTS.find((entry) => entry.intent === intent) ?? null;

  return (
    <section
      className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 remix-create-panel"
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="text-lg font-semibold text-white mb-3">
        {t("create.title")}
      </h2>
      {locked && (
        <p
          id={lockedId}
          className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 remix-create-locked">
          {say(REMIX_STUDIO_LOCKED_NOTE)}
        </p>
      )}

      <div
        className="grid grid-cols-2 rounded-md border border-zinc-700 overflow-hidden remix-create-switch"
        role="group"
        aria-label={t("create.what")}
      >
        {(
          [
            { side: "mix", label: t("create.mixStems") },
            { side: "ai", label: t("create.addAi") },
          ] as const
        ).map((option) => {
          const active = option.side === "ai" ? ai : !ai;
          return (
            <button
              key={option.side}
              type="button"
              aria-pressed={active}
              disabled={locked}
              className={`${SWITCH_BUTTON} remix-create-switch-${option.side} ${
                active
                  ? "bg-ds-primary-container/25 text-ds-primary"
                  : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
              }`}
              onClick={() =>
                switchCreateSide(option.side, intent, { onIntentChange, onAiSideChange })
              }
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {!ai ? (
        <div className="mt-4 remix-create-mix">
          {describeContext && onApplyEdits && (
            <div className="mb-4">
              <DescribeRemixSection
                context={describeContext}
                onApplyEdits={onApplyEdits}
                locked={locked}
                state={describeState}
                onStateChange={onDescribeStateChange}
              />
            </div>
          )}
          <p className="text-xs text-zinc-400 remix-create-free-note">{say(STEM_MIX_FREE_NOTE)}</p>
          <CreateCards
            effects={effects}
            onApplyVibe={onApplyVibe}
            onMasterFxChange={onMasterFxChange}
            onPitchChange={onPitchChange}
            tempoKeyPreview={tempoKeyPreview}
            structureOptions={structureOptions}
            onApplyStructure={onApplyStructure}
            beat={beat}
            beatAvailable={beatAvailable}
            onBeatChange={onBeatChange}
            recipes={recipes}
            onApplyRecipe={onApplyRecipe}
            locked={locked}
          />
        </div>
      ) : (
        <div className="mt-4 remix-create-ai">
          {parts && <RemixPartsSection model={parts} locked={locked} />}
          {lyria4Pilot}
          {parts && (
            <div className="mt-5 border-t border-zinc-800 pt-3 remix-experimental">
              <button
                type="button"
                aria-expanded={experimentalOpen}
                aria-controls={experimentalId}
                className="flex w-full items-center justify-between gap-2 rounded border-0 bg-transparent px-0 py-1 text-left text-xs font-medium text-zinc-300 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-experimental-toggle"
                onClick={() => setExperimentalOpen((open) => !open)}
              >
                <span>{say(EXPERIMENTAL_AI_LABEL)}</span>
                <span aria-hidden="true" className="text-zinc-500">
                  {experimentalOpen ? "\u2212" : "+"}
                </span>
              </button>
            </div>
          )}
          {experimentalShown && (
            <div
              id={parts ? experimentalId : undefined}
              className={parts ? "mt-2 remix-experimental-body" : undefined}
            >
              {parts && (
                <p className="mb-2 text-xs text-zinc-500 remix-experimental-note">
                  {say(EXPERIMENTAL_AI_NOTE)}
                </p>
              )}
              {/* One compact line per intent; only the selected intent's
                  description is shown, once, as helper text (#1879 layout). */}
              <div
                role="radiogroup"
                aria-label={t("create.aiIntent")}
                aria-describedby={activeIntent ? intentDescriptionId : undefined}
                className="space-y-1.5 remix-intents"
              >
                {REMIX_AI_INTENTS.map((entry) => {
                  const active = entry.intent === intent;
                  return (
                    <label
                      key={entry.intent}
                      className={`flex min-h-9 items-center rounded-md border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ds-primary remix-intent remix-intent-${entry.intent} ${
                        locked ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                      } ${
                        active
                          ? "border-ds-primary/60 bg-ds-primary-container/15 text-ds-primary"
                          : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${id}-intent`}
                        value={entry.intent}
                        className="sr-only"
                        checked={active}
                        disabled={locked}
                        onChange={() => onIntentChange(entry.intent)}
                      />
                      <span className="truncate">{say(entry.label)}</span>
                    </label>
                  );
                })}
              </div>
              {activeIntent && (
                <p
                  id={intentDescriptionId}
                  className="mt-2 text-xs text-zinc-500 remix-intent-description"
                >
                  {say(activeIntent.description)}
                </p>
              )}

              {intent === "replace_stem" && (
                <div className="mt-3 remix-replace-stem">
                  <label className="block text-xs text-zinc-500 mb-1" htmlFor={replaceId}>
                    {t("create.stemToReplace")}
                  </label>
                  <select
                    id={replaceId}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-sm text-zinc-200 disabled:opacity-60"
                    value={replaceStemId ?? ""}
                    disabled={locked}
                    onChange={(event) => onReplaceStemChange(event.target.value || null)}
                  >
                    <option value="">{t("create.chooseStem")}</option>
                    {replaceStemOptions.map((option) => (
                      <option key={option.stemId} value={option.stemId}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-3">
                <label className="block text-sm text-zinc-400 mb-1" htmlFor={promptId}>
                  {t("create.prompt")}
                </label>
                {/* Presets are transparent templates (#1177): a click fills the
                    editable textarea with the full text, never a hidden augmentation. */}
                {presets.length > 0 && (
                  <div
                    className="flex items-center gap-2 flex-wrap mb-2"
                    role="group"
                    aria-label={t("create.promptPresets")}
                  >
                    {presets.map((preset) => {
                      const active = activePresetLabel === preset.label;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          disabled={locked}
                          aria-pressed={active}
                          title={preset.prompt}
                          className={`px-3 py-1 rounded-full text-xs border transition-colors disabled:cursor-not-allowed remix-prompt-preset ${
                            active
                              ? "border-ds-primary/60 bg-ds-primary-container/15 text-ds-primary"
                              : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500"
                          }`}
                          onClick={() => onPromptChange(preset.prompt)}
                        >
                          {say(preset.label)}
                        </button>
                      );
                    })}
                  </div>
                )}
                <textarea
                  id={promptId}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md p-3 text-sm text-zinc-200 disabled:opacity-50"
                  rows={3}
                  placeholder={t("create.promptPlaceholder")}
                  value={prompt}
                  disabled={locked}
                  onChange={(event) => onPromptChange(event.target.value)}
                />
              </div>

              {creditMeter && <div className="mt-2 remix-create-credits">{creditMeter}</div>}
              {attribution}
              {primaryInDisclosure && (
                <PrimaryButton
                  primary={primary}
                  locked={locked}
                  reasonId={reasonId}
                  lockedId={lockedId}
                />
              )}
            </div>
          )}
        </div>
      )}

      {!primaryInDisclosure && (
        <>
          {parts && ai && (
            <p className="mt-5 text-xs text-zinc-400 remix-create-parts-render-note">
              {say(PARTS_RENDER_NOTE)}
            </p>
          )}
          {renderStems && !ai && (
            <label className="mt-5 flex items-start gap-2 text-sm text-zinc-300 remix-render-stems">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={renderStems.checked}
                disabled={locked}
                onChange={(event) => renderStems.onChange(event.target.checked)}
              />
              <span>
                {t("create.alsoStems")}
                <span className="block text-xs text-zinc-500">
                  {say(RENDER_STEMS_NOTE)}
                </span>
              </span>
            </label>
          )}
          <PrimaryButton
            primary={primary}
            locked={locked}
            reasonId={reasonId}
            lockedId={lockedId}
          />
        </>
      )}
    </section>
  );
}

/** The panel's primary action, aria-disabled with its honest reason. */
function PrimaryButton({
  primary,
  locked,
  reasonId,
  lockedId,
}: {
  primary: RemixCreatePrimaryAction;
  locked: boolean;
  reasonId: string;
  lockedId: string;
}) {
  const actionable = primaryActionable(primary, locked);
  // When locked, the note at the top of the panel is the reason.
  const primaryReason = locked ? null : primary.reason;
  return (
    <div className="mt-4">
      <button
        type="button"
        className="ui-btn ui-btn-primary w-full remix-generate-btn"
        aria-disabled={!actionable || undefined}
        aria-busy={primary.busy || undefined}
        aria-describedby={
          locked ? lockedId : primaryReason ? reasonId : undefined
        }
        onClick={primaryClickHandler(primary, locked)}
      >
        {primary.label}
      </button>
      {primaryReason && (
        <p id={reasonId} className="mt-2 text-xs text-zinc-500 remix-create-reason">
          {primaryReason}
        </p>
      )}
    </div>
  );
}
