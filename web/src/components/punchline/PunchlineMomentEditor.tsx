"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import React, { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { PunchlineMomentInput, SuggestedMomentRange } from "../../lib/api";
import {
  clampClipRange,
  formatClipDuration,
  formatClipTime,
  PunchlineClipSelector,
  type ClipRange,
} from "./PunchlineClipSelector";
import { PunchlineCollectibleCard } from "./PunchlineCollectibleCard";
import {
  centsToPriceDollars,
  MOMENT_LYRIC_MAX,
  MOMENT_TITLE_MAX,
  momentTextCopy,
  parsePriceDollarsToCents,
  readClaimRule,
  CLAIM_RULES,
  type ClaimRule,
  validateMomentInput,
  type MomentFieldKey,
} from "./punchlineDropHelpers";

export interface PunchlineMomentEditorInitial {
  title?: string;
  lyricText?: string;
  artworkUrl?: string | null;
  editionSize?: number;
  priceCents?: number;
  claimRule?: string;
  startMs?: number;
  endMs?: number;
}

export interface PunchlineMomentEditorProps {
  mode: "add" | "edit";
  stemId: string;
  durationSeconds: number;
  minMs: number;
  maxMs: number;
  rightsLabel: string;
  /** Kind shown on the live card preview (#1476); the builder owns the pick. */
  momentKind?: string;
  /** The moment's source layer: a vocal moment asks for a lyric, others a caption (#2522). */
  sourceLayer?: string;
  /** Suggested ranges for this layer (#1476 slice 3); a click applies one. */
  suggestions?: SuggestedMomentRange[];
  suggestionsState?: "loading" | "ready" | "error";
  initial?: PunchlineMomentEditorInitial;
  saving: boolean;
  /** Server-side 400 message (e.g. a rejected range), surfaced inline. */
  serverError?: string | null;
  onSave: (input: PunchlineMomentInput) => void;
  onCancel: () => void;
  onPreviewError?: (message: string) => void;
}

function seedRange(
  initial: PunchlineMomentEditorInitial | undefined,
  durationMs: number,
  minMs: number,
  maxMs: number,
): ClipRange {
  if (initial?.startMs != null && initial?.endMs != null) {
    return clampClipRange(
      { startMs: initial.startMs, endMs: initial.endMs },
      durationMs,
      minMs,
      maxMs,
    );
  }
  return clampClipRange(
    { startMs: 0, endMs: Math.min(maxMs, durationMs) },
    durationMs,
    minMs,
    maxMs,
  );
}

