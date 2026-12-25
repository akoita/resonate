"use client";

import { useEffect, useId, useMemo, useState, type ChangeEvent } from "react";
import { useParams, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ApiRequestError, sendFeedback, type FeedbackFeeling, type FeedbackMoment } from "../../lib/api";
import { BUILD_VERSION } from "../../lib/buildVersion";
import {
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_PICTURE_ACCEPT,
  feedbackPage,
  prepareFeedbackPicture,
} from "../../lib/feedback";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import styles from "./feedback.module.css";

const FEELINGS: Array<{ value: FeedbackFeeling; mouth: React.ReactNode }> = [
  { value: "love", mouth: <path d="M7.5 13.5c1 2.4 2.6 3.5 4.5 3.5s3.5-1.1 4.5-3.5z" /> },
  { value: "confusing", mouth: <path d="M8 15.5c1.3-1.6 2.7 1.2 4 0s2.7 1.2 4-.4" /> },
  { value: "broken", mouth: <path d="M8 16.5c1-1.7 2.4-2.5 4-2.5s3 .8 4 2.5" /> },
];

type Props = {
  /** Set when the app asked; absent when the person started it. */
  moment?: FeedbackMoment;
  onSent: () => void;
};

/**
 * "Tell us" (#3034). Words and a picture are optional and come first, because
 * tapping a feeling sends: opening the panel and one tap is the whole thing.
 */
export function FeedbackForm({ moment, onSent }: Props) {
  const t = useTranslations("Feedback");
  const id = useId();
  const { token } = useAuth();
  const { addToast } = useToast();
  const here = feedbackPage(usePathname(), useParams());
  const [askedOn] = useState(here);
  // A question the app asked is about the page it came up on, even if the person moves on first.
  const page = moment ? askedOn : here;
  const [message, setMessage] = useState("");
  const [picture, setPicture] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState<FeedbackFeeling | null>(null);
  const [problem, setProblem] = useState<"picture" | "tooMany" | "failed" | null>(null);
  const preview = useMemo(() => (picture ? URL.createObjectURL(picture) : null), [picture]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // Cleared so choosing the same file again still counts as a change.
    input.value = "";
    if (!chosen) return;
    setPreparing(true);
    setProblem(null);
    const ready = await prepareFeedbackPicture(chosen);
    setPreparing(false);
    if (ready) setPicture(ready);
    else setProblem("picture");
  };

  const send = async (feeling: FeedbackFeeling) => {
    if (!token || sending || preparing) return;
    setSending(feeling);
    setProblem(null);
    try {
      await sendFeedback(token, { feeling, message: message.trim(), page, appVersion: BUILD_VERSION, moment, screenshot: picture });
      setMessage("");
      setPicture(null);
      addToast({ type: "success", title: t("sentTitle"), message: t("sentBody") });
      onSent();
    } catch (error) {
      setProblem(error instanceof ApiRequestError && error.status === 429 ? "tooMany" : "failed");
    } finally {
      setSending(null);
    }
  };

  const extras = (
    <div className={styles.extras}>
      <label className={styles.label} htmlFor={`${id}-message`}>
        {t("message")}
      </label>
      <textarea
        id={`${id}-message`}
        className={styles.message}
        rows={2}
        maxLength={FEEDBACK_MESSAGE_MAX}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
      />
      {preview ? (
        <div className={styles.picture}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
          <img src={preview} alt={t("pictureAlt")} />
          <button type="button" className={styles.quiet} onClick={() => setPicture(null)}>
            {t("removePicture")}
          </button>
        </div>
      ) : (
        <label className={styles.addPicture}>
          <input
            type="file"
            className="sr-only"
            accept={FEEDBACK_PICTURE_ACCEPT}
            disabled={preparing || sending !== null}
            onChange={(event) => void choose(event)}
          />
          {preparing ? t("preparing") : t("addPicture")}
        </label>
      )}
    </div>
  );

  return (
    <div className={styles.form}>
      {moment ? (
        <details className={styles.fold}>
          <summary className={styles.quiet}>{t("addMore")}</summary>
          {extras}
        </details>
      ) : (
        extras
      )}
      <div role="group" aria-labelledby={`${id}-feel`} aria-describedby={`${id}-context`} className={styles.feelings}>
        <p id={`${id}-feel`} className={styles.label}>
          {t("tapToSend")}
        </p>
        {FEELINGS.map(({ value, mouth }) => (
          <button
            key={value}
            type="button"
            className={styles.feeling}
            data-feeling={value}
            aria-disabled={sending !== null || preparing}
            onClick={() => void send(value)}
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M8.5 9v.5M15.5 9v.5" />
              {mouth}
            </svg>
            <span>{sending === value ? t("sending") : t(`feelings.${value}`)}</span>
          </button>
        ))}
      </div>
      <p className={styles.problem} role="alert">
        {problem ? t(`problems.${problem}`) : null}
      </p>
      <p id={`${id}-context`} className={styles.context}>
        {t.rich("context", { page, version: BUILD_VERSION, code: (chunks) => <code>{chunks}</code> })}
      </p>
    </div>
  );
}
