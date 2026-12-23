"use client";

import { useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { useSurfaceEnabled } from "../../hooks/useProductSurfaces";
import { useAuth } from "../auth/AuthProvider";
import { FeedbackForm } from "./FeedbackForm";
import styles from "./feedback.module.css";

/** "Tell us" in the top bar of every page, for people who are signed in (#3034). */
export function FeedbackButton() {
  const t = useTranslations("Feedback");
  const { status } = useAuth();
  const enabled = useSurfaceEnabled("feedback");
  const id = `feedback${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const panel = useRef<HTMLDivElement>(null);
  if (status !== "authenticated" || !enabled) return null;
  return (
    <>
      <button type="button" className={`topbar-help-btn ${styles.button}`} popoverTarget={id} aria-label={t("open")} title={t("open")}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a8.5 8.5 0 0 1-12.3 7.6L3 21l1.5-5.3A8.5 8.5 0 1 1 21 12z" />
          <path d="M9 11.5c.8 1.5 1.8 2.2 3 2.2s2.2-.7 3-2.2" />
        </svg>
      </button>
      <div ref={panel} id={id} popover="auto" role="dialog" aria-labelledby={`${id}-title`} className={styles.panel}>
        <h2 id={`${id}-title`} className={styles.title}>
          {t("title")}
        </h2>
        <FeedbackForm onSent={() => panel.current?.hidePopover()} />
      </div>
    </>
  );
}
