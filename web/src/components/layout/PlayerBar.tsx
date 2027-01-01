"use client";
import { ListeningControls } from "../player/ListeningControls";
import { minutesLeft } from "../player/SessionDock";

import { useRouter, usePathname } from "next/navigation";
import { usePlayer } from "../../lib/playerContext";
import { usePlayerPosition } from "../../lib/playerPosition";
import { MarqueeText } from "../ui/MarqueeText";
import { AiDisclosureBadge } from "../content/AiDisclosureBadge";
import { playerArtistHref } from "../../lib/artistRoutes";
import { useToast } from "../ui/Toast";
import { useUIStore } from "../../lib/uiStore";
import { MiniPlayerButton } from "../player/MiniPlayer";
import { MixerConsole } from "../player/MixerConsole";
import { VolumeIcon } from "../player/VolumeIcon";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useDjSet } from "../../lib/agentDjSet";
import { isDjSetTrack } from "../player/PlayerDjQueueHeader";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import {
  getServerConsoleLayout,
  getStoredConsoleLayout,
  subscribeConsoleLayout,
  toggleConsoleMinimized,
} from "../../lib/playerConsoleLayout";

const WIDE_QUERY = "(min-width: 768px)";

function subscribeWide(listener: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function isWide(): boolean {
  return typeof window === "undefined" || !window.matchMedia || window.matchMedia(WIDE_QUERY).matches;
}

/** The line along the top of the bar. Its own component: it alone follows the song, four times a second. */
function PlayerBarProgress() {
  const t = useTranslations("Player");
  const { duration, segmentLoop, seek } = usePlayer();
  const { progress } = usePlayerPosition();
  return (
    <div
      className="player-progress-container"
      style={{ cursor: 'pointer' }}
    >
      {segmentLoop && duration > 0 && <div className="segment-timeline" aria-label={t("passageLoop")}><span style={{ marginLeft: `${segmentLoop.start / duration * 100}%`, width: `${(segmentLoop.end - segmentLoop.start) / duration * 100}%` }} /></div>}
      <div className="player-progress-bar" style={{ width: `${progress}%` }} />
      <input
        type="range"
        className="player-progress-input"
        min="0"
        max="100"
        step="0.1"
        value={progress}
        onChange={(event) => seek(Number(event.currentTarget.value))}
        onClick={(event) => event.stopPropagation()}
        aria-label={t("position")}
        aria-valuetext={t("positionValue", { percent: Math.round(progress) })}
      />
    </div>
  );
}

export default function PlayerBar() {
  const tPlayerDj = useTranslations("PlayerDj");
  const t = useTranslations("Player");
  const router = useRouter();
  const pathname = usePathname();
  const {
    currentTrack, isPlaying, artworkUrl, togglePlay, nextTrack, prevTrack,
    queue, currentIndex, shuffle, repeatMode, toggleShuffle, toggleRepeatMode,
    volume, muted, setVolume, toggleMute,
    mixerMode, toggleMixerMode, djIntro, skipDjIntro
  } = usePlayer();
  // The artist's own-voice intro, played before this track in a DJ session (#2796).
  const introPlaying = djIntro && currentTrack && djIntro.trackId === currentTrack.id ? djIntro : null;
  const { addToast } = useToast();
  const { setTracksToAddToPlaylist } = useUIStore();
  const setSessionSheetOpen = useUIStore((state) => state.setSessionSheetOpen);

  const isPlayerPage = pathname === '/player';
  // An open Session Dock carries Loop and Repeat itself (wide screens).
  const consoleLayout = useSyncExternalStore(subscribeConsoleLayout, getStoredConsoleLayout, getServerConsoleLayout);
  const wideScreen = useSyncExternalStore(subscribeWide, isWide, () => true);
  const dockShowsListening = wideScreen && !consoleLayout.minimized;
  const isReleasePage = pathname?.startsWith('/release/');
  const queueMinutes = minutesLeft(queue, currentIndex);
  // #2746: a track the live AI DJ picked carries a small mark that leads back to the AI DJ page.
  const djSet = useDjSet();
  const playingDjPick = Boolean(currentTrack && isDjSetTrack(djSet, currentTrack));

  const handleToggleRepeat = () => {
    toggleRepeatMode();
    // Use a small delay to get the NEXT state after the toggle (or just cycle it here visually)
    // The state update is async, so we'll determine the next state manually for the toast
    let nextMode: "none" | "all" | "one" = "none";
    if (repeatMode === "none") nextMode = "all";
    else if (repeatMode === "all") nextMode = "one";

    addToast({
      title: t("repeatToast"),
      message: t(`repeatModes.${nextMode}`),
      type: "info"
    });
  };

  if (!currentTrack && queue.length === 0) return null;

  return (
    <div
      className="app-player"
      role="region"
      aria-label={t("region")}
      onDoubleClick={() => router.push("/player")}
      style={{ cursor: "pointer" }}
      title={t("openPlayer")}
    >
      {/* Progress Line */}
      <PlayerBarProgress />

      <div className="player-track-info" data-taskbar-preview="track">
        {currentTrack ? (
          <>
            {artworkUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={artworkUrl} alt={currentTrack.title} className="player-artwork" />
              </>
            ) : (
              <div className="player-artwork-placeholder" aria-hidden="true">♪</div>
            )}
            <div className="player-details">
              {/* A paused player holds its titles still: no idle animation (#2436). */}
              <MarqueeText text={currentTrack.title} className="player-title" paused={!isPlaying} />
              <div className="player-artist-row">
                {/* Listeners see that a track is AI-generated or AI-assisted on every page. */}
                <AiDisclosureBadge disclosure={currentTrack.aiDisclosure} aiOnly compact className="player-ai-badge" />
                {playingDjPick && (
                  <Link
                    href={AI_DJ_HREF}
                    className="player-dj-mark"
                    title={t("djPick")}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    {tPlayerDj("name")}
                  </Link>
                )}
                {introPlaying && (
                  <>
                    <span className="player-intro-mark">{introPlaying.label}</span>
                    <button
                      type="button"
                      className="player-intro-skip"
                      onClick={(event) => { event.stopPropagation(); skipDjIntro(); }}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      {t("skipIntro")}
                    </button>
                  </>
                )}
                <MarqueeText
                  text={currentTrack.artist || t("unknownArtist")}
                  paused={!isPlaying}
                  className="player-artist clickable"
                  onClick={(e) => {
                    e.stopPropagation();
                    const target = playerArtistHref(currentTrack);
                    if (target) router.push(target);
                  }}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="player-details">
            <div className="player-title">{t("noTrack")}</div>
            <div className="player-artist">{t("chooseSong")}</div>
          </div>
        )}
      </div>

      <div className="player-controls" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <div className="player-buttons">
          <button
            className={`player-btn-side player-btn-shuffle ${shuffle ? 'active' : ''}`}
            onClick={toggleShuffle}
            aria-label={shuffle ? t("shuffleOff") : t("shuffleOn")}
            aria-pressed={shuffle}
            title={t("shuffle")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 3h5v5" /><path d="M4 20L21 3" /><path d="M21 16v5h-5" /><path d="M15 15l5 5" /><path d="M4 4l5 5" />
            </svg>
          </button>
          <button
            className="player-btn-side player-btn-prev"
            onClick={prevTrack}
            disabled={!currentTrack}
            aria-label={t("previousTrack")}
            title={t("previous")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="19 20 9 12 19 4 19 20" /><line x1="5" y1="19" x2="5" y2="5" />
            </svg>
          </button>
          <button
            className="player-btn-play"
            onClick={togglePlay}
            aria-label={isPlaying ? t("pause") : t("play")}
            aria-pressed={isPlaying}
          >
            {isPlaying ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: '2px' }}>
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
            )}
          </button>
          <button
            className="player-btn-side"
            onClick={() => nextTrack()}
            disabled={!shuffle && currentIndex >= queue.length - 1 && repeatMode !== "all"}
            aria-label={t("nextTrack")}
            title={t("next")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="5 4 15 12 5 20 5 4" /><line x1="19" y1="5" x2="19" y2="19" />
            </svg>
          </button>
          <button
            className={`player-btn-side player-btn-repeat ${repeatMode !== 'none' ? 'active' : ''}`}
            onClick={handleToggleRepeat}
            aria-label={t("repeatLabel", { mode: repeatMode })}
            aria-pressed={repeatMode !== "none"}
            title={t("repeatTitle", { mode: repeatMode })}
          >
            {repeatMode === 'one' ? (
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" />
                </svg>
                <span style={{
                  position: 'absolute',
                  fontSize: '9px',
                  fontWeight: '900',
                  background: 'var(--color-accent)',
                  color: 'white',
                  borderRadius: '50%',
                  width: '12px',
                  height: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1px solid var(--color-bg)',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)'
                }}>1</span>
              </div>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" />
              </svg>
            )}
          </button>
          <button
            className="player-btn-side player-btn-add"
            onClick={() => currentTrack && setTracksToAddToPlaylist([currentTrack])}
            aria-label={t("addToPlaylist")}
            title={t("addToPlaylistTitle")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V5l12-2v13"></path>
              <circle cx="6" cy="18" r="3"></circle>
              <circle cx="18" cy="16" r="3"></circle>
            </svg>
          </button>
        </div>
      </div>

      <div className="player-end">
      {/* The session lives in the bar: the queue chip opens or folds the queue
        * panel (no capsule floats over the page), and Loop and Repeat opens
        * above the bar. The full player and an open dock carry Loop and
        * Repeat themselves, so it shows here only when neither is open. */}
      <div className="player-session" onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
        {!isPlayerPage && !dockShowsListening ? (
          <div className="player-listening-menu"><ListeningControls key={currentTrack?.id} variant="bar" /></div>
        ) : null}
        <button
          type="button"
          className="queue-indicator"
          onClick={() => {
            // Phones slide up the Session sheet; wider screens open or fold
            // the queue panel (the console, on /player).
            if (window.matchMedia?.("(max-width: 767px)").matches) setSessionSheetOpen(true);
            else toggleConsoleMinimized();
          }}
          aria-pressed={wideScreen ? !consoleLayout.minimized : undefined}
          aria-label={t("queueLabel", {
            position: currentIndex + 1,
            total: queue.length,
            minutes: Math.max(0, queueMinutes),
            action: wideScreen && !consoleLayout.minimized ? "hide" : "show",
          })}
          title={wideScreen && !consoleLayout.minimized ? t("hideQueue") : t("showQueue")}
        >
          <svg className="queue-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h13" /><path d="M3 12h13" /><path d="M3 18h9" /><path d="m17 15 4 3-4 3z" />
          </svg>
          <span className="queue-count">
            {t.rich("queueCount", {
              position: currentIndex + 1,
              total: queue.length,
              minutes: Math.max(0, queueMinutes),
              prefix: (chunks) => <span className="queue-count__prefix">{chunks}</span>,
              time: (chunks) => <span className="queue-count__time">{chunks}</span>,
            })}
          </span>
        </button>
      </div>
      <MiniPlayerButton />
      <div className={`player-volume ${muted ? "is-muted" : ""}`}>
        <button
          type="button"
          className="volume-icon"
          onClick={(event) => {
            event.stopPropagation();
            toggleMute();
          }}
          aria-label={muted ? t("unmute") : t("mute")}
          aria-pressed={muted}
          title={muted ? t("unmute") : t("mute")}
        >
          <VolumeIcon volume={volume} muted={muted} size={17} />
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          onChange={(e) => setVolume(parseFloat(e.target.value))}
          className="volume-slider"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label={t("volume")}
          aria-valuetext={t("volumeValue", { percent: Math.round(volume * 100) })}
        />
      </div>

      </div>

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {currentTrack
          ? introPlaying
            ? t("statusIntro", { intro: introPlaying.label, title: currentTrack.title })
            : t("statusPlaying", {
                playing: isPlaying ? "yes" : "no",
                title: currentTrack.title,
                artist: currentTrack.artist || t("unknownArtist"),
              })
          : t("noTrack")}
      </div>

      {mixerMode && !isPlayerPage && !isReleasePage && (
        <div className="player-bar-mixer-popover">
          <MixerConsole onClose={toggleMixerMode} />
        </div>
      )}
    </div>
  );
}
