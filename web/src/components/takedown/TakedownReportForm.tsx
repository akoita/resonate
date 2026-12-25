"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { fileTakedownNotice, getContactEmail, getRelease, type TakedownNoticeReceipt } from "../../lib/api";
import {
  EMPTY_TAKEDOWN_FORM,
  TAKEDOWN_CAPACITIES,
  TAKEDOWN_CATEGORIES,
  TAKEDOWN_REASON_MAX,
  parseResonateContentLink,
  shortReference,
  takedownErrorMessage,
  toTakedownNotice,
  validateTakedownForm,
  type TakedownFormErrors,
  type TakedownFormValues,
} from "../../lib/takedownForm";
import styles from "./TakedownReportForm.module.css";
import { useKnownText } from "../../i18n/CatalogProvider";

type TrackOption = { id: string; title: string };
type LoadedRelease = { id: string; title: string; tracks: TrackOption[] };

const FIELD_ORDER: Array<keyof TakedownFormValues> = [
  "trackId",
  "claimantName",
  "claimantCapacity",
  "claimantEmail",
  "originalWorkUrl",
  "category",
  "reason",
  "goodFaith",
];

/**
 * The public report form (#2664): no account and no stake. It posts a notice
 * to the operator queue, shows the reference, and tells the reporter what
 * happens next. Errors appear only after a send attempt, beside each field.
 */
