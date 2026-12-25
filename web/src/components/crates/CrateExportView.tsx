"use client";

import { useTranslations } from "next-intl";
import {
  EXPORT_FOLDER_MAX_LENGTH,
  EXPORT_FORMAT_LABELS,
  exportEntryDetails,
  exportEntryLabel,
  exportLicenseText,
  isAbsoluteFolder,
  skipReasonText,
} from "../../lib/crateExport";
import type { CrateExportFormat, CrateExportManifest } from "../../lib/crates";
import "../../styles/crates.css";
import { useKnownText } from "../../i18n/CatalogProvider";

export type CrateExportBusy =
  | { kind: "stems"; done: number; total: number }
  | { kind: "file"; format: CrateExportFormat }
  | null;

export type CrateExportViewProps = {
  loadState: "loading" | "ready" | "error";
  loadError: string | null;
  manifest: CrateExportManifest | null;
  folder: string;
  placeholder: string;
  busy: CrateExportBusy;
  notice: string | null;
  failedStems: Array<{ label: string; message: string }>;
  /** False while there is no wallet address to download with. */
  canDownload: boolean;
  /** The export reads the saved crate, so unsaved edits are not in it yet. */
  hasUnsavedChanges?: boolean;
  onFolderChange: (folder: string) => void;
  onDownloadStems: () => void;
  onExport: (format: CrateExportFormat) => void;
};

/** The markup of the export panel (#1965); the state lives in `CrateExportPanel`. */
export function CrateExportView({
  loadState,
  loadError,
  manifest,
  folder,
  placeholder,
  busy,
  notice,
  failedStems,
  canDownload,
  hasUnsavedChanges = false,
  onFolderChange,
  onDownloadStems,
  onExport,
}: CrateExportViewProps) {
  const t = useTranslations("Crates");
  const say = useKnownText();
  const entries = manifest?.entries ?? [];
  const skipped = manifest?.skipped ?? [];
  const folderValid = isAbsoluteFolder(folder);
  const folderTyped = folder.trim() !== "";
  const canExport = entries.length > 0 && folderValid && busy === null;

  return (
    <section className="crates-panel crates-export-panel" aria-labelledby="crate-export-heading">
      <h2 id="crate-export-heading">{t("export.title")}</h2>
      <p className="crates-hint">
        {t("export.lead")}
      </p>

      {hasUnsavedChanges ? (
        <p className="crates-notice" data-testid="crate-export-unsaved">
          {t("export.fromSaved")}
        </p>
      ) : null}

      <p className="crates-hint" role="status" aria-live="polite" data-testid="crate-export-progress">
        {busy?.kind === "stems"
          ? t("export.downloading", { done: Math.min(busy.done + 1, busy.total), total: busy.total })
          : busy?.kind === "file"
            ? t("export.building", { format: EXPORT_FORMAT_LABELS[busy.format] })
            : ""}
      </p>

      {loadState === "loading" ? (
        <p className="crates-hint" aria-busy="true">
          {t("export.checking")}
        </p>
      ) : null}
      {loadState === "error" ? (
        <p className="crates-error" role="alert">
          {say(loadError)}
        </p>
      ) : null}

      {loadState === "ready" && manifest ? (
        <>
          {entries.length === 0 ? (
            <p className="crates-notice" data-testid="crate-export-empty">
              {t("export.nothing")}
            </p>
          ) : (
            <>
              <h3 className="crates-export-title">
                {t("export.canExport", { count: entries.length })}
              </h3>
              <ul className="crates-export-list" aria-label={t("export.canExportAria")}>
                {entries.map((entry) => (
                  <li key={entry.stemId} className="crates-export-entry" data-stem-id={entry.stemId}>
                    <strong>{exportEntryLabel(entry)}</strong>
                    <span className="crates-hint">
                      {entry.artistName} · {say(exportLicenseText(entry.licenseType))}
                    </span>
                    <span className="crates-hint">{exportEntryDetails(entry).split(" · ").map((part) => say(part)).join(" · ")}</span>
                    <span className="crates-hint">
                      {t.rich("export.savedAs", { fileName: entry.fileName, code: (chunks) => <code>{chunks}</code> })}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="crates-export-step">
                <h3 className="crates-export-title">{t("export.step1")}</h3>
                <p className="crates-hint">
                  {t("export.step1Body")}
                </p>
                <div className="crates-row">
                  <button
                    type="button"
                    className="crates-btn crates-btn--primary"
                    onClick={() => onDownloadStems()}
                    disabled={busy !== null || !canDownload}
                  >
                    {t("export.download")}
                  </button>
                  {!canDownload ? <span className="crates-hint">{t("export.signIn")}</span> : null}
                </div>
                {notice ? <p className="crates-notice">{notice}</p> : null}
                {failedStems.length > 0 ? (
                  <div role="alert" className="crates-error">
                    <p>{t("export.failedList")}</p>
                    <ul className="crates-export-failures">
                      {failedStems.map((item) => (
                        <li key={item.label}>
                          {item.label}: {say(item.message)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="crates-export-step">
                <h3 className="crates-export-title">{t("export.step2")}</h3>
                <div className="crates-field">
                  <label htmlFor="crate-export-folder">{t("export.folder")}</label>
                  <input
                    id="crate-export-folder"
                    className="crates-title-input"
                    type="text"
                    value={folder}
                    maxLength={EXPORT_FOLDER_MAX_LENGTH}
                    placeholder={placeholder}
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby="crate-export-folder-hint"
                    aria-invalid={folderTyped && !folderValid}
                    onChange={(event) => onFolderChange(event.target.value)}
                  />
                  <p id="crate-export-folder-hint" className="crates-hint">
                    {t("export.folderHelp", { placeholder })}
                  </p>
                  {folderTyped && !folderValid ? (
                    <p className="crates-error" role="status">
                      {t("export.fullPath")}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="crates-export-step">
                <h3 className="crates-export-title">{t("export.step3")}</h3>
                <div className="crates-row">
                  <button
                    type="button"
                    className="crates-btn crates-btn--primary"
                    onClick={() => onExport("rekordbox")}
                    disabled={!canExport}
                  >
                    {EXPORT_FORMAT_LABELS.rekordbox}
                  </button>
                  <button
                    type="button"
                    className="crates-btn crates-btn--primary"
                    onClick={() => onExport("serato")}
                    disabled={!canExport}
                  >
                    {EXPORT_FORMAT_LABELS.serato}
                  </button>
                </div>
                <ul className="crates-export-help">
                  <li>
                    {t.rich("export.rekordbox", { strong: (chunks) => <strong>{chunks}</strong> })}
                  </li>
                  <li>
                    {t.rich("export.serato", { strong: (chunks) => <strong>{chunks}</strong>, code: (chunks) => <code>{chunks}</code> })}
                  </li>
                </ul>
                {manifest.notes.length > 0 ? (
                  <ul className="crates-export-notes" aria-label={t("export.goodToKnow")}>
                    {manifest.notes.map((note) => (
                      <li key={note} className="crates-hint">
                        {note}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </>
          )}

          {skipped.length > 0 ? (
            <div className="crates-export-step">
              <h3 className="crates-export-title">{t("export.leftOut", { count: skipped.length })}</h3>
              <ul className="crates-export-skipped" aria-label={t("export.leftOutAria")}>
                {skipped.map((item) => (
                  <li key={item.trackId} data-track-id={item.trackId}>
                    <strong>{item.title || t("quote.untitledTrack")}</strong>: {say(skipReasonText(item.reason))}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
