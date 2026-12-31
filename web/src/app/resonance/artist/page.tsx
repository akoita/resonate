"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useToast } from "../../../components/ui/Toast";
import { type ArtistYearRecap, getArtistYearRecap } from "../../../lib/api";
import { formatListeningTime, MOMENT_ORDER, topMoment } from "../../../lib/listeningStats";
import { artistShareText, countOrFew, RESONANCE_HREF } from "../../../lib/resonance";
import { resonanceSerif } from "../../../lib/resonanceFont";
import "../../../styles/resonance.css";
import { useResonanceWords } from "../../../components/resonance/useResonanceWords";

function Cover({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="rz-cover rz-cover-sm" aria-hidden="true">
      {src && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="rz-cover-fallback">{name.slice(0, 1).toUpperCase() || "♪"}</span>
      )}
    </span>
  );
}

export default function ArtistResonancePage() {
  const tListening = useTranslations("Listening");
  const t = useTranslations("Resonance");
  const words = useResonanceWords();
  const { status, token, sessionChecked } = useAuth();
  const { addToast } = useToast();
  const [choice, setChoice] = useState<{ year?: number; artistId?: string }>({});
  const [recap, setRecap] = useState<ArtistYearRecap | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">("loading");

  const request = useRef(0);

  const load = useCallback(async () => {
    if (!sessionChecked || status !== "authenticated" || !token) return;
    // Only the latest request may land: a slow answer for an earlier choice is dropped.
    const id = ++request.current;
    try {
      const next = await getArtistYearRecap(token, choice);
      if (id !== request.current) return;
      setRecap(next);
      setState("ready");
    } catch (error) {
      if (id !== request.current) return;
      setState((error as { status?: number })?.status === 404 ? "none" : "error");
    }
  }, [sessionChecked, status, token, choice]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on session/choice change; state is set after the await
    void load();
  }, [load]);

  const copy = async () => {
    if (!recap) return;
    try {
      await navigator.clipboard.writeText(`${artistShareText(recap, t)} ${window.location.origin}${RESONANCE_HREF}`);
      addToast({ type: "success", title: t("share.copied"), message: t("artist.pasteAnywhere") });
    } catch {
      addToast({ type: "error", title: t("share.copyFailed"), message: t("share.clipboardBlocked") });
    }
  };

  const moment = recap ? topMoment(recap.moments) : null;
  const time = recap ? formatListeningTime(recap.minutes) : null;

  return (
    <AuthGate title={t("artist.signIn")}>
      <main className={`rz-page rz-artist-page ${resonanceSerif.variable}`} aria-busy={state === "loading"}>
        <header className="rz-artist-hero">
          <p className="rz-kicker">{t("artist.eyebrow")}</p>
          <h1 className="rz-title">{recap ? `${recap.artist.name}'s ${recap.year}` : t("artist.title")}</h1>
          <p className="rz-lede">{t("artist.lead")}</p>
          {recap && (recap.artists.length > 1 || recap.years.length > 1) && (
            <div className="rz-artist-pickers">
              {recap.artists.length > 1 && (
                <label className="rz-year">
                  <span>{t("artist.artist")}</span>
                  <select value={recap.artist.id} onChange={(event) => {
                      setState("loading");
                      setChoice((prev) => ({ ...prev, artistId: event.target.value }));
                    }}>
                    {recap.artists.map((artist) => (
                      <option key={artist.id} value={artist.id}>
                        {artist.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {recap.years.length > 1 && (
                <label className="rz-year">
                  <span>{t("story.year")}</span>
                  <select value={recap.year} onChange={(event) => {
                      setState("loading");
                      setChoice((prev) => ({ ...prev, year: Number(event.target.value) }));
                    }}>
                    {recap.years.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </header>

        {state === "loading" && <p className="rz-note">{t("page.tuning")}</p>}
        {state === "error" && (
          <div className="rz-error" role="alert">
            <span>{t("artist.loadFailed")}</span>
            <button
              type="button"
              className="rz-button"
              onClick={() => {
                setState("loading");
                void load();
              }}
            >
              {t("page.tryAgain")}
            </button>
          </div>
        )}
        {state === "none" && (
          <section className="rz-artist-card">
            <h2 className="rz-subtitle">{t("artist.noProfile")}</h2>
            <p className="rz-note">{t("artist.listenerInstead")}</p>
            <Link className="rz-button rz-button-primary" href={RESONANCE_HREF}>
              {t("artist.openYours")}
            </Link>
          </section>
        )}

        {state === "ready" && recap && time && (
          <div className="rz-artist-grid">
            <section className="rz-artist-card is-wide is-glow">
              <h2 className="rz-subtitle">{t("artist.reached")}</h2>
              <p className="rz-giant">{countOrFew(recap.listeners, t)}</p>
              <div className="rz-stats">
                <div className="rz-stat">
                  <span className="rz-stat-value">{recap.plays.toLocaleString(words.locale)}</span>
                  <span className="rz-stat-label">{recap.plays === 1 ? t("visual.play") : t("visual.plays")}</span>
                </div>
                <div className="rz-stat">
                  <span className="rz-stat-value">{time.text}</span>
                  <span className="rz-stat-label">{t("readout.listened")}</span>
                </div>
                <div className="rz-stat">
                  <span className="rz-stat-value">{recap.saves.toLocaleString(words.locale)}</span>
                  <span className="rz-stat-label">{recap.saves === 1 ? t("artist.save") : t("artist.saves")}</span>
                </div>
              </div>
              {recap.plays === 0 && (
                <p className="rz-note">{t("artist.noPlays")}</p>
              )}
            </section>

            {recap.topTracks.length > 0 && (
              <section className="rz-artist-card is-tracks">
                <h2 className="rz-subtitle">{t("artist.mostPlayed")}</h2>
                <ol className="rz-track-list">
                  {recap.topTracks.map((track, index) => (
                    <li key={track.trackId}>
                      <span className="rz-rank">{index + 1}</span>
                      <Cover src={track.artworkUrl} name={track.title} />
                      <span className="rz-track-text">
                        <span className="rz-track-title">{track.title}</span>
                        <span className="rz-track-artist">{track.listeners === null ? t("artist.fewListeners") : words.count("listener", track.listeners)}</span>
                      </span>
                      <span className="rz-track-plays">{words.count("play", track.plays)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="rz-artist-card">
              <h2 className="rz-subtitle">{t("artist.community")}</h2>
              <dl className="rz-facts">
                <div>
                  <dt>{t("artist.newFollowers")}</dt>
                  <dd>{recap.followers.gained.toLocaleString(words.locale)}</dd>
                </div>
                <div>
                  <dt>{t("artist.followersNow")}</dt>
                  <dd>{recap.followers.total.toLocaleString(words.locale)}</dd>
                </div>
                <div>
                  <dt>{t("artist.firstListeners")}</dt>
                  <dd>{countOrFew(recap.firstListeners, t)}</dd>
                </div>
                <div>
                  <dt>{t("artist.releases")}</dt>
                  <dd>{recap.releases.toLocaleString(words.locale)}</dd>
                </div>
              </dl>
            </section>

            <section className="rz-artist-card">
              <h2 className="rz-subtitle">{t("artist.reworked")}</h2>
              <dl className="rz-facts">
                <div>
                  <dt>{t("artist.remixesStarted")}</dt>
                  <dd>{recap.remixes.started.toLocaleString(words.locale)}</dd>
                </div>
                <div>
                  <dt>{t("artist.remixesPublished")}</dt>
                  <dd>{recap.remixes.published.toLocaleString(words.locale)}</dd>
                </div>
                <div>
                  <dt>{t("artist.stemsSold")}</dt>
                  <dd>{recap.stemsSold.toLocaleString(words.locale)}</dd>
                </div>
              </dl>
            </section>

            {moment && (
              <section className="rz-artist-card">
                <h2 className="rz-subtitle">{t("artist.when")}</h2>
                <ul className="rz-moments">
                  {MOMENT_ORDER.map((key) => {
                    const max = Math.max(...MOMENT_ORDER.map((m) => recap.moments[m]), 1);
                    return (
                      <li key={key} className={key === moment ? "is-top" : ""}>
                        <span className="rz-moment-bar" aria-hidden="true">
                          <span style={{ transform: `scaleY(${Math.max(0.04, recap.moments[key] / max)})` }} />
                        </span>
                        <span className="rz-moment-label">{tListening(`moment.${key}`)}</span>
                        <span className="visually-hidden">{words.count("play", recap.moments[key])}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="rz-artist-card is-wide">
              <h2 className="rz-subtitle">{t("artist.thank")}</h2>
              <p className="rz-lede">{artistShareText(recap, t)}</p>
              <div className="rz-share-actions">
                <button type="button" className="rz-button rz-button-primary" onClick={() => void copy()}>
                  {t("artist.copyMessage")}
                </button>
                <Link className="rz-button" href={RESONANCE_HREF}>
                  {t("artist.listenerYear")}
                </Link>
              </div>
              <p className="rz-note">
                {t("artist.note", { isTruncated: (recap.truncated) ? "yes" : "no" })}
              </p>
            </section>
          </div>
        )}
      </main>
    </AuthGate>
  );
}
