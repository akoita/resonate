"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { getTrackAbout, getTrackIntroAudioUrl, type TrackAbout } from "../../lib/api";
import { artistProfileHref } from "../../lib/artistRoutes";
import {
  TRACK_ABOUT_UNKNOWN,
  trackAboutGroups,
  trackAboutPickCaption,
  trackAboutSourceLabel,
} from "../../lib/trackAbout";
import { FollowArtistButton } from "../artist/FollowArtistButton";
import { useKnownText } from "../../i18n/CatalogProvider";

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; about: TrackAbout }
  | { status: "error" };

/**
 * "About this track" (#2771): a native disclosure that loads grounded facts
 * only when opened. Every fact names its source; nothing is generated.
 */
export function TrackAboutPanel(props: TrackAboutPanelProps) {
  // A new track (or listener) starts from a closed, empty panel.
  return <TrackAboutDisclosure key={`${props.trackId}:${props.sessionId ?? ""}:${props.token ? "1" : "0"}`} {...props} />;
}

type TrackAboutPanelProps = {
  /** Catalog track id. */
  trackId: string;
  /** The DJ session the track was picked in, to read that pick's note. */
  sessionId?: string | null;
  token?: string | null;
  /** Where the panel sits, for the Follow button's analytics. */
  source: string;
  className?: string;
  /** Away from Now Playing: link there for Save and Add to playlist. */
  nowPlayingLink?: boolean;
};

function TrackAboutDisclosure({
  trackId,
  sessionId = null,
  token = null,
  source,
  className = "",
  nowPlayingLink = false,
}: TrackAboutPanelProps) {
  const t = useTranslations("TrackAbout");
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const loadingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setState({ status: "loading" });
    try {
      const about = await getTrackAbout(trackId, { sessionId }, token);
      if (mountedRef.current) setState({ status: "ready", about });
    } catch {
      if (mountedRef.current) setState({ status: "error" });
    } finally {
      loadingRef.current = false;
    }
  }, [trackId, sessionId, token]);

  return (
    <details
      className={`track-about ${className}`.trim()}
      data-testid="track-about"
      onToggle={(event) => {
        // Facts load only when the listener opens the panel.
        if ((event.currentTarget as HTMLDetailsElement).open && state.status === "idle") void load();
      }}
    >
      <summary className="track-about__summary">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><line x1="12" y1="11" x2="12" y2="16" /><line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        <span>{t("title")}</span>
      </summary>
      <div className="track-about__body">
        {state.status === "ready" ? (
          <TrackAboutView about={state.about} source={source} nowPlayingLink={nowPlayingLink} />
        ) : state.status === "error" ? (
          <p className="track-about__status" role="status">
            {t("failed")}{" "}
            <button type="button" className="track-about__retry" onClick={() => void load()}>
              {t("retry")}
            </button>
          </p>
        ) : (
          <p className="track-about__status" role="status" aria-busy="true">
            {t("loading")}
          </p>
        )}
      </div>
    </details>
  );
}

