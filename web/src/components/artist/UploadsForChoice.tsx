"use client";

import { useTranslations } from "next-intl";
import type { ArtistUploadsFor } from "../../lib/api";
import styles from "../upload/upload.module.css";

export const UPLOADS_FOR = ["own", "managed"] as const satisfies readonly ArtistUploadsFor[];

type Props = {
  value: ArtistUploadsFor | null;
  onChange: (next: ArtistUploadsFor) => void;
  disabled?: boolean;
};

/** Whose music an account uploads: asked in artist setup, changed in Settings. */
export function UploadsForChoice({ value, onChange, disabled }: Props) {
  const t = useTranslations("UploadsFor");
  return (
    <fieldset className={styles.ai} disabled={disabled}>
      <legend>{t("question")}</legend>
      <div className={styles.aiLevels}>
        {UPLOADS_FOR.map((option) => (
          <label key={option} className={styles.aiLevel}>
            <input
              type="radio"
              name="uploads-for"
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span>
              <strong>{t(`${option}.label`)}</strong>
              <small>{t(`${option}.help`)}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
