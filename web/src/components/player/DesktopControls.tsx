"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../auth/AuthProvider";
import { resolveJumpBackInPlay } from "../home/jumpBackInPlay";
import { getRecentListening, type RecentPlayItem } from "../../lib/api";
import { desktopBridge, desktopHas } from "../../lib/desktopApp";
import { getMiniPlayerOnMinimize, isSamePage, PREVIEW_ATTRIBUTE, previewArea } from "../../lib/desktopControls";
import { JUMP_BACK_IN_LIMIT, mergeJumpBackIn, type JumpBackInItem } from "../../lib/jumpBackIn";
import { closeMiniPlayer, getMiniPlayerWindow, openMiniPlayer, toggleMiniPlayer } from "../../lib/miniPlayer";
import { usePlayer } from "../../lib/playerContext";
import { readRecentClearedAt, readRecentViews, RECENT_VIEWS_CHANGED_EVENT } from "../../lib/recentViews";
import { useSkipAvailability } from "./useSkipAvailability";

/*
 * The desktop app's controls outside its window: menus, media shortcuts, the
 * Windows taskbar and the macOS Dock. The page owns the player, so it reports
 * what is playing and does what those controls ask.
 */

const never = () => () => {};
/** Long enough for a page change or a cover's transition to settle. */
const SETTLE_MS = 600;
const RECENT_REFRESH_MS = 60_000;

/** The latest value, for listeners that are registered once. */
function useLatest<T>(value: T) {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  return latest;
}

/** Menu, Dock, taskbar and keyboard shortcuts act on this page's player. */
function DesktopCommands() {
  const latest = useLatest(usePlayer());
  useEffect(() => {
    let openedByMinimizing = false;
    return desktopBridge()?.onCommand?.((command) => {
      if (command === "toggle-play") latest.current.togglePlay();
      else if (command === "next") latest.current.nextTrack();
      else if (command === "previous") latest.current.prevTrack();
      else if (command === "mini-player") toggleMiniPlayer();
      else if (command === "minimized") {
        if (!latest.current.isPlaying || getMiniPlayerWindow() || !getMiniPlayerOnMinimize()) return;
        openedByMinimizing = true;
        void openMiniPlayer();
      } else if (command === "restored" && openedByMinimizing) {
        openedByMinimizing = false;
        closeMiniPlayer();
      }
    });
  }, [latest]);
  return null;
}

/** "Jump back in" for the right-click list. Only things that play. */
function DesktopRecent() {
  const { status, sessionChecked, token, userId } = useAuth();
  const { playQueue } = usePlayer();
  const router = useRouter();
  const latest = useLatest({ playQueue, router, token });
  const items = useRef<JumpBackInItem[] | null>(null);
  /** Chosen before the list was loaded: the app was closed until then. */
  const waiting = useRef<string | null>(null);
  const signedIn = status === "authenticated" && Boolean(token) && Boolean(userId);

  useEffect(() => {
    return desktopBridge()?.onOpen?.((path) => {
      latest.current.router.push(path);
      if (items.current) void play(path);
      else waiting.current = path;
    });

    async function play(path: string) {
      const item = items.current?.find((candidate) => isSamePage(candidate.href, path));
      if (!item?.play) return;
      try {
        const { tracks, startIndex, options } = await resolveJumpBackInPlay(item.play, latest.current.token);
        if (tracks.length > 0) await latest.current.playQueue(tracks, startIndex, options);
      } catch {
        // The page itself is open, and says what is wrong with it.
      }
    }
  }, [latest]);

  useEffect(() => {
    if (!sessionChecked) return;
    const bridge = desktopBridge();
    if (!signedIn || !token) {
      items.current = null;
      void bridge?.setRecent?.([]);
      return;
    }
    let cancelled = false;
    let plays: RecentPlayItem[] = [];
    let refreshedAt = 0;
    const publish = () => {
      items.current = mergeJumpBackIn(plays, readRecentViews(userId), { clearedAt: readRecentClearedAt(userId) })
        .filter((item) => item.play);
      void bridge?.setRecent?.(items.current.map(({ title, href }) => ({ title, path: href })));
    };
    const refresh = async () => {
      if (Date.now() - refreshedAt < RECENT_REFRESH_MS) return;
      refreshedAt = Date.now();
      try {
        plays = (await getRecentListening(token, { limit: JUMP_BACK_IN_LIMIT })).items;
      } catch {
        // Opened pages still fill the list.
      }
      if (!cancelled) publish();
    };
    void refresh();
    // Leaving the window comes before a right-click on its icon.
    window.addEventListener("blur", refresh);
    window.addEventListener(RECENT_VIEWS_CHANGED_EVENT, publish);
    return () => {
      cancelled = true;
      window.removeEventListener("blur", refresh);
      window.removeEventListener(RECENT_VIEWS_CHANGED_EVENT, publish);
    };
  }, [sessionChecked, signedIn, token, userId]);

  return null;
}

/** The song, its state, and where its cover is in the window. */
function DesktopNowPlaying() {
  const { currentTrack, isPlaying, artworkUrl } = usePlayer();
  const { canPrevious, canNext } = useSkipAvailability();
  const pathname = usePathname();
  /** The last track the window could draw: a hidden window keeps its old picture. */
  const drawnTrack = useRef<string | null>(null);
  const id = currentTrack?.id ?? null;
  const title = currentTrack?.title ?? "";
  const artist = currentTrack?.artist ?? "";

  useEffect(() => {
    const report = () => {
      if (!document.hidden) drawnTrack.current = id;
      const cover = drawnTrack.current === id
        ? previewArea(document.querySelectorAll(`[${PREVIEW_ATTRIBUTE}]`), {
            width: window.innerWidth,
            height: window.innerHeight,
          })
        : null;
      void desktopBridge()?.setNowPlaying?.({ title, artist, playing: isPlaying, canPrevious, canNext, cover });
    };
    let timer = 0;
    const reportSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(report, SETTLE_MS);
    };
    report();
    reportSoon();
    window.addEventListener("resize", reportSoon);
    window.addEventListener("blur", report);
    document.addEventListener("scroll", reportSoon, { capture: true, passive: true });
    document.addEventListener("visibilitychange", reportSoon);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", reportSoon);
      window.removeEventListener("blur", report);
      document.removeEventListener("scroll", reportSoon, { capture: true });
      document.removeEventListener("visibilitychange", reportSoon);
    };
  }, [id, title, artist, isPlaying, canPrevious, canNext, artworkUrl, pathname]);

  return null;
}

/** Mounted once in the app shell, inside the player. Nothing in a browser. */
export function DesktopControls() {
  const commands = useSyncExternalStore(never, () => desktopHas("commands"), () => false);
  const nowPlaying = useSyncExternalStore(never, () => desktopHas("now-playing"), () => false);
  return (
    <>
      {commands && <DesktopCommands />}
      {/* The shell answers the first report with what a shortcut asked for, so the listeners come first. */}
      {nowPlaying && <DesktopRecent />}
      {nowPlaying && <DesktopNowPlaying />}
    </>
  );
}
