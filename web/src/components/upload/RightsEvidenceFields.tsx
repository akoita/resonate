"use client";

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

type Props = {
  value: UploadRightsEvidence;
  primaryArtist: string;
  error: string | null;
  onChange: (next: UploadRightsEvidence) => void;
};

/** Optional proof that the uploader may sell this release, sent for review with it. */
export function RightsEvidenceFields({ value, primaryArtist, error, onChange }: Props) {
  const option = getCreatorRightsEvidenceOption(value.evidenceKind);
  const set = (patch: Partial<UploadRightsEvidence>) => onChange({ ...value, ...patch });
  return (
    <details className={styles.evidence} id="upload-evidence">
      <summary>Marketplace rights evidence (optional)</summary>
      <p className={styles.hint}>{SUBMITTED_RIGHTS_EVIDENCE_COPY}</p>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <label>
        Evidence type
        <select
          className="track-select-dropdown"
          value={value.evidenceKind}
          onChange={(e) => set({ evidenceKind: e.target.value as RightsEvidenceKind })}
        >
          {CREATOR_RIGHTS_EVIDENCE_OPTIONS.map((kind) => (
            <option key={kind.value} value={kind.value}>
              {kind.label}
            </option>
          ))}
        </select>
        <span className="studio-field-help">
          {option.hint}
        </span>
      </label>
      <label>
        Rights summary
        <textarea
          value={value.summary}
          onChange={(e) => set({ summary: e.target.value })}
          rows={3}
          className="track-select-dropdown"
          style={{ minHeight: "76px", resize: "vertical" }}
          placeholder="Summarize the rightsholder, publishing authority, prior distribution history, and proof-of-control context."
        />
        <span className="studio-field-help">
          Required only if you submit evidence during upload.
        </span>
      </label>
      <div className={styles.columns}>
        <label>
          Evidence title
          <Input
            value={value.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={option.titlePlaceholder}
          />
        </label>
        <label>
          Claimed rightsholder
          <Input
            value={value.claimedRightsholder}
            onChange={(e) => set({ claimedRightsholder: e.target.value })}
            placeholder="Artist, label, publisher, or company"
          />
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          Evidence URL
          <Input
            value={value.sourceUrl}
            onChange={(e) => set({ sourceUrl: e.target.value })}
            placeholder={option.sourceUrlPlaceholder}
          />
        </label>
        <label>
          Evidence strength
          <select
            className="track-select-dropdown"
            value={value.strength}
            onChange={(e) => set({ strength: e.target.value as RightsEvidenceStrength })}
          >
            {RIGHTS_EVIDENCE_STRENGTH_OPTIONS.map((strength) => (
              <option key={strength.value} value={strength.value}>
                {strength.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          Source label
          <Input
            value={value.sourceLabel}
            onChange={(e) => set({ sourceLabel: e.target.value })}
            placeholder={option.sourceLabelPlaceholder}
          />
        </label>
        <label>
          Official artist
          <Input
            value={value.artistName}
            onChange={(e) => set({ artistName: e.target.value })}
            placeholder={primaryArtist || "Official artist name"}
          />
        </label>
      </div>
      <div className={styles.columns}>
        <label>
          Publication date
          <Input
            type="date"
            value={value.publicationDate}
            onChange={(e) => set({ publicationDate: e.target.value })}
            className="track-select-dropdown"
            style={{ colorScheme: "dark" }}
          />
        </label>
        <label>
          ISRC
          <Input
            value={value.isrc}
            onChange={(e) => set({ isrc: e.target.value.toUpperCase() })}
            placeholder="USRC17607839"
          />
        </label>
        <label>
          UPC
          <Input
            value={value.upc}
            onChange={(e) => set({ upc: e.target.value })}
            placeholder="012345678905"
          />
        </label>
      </div>
      <label>
        Evidence context
        <textarea
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={2}
          className="track-select-dropdown"
          style={{ minHeight: "60px", resize: "vertical" }}
          placeholder={option.contextPlaceholder}
        />
      </label>
    </details>
  );
}
