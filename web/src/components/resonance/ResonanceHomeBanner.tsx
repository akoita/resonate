"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { isResonanceSeason, RESONANCE_HREF, seasonYear } from "../../lib/resonance";
import { resonanceSerif } from "../../lib/resonanceFont";
import "../../styles/resonance-banner.css";

const HIDDEN_KEY = "resonate.resonance.bannerHidden";

function readHidden(year: number) {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === String(year);
  } catch {
    return false;
  }
}

/** Still rings: the story's opening image, without the motion. */
function BannerRings() {
  return (
    <svg className="rzb-rings" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="rzb-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8C8C8C" />
          <stop offset="1" stopColor="#FF6B4A" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(245, 245, 245, 0.2)" strokeDasharray="1 3" />
      <circle cx="50" cy="50" r="38" fill="none" stroke="url(#rzb-ring)" strokeWidth="2.4" />
      <circle cx="49" cy="51" r="27" fill="none" stroke="url(#rzb-ring)" strokeWidth="1.6" opacity="0.8" />
      <circle cx="51" cy="50" r="16" fill="none" stroke="#FF6B4A" strokeWidth="1.2" opacity="0.7" />
      <circle cx="50" cy="50" r="3" fill="#F5F5F5" />
    </svg>
  );
}

/**
 * Home's seasonal entry to Resonance (December and January), for signed-in
 * listeners. It sits after the catalog, which stays the first way into music.
 */
export function ResonanceHomeBanner() {
  const t = useTranslations("Resonance");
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
    <section className={`ng-section rzb ${resonanceSerif.variable}`} aria-labelledby="rzb-title">
      <div className="rzb-card">
        <BannerRings />
        <div className="rzb-text">
          <p className="rzb-kicker">
            {t("banner.name")}{" "}<span className="rzb-year">{year}</span>{" "}{t("banner.ready")}
          </p>
          <h2 id="rzb-title" className="rzb-title">
            {t("banner.title")}
          </h2>
          <p className="rzb-body">
            {t("banner.body")}
          </p>
        </div>
        <div className="rzb-actions">
          <Link href={RESONANCE_HREF} className="rzb-cta">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
              <path
                d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4Zm-2.5-8.8v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"
                fill="currentColor"
              />
            </svg>
            {t("playYear")}
          </Link>
          <button type="button" className="rzb-hide" onClick={hide}>
            {t("banner.notNow")}
          </button>
        </div>
      </div>
    </section>
  );
}
