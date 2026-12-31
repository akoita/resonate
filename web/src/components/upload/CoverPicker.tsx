"use client";

import { useEffect, useMemo, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { COVER_ACCEPT, type CoverProblem } from "../../lib/releaseCover";
import styles from "./upload.module.css";

type Props = {
  cover: Blob | undefined;
  problem: CoverProblem | null;
  onChoose: (file: File) => void;
};

/** The release cover: read from the file when it holds one, changed by tapping it (#3032). */
export function CoverPicker({ cover, problem, onChoose }: Props) {
  const t = useTranslations("Upload");
  const url = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file) onChoose(file);
  };

  return (
    <div className={styles.coverField}>
      <input
        id="release-cover"
        className={styles.fileInput}
        type="file"
        accept={COVER_ACCEPT}
        onChange={choose}
        aria-describedby="release-cover-help"
      />
      <label htmlFor="release-cover" className={styles.cover} data-empty={url ? undefined : true}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview of the artist's own file
          <img src={url} alt="" />
        ) : (
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="9" cy="9" r="1.75" />
            <path d="m4 18 5-5 3 3 4-5 5 6" />
          </svg>
        )}
        <span className={styles.coverAction}>{t(url ? "coverChange" : "coverAdd")}</span>
      </label>
      <p id="release-cover-help" className={problem ? styles.error : styles.hint} role="status">
        {problem ? t(problem) : url ? "" : t("coverMissing")}
      </p>
    </div>
  );
}
