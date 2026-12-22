"use client";

import dynamic from "next/dynamic";
import AuthGate from "../../components/auth/AuthGate";
import DjMeanwhile from "../../components/agent/DjMeanwhile";
import DjPickRules from "../../components/agent/DjPickRules";
import "../../styles/ai-dj-page.css";

/** Loads its own data with the listener's token, so it is client-only. */
const AgentSessionPanel = dynamic(() => import("../../components/agent/AgentSessionPanel"), {
  ssr: false,
  loading: () => (
    <div className="aid-loader-wrap">
      <span className="aid-spinner" />
      <span>Loading your DJ…</span>
    </div>
  ),
});

/**
 * The AI DJ page (#2746): start, steer and follow a listening session. It was
 * section 10 of Home; it now has its own sidebar entry, and Home keeps a short
 * card that links here.
 */
export default function AiDjPage() {
  return (
    <main className="dj-page" aria-labelledby="dj-page-title">
      <header className="dj-page-head">
        <p className="dj-page-kicker">Listening sessions</p>
        <h1 id="dj-page-title" className="dj-page-title">Your AI DJ</h1>
        <p className="dj-page-lede">
          Say what the session is for. Your DJ builds the queue from artists in the catalog and tells you why each
          track was picked.
        </p>
        <DjPickRules />
      </header>
      <AuthGate title="Sign in, pick a moment, and your DJ starts playing.">
        <AgentSessionPanel />
      </AuthGate>
      <DjMeanwhile />
    </main>
  );
}
