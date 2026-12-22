"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { desktopBridge, desktopHas } from "../../lib/desktopApp";
import {
  closeMiniPlayer,
  fontFacesFor,
  getMiniPlayerWindow,
  getServerMiniPlayerWindow,
  miniPlayerSupported,
  subscribeMiniPlayer,
  toggleMiniPlayer,
} from "../../lib/miniPlayer";
import { usePlayer } from "../../lib/playerContext";
import { MINI_PLAYER_CSS, MINI_PLAYER_TOKENS } from "./miniPlayerStyles";

const never = () => () => {};

function useMiniPlayerWindow(): Window | null {
  return useSyncExternalStore(subscribeMiniPlayer, getMiniPlayerWindow, getServerMiniPlayerWindow);
}

/** In the player bar, where this browser or the desktop app can open the window. */
export function MiniPlayerButton() {
  const t = useTranslations("Player");
  const supported = useSyncExternalStore(never, miniPlayerSupported, () => false);
  const open = useMiniPlayerWindow() !== null;
  if (!supported) return null;
  return (
    <button
      type="button"
      className="mini-player-btn"
      aria-pressed={open}
      aria-label={open ? t("closeMiniPlayer") : t("openMiniPlayer")}
      title={open ? t("closeMiniPlayer") : t("openMiniPlayer")}
      onClick={(event) => {
        event.stopPropagation();
        toggleMiniPlayer();
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4" />
        <rect x="13" y="14" width="9" height="6" rx="1.5" fill="currentColor" />
      </svg>
    </button>
  );
}

function MiniPlayer() {
  const t = useTranslations("Player");
  const {
    currentTrack, isPlaying, artworkUrl, togglePlay, nextTrack, prevTrack,
    progress, seek, queue, currentIndex, shuffle, repeatMode,
  } = usePlayer();
  // A browser's own window already has a back button and a close button.
  const inDesktopApp = desktopHas("mini-player");

  return (
    <div className="mini" role="region" aria-label={t("miniPlayer")}>
      {artworkUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="mini__glow" src={artworkUrl} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="mini__cover" src={artworkUrl} alt="" draggable={false} />
        </>
      ) : (
        <div className="mini__cover mini__cover--empty" aria-hidden="true">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
          </svg>
        </div>
      )}
      <div className="mini__body">
        <div className="mini__text">
          <p className="mini__title" title={currentTrack?.title}>{currentTrack?.title ?? t("noTrack")}</p>
          <p className="mini__artist">
            {currentTrack ? currentTrack.artist || t("unknownArtist") : t("chooseSong")}
          </p>
        </div>
        <div className="mini__controls">
          <button type="button" onClick={prevTrack} disabled={currentIndex <= 0 && repeatMode !== "all"} aria-label={t("previousTrack")}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <polygon points="19 20 9 12 19 4 19 20" /><line x1="5" y1="19" x2="5" y2="5" />
            </svg>
          </button>
          <button type="button" className="mini__play" onClick={togglePlay} disabled={!currentTrack} aria-label={isPlaying ? t("pause") : t("play")}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {isPlaying ? (
                <><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></>
              ) : (
                <path d="M7 4.2v15.6a1 1 0 0 0 1.5.86l13-7.8a1 1 0 0 0 0-1.72l-13-7.8A1 1 0 0 0 7 4.2z" />
              )}
            </svg>
          </button>
          <button
            type="button"
            onClick={() => nextTrack()}
            disabled={!shuffle && currentIndex >= queue.length - 1 && repeatMode !== "all"}
            aria-label={t("nextTrack")}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <polygon points="5 4 15 12 5 20 5 4" /><line x1="19" y1="5" x2="19" y2="19" />
            </svg>
          </button>
        </div>
        <input
          type="range"
          className="mini__seek"
          style={{ "--played": `${progress}%` } as React.CSSProperties}
          min="0"
          max="100"
          step="0.1"
          value={progress}
          disabled={!currentTrack}
          onChange={(event) => seek(Number(event.currentTarget.value))}
          aria-label={t("position")}
          aria-valuetext={t("positionValue", { percent: Math.round(progress) })}
        />
      </div>
      {inDesktopApp && (
        <div className="mini__window">
          <button type="button" onClick={() => void desktopBridge()?.showMainWindow?.()} aria-label={t("showResonate")} title={t("showResonate")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 4h6v6" /><path d="M20 4l-8 8" /><path d="M10 20H4v-6" /><path d="M4 20l8-8" />
            </svg>
          </button>
          <button type="button" onClick={closeMiniPlayer} aria-label={t("closeMiniPlayer")} title={t("closeMiniPlayer")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12" /><path d="M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

function prepareDocument(target: Document) {
  target.title = "Resonate";
  target.documentElement.lang = document.documentElement.lang;
  target.documentElement.dir = document.documentElement.dir;
  const theme = getComputedStyle(document.documentElement);
  for (const token of MINI_PLAYER_TOKENS) {
    target.documentElement.style.setProperty(token, theme.getPropertyValue(token));
  }
  const style = target.createElement("style");
  style.textContent = `${fontFacesFor("Be Vietnam Pro", Array.from(document.styleSheets))}\n${MINI_PLAYER_CSS}`;
  target.head.append(style);
}

function MiniPlayerWindow({ target }: { target: Window }) {
  // Before paint, so the window never shows unstyled content.
  useLayoutEffect(() => prepareDocument(target.document), [target]);
  return createPortal(<MiniPlayer />, target.document.body);
}

/** Menu, dock and keyboard shortcuts of the desktop app act on this page's player. */
function DesktopCommands() {
  const player = usePlayer();
  const latest = useRef(player);
  useEffect(() => {
    latest.current = player;
  }, [player]);
  useEffect(() => {
    return desktopBridge()?.onCommand?.((command) => {
      if (command === "toggle-play") latest.current.togglePlay();
      else if (command === "next") latest.current.nextTrack();
      else if (command === "previous") latest.current.prevTrack();
      else if (command === "mini-player") toggleMiniPlayer();
    });
  }, []);
  return null;
}

/** Mounted once in the app shell, inside the player. */
export function MiniPlayerHost() {
  const target = useMiniPlayerWindow();
  const commands = useSyncExternalStore(never, () => desktopHas("commands"), () => false);
  return (
    <>
      {commands && <DesktopCommands />}
      {target && <MiniPlayerWindow target={target} />}
    </>
  );
}
