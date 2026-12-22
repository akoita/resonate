"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { desktopHas } from "../../lib/desktopApp";

/** The part of the Navigation API used here; the desktop app's Chromium has it. */
interface NavigationHistory extends EventTarget {
  canGoBack: boolean;
  canGoForward: boolean;
}

function navigationHistory(): NavigationHistory | null {
  return (window as unknown as { navigation?: NavigationHistory }).navigation ?? null;
}

function subscribe(listener: () => void): () => void {
  const history = navigationHistory();
  history?.addEventListener("currententrychange", listener);
  return () => history?.removeEventListener("currententrychange", listener);
}

const inDesktopApp = () => desktopHas("title-bar");
const never = () => () => {};

/** Back and Forward for the desktop app, whose window has no browser toolbar. */
export function HistoryButtons() {
  const t = useTranslations("Topbar");
  const shown = useSyncExternalStore(never, inDesktopApp, () => false);
  const canGoBack = useSyncExternalStore(subscribe, () => navigationHistory()?.canGoBack ?? true, () => false);
  const canGoForward = useSyncExternalStore(subscribe, () => navigationHistory()?.canGoForward ?? true, () => false);
  if (!shown) return null;
  return (
    <div className="topbar-history">
      <button type="button" onClick={() => window.history.back()} disabled={!canGoBack} aria-label={t("back")} title={t("back")}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>
      <button type="button" onClick={() => window.history.forward()} disabled={!canGoForward} aria-label={t("forward")} title={t("forward")}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>
  );
}
