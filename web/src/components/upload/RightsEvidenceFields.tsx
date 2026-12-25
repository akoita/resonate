"use client";

import { useTranslations } from "next-intl";
import type { RightsEvidenceKind, RightsEvidenceStrength } from "../../lib/api";
import {
  CREATOR_RIGHTS_EVIDENCE_OPTIONS,
  RIGHTS_EVIDENCE_STRENGTH_OPTIONS,
  SUBMITTED_RIGHTS_EVIDENCE_COPY,
  getCreatorRightsEvidenceOption,
} from "../../lib/rightsEvidence";
import type { UploadRightsEvidence } from "../../lib/uploadRightsEvidence";
import { Input } from "../ui/Input";
import styles from "./upload.module.css";
import { useKnownText } from "../../i18n/CatalogProvider";

type Props = {
  value: UploadRightsEvidence;
  primaryArtist: string;
  error: string | null;
  onChange: (next: UploadRightsEvidence) => void;
};

/** Optional proof that the uploader may sell this release, sent for review with it. */
export function RightsEvidenceFields({ value, primaryArtist, error, onChange }: Props) {
  const say = useKnownText();
  const t = useTranslations("RightsEvidence");
  const option = getCreatorRightsEvidenceOption(value.evidenceKind);
  const set = (patch: Partial<UploadRightsEvidence>) => onChange({ ...value, ...patch });
  return (
    <details className={styles.evidence} id="upload-evidence">
      <summary>{t("title")}</summary>
      <p className={styles.hint}>{say(SUBMITTED_RIGHTS_EVIDENCE_COPY)}</p>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <label>
        {t("type")}
        <select
          className="track-select-dropdown"
          value={value.evidenceKind}
          onChange={(e) => set({ evidenceKind: e.target.value as RightsEvidenceKind })}
        >
          {CREATOR_RIGHTS_EVIDENCE_OPTIONS.map((kind) => (
            <option key={kind.value} value={kind.value}>
              {say(kind.label)}
            </option>
          ))}
        </select>
        <span className="studio-field-help">
          {say(option.hint)}
        </span>
      </label>
      <label>
        {t("summary")}
        <textarea
          value={value.summary}
          onChange={(e) => set({ summary: e.target.value })}
          rows={3}
          className="track-select-dropdown"
          style={{ minHeight: "76px", resize: "vertical" }}
          placeholder={t("summaryPlaceholder")}
        />
        <span className="studio-field-help">
          {t("summaryHint")}
        </span>
      </label>
      <div className={styles.columns}>
        <label>
          {t("evidenceTitle")}
          <Input
            value={value.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={say(option.titlePlaceholder)}
          />
        </label>
        <label>
          {t("rightsholder")}
          <Input
            value={value.claimedRightsholder}
            onChange={(e) => set({ claimedRightsholder: e.target.value })}
            placeholder={t("rightsholderPlaceholder")}
          />
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          {t("url")}
          <Input
            value={value.sourceUrl}
            onChange={(e) => set({ sourceUrl: e.target.value })}
            placeholder={option.sourceUrlPlaceholder}
          />
        </label>
        <label>
          {t("strength")}
          <select
            className="track-select-dropdown"
            value={value.strength}
            onChange={(e) => set({ strength: e.target.value as RightsEvidenceStrength })}
          >
            {RIGHTS_EVIDENCE_STRENGTH_OPTIONS.map((strength) => (
              <option key={strength.value} value={strength.value}>
                {say(strength.label)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          {t("source")}
          <Input
            value={value.sourceLabel}
            onChange={(e) => set({ sourceLabel: e.target.value })}
            placeholder={say(option.sourceLabelPlaceholder)}
          />
        </label>
        <label>
          {t("artist")}
          <Input
            value={value.artistName}
            onChange={(e) => set({ artistName: e.target.value })}
            placeholder={primaryArtist || t("artistPlaceholder")}
          />
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          {t("date")}
          <Input
            type="date"
            value={value.publicationDate}
            onChange={(e) => set({ publicationDate: e.target.value })}
            className="track-select-dropdown"
            style={{ colorScheme: "dark" }}
          />
        </label>
        <label>
          {t("isrc")}
          <Input
            value={value.isrc}
            onChange={(e) => set({ isrc: e.target.value.toUpperCase() })}
            placeholder="USRC17607839"
          />
        </label>
        <label>
          {t("upc")}
          <Input
            value={value.upc}
            onChange={(e) => set({ upc: e.target.value })}
            placeholder="012345678905"
          />
        </label>
      </div>
      <label>
        {t("context")}
        <textarea
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={2}
          className="track-select-dropdown"
          style={{ minHeight: "60px", resize: "vertical" }}
          placeholder={say(option.contextPlaceholder)}
        />
      </label>
    </details>
  );
}
