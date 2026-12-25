"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import AuthGate from "../../components/auth/AuthGate";
import DjMeanwhile from "../../components/agent/DjMeanwhile";
import DjPickRules from "../../components/agent/DjPickRules";
import "../../styles/ai-dj-page.css";

function PanelLoading() {
  const t = useTranslations("Dj");
  return (
    <div className="aid-loader-wrap">
      <span className="aid-spinner" />
      <span>{t("page.loading")}</span>
    </div>
  );
}

/** Loads its own data with the listener's token, so it is client-only. */
const AgentSessionPanel = dynamic(() => import("../../components/agent/AgentSessionPanel"), {
  ssr: false,
  loading: PanelLoading,
});

/**
 * The AI DJ page (#2746): start, steer and follow a listening session. It was
 * section 10 of Home; it now has its own sidebar entry, and Home keeps a short
 * card that links here.
 */
export default function AiDjPage() {
  const t = useTranslations("Dj");
  return (
    <main className="dj-page" aria-labelledby="dj-page-title">
      <header className="dj-page-head">
        <p className="dj-page-kicker">{t("page.kicker")}</p>
        <h1 id="dj-page-title" className="dj-page-title">{t("page.title")}</h1>
        <p className="dj-page-lede">{t("page.lede")}</p>
        <DjPickRules />
      </header>
      <AuthGate title={t("page.gate")}>
        <AgentSessionPanel />
      </AuthGate>
      <DjMeanwhile />
    </main>
  );
}