export function TrackAboutView({
  about,
  source,
  nowPlayingLink = false,
}: {
  about: TrackAbout;
  source: string;
  nowPlayingLink?: boolean;
}) {
  const say = useKnownText();
  const t = useTranslations("TrackAbout");
  const artists = about.artists.value ?? [];
  const primary = artists.filter((artist) => artist.role === "primary");
  const featured = artists.filter((artist) => artist.role === "featured");
  const note = about.artistNote.value;
  const trackNote = about.trackNote?.value ?? null;
  const intro = about.intro?.value ?? null;
  const reportHref = about.release.value
    ? `/report?release=${encodeURIComponent(about.release.value.id)}&track=${encodeURIComponent(about.trackId)}`
    : null;
  const pick = about.pick.value;
  const show = about.show.value;

  const artistName = (artist: (typeof artists)[number]) =>
    artist.artistId ? (
      <Link key={`${artist.role}-${artist.name}`} href={artistProfileHref(artist.artistId)}>
        {artist.name}
      </Link>
    ) : (
      <span key={`${artist.role}-${artist.name}`}>{artist.name}</span>
    );
  const joined = (list: typeof artists) =>
    list.flatMap((artist, index) => (index === 0 ? [artistName(artist)] : [", ", artistName(artist)]));
  const followId = primary.find((artist) => artist.artistId)?.artistId ?? null;

  return (
    <div className="track-about__view">
      <section className="track-about__group" aria-label={t("credits")}>
        <p className="track-about__credits">
          {primary.length > 0 ? <>{t.rich("by", { names: () => joined(primary) })}</> : <>{t("artist")}{" "}<span className="track-about__unknown">{say(TRACK_ABOUT_UNKNOWN)}</span></>}
          {featured.length > 0 ? <>{" "}{t.rich("featuring", { names: () => joined(featured) })}</> : null}
        </p>
        {followId ? (
          <FollowArtistButton artistId={followId} trackId={about.trackId} source={source} />
        ) : null}
        <p className="track-about__source">{say(trackAboutSourceLabel(about.artists.source))}</p>
      </section>

      {trackNote ? (
        <figure className="track-about__group track-about__note track-about__note--track">
          <blockquote>{trackNote.text}</blockquote>
          <figcaption className="track-about__source">
            {t("noteBy", { name: trackNote.name })}
            {reportHref ? (
              <>
                {" · "}
                <Link className="track-about__report" href={reportHref}>{t("reportNote")}</Link>
              </>
            ) : null}
          </figcaption>
        </figure>
      ) : null}

      {intro ? (
        <section className="track-about__group track-about__intro" aria-label={t("introLabel")}>
          <p className="track-about__heading">
            {t("introBy", { name: intro.name, seconds: Math.round(intro.durationMs / 1000) })}
          </p>
          <audio
            className="track-about__intro-audio"
            controls
            preload="none"
            src={getTrackIntroAudioUrl(about.trackId)}
            aria-label={t("introNamed", { name: intro.name })}
          />
          <p className="track-about__source">
            {say(trackAboutSourceLabel("artist_intro"))}
            {reportHref ? (
              <>
                {" · "}
                <Link className="track-about__report" href={reportHref}>{t("reportIntro")}</Link>
              </>
            ) : null}
          </p>
        </section>
      ) : null}

      {note ? (
        <figure className="track-about__group track-about__note">
          <blockquote>{note.text}</blockquote>
          <figcaption className="track-about__source">{t("fromProfile", { name: note.name })}</figcaption>
        </figure>
      ) : null}

      {trackAboutGroups(about).map((group) => (
        <section key={group.source} className="track-about__group" aria-label={say(group.caption)}>
          <dl className="track-about__facts">
            {group.rows.map((row) => (
              <div key={row.key} className="track-about__fact">
                <dt>{say(row.label)}</dt>
                <dd>
                  {row.value === null ? (
                    <span className="track-about__unknown">{say(TRACK_ABOUT_UNKNOWN)}</span>
                  ) : row.href ? (
                    <Link href={row.href}>{row.value}</Link>
                  ) : (
                    say(row.value)
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="track-about__source">{say(group.caption)}</p>
        </section>
      ))}

      {pick ? (
        <section className="track-about__group" aria-label={say(trackAboutPickCaption(pick.curatedBy))}>
          <p className="track-about__heading">{say(trackAboutPickCaption(pick.curatedBy))}</p>
          <ul className="track-about__reasons">
            {pick.reasons.map((reason, index) => <li key={index}>{say(reason)}</li>)}
          </ul>
          <p className="track-about__source">{say(trackAboutSourceLabel(about.pick.source))}</p>
        </section>
      ) : null}

      {show ? (
        <section className="track-about__group" aria-label={t("liveShow")}>
          <Link className="track-about__show" href={`/shows/${encodeURIComponent(show.id)}`}>
            {t("backShow", { title: show.title, city: show.city })}
          </Link>
          <p className="track-about__source">{say(trackAboutSourceLabel(about.show.source))}</p>
        </section>
      ) : null}

      {nowPlayingLink ? (
        <Link className="track-about__show" href="/player">
          {t("saveHint")}
        </Link>
      ) : null}
    </div>
  );
}
