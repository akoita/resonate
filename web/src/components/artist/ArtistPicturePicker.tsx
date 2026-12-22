"use client";

import { useEffect, useId, useMemo, useState, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import {
  ARTIST_PICTURE_ACCEPT,
  ArtistPictureError,
  artistInitials,
  prepareArtistPicture,
  type ArtistPictureProblem,
} from "../../lib/artistPicture";
import styles from "./ArtistPicturePicker.module.css";

type Props = {
  name: string;
  /** The picture already on the profile, if any. */
  currentUrl?: string | null;
  /** The picture chosen here and not saved yet. */
  file: File | null;
  onChange: (file: File | null) => void;
  /** Clears the saved picture. Without it only a new choice can be undone. */
  onRemoveCurrent?: () => void;
  disabled?: boolean;
};

/** Choose or change an artist picture (#3031): shown round, as listeners will see it. */
export function ArtistPicturePicker({ name, currentUrl, file, onChange, onRemoveCurrent, disabled }: Props) {
  const t = useTranslations("ArtistPicture");
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ArtistPictureProblem | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const shown = preview ?? currentUrl ?? null;
  const initials = artistInitials(name);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // Cleared so choosing the same file again still counts as a change.
    input.value = "";
    if (!chosen) return;
    setBusy(true);
    setProblem(null);
    try {
      onChange(await prepareArtistPicture(chosen));
    } catch (error) {
      setProblem(error instanceof ArtistPictureError ? error.problem : "unreadable");
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    setProblem(null);
    if (file) onChange(null);
    else onRemoveCurrent?.();
  };

  return (
    <div className={styles.picker}>
      <input
        id={`${id}-file`}
        className={styles.input}
        type="file"
        accept={ARTIST_PICTURE_ACCEPT}
        onChange={choose}
        disabled={disabled || busy}
        aria-describedby={`${id}-help`}
      />
      <label htmlFor={`${id}-file`} className={styles.target}>
        <span className={styles.avatar} data-busy={busy || undefined}>
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview or an artist's own picture
            <img src={shown} alt="" />
          ) : initials ? (
            <span className={styles.initials} aria-hidden="true">{initials}</span>
          ) : (
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          )}
          <span className={styles.badge} aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </span>
        </span>
        <span className={styles.action}>{shown ? t("change") : t("add")}</span>
      </label>
      <p id={`${id}-help`} className={problem ? styles.problem : styles.help} role="status">
        {problem ? t(problem) : busy ? t("preparing") : t("help")}
      </p>
      {file || (currentUrl && onRemoveCurrent) ? (
        <button type="button" className={styles.remove} onClick={remove} disabled={disabled || busy}>
          {file && currentUrl ? t("undo") : t("remove")}
        </button>
      ) : null}
    </div>
  );
}
