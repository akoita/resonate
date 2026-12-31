"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import {
  WRITER_ROLE_LABELS,
  copyCompositionToRelease,
  draftFromComposition,
  formatIswc,
  formatWriterCredits,
  getReleaseComposition,
  hasCompositionErrors,
  saveTrackComposition,
  toCompositionInput,
  validateCompositionDraft,
  type Composition,
  type CompositionDraft,
  type CompositionDraftErrors,
  type ReleaseComposition,
} from "../../lib/composition";
import { CompositionEditor } from "./CompositionEditor";
import "../../styles/composition.css";
import type { Translator } from "../../i18n/translator";

type FullTrack = Extract<ReleaseComposition, { access: "full" }>["tracks"][number];

function errorMessage(error: unknown, tErrors: Translator<"Errors">): string {
  return error instanceof Error && error.message ? error.message : tErrors("generic");
}

/**
 * #2669: the "Composition" section of a release page. The artist (and a
 * manager with track-metadata access) edits each track's writers, publisher,
 * work code and cover/samples declaration and can copy one track's details to
 * the rest; operators read them in full; everyone else sees writer names and
 * roles. Renders nothing for a visitor when no writers are listed.
 */
export function ReleaseCompositionSection({ releaseId }: { releaseId: string }) {
  const t = useTranslations("Composition");
  const tCommon = useTranslations("Common");
  const tErrors = useTranslations("Errors");
  const { token, sessionChecked } = useAuth();
  const { addToast } = useToast();
  const [data, setData] = useState<ReleaseComposition | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CompositionDraft | null>(null);
  const [errors, setErrors] = useState<CompositionDraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [copySourceId, setCopySourceId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getReleaseComposition(releaseId, token));
    } catch {
      setData(null);
    }
  }, [releaseId, token]);

  useEffect(() => {
    if (!sessionChecked) return;
    void load();
  }, [load, sessionChecked]);

  if (!data) return null;

  if (data.access === "public") {
    const credited = data.tracks.filter((track) => track.writers.length > 0);
    if (credited.length === 0) return null;
    return (
      <section className="composition-section glass-panel" aria-labelledby="composition-title">
        <h2 id="composition-title">{t("songwriting")}</h2>
        <ul className="composition-section__credits">
          {credited.map((track) => (
            <li key={track.trackId}>
              <span className="composition-section__track">{track.title}</span>
              <span>{t("writtenBy", { writerCredits: formatWriterCredits(track.writers) })}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const startEdit = (track: FullTrack) => {
    setEditingTrackId(track.trackId);
    setDraft(draftFromComposition(track.composition));
    setErrors({});
  };

  const cancelEdit = () => {
    setEditingTrackId(null);
    setDraft(null);
    setErrors({});
  };

  const save = async () => {
    if (!token || !draft || !editingTrackId || saving) return;
    const found = validateCompositionDraft(draft);
    setErrors(found);
    if (hasCompositionErrors(found)) return;
    setSaving(true);
    try {
      await saveTrackComposition(releaseId, editingTrackId, token, toCompositionInput(draft));
      addToast({ type: "success", title: t("saved.title"), message: t("saved.message") });
      cancelEdit();
      await load();
    } catch (error) {
      addToast({ type: "error", title: t("notSaved"), message: errorMessage(error, tErrors) });
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    if (!token || !copySourceId) return;
    const source = copySourceId;
    setCopySourceId(null);
    try {
      const result = await copyCompositionToRelease(releaseId, source, token);
      addToast({
        type: "success",
        title: t("copied.title"),
        message: t("copied.message", { copiedTo: result.copiedTo }),
      });
      await load();
    } catch (error) {
      addToast({ type: "error", title: t("notCopied"), message: errorMessage(error, tErrors) });
    }
  };

  const multiTrack = data.tracks.length > 1;

  return (
    <section className="composition-section glass-panel" aria-labelledby="composition-title">
      <h2 id="composition-title">{t("title")}</h2>
      <p className="composition-section__intro">
        {data.canEdit
          ? t("leadOwner")
          : t("leadManager")}
      </p>
      <ol className="composition-section__tracks">
        {data.tracks.map((track) => (
          <li key={track.trackId} className="composition-section__item">
            <div className="composition-section__head">
              <span className="composition-section__track">
                {track.position}. {track.title}
              </span>
              {data.canEdit && editingTrackId !== track.trackId && (
                <span className="composition-section__actions">
                  <button type="button" className="ui-btn ui-btn-ghost" onClick={() => startEdit(track)}>
                    {track.composition ? t("edit") : t("add")}
                  </button>
                  {multiTrack && track.composition && (
                    <button type="button" className="ui-btn ui-btn-ghost" onClick={() => setCopySourceId(track.trackId)}>
                      {t("copyAll")}
                    </button>
                  )}
                </span>
              )}
            </div>
            {editingTrackId === track.trackId && draft ? (
              <div className="composition-section__editor">
                <CompositionEditor
                  idPrefix={`composition-${track.trackId}`}
                  value={draft}
                  errors={errors}
                  onChange={setDraft}
                  disabled={saving}
                />
                <div className="composition-section__buttons">
                  <button type="button" className="ui-btn ui-btn-primary" onClick={() => void save()} disabled={saving}>
                    {saving ? t("saving") : t("save")}
                  </button>
                  <button type="button" className="ui-btn ui-btn-ghost" onClick={cancelEdit} disabled={saving}>
                    {tCommon("cancel")}
                  </button>
                </div>
              </div>
            ) : (
              <CompositionSummary composition={track.composition} />
            )}
          </li>
        ))}
      </ol>
      <ConfirmDialog
        isOpen={copySourceId !== null}
        title={t("copyConfirm.title")}
        message={t("copyConfirm.message")}
        confirmLabel={t("copyConfirm.confirm")}
        variant="warning"
        onConfirm={() => void copy()}
        onCancel={() => setCopySourceId(null)}
      />
    </section>
  );
}

export function CompositionSummary({ composition }: { composition: Composition | null }) {
  const t = useTranslations("Composition");
  if (!composition) return <p className="composition-section__empty">{t("none")}</p>;
  return (
    <dl className="composition-section__summary">
      {composition.writers.length > 0 && (
        <>
          <dt>{t("writers")}</dt>
          <dd>
            <ul>
              {composition.writers.map((writer, index) => (
                <li key={index}>
                  {writer.name} ({WRITER_ROLE_LABELS[writer.role].toLowerCase()}
                  {writer.share !== undefined ? `, ${writer.share}%` : ""}
                  {writer.society ? t("societyLine", { society: writer.society }) : ""}
                  {writer.ipi ? t("ipiLine", { ipi: writer.ipi }) : ""})
                </li>
              ))}
            </ul>
          </dd>
        </>
      )}
      {(composition.selfPublished || composition.publisher) && (
        <>
          <dt>{t("publisher")}</dt>
          <dd>{composition.selfPublished ? t("selfPublishedShort") : composition.publisher}</dd>
        </>
      )}
      {composition.iswc && (
        <>
          <dt>{t("workCodeShort")}</dt>
          <dd>{formatIswc(composition.iswc)}</dd>
        </>
      )}
      {composition.coverOrSamples && (
        <>
          <dt>{t("coverOrSamples")}</dt>
          <dd>{composition.coverNote || t("yes")}</dd>
        </>
      )}
      <dt>{t("reuse")}</dt>
      <dd>{composition.reuseAuthorized ? t("allOwnersAgree") : t("notConfirmed")}</dd>
    </dl>
  );
}
