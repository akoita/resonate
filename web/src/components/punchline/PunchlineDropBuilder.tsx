"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import React, { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  addPunchlineMoment,
  publishPunchlineDrop,
  removePunchlineMoment,
  updatePunchlineDraft,
  updatePunchlineMoment,
  type PunchlineDrop,
  type PunchlineMoment,
  type PunchlineMomentInput,
} from "../../lib/api";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  formatClipDuration,
  formatClipTime,
} from "./PunchlineClipSelector";
import { PunchlineDropHolders } from "./PunchlineDropHolders";
import { PunchlineMomentEditor } from "./PunchlineMomentEditor";
import { PunchlinePublishReviewDialog } from "./PunchlinePublishReviewDialog";
import { PunchlineSetBonusEditor } from "./PunchlineSetBonusEditor";
import {
  getPunchlineDropHolders,
  getPunchlineDropMetrics,
  getPunchlineSuggestedRanges,
  type SuggestedMomentRange,
  type PunchlineDropHolders as DropHolders,
  type PunchlineDropMetrics,
} from "../../lib/api";
import {
  formatEditionLabel,
  formatPriceCents,
  rightsLabelText,
  readClaimRule,
} from "./punchlineDropHelpers";
import {
  DEFAULT_SOURCE_LAYER,
  defaultSourceLayer,
  setBonusSourceLayer,
  sourceLayerLabel,
  type MomentSourceOption,
} from "./punchlineSourceHelpers";
import {
  MOMENT_KINDS,
  MOMENT_KIND_COPY,
  momentKindLabel,
  normalizeMomentKind,
} from "./punchlineMomentKind";
import { activeLocale } from "../../i18n/format";

/** A pickable source with the server clip bounds for its layer (#1476). */
export type BuilderSource = MomentSourceOption & {
  durationSeconds: number;
  bounds: { minMs: number; maxMs: number };
};

/** Strip the "API 400: " prefix so server messages read naturally inline. */
function cleanApiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^API \d+:\s*/, "");
}

type EditorState =
  | { mode: "add" }
  | { mode: "edit"; moment: PunchlineMoment }
  | null;

export interface PunchlineDropBuilderProps {
  token: string;
  drop: PunchlineDrop;
  /**
   * Sources the track can clip from (#1476): stems and/or the full mix, each
   * with its own bounds. Must not be empty.
   */
  sources: BuilderSource[];
  /** Kind a new moment starts as, from the release genre (#1476). */
  defaultMomentKind?: string;
  onDropChange: (drop: PunchlineDrop) => void;
  onExit: () => void;
  addToast: (toast: {
    type: "success" | "error" | "info";
    title: string;
    message?: string;
  }) => void;
}

