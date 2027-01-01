"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { intentForSwitch, isAiIntent, REMIX_AI_INTENTS, type RemixIntent } from "../../lib/remixIntent";
import type { RemixRecipe } from "../../lib/remixRecipes";
import {
  activeVibeId,
  formatFxAmount,
  formatFxSpeed,
  formatFxTone,
  REMIX_FX_MASTER_RANGES,
  REMIX_VIBES,
  remixFxMaster,
  remixFxPitch,
  type RemixFxMaster,
  type RemixFxRecipe,
  type RemixVibeId,
} from "../../lib/remixFx";
import { activeBeatPresetId, BEAT_PRESETS, type RemixBeatRecipe } from "../../lib/remixBeat";
import type { RemixDescribeContext, RemixDescribeEdits } from "../../lib/remixDescribe";
import type { StretchPreviewState } from "./useRemixTransport";
import { RemixPartsSection, type RemixPartsModel } from "./RemixPartsSection";
import { BeatMakerSection } from "./RemixBeatMaker";
import { DescribeRemixSection, type DescribeRemixState } from "./RemixDescribe";
import {
  type RemixStructureShapeId,
  type RemixStructureShapeOption,
  StructureShapeSection,
} from "./RemixShapeSection";
import { TempoKeyControls, TempoKeyStatus } from "./RemixTempoKey";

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

// m:ss song lengths live with the describe diff, which shows them too.
export { formatSongLength } from "../../lib/remixDescribe";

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
