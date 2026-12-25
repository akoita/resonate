"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { getReleaseTrackStreamUrl, getStemPreviewUrl, type YearRecap } from "../../lib/api";
import { usePlayer } from "../../lib/playerContext";
import {
  buildResonanceCards,
  monthlyMinutes,
  type ResonanceCard,
  type ResonanceCardKind,
  type ResonanceCardSound,
  resonanceArchetype,
  yearDays,
} from "../../lib/resonance";
import { ResonanceSound } from "../../lib/resonanceSound";
import { catalogItemToPlayableTrack } from "../../lib/sonicRadarSummary";
import { useToast } from "../ui/Toast";
import { ResonanceCardContent, type ResonanceCardContext } from "./ResonanceCards";
import { ResonanceSharePanel } from "./ResonanceSharePanel";
import { ResonanceStoryShare } from "./ResonanceStoryShare";
import { BRAND_MARK_SRC } from "../../lib/brand";
import { resonanceSerif } from "../../lib/resonanceFont";
import { libraryPlaylistHref, useResonancePlaylist } from "./useResonancePlaylist";
import { useResonanceWords } from "./useResonanceWords";

/** How long a card stays before the story moves on, in seconds. */
const CARD_SECONDS = 7;
const STEMS_CARD_SECONDS = 12;

/** The music a card plays: its own, or the nearest earlier card's. */
export function effectiveSound(cards: ResonanceCard[], index: number): ResonanceCardSound {
  for (let i = index; i >= 0; i -= 1) {
    if (cards[i].sound.kind !== "keep") return cards[i].sound;
  }
  return { kind: "keep" };
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

const ICON = {
  prev: <path d="M15 5 8 12l7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  pause: (
    <>
      <path d="M8 5v14" />
      <path d="M16 5v14" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5-11-6.5Z" />,
  soundOn: (
    <>
      <path d="M4 10v4h4l5 4V6L8 10H4Z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 6a8.5 8.5 0 0 1 0 12" />
    </>
  ),
  soundOff: (
    <>
      <path d="M4 10v4h4l5 4V6L8 10H4Z" />
      <path d="m17 9 5 6" />
      <path d="m22 9-5 6" />
    </>
  ),
  share: (
    <>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </>
  ),
  replay: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 4v4h4" />
    </>
  ),
  close: (
    <>
      <path d="m6 6 12 12" />
      <path d="M18 6 6 18" />
    </>
  ),
};

function Icon({ name }: { name: keyof typeof ICON }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {ICON[name]}
    </svg>
  );
}

