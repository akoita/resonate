"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useToast } from "../../../components/ui/Toast";
import { type ArtistYearRecap, getArtistYearRecap } from "../../../lib/api";
import { formatListeningTime, MOMENT_LABELS, MOMENT_ORDER, pluralize, topMoment } from "../../../lib/listeningStats";
import { artistShareText, countOrFew, RESONANCE_HREF } from "../../../lib/resonance";
import { resonanceSerif } from "../../../lib/resonanceFont";
import "../../../styles/resonance.css";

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
      await navigator.clipboard.writeText(`${artistShareText(recap)} ${window.location.origin}${RESONANCE_HREF}`);
      addToast({ type: "success", title: "Copied", message: "Paste it wherever you talk to your listeners." });
    } catch {
      addToast({ type: "error", title: "Couldn't copy", message: "Your browser blocked the clipboard." });
    }
  };

  const moment = recap ? topMoment(recap.moments) : null;
  const time = recap ? formatListeningTime(recap.minutes) : null;

  return (
    <AuthGate title="Sign in to see your artist recap.">
      <main className={`rz-page rz-artist-page ${resonanceSerif.variable}`} aria-busy={state === "loading"}>
        <header className="rz-artist-hero">
          <p className="rz-kicker">Resonance for artists</p>
          <h1 className="rz-title">{recap ? `${recap.artist.name}'s ${recap.year}` : "Your year as an artist"}</h1>
          <p className="rz-lede">How listeners met your music this year. Counts only: listeners are never named.</p>
          {recap && (recap.artists.length > 1 || recap.years.length > 1) && (
            <div className="rz-artist-pickers">
              {recap.artists.length > 1 && (
                <label className="rz-year">
                  <span>Artist</span>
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
                  <span>Year</span>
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

        {state === "loading" && <p className="rz-note">Tuning your year…</p>}
        {state === "error" && (
          <div className="rz-error" role="alert">
            <span>We couldn&apos;t load your recap.</span>
            <button
              type="button"
              className="rz-button"
              onClick={() => {
                setState("loading");
                void load();
              }}
            >
              Try again
            </button>
          </div>
        )}
        {state === "none" && (
          <section className="rz-artist-card">
            <h2 className="rz-subtitle">No artist profile on this account</h2>
            <p className="rz-note">Your listener year is waiting for you instead.</p>
            <Link className="rz-button rz-button-primary" href={RESONANCE_HREF}>
              Open your Resonance
            </Link>
          </section>
        )}

        {state === "ready" && recap && time && (
          <div className="rz-artist-grid">
            <section className="rz-artist-card is-wide is-glow">
              <h2 className="rz-subtitle">Listeners reached</h2>
              <p className="rz-giant">{countOrFew(recap.listeners)}</p>
              <div className="rz-stats">
                <div className="rz-stat">
                  <span className="rz-stat-value">{recap.plays.toLocaleString("en")}</span>
                  <span className="rz-stat-label">{recap.plays === 1 ? "play" : "plays"}</span>
                </div>
                <div className="rz-stat">
                  <span className="rz-stat-value">{time.text}</span>
                  <span className="rz-stat-label">listened</span>
                </div>
                <div className="rz-stat">
                  <span className="rz-stat-value">{recap.saves.toLocaleString("en")}</span>
                  <span className="rz-stat-label">{recap.saves === 1 ? "save" : "saves"}</span>
                </div>
              </div>
              {recap.plays === 0 && (
                <p className="rz-note">No counted plays yet this year. Share a release and your first listeners show up here.</p>
              )}
            </section>

            {recap.topTracks.length > 0 && (
              <section className="rz-artist-card is-tracks">
                <h2 className="rz-subtitle">Your most played</h2>
                <ol className="rz-track-list">
                  {recap.topTracks.map((track, index) => (
                    <li key={track.trackId}>
                      <span className="rz-rank">{index + 1}</span>
                      <Cover src={track.artworkUrl} name={track.title} />
                      <span className="rz-track-text">
                        <span className="rz-track-title">{track.title}</span>
                        <span className="rz-track-artist">{track.listeners === null ? "A few listeners" : pluralize(track.listeners, "listener")}</span>
                      </span>
                      <span className="rz-track-plays">{pluralize(track.plays, "play")}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="rz-artist-card">
              <h2 className="rz-subtitle">Your community</h2>
              <dl className="rz-facts">
                <div>
                  <dt>New followers</dt>
                  <dd>{recap.followers.gained.toLocaleString("en")}</dd>
                </div>
                <div>
                  <dt>Followers now</dt>
                  <dd>{recap.followers.total.toLocaleString("en")}</dd>
                </div>
                <div>
                  <dt>First listeners of new releases</dt>
                  <dd>{countOrFew(recap.firstListeners)}</dd>
                </div>
                <div>
                  <dt>Releases this year</dt>
                  <dd>{recap.releases.toLocaleString("en")}</dd>
                </div>
              </dl>
            </section>

            <section className="rz-artist-card">
              <h2 className="rz-subtitle">Your music, reworked</h2>
              <dl className="rz-facts">
                <div>
                  <dt>Remixes started</dt>
                  <dd>{recap.remixes.started.toLocaleString("en")}</dd>
                </div>
                <div>
                  <dt>Remixes published</dt>
                  <dd>{recap.remixes.published.toLocaleString("en")}</dd>
                </div>
                <div>
                  <dt>Stems sold</dt>
                  <dd>{recap.stemsSold.toLocaleString("en")}</dd>
                </div>
              </dl>
            </section>

            {moment && (
              <section className="rz-artist-card">
                <h2 className="rz-subtitle">When listeners played you</h2>
                <ul className="rz-moments">
                  {MOMENT_ORDER.map((key) => {
                    const max = Math.max(...MOMENT_ORDER.map((m) => recap.moments[m]), 1);
                    return (
                      <li key={key} className={key === moment ? "is-top" : ""}>
                        <span className="rz-moment-bar" aria-hidden="true">
                          <span style={{ transform: `scaleY(${Math.max(0.04, recap.moments[key] / max)})` }} />
                        </span>
                        <span className="rz-moment-label">{MOMENT_LABELS[key].label}</span>
                        <span className="visually-hidden">{pluralize(recap.moments[key], "play")}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="rz-artist-card is-wide">
              <h2 className="rz-subtitle">Thank your listeners</h2>
              <p className="rz-lede">{artistShareText(recap)}</p>
              <div className="rz-share-actions">
                <button type="button" className="rz-button rz-button-primary" onClick={() => void copy()}>
                  Copy message and link
                </button>
                <Link className="rz-button" href={RESONANCE_HREF}>
                  Your listener year
                </Link>
              </div>
              <p className="rz-note">
                Plays count only from listeners who let Resonate remember their listening, and never your own.
                {recap.truncated ? " This year is so busy that only the most recent plays are counted." : ""}
              </p>
            </section>
          </div>
        )}
      </main>
    </AuthGate>
  );
}