export function PunchlineMomentEditor({
  mode,
  stemId,
  durationSeconds,
  minMs,
  maxMs,
  rightsLabel,
  momentKind,
  sourceLayer,
  suggestions,
  suggestionsState,
  initial,
  saving,
  serverError,
  onSave,
  onCancel,
  onPreviewError,
}: PunchlineMomentEditorProps) {
  const t = useTranslations("Drops");
  const say = useKnownText();
  const durationMs = Math.max(0, Math.round(durationSeconds * 1000));
  const textCopy = momentTextCopy(sourceLayer);

  const [title, setTitle] = useState(initial?.title ?? "");
  const [lyricText, setLyricText] = useState(initial?.lyricText ?? "");
  const [artworkUrl, setArtworkUrl] = useState(initial?.artworkUrl ?? "");
  const [editionSize, setEditionSize] = useState(
    initial?.editionSize != null ? String(initial.editionSize) : "100",
  );
  const [priceDollars, setPriceDollars] = useState(
    // #3144: a moment is free unless the artist prices it.
    initial?.priceCents != null ? centsToPriceDollars(initial.priceCents) : "0",
  );
  const [claimRule, setClaimRule] = useState<ClaimRule>(readClaimRule(initial?.claimRule));
  const reserved = claimRule !== "open";
  const [range, setRange] = useState<ClipRange>(() =>
    seedRange(initial, durationMs, minMs, maxMs),
  );
  const [errors, setErrors] = useState<Partial<Record<MomentFieldKey, string>>>(
    {},
  );

  // Live price for the preview card (fallback to 0 while the field is empty).
  const previewPriceCents = useMemo(() => {
    if (reserved) return 0;
    const parsed = parsePriceDollarsToCents(priceDollars);
    return parsed.ok ? parsed.cents : 0;
  }, [priceDollars, reserved]);

  const handleSave = () => {
    const result = validateMomentInput(
      {
        title,
        lyricText,
        artworkUrl,
        editionSize,
        priceDollars: reserved ? "0" : priceDollars,
        claimRule,
        startMs: range.startMs,
        endMs: range.endMs,
      },
      { minMs, maxMs, sourceLayer },
    );
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSave(result.value);
  };

  return (
    <div className="punchline-editor">
      <div className="punchline-editor-grid">
        <div className="punchline-editor-fields">
          <div className="punchline-field">
            <label htmlFor="punchline-moment-title">{t("editor.title")}</label>
            <input
              id="punchline-moment-title"
              type="text"
              value={title}
              maxLength={MOMENT_TITLE_MAX}
              placeholder={t("editor.titlePlaceholder")}
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="punchline-field-row">
              {errors.title ? (
                <span className="punchline-field-error" role="alert">
                  {say(errors.title)}
                </span>
              ) : (
                <span className="punchline-field-hint" />
              )}
              <span className="punchline-field-counter">
                {title.trim().length}/{MOMENT_TITLE_MAX}
              </span>
            </div>
          </div>

          <div className="punchline-field">
            <label htmlFor="punchline-moment-lyric">{say(textCopy.label)}</label>
            <textarea
              id="punchline-moment-lyric"
              value={lyricText}
              rows={2}
              maxLength={MOMENT_LYRIC_MAX}
              placeholder={say(textCopy.placeholder)}
              onChange={(e) => setLyricText(e.target.value)}
            />
            <div className="punchline-field-row">
              {errors.lyricText ? (
                <span className="punchline-field-error" role="alert">
                  {say(errors.lyricText)}
                </span>
              ) : (
                <span className="punchline-field-hint" />
              )}
              <span className="punchline-field-counter">
                {lyricText.trim().length}/{MOMENT_LYRIC_MAX}
              </span>
            </div>
          </div>

          <div className="punchline-field">
            <label htmlFor="punchline-moment-artwork">
              {t("editor.artwork")}{" "}<span className="punchline-field-optional">{t("editor.optional")}</span>
            </label>
            <input
              id="punchline-moment-artwork"
              type="url"
              value={artworkUrl}
              placeholder="https://… or ipfs://…"
              onChange={(e) => setArtworkUrl(e.target.value)}
            />
            {errors.artworkUrl && (
              <span className="punchline-field-error" role="alert">
                {say(errors.artworkUrl)}
              </span>
            )}
          </div>

          <div className="punchline-field-pair">
            <div className="punchline-field">
              <label htmlFor="punchline-moment-edition">
                {t("editor.editions")}{" "}<span className="punchline-field-optional">{t("editor.limited")}</span>
              </label>
              <input
                id="punchline-moment-edition"
                type="number"
                min={1}
                max={10000}
                value={editionSize}
                onChange={(e) => setEditionSize(e.target.value)}
              />
              {errors.editionSize && (
                <span className="punchline-field-error" role="alert">
                  {say(errors.editionSize)}
                </span>
              )}
            </div>

            <div className="punchline-field">
              <label htmlFor="punchline-moment-claim-rule">{t("editor.claimRule")}</label>
              <select
                id="punchline-moment-claim-rule"
                value={claimRule}
                onChange={(e) => setClaimRule(readClaimRule(e.target.value))}
              >
                {CLAIM_RULES.map((rule) => (
                  <option key={rule} value={rule}>
                    {t(`claimRule.${rule}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="punchline-field">
              <label htmlFor="punchline-moment-price">{t("editor.price")}</label>
              <input
                id="punchline-moment-price"
                type="text"
                inputMode="decimal"
                value={reserved ? "0" : priceDollars}
                disabled={reserved}
                aria-describedby="punchline-moment-price-hint"
                placeholder={t("editor.pricePlaceholder")}
                onChange={(e) => setPriceDollars(e.target.value)}
              />
              <span id="punchline-moment-price-hint" className="punchline-field-hint">
                {reserved ? t("editor.priceReservedHint") : t("editor.priceHint")}
              </span>
              {errors.price && (
                <span className="punchline-field-error" role="alert">
                  {say(errors.price)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="punchline-editor-preview">
          <span className="punchline-editor-preview-label">{t("editor.cardPreview")}</span>
          <PunchlineCollectibleCard
            title={title}
            momentKind={momentKind}
            lyricText={lyricText}
            artworkUrl={artworkUrl.trim() || null}
            durationMs={range.endMs - range.startMs}
            editionSize={
              /^\d+$/.test(editionSize.trim())
                ? Number.parseInt(editionSize.trim(), 10)
                : 0
            }
            priceCents={previewPriceCents}
            rightsLabel={rightsLabel}
          />
        </div>
      </div>

      <div className="punchline-editor-clip">
        <span className="punchline-editor-clip-label">{t("editor.clipRange")}</span>
        <PunchlineClipSelector
          stemId={stemId}
          durationSeconds={durationSeconds}
          minMs={minMs}
          maxMs={maxMs}
          value={range}
          onChange={setRange}
          onPreviewError={onPreviewError}
        />
        <SuggestedRanges
          state={suggestionsState}
          ranges={suggestions}
          current={range}
          onPick={(picked) =>
            setRange(clampClipRange(picked, durationMs, minMs, maxMs))
          }
        />
        <div className="punchline-selection-summary">
          {t("editor.selected", { clipTime: formatClipTime(range.startMs), clipTime2: formatClipTime(range.endMs), clipDuration: formatClipDuration(range.endMs - range.startMs) })}
        </div>
        {errors.range && (
          <span className="punchline-field-error" role="alert">
            {say(errors.range)}
          </span>
        )}
      </div>

      {serverError && (
        <p className="punchline-error" role="alert">
          {serverError}
        </p>
      )}

      <div className="punchline-editor-actions">
        <button
          type="button"
          className="punchline-btn-secondary"
          onClick={onCancel}
          disabled={saving}
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          className="punchline-btn-primary"
          onClick={handleSave}
          disabled={saving}
          aria-disabled={saving}
        >
          {saving
            ? t("saving")
            : mode === "add"
              ? t("addMoment")
              : t("editor.save")}
        </button>
      </div>
    </div>
  );
}

/** Suggestion chips above the selection summary (#1476 slice 3). */
export function SuggestedRanges({
  state,
  ranges,
  current,
  onPick,
}: {
  state?: "loading" | "ready" | "error";
  ranges?: SuggestedMomentRange[];
  current: ClipRange;
  onPick: (range: ClipRange) => void;
}) {
  const t = useTranslations("Drops");
  if (!state) return null;
  if (state === "loading") {
    return (
      <p className="punchline-suggestions punchline-field-hint" role="status">
        {t("editor.listening")}
      </p>
    );
  }
  if (state === "error" || !ranges || ranges.length === 0) {
    return (
      <p className="punchline-suggestions punchline-field-hint">
        {t("editor.noSuggestions")}
      </p>
    );
  }
  return (
    <div className="punchline-suggestions" role="group" aria-label={t("editor.suggestedAria")}>
      <span className="punchline-field-hint">{t("editor.suggested")}</span>
      {ranges.map((range) => {
        const active = range.startMs === current.startMs && range.endMs === current.endMs;
        return (
          <button
            key={`${range.startMs}-${range.endMs}`}
            type="button"
            className={`punchline-suggestion-chip${active ? " is-active" : ""}`}
            aria-pressed={active}
            title={range.reason === "lift" ? t("editor.lifts", { liftDb: range.liftDb }) : "One of the loudest stretches"}
            onClick={() => onPick({ startMs: range.startMs, endMs: range.endMs })}
          >
            {formatClipTime(range.startMs)}–{formatClipTime(range.endMs)}
            <span className="punchline-suggestion-reason">
              {range.reason === "lift" ? "lift" : "peak"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default PunchlineMomentEditor;
