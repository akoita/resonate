"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AuthGate from "../../components/auth/AuthGate";
import { useAuth } from "../../components/auth/AuthProvider";
import { ResonanceStory } from "../../components/resonance/ResonanceStory";
import { getYearRecap, type YearRecap } from "../../lib/api";
import { markResonanceSeen } from "../../lib/resonanceSeen";
import { resonanceSerif } from "../../lib/resonanceFont";
import "../../styles/resonance.css";

function useYearRecap(year: number | null) {
  const { status, token, sessionChecked } = useAuth();
  const [recap, setRecap] = useState<YearRecap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!sessionChecked || status !== "authenticated" || !token) return;
    // Only the latest request may land: a slow answer for another year is dropped.
    const id = ++request.current;
    try {
      const next = await getYearRecap(token, year ? { year } : {});
      if (id !== request.current) return;
      setRecap(next);
      setError(null);
    } catch {
      if (id !== request.current) return;
      setError("We couldn't put your year together. Try again in a moment.");
    }
  }, [sessionChecked, status, token, year]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on session/choice change; state is set after the await
    void load();
  }, [load]);
  return { recap, error, retry: load };
}

function Loading() {
  return (
    <div className="rz-shell" aria-busy="true">
      <div className="rz-stage is-loading">
        <div className="rz-stage-glow" aria-hidden="true" />
        <div className="rz-loading">
          <span className="rz-loading-ring" aria-hidden="true" />
          <p>Tuning your year…</p>
        </div>
      </div>
    </div>
  );
}

export default function ResonancePage() {
  const { userId } = useAuth();
  const [year, setYear] = useState<number | null>(null);
  const { recap, error, retry } = useYearRecap(year);
  // A year switch shows the loading stage until that year arrives.
  const shown = recap && (year === null || recap.year === year) ? recap : null;

  useEffect(() => {
    if (recap) markResonanceSeen(recap.year);
  }, [recap]);

  return (
    <AuthGate title="Sign in to hear your year in Resonance.">
      <main className={`rz-page ${resonanceSerif.variable}`}>
        <h1 className="visually-hidden">Resonance: your year in music</h1>
        {error && (
          <div className="rz-error" role="alert">
            <span>{error}</span>
            <button type="button" className="rz-button" onClick={() => void retry()}>
              Try again
            </button>
          </div>
        )}
        {!shown && !error && <Loading />}
        {shown && (
          <ResonanceStory
            key={shown.year}
            recap={shown}
            seed={`${userId ?? "listener"}:${shown.year}`}
            artistRecapAvailable={shown.hasArtistProfile}
            onYear={setYear}
          />
        )}
      </main>
    </AuthGate>
  );
}
