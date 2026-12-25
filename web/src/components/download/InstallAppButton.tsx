"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAppOffer } from "../../hooks/useAppOffer";
import styles from "./installApp.module.css";

/**
 * "Install app" in the top bar of every page (#3117), so nobody has to find
 * the Download page by chance. Shown to browsers on a computer; a page can't
 * tell whether the desktop app is already installed, so it stays there, and
 * it is never shown inside the app. Phones and tablets get the same entry in
 * the menu, where there is room.
 */
export function InstallAppButton() {
  const t = useTranslations("AppOffer");
  const { offer } = useAppOffer();
  if (offer?.kind !== "desktop") return null;
  return (
    <Link href="/download" className={`topbar-help-btn ${styles.button}`} title={t("installTitle")} data-testid="install-app">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 21h14" />
      </svg>
      <span className={styles.label}>{t("install")}</span>
    </Link>
  );
}
