"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { loadCoverPalette } from "../../lib/coverColours";
import { usePlayer } from "../../lib/playerContext";
import { usePlayerPosition } from "../../lib/playerPosition";
import { createPlaybackClock, levelAt, type SongParts } from "../../lib/songParts";
import { drawStage } from "./songStageDraw";
import styles from "./SongStage.module.css";

const BRAND_COLOURS = ["#F2E9DC", "#FF9E80", "#7FD8FF", "#FFD080"];
/** Shapes that glide don't gain from more, and a laptop's battery does. */
const FRAME_MS = 1000 / 30;
const MAX_DENSITY = 1.5;
/** A press shorter than this is a tap: the part stays alone until the next tap. */
const TAP_MS = 280;

/**
 * The song as the parts it is made of, moving as they really sound (#3035).
 * Hold one to hear it alone; tap to keep it. Mount it only while it can be
 * seen: it draws only while the song plays, and once for each change otherwise.
 */
export function SongStage({ song, artworkUrl }: { song: SongParts; artworkUrl: string | null }) {
  const t = useTranslations("SongStage");
  const { isPlaying, getPlaybackTime, soloStems, soloState, warmStems } = usePlayer();
  const { currentTime } = usePlayerPosition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [asked, setSolo] = useState<number | null>(null);
  // A part that couldn't be loaded is not heard alone: the whole song is back.
  const solo = soloState === "failed" ? null : asked;
  const colours = useCoverColours(artworkUrl);
  const still = useReducedMotion();
  const size = useSize(canvas);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || !size) return;
    const density = Math.min(MAX_DENSITY, window.devicePixelRatio || 1);
    element.width = Math.round(size.width * density);
    element.height = Math.round(size.height * density);
    context.scale(density, density);
    const clock = createPlaybackClock();
    const draw = (now: number) =>
      drawStage(context, { ...size, song, colours, solo, still, time: clock(getPlaybackTime(), now, isPlaying) });
    draw(performance.now());
    if (!isPlaying || still) return;
    let last = 0;
    let request = 0;
    const next = (now: number) => {
      request = requestAnimationFrame(next);
      if (now - last < FRAME_MS - 2) return;
      last = now;
      draw(now);
    };
    // A hidden tab gets no frames; a stage scrolled away on a phone must ask for none.
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry.isIntersecting) request = requestAnimationFrame(next);
    });
    seen.observe(element);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(request);
    };
  }, [size, song, colours, solo, still, isPlaying, getPlaybackTime]);

  // Paused, the picture follows a seek.
  const seekKey = isPlaying ? null : currentTime;
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (seekKey !== null && context && size) drawStage(context, { ...size, song, colours, solo, still, time: seekKey });
  }, [seekKey, size, song, colours, solo, still]);

  const soloRef = useRef(soloStems);
  useEffect(() => {
    soloRef.current = soloStems;
  }, [soloStems]);
  // Leaving the view, or the song, brings the whole song back.
  useEffect(() => () => soloRef.current(null), [song]);

  // A part that never sounds in this song has nothing to hear alone.
  const absent = useMemo(() => song.parts.map((part) => part.levels.every((level) => level === 0)), [song]);
  // The parts load as the view opens, so a hold is heard at once. Not where
  // the listener asked their browser to save data: there a part loads when asked for.
  useEffect(() => {
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saving) return;
    warmStems(song.parts.flatMap((part, index) => (absent[index] ? [] : part.stems)));
    return () => warmStems(null);
  }, [song, absent, warmStems]);
  /** What the lane says beside the name of the part being heard. */
  const note = (index: number): string | null => {
    if (solo !== index) return null;
    if (soloState === "loading") return t("loading");
    // Silence is the right answer here; say so, or it reads as a fault.
    return soloState === "playing" && levelAt(song.parts[index].levels, song.hz, currentTime) === 0 ? t("quiet") : null;
  };

  const hear = (index: number | null) => {
    setSolo(index);
    soloStems(index === null ? null : song.parts[index].stems);
  };

  return (
    <div className={styles.stage} data-testid="song-stage" data-still={still || undefined}>
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
      {still ? <span className={styles.playhead} style={{ left: `${Math.min(100, (currentTime / song.seconds) * 100)}%` }} aria-hidden="true" /> : null}
      <div className={styles.lanes} role="group" aria-label={t("label")}>
        {song.parts.map((part, index) =>
          part.stems.length > 0 && !absent[index] ? (
            <PartButton key={part.kind} name={t(`parts.${part.kind}`)} colour={colours[index]} on={solo === index} wait={note(index)} onHear={(on) => hear(on ? index : null)} />
          ) : (
            <div key={part.kind} className={styles.lane}>
              <span className={styles.name}>{t(`parts.${part.kind}`)}</span>
              {absent[index] ? <span className={styles.wait}>{t("absent")}</span> : null}
            </div>
          ),
        )}
      </div>
      {song.parts.some((part, index) => part.stems.length > 0 && !absent[index]) ? (
        <p className={styles.hint} role="status">{t(soloState === "failed" ? "unavailable" : "hint")}</p>
      ) : null}
    </div>
  );
}

/** Hold to hear, tap to keep. Works the same with a mouse, a finger, or Space and Enter. */
function PartButton({ name, colour, on, wait, onHear }: { name: string; colour: string; on: boolean; wait: string | null; onHear: (on: boolean) => void }) {
  const press = useRef<{ at: number; wasOn: boolean } | null>(null);
  const start = () => {
    if (press.current) return;
    press.current = { at: performance.now(), wasOn: on };
    if (!on) onHear(true);
  };
  const end = (held = false) => {
    const { at, wasOn } = press.current ?? {};
    press.current = null;
    if (at === undefined) return;
    if (held || wasOn || performance.now() - at >= TAP_MS) onHear(false);
  };
  const isPressKey = (event: KeyboardEvent) => event.key === " " || event.key === "Enter";
  return (
    <button
      type="button"
      className={styles.lane}
      aria-pressed={on}
      style={{ color: colour }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        // The release is heard even when the finger has slid off.
        event.currentTarget.setPointerCapture(event.pointerId);
        start();
      }}
      onPointerUp={() => end()}
      onPointerCancel={() => end(true)}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (!isPressKey(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) start();
      }}
      onKeyUp={(event) => {
        if (!isPressKey(event)) return;
        event.preventDefault();
        end();
      }}
      onBlur={() => end(true)}
      // A screen reader clicks without pressing.
      onClick={(event) => {
        if (event.detail === 0) onHear(!on);
      }}
    >
      <span className={styles.name}>{name}</span>
      {/* The whole song goes on until the part is ready; say so when that takes a moment. */}
      {wait ? <span className={styles.wait}>{wait}</span> : null}
    </button>
  );
}

function useCoverColours(url: string | null): string[] {
  const [found, setFound] = useState<{ url: string; colours: string[] } | null>(null);
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    void loadCoverPalette(url, BRAND_COLOURS.length, stop.signal).then((colours) => {
      if (colours && !stop.signal.aborted) setFound({ url, colours });
    });
    return () => stop.abort();
  }, [url]);
  return found && found.url === url ? found.colours : BRAND_COLOURS;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

function useSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((known) => (known?.width === width && known.height === height ? known : { width, height }));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size && size.width > 0 && size.height > 0 ? size : null;
}
