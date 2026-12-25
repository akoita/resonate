"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { fetchTrendingTracks } from "../../lib/api";
import { artistTopTracks } from "../../lib/artistTopTracks";
import type { LocalTrack } from "../../lib/localLibrary";
import { formatDuration } from "../../lib/metadataExtractor";
import { usePlayer } from "../../lib/playerContext";
import { AiDisclosureBadge } from "../content/AiDisclosureBadge";
import styles from "./artistTopTracks.module.css";

/** The artist's opening tracks (#3029): one tap plays from that track on. */
export function ArtistTopTracks({ tracks }: { tracks: LocalTrack[] }) {
  const t = useTranslations("ArtistPage");
  const { playQueue, currentTrack } = usePlayer();
  const [trending, setTrending] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    fetchTrendingTracks({ window: "30d", limit: 50 })
      .then((response) => {
        if (active) setTrending(response.items.map((item) => item.trackId));
      })
      .catch(() => {
        // Without listening data the list keeps the release order.
      });
    return () => {
      active = false;
    };
  }, []);

  const top = useMemo(() => artistTopTracks(tracks, trending), [tracks, trending]);
  if (top.tracks.length === 0) return null;
  const playingId = currentTrack?.catalogTrackId ?? currentTrack?.id;

  return (
    <section className={styles.section} aria-labelledby="artist-top-tracks" data-testid="artist-top-tracks">
      <h2 id="artist-top-tracks" className={styles.heading}>{t(top.popular ? "popular" : "tracks")}</h2>
      <ol className={styles.list}>
        {top.tracks.map((track, index) => (
          <li key={track.id}>
            <button
              type="button"
              className={styles.row}
              aria-label={t("playTrack", { title: track.title })}
              aria-current={playingId === track.id || undefined}
              onClick={() => void playQueue(top.tracks, index)}
            >
              <span className={styles.cover} aria-hidden="true">
                {track.remoteArtworkUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={track.remoteArtworkUrl} alt="" loading="lazy" decoding="async" />
                ) : null}
                <svg className={styles.play} width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
              </span>
              <span className={styles.text}>
                <span className={styles.title}>{track.title}</span>
                {track.album && track.album !== track.title ? (
                  <span className={styles.album}>{t("from", { release: track.album })}</span>
                ) : null}
              </span>
              <AiDisclosureBadge disclosure={track.aiDisclosure} />
              {track.duration ? <span className={styles.time}>{formatDuration(track.duration)}</span> : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