export function PunchlineDropBuilder({
  token,
  drop,
  sources,
  defaultMomentKind,
  onDropChange,
  onExit,
  addToast,
}: PunchlineDropBuilderProps) {
  const t = useTranslations("Drops");
  const say = useKnownText();
  const isPublished = drop.status === "published";

  // Source picker (#1476): the layer the open moment editor clips from.
  const [sourceLayer, setSourceLayer] = useState<string>(
    () => defaultSourceLayer(sources) ?? DEFAULT_SOURCE_LAYER,
  );
  // Kind picker (#1476): Punchline, Crescendo, Hook or Solo.
  const [momentKind, setMomentKind] = useState<string>(() =>
    normalizeMomentKind(defaultMomentKind),
  );
  const activeSource =
    sources.find((s) => s.layer === sourceLayer) ?? sources[0];
  // The set bonus is cut from the layer most moments use (#2522), so its
  // editor previews and bounds that same layer.
  const bonusLayer = setBonusSourceLayer(drop.moments.map((m) => m.sourceStemType));
  const bonusSource =
    sources.find((s) => s.layer === bonusLayer) ??
    sources.find((s) => s.layer === DEFAULT_SOURCE_LAYER);

  const [title, setTitle] = useState(drop.title ?? "");
  const [description, setDescription] = useState(drop.description ?? "");
  const [metaSaving, setMetaSaving] = useState(false);
  const [metaSaved, setMetaSaved] = useState(false);

  const [editor, setEditor] = useState<EditorState>(null);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Suggested ranges for the open editor's layer (#1476 slice 3).
  const [suggestions, setSuggestions] = useState<{
    layer: string;
    state: "loading" | "ready" | "error";
    ranges: SuggestedMomentRange[];
  } | null>(null);
  const editorOpen = editor !== null;
  const suggestLayer = activeSource?.layer;
  useEffect(() => {
    if (!editorOpen || !token || !suggestLayer || isPublished) return;
    let cancelled = false;
    setSuggestions({ layer: suggestLayer, state: "loading", ranges: [] });
    getPunchlineSuggestedRanges(drop.id, suggestLayer, token)
      .then((result) => {
        if (!cancelled) setSuggestions({ layer: suggestLayer, state: "ready", ranges: result.ranges });
      })
      .catch(() => {
        if (!cancelled) setSuggestions({ layer: suggestLayer, state: "error", ranges: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [editorOpen, token, suggestLayer, isPublished, drop.id]);
  const editorSuggestions =
    suggestions && suggestions.layer === suggestLayer ? suggestions : null;

  const [pendingRemove, setPendingRemove] = useState<PunchlineMoment | null>(
    null,
  );

  const [reviewOpen, setReviewOpen] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Artist funnel metrics (#489) — fetched for published drops only.
  const [metrics, setMetrics] = useState<PunchlineDropMetrics | null>(null);
  // Who holds the moments (#3146): an enhancement, like the metrics above.
  const [holders, setHolders] = useState<DropHolders | null>(null);
  useEffect(() => {
    if (!token || drop.status !== "published") {
      setHolders(null);
      return;
    }
    let cancelled = false;
    getPunchlineDropHolders(drop.id, token)
      .then((result) => {
        if (!cancelled) setHolders(result);
      })
      .catch(() => {
        if (!cancelled) setHolders(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, drop.id, drop.status]);
  useEffect(() => {
    if (!isPublished || !token) {
      setMetrics(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const m = await getPunchlineDropMetrics(drop.id, token);
        if (!cancelled) setMetrics(m);
      } catch {
        // Metrics are an enhancement — the published view works without them.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPublished, token, drop.id]);

  const metaDirty =
    (title.trim() || null) !== (drop.title ?? null) ||
    (description.trim() || null) !== (drop.description ?? null);

  const saveMeta = async () => {
    setMetaSaving(true);
    setMetaSaved(false);
    try {
      const updated = await updatePunchlineDraft(
        drop.id,
        { title: title.trim() || null, description: description.trim() || null },
        token,
      );
      onDropChange(updated);
      setMetaSaved(true);
    } catch (error) {
      addToast({
        type: "error",
        title: t("builder.saveFailed"),
        message: cleanApiError(error),
      });
    } finally {
      setMetaSaving(false);
    }
  };

  const saveMoment = async (input: PunchlineMomentInput) => {
    setEditorSaving(true);
    setEditorError(null);
    const withSource = {
      ...input,
      sourceStemType: activeSource.layer,
      momentKind,
    };
    try {
      const updated =
        editor?.mode === "edit"
          ? await updatePunchlineMoment(
              drop.id,
              editor.moment.id,
              withSource,
              token,
            )
          : await addPunchlineMoment(drop.id, withSource, token);
      onDropChange(updated);
      setEditor(null);
      addToast({
        type: "success",
        title: editor?.mode === "edit" ? t("builder.momentUpdated") : t("builder.momentAdded"),
      });
    } catch (error) {
      setEditorError(cleanApiError(error));
    } finally {
      setEditorSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!pendingRemove) return;
    try {
      const updated = await removePunchlineMoment(
        drop.id,
        pendingRemove.id,
        token,
      );
      onDropChange(updated);
      addToast({ type: "success", title: t("builder.momentRemoved") });
    } catch (error) {
      addToast({
        type: "error",
        title: t("builder.removeFailed"),
        message: cleanApiError(error),
      });
    } finally {
      setPendingRemove(null);
    }
  };

  const confirmPublish = async () => {
    setPublishError(null);
    try {
      const published = await publishPunchlineDrop(drop.id, token);
      onDropChange(published);
      setReviewOpen(false);
      addToast({
        type: "success",
        title: t("builder.published"),
        message: t("builder.publishedBody", { count: published.moments.length }),
      });
    } catch (error) {
      // Keep the drop a draft and let the artist retry after fixing the cause.
      setPublishError(cleanApiError(error));
      setReviewOpen(false);
      throw error;
    }
  };

  // ---- Published (read-only) summary ---------------------------------------

  if (isPublished) {
    return (
      <div className="punchline-builder">
        <div className="punchline-builder-published-head">
          <div>
            <span className="punchline-status-chip is-published">{t("builder.publishedBadge")}</span>
            <h4>{drop.title || t("punchlineDrop")}</h4>
            {drop.publishedAt && (
              <p className="punchline-hint">
                {t("builder.publishedOn", { localeDateString: new Date(drop.publishedAt).toLocaleDateString(activeLocale(), {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                }) })}
              </p>
            )}
          </div>
          <button
            type="button"
            className="punchline-btn-secondary"
            onClick={onExit}
          >
            {t("builder.done")}
          </button>
        </div>

        <p className="punchline-rights-summary">
          <span className="punchline-rights-label">{rightsLabelText(drop.rightsLabel, t)}</span>{" "}
          {drop.rightsSummary}
        </p>

        {metrics && (
          <div className="punchline-metrics-strip" aria-label={t("builder.performanceAria")}>
            <div className="punchline-metric">
              <span className="punchline-metric-value">{metrics.views}</span>
              <span className="punchline-metric-label">{t("builder.views")}</span>
            </div>
            <div className="punchline-metric">
              <span className="punchline-metric-value">{metrics.previews}</span>
              <span className="punchline-metric-label">{t("builder.previews")}</span>
            </div>
            <div className="punchline-metric">
              <span className="punchline-metric-value">{metrics.collected}</span>
              <span className="punchline-metric-label">{t("builder.collected")}</span>
            </div>
            <div className="punchline-metric">
              <span className="punchline-metric-value">
                {metrics.conversion == null
                  ? "—"
                  : `${Math.round(metrics.conversion * 100)}%`}
              </span>
              <span className="punchline-metric-label">{t("builder.conversion")}</span>
            </div>
            <div className="punchline-metric">
              <span className="punchline-metric-value">
                {metrics.setCompletions}
              </span>
              <span className="punchline-metric-label">{t("builder.setsCompleted")}</span>
            </div>
          </div>
        )}

        {holders && <PunchlineDropHolders holders={holders} />}

        <ul className="punchline-moment-list">
          {drop.moments.map((moment) => (
            <li key={moment.id} className="punchline-moment-row">
              <div className="punchline-moment-row-main">
                <span className="punchline-moment-row-title">
                  {moment.title}
                </span>
                <span className="punchline-moment-row-lyric">
                  “{moment.lyricText}”
                </span>
              </div>
              <div className="punchline-moment-row-meta">
                <span>
                  {formatClipTime(moment.startMs)} →{" "}
                  {formatClipTime(moment.endMs)} ·{" "}
                  {formatClipDuration(moment.endMs - moment.startMs)}
                </span>
                <span className="punchline-moment-row-kind">
                  {momentKindLabel(moment.momentKind)}
                </span>
                {moment.sourceStemType !== DEFAULT_SOURCE_LAYER && (
                  <span className="punchline-moment-row-source">
                    {say(sourceLayerLabel(moment.sourceStemType))}
                  </span>
                )}
                <span>{say(formatEditionLabel(moment.editionSize))}</span>
                <span>{say(formatPriceCents(moment.priceCents))}</span>
                {readClaimRule(moment.claimRule) !== "open" && (
                  <span className="punchline-moment-row-claim">
                    {t(`claimRule.${readClaimRule(moment.claimRule)}`)}
                  </span>
                )}
                <span className="punchline-moment-row-collected">
                  {t("collectedCount", { collectedCount: moment.collectedCount })}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  // ---- Draft builder --------------------------------------------------------

  return (
    <div className="punchline-builder">
      <div className="punchline-builder-head">
        <div>
          <span className="punchline-status-chip is-draft">{t("builder.draft")}</span>
          <h4>{t("builder.build")}</h4>
        </div>
        <button
          type="button"
          className="punchline-btn-secondary"
          onClick={onExit}
          disabled={metaSaving || editorSaving}
        >
          {t("back")}
        </button>
      </div>

      <p className="punchline-rights-summary">
        <span className="punchline-rights-label">{rightsLabelText(drop.rightsLabel, t)}</span>{" "}
        {drop.rightsSummary}
      </p>

      {/* Drop metadata */}
      <div className="punchline-field">
        <label htmlFor="punchline-drop-title">{t("builder.dropTitle")}</label>
        <input
          id="punchline-drop-title"
          type="text"
          value={title}
          maxLength={120}
          placeholder={t("builder.dropTitlePlaceholder")}
          onChange={(e) => {
            setTitle(e.target.value);
            setMetaSaved(false);
          }}
        />
      </div>
      <div className="punchline-field">
        <label htmlFor="punchline-drop-description">{t("builder.description")}</label>
        <textarea
          id="punchline-drop-description"
          value={description}
          rows={2}
          maxLength={2000}
          placeholder={t("builder.descriptionPlaceholder")}
          onChange={(e) => {
            setDescription(e.target.value);
            setMetaSaved(false);
          }}
        />
      </div>
      <div className="punchline-meta-actions">
        <button
          type="button"
          className="punchline-btn-secondary"
          onClick={saveMeta}
          disabled={metaSaving || !metaDirty}
          aria-disabled={metaSaving || !metaDirty}
        >
          {metaSaving ? t("saving") : t("builder.saveDetails")}
        </button>
        {metaSaved && !metaDirty && (
          <span className="punchline-meta-saved" role="status">
            {t("builder.saved")}
          </span>
        )}
      </div>

      {/* Moment list */}
      <div className="punchline-moments-header">
        <h5>{t("builder.moments", { count: drop.moments.length })}</h5>
        {!editor && drop.moments.length < 20 && (
          <button
            type="button"
            className="punchline-btn-primary"
            onClick={() => {
              setEditorError(null);
              setSourceLayer(defaultSourceLayer(sources) ?? DEFAULT_SOURCE_LAYER);
              setMomentKind(normalizeMomentKind(defaultMomentKind));
              setEditor({ mode: "add" });
            }}
          >
            {t("addMoment")}
          </button>
        )}
      </div>

      {drop.moments.length === 0 && !editor && (
        <p className="punchline-hint">
          {t("builder.noMoments")}
        </p>
      )}

      {drop.moments.length > 0 && (
        <ul className="punchline-moment-list">
          {drop.moments.map((moment) => (
            <li key={moment.id} className="punchline-moment-row">
              <div className="punchline-moment-row-main">
                <span className="punchline-moment-row-title">
                  {moment.title}
                </span>
                <span className="punchline-moment-row-lyric">
                  “{moment.lyricText}”
                </span>
              </div>
              <div className="punchline-moment-row-meta">
                <span>
                  {formatClipTime(moment.startMs)} →{" "}
                  {formatClipTime(moment.endMs)} ·{" "}
                  {formatClipDuration(moment.endMs - moment.startMs)}
                </span>
                <span className="punchline-moment-row-kind">
                  {momentKindLabel(moment.momentKind)}
                </span>
                {moment.sourceStemType !== DEFAULT_SOURCE_LAYER && (
                  <span className="punchline-moment-row-source">
                    {say(sourceLayerLabel(moment.sourceStemType))}
                  </span>
                )}
                <span>{say(formatEditionLabel(moment.editionSize))}</span>
                <span>{say(formatPriceCents(moment.priceCents))}</span>
                {readClaimRule(moment.claimRule) !== "open" && (
                  <span className="punchline-moment-row-claim">
                    {t(`claimRule.${readClaimRule(moment.claimRule)}`)}
                  </span>
                )}
              </div>
              {!editor && (
                <div className="punchline-moment-row-actions">
                  <button
                    type="button"
                    className="punchline-link-btn"
                    onClick={() => {
                      setEditorError(null);
                      setSourceLayer(moment.sourceStemType);
                      setMomentKind(normalizeMomentKind(moment.momentKind));
                      setEditor({ mode: "edit", moment });
                    }}
                  >
                    {t("builder.edit")}
                  </button>
                  <button
                    type="button"
                    className="punchline-link-btn is-danger"
                    onClick={() => setPendingRemove(moment)}
                  >
                    {t("remove")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Moment editor */}
      {editor && (
        <div className="punchline-field punchline-kind-picker">
          <label htmlFor="punchline-moment-kind">{t("builder.kind")}</label>
          <select
            id="punchline-moment-kind"
            value={momentKind}
            onChange={(e) => setMomentKind(e.target.value)}
          >
            {MOMENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {say(MOMENT_KIND_COPY[kind].label)}
              </option>
            ))}
          </select>
          <span className="punchline-field-hint">
            {t("builder.kindHint", { hint: say(MOMENT_KIND_COPY[normalizeMomentKind(momentKind)].hint) })}
          </span>
        </div>
      )}

      {editor && sources.length > 1 && (
        <div className="punchline-field punchline-source-picker">
          <label htmlFor="punchline-moment-source">{t("builder.source")}</label>
          <select
            id="punchline-moment-source"
            value={activeSource.layer}
            onChange={(e) => setSourceLayer(e.target.value)}
          >
            {sources.map((source) => (
              <option key={source.layer} value={source.layer}>
                {say(source.label)}
              </option>
            ))}
          </select>
          <span className="punchline-field-hint">
            {t("builder.sourceHint")}
          </span>
        </div>
      )}

      {editor && (
        <PunchlineMomentEditor
          mode={editor.mode}
          momentKind={momentKind}
          sourceLayer={activeSource.layer}
          suggestions={editorSuggestions?.ranges}
          suggestionsState={editorSuggestions?.state}
          stemId={activeSource.stemId}
          durationSeconds={activeSource.durationSeconds}
          minMs={activeSource.bounds.minMs}
          maxMs={activeSource.bounds.maxMs}
          rightsLabel={drop.rightsLabel}
          initial={
            editor.mode === "edit"
              ? {
                  title: editor.moment.title,
                  lyricText: editor.moment.lyricText,
                  artworkUrl: editor.moment.artworkUrl,
                  editionSize: editor.moment.editionSize,
                  priceCents: editor.moment.priceCents,
                  claimRule: editor.moment.claimRule,
                  startMs: editor.moment.startMs,
                  endMs: editor.moment.endMs,
                }
              : undefined
          }
          saving={editorSaving}
          serverError={editorError}
          onSave={saveMoment}
          onCancel={() => {
            setEditor(null);
            setEditorError(null);
          }}
          onPreviewError={(message) =>
            addToast({ type: "error", title: t("builder.previewFailed"), message })
          }
        />
      )}

      {/* Set bonus (#488) — draft-only, hidden while the moment editor is open */}
      {!editor && bonusSource && (
        <PunchlineSetBonusEditor
          token={token}
          drop={drop}
          stemId={bonusSource.stemId}
          durationSeconds={bonusSource.durationSeconds}
          minMs={bonusSource.bounds.minMs}
          maxMs={bonusSource.bounds.maxMs}
          onDropChange={onDropChange}
          addToast={addToast}
        />
      )}

      {/* Publish */}
      {!editor && (
        <div className="punchline-publish-row">
          <button
            type="button"
            className="punchline-btn-publish"
            onClick={() => {
              setPublishError(null);
              setReviewOpen(true);
            }}
            disabled={drop.moments.length === 0}
            aria-disabled={drop.moments.length === 0}
          >
            {t("publishDrop")}
          </button>
          {drop.moments.length === 0 && (
            <span className="punchline-field-hint">
              {t("builder.addOne")}
            </span>
          )}
          {publishError && (
            <p className="punchline-error" role="alert">
              {publishError}
            </p>
          )}
        </div>
      )}

      <PunchlinePublishReviewDialog
        isOpen={reviewOpen}
        drop={drop}
        onConfirm={confirmPublish}
        onCancel={() => setReviewOpen(false)}
      />

      <ConfirmDialog
        isOpen={pendingRemove !== null}
        title={t("builder.removeAsk")}
        message={
          pendingRemove
            ? t("builder.removeBody", { title: pendingRemove.title })
            : ""
        }
        variant="danger"
        confirmLabel={t("remove")}
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemove(null)}
      />
    </div>
  );
}

export default PunchlineDropBuilder;
