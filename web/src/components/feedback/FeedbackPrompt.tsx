"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useSurfaceEnabled } from "../../hooks/useProductSurfaces";
import { getAnalyticsConsentState, subscribeToAnalyticsConsent } from "../../lib/analyticsConsent";
import type { FeedbackMoment } from "../../lib/api";
import {
  closeFeedbackMoment,
  getFeedbackMoment,
  markFeedbackAsked,
  setFeedbackPromptOff,
  subscribeFeedbackPrompt,
} from "../../lib/feedback";
import { useAuth } from "../auth/AuthProvider";
import { FeedbackForm } from "./FeedbackForm";
import styles from "./feedback.module.css";

/**
 * One gentle question after a first AI DJ session or a first release (#3034),
 * in the page flow like the other notices, so it never covers anything. While
 * the usage question is unanswered this one steps aside until the next such
 * moment: never two questions in a row.
 */
export default function FeedbackPrompt() {
  const { status } = useAuth();
  const enabled = useSurfaceEnabled("feedback");
  const moment = useSyncExternalStore(subscribeFeedbackPrompt, getFeedbackMoment, () => null);
  const [consent, setConsent] = useState(getAnalyticsConsentState);
  useEffect(() => subscribeToAnalyticsConsent(setConsent), []);
  const usageQuestionOpen = consent.known && consent.needsDecision;
  useEffect(() => {
    if (moment && usageQuestionOpen) closeFeedbackMoment();
  }, [moment, usageQuestionOpen]);
  if (!moment || !enabled || status !== "authenticated" || !consent.known || usageQuestionOpen) return null;
  return <Question key={moment} moment={moment} />;
}

function Question({ moment }: { moment: FeedbackMoment }) {
  const t = useTranslations("Feedback");
  useEffect(() => markFeedbackAsked(moment), [moment]);
  return (
    <section className={styles.prompt} aria-labelledby="feedback-prompt-title">
      <div className={styles.promptHead}>
        <h2 id="feedback-prompt-title" className={styles.title}>
          {t(`moments.${moment}`)}
        </h2>
        <button type="button" className={styles.quiet} onClick={closeFeedbackMoment}>
          {t("notNow")}
        </button>
        <button type="button" className={styles.quiet} onClick={() => setFeedbackPromptOff(true)}>
          {t("dontAsk")}
        </button>
      </div>
      <FeedbackForm moment={moment} onSent={closeFeedbackMoment} />
    </section>
  );
}
