"use client";

import { useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { DraftSaveState } from "../../hooks/useUploadDraft";
import { listUploadDrafts, onUploadDraftsChanged, type UploadDraftSummary } from "../../lib/uploadDrafts";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import styles from "./upload.module.css";

function DraftCover({ cover }: { cover: Blob | null }) {
  const url = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return (
    <span className={styles.draftCover} aria-hidden="true">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- the artist's own picture, from this browser
        <img src={url} alt="" />
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      )}
    </span>
  );
}

type DraftsProps = {
  owner: string;
  /** False when the draft can no longer be opened. */
  onOpen: (id: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
};

/** The releases this account started in this browser and has not published. */
export function UploadDrafts({ owner, onOpen, onDelete }: DraftsProps) {
  const t = useTranslations("Upload.drafts");
  const format = useFormatter();
  const [drafts, setDrafts] = useState<UploadDraftSummary[]>([]);
  const [problem, setProblem] = useState<{ id: string; reason: "gone" | "deleteFailed" } | null>(null);
  const [opening, setOpening] = useState(false);
  const [deleting, setDeleting] = useState<UploadDraftSummary | null>(null);

  useEffect(() => {
    let turn = 0;
    const load = () => {
      const mine = ++turn;
      listUploadDrafts(owner)
        .then((found) => {
          if (mine === turn) setDrafts(found);
        })
        // No storage in this browser: there is nothing to offer.
        .catch(() => undefined);
    };
    load();
    const stop = onUploadDraftsChanged(load);
    return () => {
      turn = -1;
      stop();
    };
  }, [owner]);

  if (drafts.length === 0) return null;
  const nameOf = (draft: UploadDraftSummary) => draft.title || t("untitled");

  const open = async (id: string) => {
    setOpening(true);
    setProblem(null);
    const opened = await onOpen(id).catch(() => false);
    if (!opened) {
      setProblem({ id, reason: "gone" });
      setOpening(false);
    }
  };

  return (
    <section className={styles.drafts} aria-labelledby="upload-drafts">
      <h2 id="upload-drafts">{t("title")}</h2>
      <p className={styles.hint}>{t("lede")}</p>
      <ul>
        {drafts.map((draft) => (
          <li key={draft.id}>
            <DraftCover cover={draft.cover} />
            <div className={styles.draftText}>
              <strong>{nameOf(draft)}</strong>
              <small>
                {[
                  draft.artist,
                  t("tracks", { count: draft.trackCount }),
                  t("savedAt", { date: format.dateTime(draft.savedAt, { dateStyle: "medium", timeStyle: "short" }) }),
                ].filter(Boolean).join(" · ")}
              </small>
            </div>
            {draft.publishing ? (
              <span className={styles.draftBusy}>{t("publishing")}</span>
            ) : (
              <div className={styles.draftActions}>
                <Button variant="ghost" onClick={() => setDeleting(draft)} aria-label={t("deleteNamed", { name: nameOf(draft) })}>
                  {t("delete")}
                </Button>
                <Button onClick={() => void open(draft.id)} disabled={opening} aria-label={t("openNamed", { name: nameOf(draft) })}>
                  {t("open")}
                </Button>
              </div>
            )}
            {problem?.id === draft.id ? <p className={styles.error} role="alert">{t(problem.reason)}</p> : null}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={deleting !== null}
        title={t("deleteTitle")}
        message={deleting ? t("deleteMessage", { name: nameOf(deleting) }) : ""}
        confirmLabel={t("delete")}
        variant="danger"
        onConfirm={async () => {
          if (!deleting) return;
          setProblem(null);
          await onDelete(deleting.id).catch(() => setProblem({ id: deleting.id, reason: "deleteFailed" }));
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}

/** Says whether the release on the page is safe to leave, with the way back to the list. */
export function DraftStatus({ state, disabled, onClose }: { state: DraftSaveState; disabled: boolean; onClose: () => void }) {
  const t = useTranslations("Upload.drafts");
  return (
    <div className={styles.draftStatus}>
      <p className={state === "failed" ? styles.error : styles.hint} role="status">{t(state)}</p>
      <button type="button" className={styles.suggestion} onClick={onClose} disabled={disabled}>{t("close")}</button>
    </div>
  );
}
