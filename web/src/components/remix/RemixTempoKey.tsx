"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useId } from "react";
import { useTranslations } from "next-intl";
import {
  formatFxKey,
  REMIX_FX_SEMITONES_RANGE,
  remixFxPitch,
  type RemixFxRecipe,
} from "../../lib/remixFx";
import type { StretchPreviewState } from "./useRemixTransport";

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

export function TempoKeyControls(props: Omit<TempoKeyViewProps, "idPrefix">) {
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