export default function TakedownReportForm({
  initialReleaseId,
  initialTrackId,
}: {
  initialReleaseId?: string;
  initialTrackId?: string;
}) {
  const say = useKnownText();
  const tReport = useTranslations("Report");
  const { token } = useAuth();
  const idBase = useId();
  const fieldId = (name: string) => `${idBase}-${name}`;
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<TakedownFormValues>({
    ...EMPTY_TAKEDOWN_FORM,
    trackId: initialTrackId ?? "",
    contentLocation: initialReleaseId
      ? `/release/${initialReleaseId}${initialTrackId ? `?track=${initialTrackId}` : ""}`
      : "",
  });
  const [errors, setErrors] = useState<TakedownFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<TakedownNoticeReceipt | null>(null);
  const [release, setRelease] = useState<LoadedRelease | null>(null);
  const [releaseState, setReleaseState] = useState<"idle" | "loading" | "missing">("idle");
  const [releaseId, setReleaseId] = useState<string | undefined>(initialReleaseId);

  // Load the release so the reporter can pick the track by name.
  useEffect(() => {
    if (!releaseId) return;
    let cancelled = false;
    setReleaseState("loading");
    getRelease(releaseId)
      .then((data) => {
        if (cancelled) return;
        const tracks = (data.tracks ?? []).map((t) => ({ id: t.id, title: t.title }));
        setRelease({ id: data.id, title: data.title, tracks });
        setReleaseState("idle");
        setValues((current) => {
          if (current.trackId && tracks.some((t) => t.id === current.trackId)) return current;
          return { ...current, trackId: tracks.length === 1 ? tracks[0].id : "" };
        });
      })
      .catch(() => {
        if (cancelled) return;
        setRelease(null);
        setReleaseState("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [releaseId]);

  // Prefill a signed-in reporter's confirmed notice address.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getContactEmail(token)
      .then((state) => {
        if (cancelled || !state?.address || state.status !== "confirmed") return;
        setValues((current) => (current.claimantEmail ? current : { ...current, claimantEmail: state.address ?? "" }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token]);

  const set = <K extends keyof TakedownFormValues>(name: K, value: TakedownFormValues[K]) => {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const onLocationBlur = () => {
    const parsed = parseResonateContentLink(values.contentLocation);
    if (!parsed) return;
    if (parsed.releaseId !== releaseId) setReleaseId(parsed.releaseId);
    if (parsed.trackId) set("trackId", parsed.trackId);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const found = validateTakedownForm(values);
    setErrors(found);
    setSubmitError(null);
    const firstInvalid = FIELD_ORDER.find((name) => found[name]);
    if (firstInvalid) {
      formRef.current?.querySelector<HTMLElement>(`[data-field="${firstInvalid}"]`)?.focus();
      return;
    }
    setSubmitting(true);
    try {
      setReceipt(await fileTakedownNotice(toTakedownNotice(values)));
    } catch (error) {
      setSubmitError(takedownErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  if (receipt) {
    return (
      <section className={styles.done} aria-labelledby={fieldId("done")}>
        <h2 id={fieldId("done")}>{tReport("sent.title")}</h2>
        <p>
          {tReport("sent.reference")}{" "}<span className={styles.reference}>{shortReference(receipt.id)}</span>
        </p>
        <p>
          {tReport("sent.body")}
        </p>
        <p>
          {receipt.receiptSent
            ? tReport("sent.emailed")
            : tReport("sent.keep")}
        </p>
        <p className={styles.hint}>{tReport("sent.full", { id: receipt.id })}</p>
        <p>
          <Link href="/">{tReport("sent.back")}</Link>
        </p>
      </section>
    );
  }

  const errorFor = (name: keyof TakedownFormValues) =>
    errors[name] ? (
      <p className={styles.error} id={fieldId(`${name}-error`)}>
        {say(errors[name])}
      </p>
    ) : null;
  const describedBy = (name: keyof TakedownFormValues, hint?: boolean) =>
    [hint ? fieldId(`${name}-hint`) : null, errors[name] ? fieldId(`${name}-error`) : null].filter(Boolean).join(" ") ||
    undefined;
  const invalid = (name: keyof TakedownFormValues) => (errors[name] ? "true" : "false");

  return (
    <form ref={formRef} className={styles.form} onSubmit={onSubmit} noValidate aria-label={tReport("aria")}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{tReport("content.legend")}</legend>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("contentLocation")}>
            {tReport("content.link")}
          </label>
          <p className={styles.hint} id={fieldId("contentLocation-hint")}>
            {tReport("content.linkHint")}
          </p>
          <input
            id={fieldId("contentLocation")}
            className={styles.input}
            type="url"
            inputMode="url"
            value={values.contentLocation}
            onChange={(e) => set("contentLocation", e.target.value)}
            onBlur={onLocationBlur}
            aria-describedby={describedBy("contentLocation", true)}
            maxLength={2000}
          />
          {releaseState === "missing" && (
            <p className={styles.error} role="status">
              {tReport("content.notFound")}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("trackId")}>
            {tReport("content.track")}
          </label>
          <select
            id={fieldId("trackId")}
            data-field="trackId"
            className={styles.select}
            value={values.trackId}
            onChange={(e) => set("trackId", e.target.value)}
            required
            aria-invalid={invalid("trackId")}
            aria-describedby={describedBy("trackId")}
            disabled={!release && !values.trackId}
          >
            <option value="">
              {releaseState === "loading"
                ? tReport("content.loadingTracks")
                : release
                  ? tReport("content.chooseTrack", { title: release.title })
                  : tReport("content.pasteFirst")}
            </option>
            {release?.tracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.title}
              </option>
            ))}
            {!release && values.trackId && <option value={values.trackId}>{tReport("content.viewedTrack")}</option>}
          </select>
          {errorFor("trackId")}
        </div>

        <fieldset className={styles.choices} data-field="category" tabIndex={-1} aria-describedby={describedBy("category")}>
          <legend className={styles.label}>{tReport("reason")}</legend>
          {TAKEDOWN_CATEGORIES.map((category) => (
            <label key={category.value} className={styles.choice}>
              <input
                className={styles.radio}
                type="radio"
                name={fieldId("category")}
                value={category.value}
                checked={values.category === category.value}
                onChange={() => set("category", category.value)}
                required
              />
              <span>
                {say(category.label)}
                <small>{say(category.hint)}</small>
              </span>
            </label>
          ))}
          {errorFor("category")}
        </fieldset>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("originalWorkUrl")}>
            {tReport("work")}
          </label>
          <p className={styles.hint} id={fieldId("originalWorkUrl-hint")}>
            {tReport("workHint")}
          </p>
          <input
            id={fieldId("originalWorkUrl")}
            data-field="originalWorkUrl"
            className={styles.input}
            value={values.originalWorkUrl}
            onChange={(e) => set("originalWorkUrl", e.target.value)}
            required
            maxLength={2000}
            aria-invalid={invalid("originalWorkUrl")}
            aria-describedby={describedBy("originalWorkUrl", true)}
          />
          {errorFor("originalWorkUrl")}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("reason")}>
            {tReport("wrong")}
          </label>
          <p className={styles.hint} id={fieldId("reason-hint")}>
            {tReport("wrongHint")}
          </p>
          <textarea
            id={fieldId("reason")}
            data-field="reason"
            className={styles.textarea}
            value={values.reason}
            onChange={(e) => set("reason", e.target.value)}
            required
            maxLength={TAKEDOWN_REASON_MAX}
            aria-invalid={invalid("reason")}
            aria-describedby={describedBy("reason", true)}
          />
          {errorFor("reason")}
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{tReport("you.legend")}</legend>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("claimantName")}>
            {tReport("you.name")}
          </label>
          <input
            id={fieldId("claimantName")}
            data-field="claimantName"
            className={styles.input}
            autoComplete="name"
            value={values.claimantName}
            onChange={(e) => set("claimantName", e.target.value)}
            required
            maxLength={200}
            aria-invalid={invalid("claimantName")}
            aria-describedby={describedBy("claimantName")}
          />
          {errorFor("claimantName")}
        </div>

        <fieldset
          className={styles.choices}
          data-field="claimantCapacity"
          tabIndex={-1}
          aria-describedby={describedBy("claimantCapacity")}
        >
          <legend className={styles.label}>{tReport("you.link")}</legend>
          {TAKEDOWN_CAPACITIES.map((capacity) => (
            <label key={capacity.value} className={styles.choice}>
              <input
                className={styles.radio}
                type="radio"
                name={fieldId("capacity")}
                value={capacity.value}
                checked={values.claimantCapacity === capacity.value}
                onChange={() => set("claimantCapacity", capacity.value)}
                required
              />
              <span>{say(capacity.label)}</span>
            </label>
          ))}
          {errorFor("claimantCapacity")}
        </fieldset>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={fieldId("claimantEmail")}>
            {tReport("you.email")}
          </label>
          <p className={styles.hint} id={fieldId("claimantEmail-hint")}>
            {tReport("you.emailHint")}
          </p>
          <input
            id={fieldId("claimantEmail")}
            data-field="claimantEmail"
            className={styles.input}
            type="email"
            autoComplete="email"
            value={values.claimantEmail}
            onChange={(e) => set("claimantEmail", e.target.value)}
            required
            maxLength={320}
            aria-invalid={invalid("claimantEmail")}
            aria-describedby={describedBy("claimantEmail", true)}
          />
          {errorFor("claimantEmail")}
        </div>

        {/* Hidden from people; a value here marks the submission as automated. */}
        <div className={styles.honeypot} aria-hidden="true">
          <label htmlFor={fieldId("website")}>{tReport("website")}</label>
          <input
            id={fieldId("website")}
            tabIndex={-1}
            autoComplete="off"
            value={values.website}
            onChange={(e) => set("website", e.target.value)}
          />
        </div>
      </fieldset>

      <div className={styles.field}>
        <label className={styles.statement}>
          <input
            className={styles.checkbox}
            data-field="goodFaith"
            type="checkbox"
            checked={values.goodFaith}
            onChange={(e) => set("goodFaith", e.target.checked)}
            required
            aria-invalid={invalid("goodFaith")}
            aria-describedby={describedBy("goodFaith")}
          />
          <span>
            {tReport("goodFaith")}
          </span>
        </label>
        {errorFor("goodFaith")}
      </div>

      {submitError && (
        <p className={styles.alert} role="alert">
          {say(submitError)}
        </p>
      )}

      <div className={styles.actions}>
        <button className={styles.button} type="submit" disabled={submitting}>
          {submitting ? tReport("sending") : tReport("send")}
        </button>
        <span className={styles.hint}>{tReport("noAccount")}</span>
      </div>
    </form>
  );
}