export function ResonanceStory({
  recap,
  seed,
  artistRecapAvailable,
  onYear,
  shared,
}: {
  recap: YearRecap;
  /** Seeds the signature: stable per listener and year. */
  seed: string;
  artistRecapAvailable: boolean;
  onYear: (year: number) => void;
  /**
   * Someone else's year, opened from a public link: no sound, no sharing,
   * and the story can open on one card (`start`).
   */
  shared?: { start: ResonanceCardKind | null };
}) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  const cards = useMemo(() => buildResonanceCards(recap), [recap]);
  const months = useMemo(() => monthlyMinutes(recap), [recap]);
  const days = useMemo(() => yearDays(recap), [recap]);
  const archetype = useMemo(() => resonanceArchetype(recap), [recap]);
  const reducedMotion = useReducedMotion();
  const { isPlaying, togglePlay, playQueue } = usePlayer();
  const { addToast } = useToast();
  const router = useRouter();
  const canSaveYear = !shared && recap.listening.topTracks.some((track) => track.available);
  const yearPlaylist = useResonancePlaylist(recap.year, canSaveYear);

  const startIndex = shared?.start ? Math.max(0, cards.findIndex((item) => item.kind === shared.start)) : -1;
  const [started, setStarted] = useState(startIndex >= 0);
  const [index, setIndex] = useState(Math.max(0, startIndex));
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  // A link to one story opens on it, held still, so it can be read first.
  const [paused, setPaused] = useState(startIndex >= 0);
  const [storySharing, setStorySharing] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [stemsIn, setStemsIn] = useState(0);
  const [soloStem, setSoloStem] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const soundRef = useRef<ResonanceSound | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const card = cards[Math.min(index, cards.length - 1)];
  const last = index >= cards.length - 1;
  // Out of sight (screen off, another app): the card holds, the music plays on.
  const [pageHidden, setPageHidden] = useState(false);
  const autoAdvance = started && !paused && !pageHidden && !reducedMotion && !last;

  const sound = useCallback(() => {
    if (!soundRef.current) {
      soundRef.current = new ResonanceSound({
        onBlocked: () => setSoundBlocked(true),
        onStemEnter: (stem) => setStemsIn((count) => Math.max(count, stem + 1)),
      });
    }
    return soundRef.current;
  }, []);

  // Let go of the audio when the page closes.
  useEffect(() => () => soundRef.current?.stop(), []);

  // The music follows the card.
  const active = effectiveSound(cards, index);
  const activeKey =
    active.kind === "track" ? `track:${active.track.trackId}` : active.kind === "stems" ? `stems:${index}` : "none";
  useEffect(() => {
    setSoloStem(null);
    if (!started || !soundOn) return;
    setStemsIn(0);
    if (active.kind === "track") {
      void sound().playTrack(getReleaseTrackStreamUrl(active.track.releaseId, active.track.trackId));
    } else if (active.kind === "stems" && recap.soundtrack) {
      void sound().playStems(recap.soundtrack.stems.map((stem) => getStemPreviewUrl(stem.id)));
    }
    // activeKey stands for `active`; recap only changes with a new year.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, started, soundOn, recap.soundtrack, sound]);

  useEffect(() => {
    if (!soundRef.current) return;
    if (paused) soundRef.current.pause();
    else if (soundOn) soundRef.current.resume();
  }, [paused, soundOn]);

  // A hidden page holds the current card but keeps its music playing, like
  // any music app with the screen off. Pause stays the listener's choice.
  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const go = useCallback(
    (next: number) => {
      const target = Math.max(0, Math.min(cards.length - 1, next));
      if (target === index) return;
      setDirection(target > index ? "forward" : "back");
      setIndex(target);
    },
    [cards.length, index],
  );

  const begin = (withSound: boolean) => {
    if (withSound && isPlaying) togglePlay();
    setSoundOn(withSound);
    setSoundBlocked(false);
    setStarted(true);
    setPaused(false);
    setDirection("forward");
    setIndex(cards.length > 1 ? 1 : 0);
    stageRef.current?.focus();
  };

  const toggleSound = () => {
    if (soundOn) {
      soundRef.current?.stop();
      setSoundOn(false);
    } else {
      if (isPlaying) togglePlay();
      setSoundBlocked(false);
      setSoundOn(true);
    }
  };

  const playYear = async () => {
    const tracks = recap.listening.topTracks.filter((track) => track.available);
    if (tracks.length === 0) return;
    soundRef.current?.stop();
    setSoundOn(false);
    setPaused(true);
    try {
      await playQueue(
        tracks.map((track) =>
          catalogItemToPlayableTrack({
            trackId: track.trackId,
            title: track.title,
            artistId: track.artistId ?? "",
            artistName: track.artistName,
            releaseId: track.releaseId,
            releaseTitle: track.releaseTitle,
            artworkUrl: track.artworkUrl,
          }),
        ),
        0,
      );
      addToast({ type: "success", title: t("story.playing"), message: t("story.playingBody", { count: tracks.length, title: tracks[0].title }) });
    } catch {
      addToast({ type: "error", title: t("story.playFailed"), message: t("story.tryAgain") });
    }
  };

  const replay = () => {
    setSharing(false);
    setDirection("back");
    setIndex(cards.length > 1 ? 1 : 0);
    setPaused(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!started) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, select, textarea, dialog")) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      go(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(index - 1);
    } else if (event.key === " " && target === event.currentTarget) {
      event.preventDefault();
      setPaused((value) => !value);
    } else if (event.key.toLowerCase() === "m" && !event.metaKey && !event.ctrlKey) {
      toggleSound();
    }
  };

  const caption = (() => {
    if (!started || !soundOn) return null;
    if (soundBlocked) return t("story.soundBlocked");
    if (active.kind === "track") return t("story.nowPlaying", { title: active.track.title, artistName: active.track.artistName });
    if (active.kind === "stems" && recap.soundtrack) {
      const layers = recap.soundtrack.stems.slice(0, Math.max(1, stemsIn)).map((stem) => words.stem(stem.type));
      return t("story.nowPlayingStems", { title: recap.soundtrack.title, layers: layers.join(", "), isStemsIn: (stemsIn > 0) ? "yes" : "no" });
    }
    return null;
  })();

  const saveYear = async () => {
    try {
      const saved = await yearPlaylist.save();
      if (!saved) return;
      addToast({
        type: "success",
        title: t("story.saved", { name: saved.name }),
        message: t("story.savedBody", { trackCount: saved.trackCount, year: recap.year }),
        actionLabel: t("story.open"),
        onClick: () => router.push(libraryPlaylistHref(saved.playlistId)),
      });
    } catch {
      addToast({ type: "error", title: t("story.saveFailed"), message: t("story.tryLater") });
    }
  };

  // Saving again refreshes the list while the year is still being played.
  const yearStillOpen = recap.year >= new Date().getFullYear();
  const saveYearAction = !canSaveYear ? null : yearPlaylist.playlist ? (
    <span className="rz-save-year">
      <Link className="rz-button" href={libraryPlaylistHref(yearPlaylist.playlist.playlistId)}>
        {t("story.openNamed", { name: yearPlaylist.playlist.name })}
      </Link>
      {yearStillOpen && (
        <button type="button" className="rz-inline-link" onClick={() => void saveYear()} disabled={yearPlaylist.busy}>
          {yearPlaylist.busy ? t("story.updating") : t("story.update")}
        </button>
      )}
    </span>
  ) : (
    <button type="button" className="rz-button" onClick={() => void saveYear()} disabled={yearPlaylist.busy}>
      {yearPlaylist.busy ? t("story.saving") : t("story.save")}
    </button>
  );

  const startActions = !started && shared ? (
    <div className="rz-start">
      <button type="button" className="rz-button rz-button-primary" onClick={() => begin(false)}>
        <Icon name="play" />{" "}{t("story.watch")}
      </button>
      <p className="rz-hint">{t("story.keysHint")}</p>
    </div>
  ) : !started ? (
    <div className="rz-start">
      <button type="button" className="rz-button rz-button-primary" onClick={() => begin(true)}>
        <Icon name="soundOn" />{" "}{t("story.withSound")}
      </button>
      <button type="button" className="rz-button" onClick={() => begin(false)}>
        {t("story.silent")}
      </button>
      <p className="rz-hint">{t("story.keysHint")}</p>
    </div>
  ) : null;

  const outroActions = shared ? (
    <div className="rz-outro-actions">
      <div className="rz-outro-links">
        <Link className="rz-button rz-button-primary" href="/resonance">
          {t("story.seeYours")}
        </Link>
        <button type="button" className="rz-button" onClick={replay}>
          {t("story.again")}
        </button>
      </div>
    </div>
  ) : sharing ? (
    <div className="rz-outro-actions">
      <ResonanceSharePanel recap={recap} archetype={archetype} seed={seed} />
      <button type="button" className="rz-button rz-back" onClick={() => setSharing(false)}>
        {t("story.back")}
      </button>
    </div>
  ) : (
    <div className="rz-outro-actions">
      <div className="rz-outro-links">
        <button type="button" className="rz-button rz-button-primary" onClick={() => setSharing(true)}>
          {t("outro.share")}
        </button>
        {recap.listening.topTracks.some((track) => track.available) && (
          <button type="button" className="rz-button" onClick={() => void playYear()}>
            {t("playYear")}
          </button>
        )}
        {saveYearAction}
        <button type="button" className="rz-button" onClick={replay}>
          {t("story.again")}
        </button>
      </div>
      <div className="rz-outro-links">
        <Link className="rz-inline-link" href="/listening">
          {t("story.allStats")}
        </Link>
        {artistRecapAvailable && (
          <Link className="rz-inline-link" href="/resonance/artist">
            {t("story.artistRecap")}
          </Link>
        )}
      </div>
      {recap.years.length > 1 && (
        <label className="rz-year">
          <span>{t("story.year")}</span>
          <select value={recap.year} onChange={(event) => onYear(Number(event.target.value))}>
            {recap.years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );

  const ctx: ResonanceCardContext = {
    recap,
    months,
    seed,
    days,
    archetype,
    stemsIn,
    soundOn,
    playing: soundOn && !paused,
    soloStem,
    onSoloStem: (stem: number | null) => {
      setSoloStem(stem);
      soundRef.current?.soloStem(stem);
    },
    onPlayYear: () => void playYear(),
    saveYearAction,
    outroActions,
    startActions,
    sharing,
    shared: Boolean(shared),
  };
  const seconds = card.kind === "stems" ? STEMS_CARD_SECONDS : CARD_SECONDS;

  return (
    <div className={`rz-shell ${resonanceSerif.variable}`}>
      <div
        ref={stageRef}
        className={`rz-stage is-${card.kind}`}
        role="region"
        aria-roledescription="story"
        aria-label={shared ? t("story.sharedAria", { year: recap.year }) : t("story.yourAria", { year: recap.year })}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="rz-controls">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG mark */}
          <img className="rz-mark" src={BRAND_MARK_SRC} alt="" width={28} height={28} />
          <span className="rz-brand">
            {t.rich("story.brand", { year: recap.year, strong: (chunks) => <strong>{chunks}</strong> })}
            {started && <span className="rz-brand-chapter"> · {t(`card.${card.kind}`)}</span>}
          </span>
          {started && (
            <span className="rz-counter" aria-hidden="true">
              {String(index + 1).padStart(2, "0")} / {String(cards.length).padStart(2, "0")}
            </span>
          )}
          {started && !shared && (
            <button
              type="button"
              className="rz-icon-button"
              onClick={() => {
                setPaused(true);
                setStorySharing(true);
              }}
              aria-label={t("story.shareStory")}
              aria-haspopup="dialog"
              title={t("story.shareStory")}
            >
              <Icon name="share" />
            </button>
          )}
          {started && (
            <>
              {!shared && (
                <button
                  type="button"
                  className="rz-icon-button"
                  onClick={toggleSound}
                  aria-pressed={soundOn}
                  aria-label={soundOn ? t("story.soundOff") : t("story.soundOn")}
                  title={soundOn ? t("story.soundOffKey") : t("story.soundOnKey")}
                >
                  <Icon name={soundOn ? "soundOn" : "soundOff"} />
                </button>
              )}
              {!last && !reducedMotion && (
                <button
                  type="button"
                  className="rz-icon-button"
                  onClick={() => setPaused((value) => !value)}
                  aria-label={paused ? t("story.resume") : t("story.pause")}
                  title={paused ? t("story.resumeKey") : t("story.pauseKey")}
                >
                  <Icon name={paused ? "play" : "pause"} />
                </button>
              )}
            </>
          )}
          <Link className="rz-icon-button" href={shared ? "/" : "/listening"} aria-label={shared ? t("story.openResonate") : t("story.close")}>
            <Icon name="close" />
          </Link>
        </div>

        <section
          key={`${recap.year}-${index}`}
          className={`rz-card is-${direction}`}
          aria-roledescription="slide"
          aria-label={t("story.cardOf", { index: index + 1, count: cards.length, label: t(`card.${card.kind}`) })}
        >
          <ResonanceCardContent kind={card.kind} ctx={ctx} />
        </section>

        {started && index > 0 && (
          <button type="button" className="rz-tap rz-tap-prev" onClick={() => go(index - 1)} aria-label={t("story.previous")} tabIndex={-1} />
        )}
        {started && !last && (
          <button type="button" className="rz-tap rz-tap-next" onClick={() => go(index + 1)} aria-label={t("story.next")} tabIndex={-1} />
        )}

        {started && (
          <div className="rz-transport">
            <button
              type="button"
              className="rz-icon-button"
              onClick={() => go(index - 1)}
              disabled={index === 0}
              aria-label={t("story.previous")}
            >
              <Icon name="prev" />
            </button>
            <div className="rz-progress" aria-hidden="true">
              {cards.map((item, i) => (
                <span key={`${item.kind}-${i}`} className={i < index ? "is-done" : i === index ? "is-current" : ""}>
                  {i === index && (
                    <span
                      className={`rz-progress-fill${autoAdvance ? " is-running" : ""}`}
                      style={{ animationDuration: `${seconds}s` }}
                      onAnimationEnd={() => go(index + 1)}
                    />
                  )}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="rz-icon-button"
              onClick={() => (last ? replay() : go(index + 1))}
              aria-label={last ? t("story.again") : t("story.next")}
            >
              <Icon name={last ? "replay" : "next"} />
            </button>
          </div>
        )}

        {storySharing && (
          <ResonanceStoryShare
            recap={recap}
            kind={card.kind}
            label={t(`card.${card.kind}`)}
            seed={seed}
            onClose={() => {
              setStorySharing(false);
              // After the dialog has gone, so its own focus return can't take it back.
              requestAnimationFrame(() => stageRef.current?.focus());
            }}
          />
        )}

        <p className="visually-hidden" aria-live="polite">
          {started ? t("story.cardLive", { index: index + 1, count: cards.length, label: t(`card.${card.kind}`) }) : ""}
        </p>
        <p className={`rz-caption${caption ? " is-visible" : ""}`} role="status">
          {caption ? (
            <>
              <span className="rz-caption-note" aria-hidden="true">
                ♪
              </span>{" "}
              {caption}
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}
