"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { OfficialStemType } from "../../lib/api";
import {
  OFFICIAL_STEM_MAX_FILE_MB,
  chosenPartTypes,
  officialPartProblem,
  placePartsByName,
  type OfficialParts,
} from "../../lib/officialStems";
import { useLabels } from "../../i18n/useLabels";
import { OfficialStemRows } from "../release/OfficialStemsPanel";
import { UploadFold } from "./UploadFold";
import styles from "./upload.module.css";
import "../../styles/stem-pricing.css";

type Props = {
  trackId: string;
  parts: OfficialParts | undefined;
  onChange: (parts: OfficialParts) => void;
};

/**
 * The artist's own parts of a track, offered while the song is uploaded. It is
 * optional and closed until opened: a track without them is separated by
 * Resonate, as before. The parts are sent right after the song and checked
 * against it.
 */
export function UploadTrackParts({ trackId, parts, onChange }: Props) {
  const t = useTranslations("Upload");
  const format = useFormatter();
  const { stemType } = useLabels();
  const [fileErrors, setFileErrors] = useState<Partial<Record<OfficialStemType, string>>>({});
  const [inputKeys, setInputKeys] = useState<Partial<Record<OfficialStemType, number>>>({});
  const [notice, setNotice] = useState<string[]>([]);
  const [manyKey, setManyKey] = useState(0);
  const chosen = chosenPartTypes(parts);

  const problemText = (file: File) => {
    const problem = officialPartProblem(file);
    return problem ? t(`parts.${problem}`, { name: file.name, max: OFFICIAL_STEM_MAX_FILE_MB }) : null;
  };

  const choose = (type: OfficialStemType, file: File | undefined) => {
    const problem = file ? problemText(file) : null;
    setNotice([]);
    setFileErrors((current) => {
      const next = { ...current };
      if (problem) next[type] = problem;
      else delete next[type];
      return next;
    });
    // Clearing, or refusing a bad pick: the native input starts again too.
    if (!file || problem) setInputKeys((current) => ({ ...current, [type]: (current[type] ?? 0) + 1 }));
    if (file && problem) return;
    const next = { ...parts };
    if (file) next[type] = file;
    else delete next[type];
    onChange(next);
  };

  /** Several files at once, each placed on its row by its name for the artist to check. */
  const chooseMany = (files: File[]) => {
    setManyKey((key) => key + 1);
    if (files.length === 0) return;
    const refused = files.flatMap((file) => problemText(file) ?? []);
    const placed = placePartsByName(parts ?? {}, files.filter((file) => !officialPartProblem(file)));
    setFileErrors({});
    setNotice([
      ...refused,
      ...(placed.unplaced.length > 0
        ? [t("parts.unplaced", { count: placed.unplaced.length, names: format.list(placed.unplaced.map((file) => file.name)) })]
        : []),
    ]);
    onChange(placed.parts);
  };

  return (
    <UploadFold
      title={t("parts.title")}
      state={chosen.length > 0
        ? t("parts.some", { count: chosen.length, list: format.list(chosen.map((type) => stemType(type))) })
        : t("parts.none")}
    >
      <div id={`track-parts-${trackId}`} className={styles.parts} data-testid="upload-track-parts">
        <p className={styles.hint}>{t("parts.help")}</p>
        <div className={styles.partsMany}>
          <label className={`ui-btn ui-btn-ghost ui-btn-sm official-stems-row__pick`}>
            {t("parts.chooseMany")}
            <input
              key={manyKey}
              type="file"
              multiple
              className="official-stems-row__input"
              accept=".wav,.flac,audio/wav,audio/flac"
              onChange={(event) => chooseMany(Array.from(event.target.files ?? []))}
            />
          </label>
          <span className={styles.hint}>{t("parts.chooseManyHelp")}</span>
        </div>
        {notice.length > 0 ? (
          <ul className={styles.problems} role="status">
            {notice.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}
        <OfficialStemRows files={parts ?? {}} fileErrors={fileErrors} inputKeys={inputKeys} onChoose={choose} />
      </div>
    </UploadFold>
  );
}
