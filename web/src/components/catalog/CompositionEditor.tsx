"use client";

import { useTranslations } from "next-intl";
import {
  COLLECTING_SOCIETIES,
  EMPTY_WRITER,
  MAX_COVER_NOTE,
  MAX_PUBLISHER,
  MAX_WRITER_NAME,
  MAX_WRITERS,
  WRITER_ROLES,
  WRITER_ROLE_LABELS,
  type CompositionDraft,
  type CompositionDraftErrors,
  type WriterDraft,
  type WriterRole,
} from "../../lib/composition";
import "../../styles/composition.css";

/**
 * #2669: the composition fields of one track: writers with role, optional
 * share, society and IPI number; publisher or self-published; work code; and
 * the cover or samples declaration. Controlled: the parent keeps the draft
 * and decides when to validate and save.
 */
export function CompositionEditor({
  idPrefix,
  value,
  errors = {},
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  value: CompositionDraft;
  errors?: CompositionDraftErrors;
  onChange: (next: CompositionDraft) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("Composition");
  const set = (patch: Partial<CompositionDraft>) => onChange({ ...value, ...patch });
  const setWriter = (index: number, patch: Partial<WriterDraft>) =>
    set({ writers: value.writers.map((writer, i) => (i === index ? { ...writer, ...patch } : writer)) });
  const removeWriter = (index: number) => set({ writers: value.writers.filter((_, i) => i !== index) });
  const addWriter = () => set({ writers: [...value.writers, { ...EMPTY_WRITER }] });
  const writersErrorId = `${idPrefix}-writers-error`;

  return (
    <div className="composition-editor">
      <fieldset className="composition-editor__group" disabled={disabled} aria-describedby={errors.writers ? writersErrorId : undefined}>
        <legend>{t("writers")}</legend>
        <p className="composition-editor__hint">
          {t("writersHint")}
        </p>
        {value.writers.length === 0 && <p className="composition-editor__empty">{t("noWriters")}</p>}
        <ol className="composition-editor__writers">
          {value.writers.map((writer, index) => {
            const rowError = errors.writerRows?.[index];
            const rowErrorId = `${idPrefix}-writer-${index}-error`;
            return (
              <li key={index} className="composition-editor__writer">
                <label>
                  <span>{t("name")}</span>
                  <input
                    type="text"
                    value={writer.name}
                    maxLength={MAX_WRITER_NAME}
                    autoComplete="off"
                    aria-invalid={rowError ? true : undefined}
                    aria-describedby={rowError ? rowErrorId : undefined}
                    onChange={(event) => setWriter(index, { name: event.target.value })}
                  />
                </label>
                <label>
                  <span>{t("role")}</span>
                  <select value={writer.role} onChange={(event) => setWriter(index, { role: event.target.value as WriterRole })}>
                    {WRITER_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {WRITER_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="composition-editor__share">
                  <span>{t("share")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={writer.share}
                    placeholder={t("optional")}
                    onChange={(event) => setWriter(index, { share: event.target.value })}
                  />
                </label>
                <label>
                  <span>{t("society")}</span>
                  <select value={writer.society} onChange={(event) => setWriter(index, { society: event.target.value })}>
                    <option value="">{t("notGiven")}</option>
                    {COLLECTING_SOCIETIES.map((society) => (
                      <option key={society} value={society}>
                        {society === "none" ? t("societyNone") : society === "other" ? t("societyOther") : society}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{t("ipi")}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={writer.ipi}
                    placeholder={t("optional")}
                    onChange={(event) => setWriter(index, { ipi: event.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost composition-editor__remove"
                  onClick={() => removeWriter(index)}
                  aria-label={t("removeWriter", { name: writer.name.trim() || index + 1 })}
                >
                  {t("remove")}
                </button>
                {rowError && (
                  <p id={rowErrorId} className="composition-editor__error" role="alert">
                    {rowError}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {value.writers.length < MAX_WRITERS && (
          <button type="button" className="ui-btn ui-btn-ghost composition-editor__add" onClick={addWriter}>
            {t("addWriter")}
          </button>
        )}
        {errors.writers && (
          <p id={writersErrorId} className="composition-editor__error" role="alert">
            {errors.writers}
          </p>
        )}
      </fieldset>

      <fieldset className="composition-editor__group" disabled={disabled}>
        <legend>{t("publishing")}</legend>
        <label className="composition-editor__check">
          <input
            type="checkbox"
            checked={value.selfPublished}
            onChange={(event) => set({ selfPublished: event.target.checked })}
          />
          <span>{t("selfPublished")}</span>
        </label>
        {!value.selfPublished && (
          <label>
            <span>{t("publisher")}</span>
            <input
              type="text"
              value={value.publisher}
              maxLength={MAX_PUBLISHER}
              placeholder={t("optional")}
              aria-invalid={errors.publisher ? true : undefined}
              onChange={(event) => set({ publisher: event.target.value })}
            />
          </label>
        )}
        {errors.publisher && <p className="composition-editor__error" role="alert">{errors.publisher}</p>}
        <label>
          <span>{t("workCode")}</span>
          <input
            type="text"
            value={value.iswc}
            placeholder="T-123.456.789-0"
            autoComplete="off"
            aria-invalid={errors.iswc ? true : undefined}
            aria-describedby={errors.iswc ? `${idPrefix}-iswc-error` : undefined}
            onChange={(event) => set({ iswc: event.target.value.toUpperCase() })}
          />
        </label>
        {errors.iswc && (
          <p id={`${idPrefix}-iswc-error`} className="composition-editor__error" role="alert">
            {errors.iswc}
          </p>
        )}
      </fieldset>

      <fieldset className="composition-editor__group" disabled={disabled}>
        <legend>{t("covers")}</legend>
        <label className="composition-editor__check">
          <input
            type="checkbox"
            checked={value.coverOrSamples}
            onChange={(event) => set({ coverOrSamples: event.target.checked })}
          />
          <span>{t("isCover")}</span>
        </label>
        {value.coverOrSamples && (
          <label>
            <span>{t("coverWhat")}</span>
            <textarea
              rows={3}
              value={value.coverNote}
              maxLength={MAX_COVER_NOTE}
              placeholder={t("coverPlaceholder")}
              onChange={(event) => set({ coverNote: event.target.value })}
            />
          </label>
        )}
        {errors.coverNote && <p className="composition-editor__error" role="alert">{errors.coverNote}</p>}
      </fieldset>

      <fieldset className="composition-editor__group" disabled={disabled || value.coverOrSamples}>
        <legend>{t("selling")}</legend>
        <label className="composition-editor__check">
          <input
            type="checkbox"
            checked={value.reuseAuthorized && !value.coverOrSamples}
            onChange={(event) => set({ reuseAuthorized: event.target.checked })}
          />
          <span>{t("allAgree")}</span>
        </label>
        <p className="composition-editor__hint">
          {value.coverOrSamples
            ? t("coverNote")
            : t("agreeNote")}
        </p>
      </fieldset>
    </div>
  );
}
