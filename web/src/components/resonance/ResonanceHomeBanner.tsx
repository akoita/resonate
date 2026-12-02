"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { isResonanceSeason, RESONANCE_HREF, seasonYear } from "../../lib/resonance";
import { ResonanceSignature } from "./ResonanceSignature";
import "../../styles/resonance-banner.css";

const HIDDEN_KEY = "resonate.resonance.bannerHidden";
/** A gentle rise and fall: the banner's signature before any data is read. */
const TEASER_MONTHS = [3, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15];

function readHidden(year: number) {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === String(year);
  } catch {
    return false;
  }
}

/**
 * Home's seasonal entry to Resonance (December and January), for signed-in
 * listeners. It sits after the catalog, which stays the first way into music.
 */
export function ResonanceHomeBanner() {
  const { status, sessionChecked } = useAuth();
  const [hidden, setHidden] = useState(true);
  const year = seasonYear();
  const inSeason = isResonanceSeason();

  useEffect(() => {
    setHidden(readHidden(year));
  }, [year]);

  if (!inSeason || !sessionChecked || status !== "authenticated" || hidden) return null;

  const hide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(HIDDEN_KEY, String(year));
    } catch {
      // Storage refused: hidden for this visit only.
    }
  };

  return (
    <section className="ng-section rzb" aria-labelledby="rzb-title">
      <div className="rzb-card">
        <ResonanceSignature months={TEASER_MONTHS} seed={`resonance-${year}`} pulse className="rzb-signature" />
        <div className="rzb-text">
          <p className="rzb-kicker">Resonance {year}</p>
          <h2 id="rzb-title" className="rzb-title">
            Your year in music is ready
          </h2>
          <p className="rzb-body">
            The artists your listening reached, your #1 song taken apart into stems, and a card to share. With sound.
          </p>
          <div className="rzb-actions">
            <Link href={RESONANCE_HREF} className="rzb-cta">
              Play your year
            </Link>
            <button type="button" className="rzb-hide" onClick={hide}>
              Not now
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
