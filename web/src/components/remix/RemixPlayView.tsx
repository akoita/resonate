"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { peaksToSvgPath } from "./RemixSessionLanes";
import {
  MOOD_KEY_STEP,
  PLAY_VIBES,
  VIBE_AUDITION_HOVER_DELAY_MS,
  clampMood,
  moodLabel,
  surpriseLabel,
  type MoodPoint,
  type SurpriseRoll,
} from "../../lib/remixPlay";
import type { RemixVibeId } from "../../lib/remixFx";
import "../../styles/remix-play.css";
import type { Translator } from "../../i18n/translator";

/**
 * Remix Studio Play view (Vision Sprint 69, #2944): one screen to play with
 * a song. A big waveform with a moving playhead, vibe cards that audition
 * on hover or focus and stick on click, the mood pad (#2945), Surprise me
 * (#2946) and Hold to hear the original (#2947). Presentational: the editor
 * owns the edits and the transport.
 */

// ---------------------------------------------------------------------------
// Hold to hear the original (#2947): shared with the Studio view.

export const HOLD_ORIGINAL_LABEL: Parameters<Translator<"Remix">>[0] = "play.holdOriginal";
export const HOLD_ORIGINAL_UNAVAILABLE: Parameters<Translator<"Remix">>[0] =
  "play.holdUnavailable";

export type HoldOriginalButtonProps = {
  available: boolean;
  holding: boolean;
  onHoldChange(holding: boolean): void;
  className?: string;
};

/**
 * Press and hold (mouse, touch, or Space/Enter on the focused button) to
 * hear the untouched original at the same position; letting go returns to
 * the remix. The O key does the same anywhere in the studio (editor).
 */
export function HoldOriginalButton({
  available,
  holding,
  onHoldChange,
  className = "",
}: HoldOriginalButtonProps) {
  const t = useTranslations("Remix");
  const release = () => {
    if (holding) onHoldChange(false);
  };
  return (
    <button
      type="button"
      aria-pressed={holding}
      aria-disabled={!available || undefined}
      title={available ? t("play.holdTitle", { HOLD_ORIGINAL_LABEL: t(HOLD_ORIGINAL_LABEL) }) : t(HOLD_ORIGINAL_UNAVAILABLE)}
      className={`remix-hold-original ${holding ? "is-holding" : ""} ${
        available ? "" : "opacity-50 cursor-not-allowed"
      } ${className}`}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (!available || event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        onHoldChange(true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(event) => {
        if (!available || event.repeat) return;
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          onHoldChange(true);
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          release();
        }
      }}
      onBlur={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span aria-hidden="true" className="remix-hold-original-dot" />
      {holding ? (
        t("play.hearingOriginal")
      ) : (
        <>
          <span className="remix-hold-long">{t(HOLD_ORIGINAL_LABEL)}</span>
          <span className="remix-hold-short" aria-hidden="true">
            {t("play.holdShort")}
          </span>
        </>
      )}
      {!available && <span className="sr-only"> — {t(HOLD_ORIGINAL_UNAVAILABLE)}</span>}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Waveform.

function PlayWaveform({
  peaks,
  durationSec,
  getPositionSec,
  playing,
  onSeek,
}: {
  peaks: number[] | null;
  durationSec: number | null;
  getPositionSec: () => number | null;
  playing: boolean;
  onSeek(sec: number): void;
}) {
  const progressRef = useRef<HTMLDivElement>(null);
  const getPositionRef = useRef(getPositionSec);
  useEffect(() => {
    getPositionRef.current = getPositionSec;
  }, [getPositionSec]);

  // The played part is a clipped copy whose width follows the playhead; the
  // frame loop writes the style directly so playback never re-renders.
  const paintRef = useRef<() => void>(() => {});
  useEffect(() => {
    const total = durationSec ?? 0;
    const paint = () => {
      const node = progressRef.current;
      if (!node) return;
      const position = getPositionRef.current();
      const share =
        total > 0 && position !== null && Number.isFinite(position)
          ? Math.min(1, Math.max(0, position / total))
          : 0;
      node.style.transform = `scaleX(${share})`;
    };
    paintRef.current = paint;
    paint();
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      paint();
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [durationSec, playing]);

  const path = peaks ? peaksToSvgPath(peaks, 1000, 100) : "";
  const seekable = !!durationSec && durationSec > 0;
  return (
    <div
      className={`remix-play-wave ${playing ? "is-playing" : ""}`}
      onClick={(event) => {
        if (!seekable) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;
        const share = (event.clientX - rect.left) / rect.width;
        onSeek(Math.min(1, Math.max(0, share)) * (durationSec ?? 0));
        // While stopped no frame loop runs: show the new position now.
        window.requestAnimationFrame(() => paintRef.current());
      }}
    >
      {peaks === null ? (
        <div aria-hidden="true" className="remix-play-wave-loading" />
      ) : (
        <>
          <svg
            aria-hidden="true"
            className="remix-play-wave-svg"
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
          >
            <path d={path} className="fill-zinc-600" />
          </svg>
          <div ref={progressRef} aria-hidden="true" className="remix-play-wave-progress">
            <svg
              className="remix-play-wave-svg"
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
            >
              <path d={path} className="remix-play-wave-played" />
            </svg>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vibe cards (#2944).

function VibeCards({
  activeVibeId,
  suggestedVibeId,
  auditioningVibeId,
  locked,
  onAudition,
  onApply,
}: {
  activeVibeId: RemixVibeId | null;
  suggestedVibeId: RemixVibeId | null;
  auditioningVibeId: RemixVibeId | null;
  locked: boolean;
  /** canStart: the trigger was a user gesture that may start playback. */
  onAudition(vibeId: RemixVibeId | null, canStart?: boolean): void;
  onApply(vibeId: RemixVibeId): void;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const hoverTimer = useRef<number | null>(null);
  const clearHover = () => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  useEffect(() => clearHover, []);
  return (
    <ul className="remix-play-vibes" aria-label={t("play.vibesAria")}>
      {PLAY_VIBES.map((vibe) => {
        const active = vibe.id === activeVibeId;
        const suggested = !activeVibeId && vibe.id === suggestedVibeId;
        const auditioning = vibe.id === auditioningVibeId;
        return (
          <li key={vibe.id}>
            <button
              type="button"
              disabled={locked}
              aria-pressed={active}
              className={[
                "remix-play-vibe",
                `remix-play-vibe--${vibe.id}`,
                active && "is-active",
                auditioning && "is-auditioning",
                suggested && "is-suggested",
              ]
                .filter(Boolean)
                .join(" ")}
              onPointerEnter={(event) => {
                // Mouse only: on touch, a tap applies the vibe at once.
                if (event.pointerType !== "mouse" || locked || active) return;
                clearHover();
                hoverTimer.current = window.setTimeout(
                  () => onAudition(vibe.id, false),
                  VIBE_AUDITION_HOVER_DELAY_MS,
                );
              }}
              onPointerLeave={() => {
                clearHover();
                if (auditioning) onAudition(null);
              }}
              onFocus={(event) => {
                if (locked || active) return;
                // Keyboard focus auditions; a click's focus is followed by the click.
                if (event.currentTarget.matches(":focus-visible")) onAudition(vibe.id, true);
              }}
              onBlur={() => {
                if (auditioning) onAudition(null);
              }}
              onClick={() => {
                clearHover();
                onApply(vibe.id);
              }}
            >
              <span className="remix-play-vibe-name">{say(vibe.label)}</span>
              <span className="remix-play-vibe-desc">{say(vibe.description)}</span>
              {suggested && <span className="remix-play-vibe-badge">{t("play.tryFirst")}</span>}
              {active && <span className="remix-play-vibe-badge">{t("play.on")}</span>}
              {auditioning && !active && (
                <span className="remix-play-vibe-badge">{t("play.listening")}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Mood pad (#2945).

export function MoodPad({
  value,
  locked,
  onChange,
  onCommit,
}: {
  value: MoodPoint;
  locked: boolean;
  /** Every move while dragging (live sound). */
  onChange(point: MoodPoint): void;
  /** The drag or key press ended. */
  onCommit?(point: MoodPoint): void;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const labelId = useId();
  const pointFromEvent = (event: PointerEvent<HTMLDivElement>): MoodPoint | null => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return clampMood({
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      // Up is bright.
      y: 1 - ((event.clientY - rect.top) / rect.height) * 2,
    });
  };
  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (locked) return;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-MOOD_KEY_STEP, 0],
      ArrowRight: [MOOD_KEY_STEP, 0],
      ArrowUp: [0, MOOD_KEY_STEP],
      ArrowDown: [0, -MOOD_KEY_STEP],
    };
    let next: MoodPoint | null = null;
    if (event.key in delta) {
      const [dx, dy] = delta[event.key];
      next = clampMood({ x: value.x + dx, y: value.y + dy });
    } else if (event.key === "Home") {
      next = { x: 0, y: 0 };
    }
    if (!next) return;
    event.preventDefault();
    onChange(next);
    onCommit?.(next);
  };
  const left = `${Number((((value.x + 1) / 2) * 100).toFixed(2))}%`;
  const top = `${Number((((1 - value.y) / 2) * 100).toFixed(2))}%`;
  const text = say(moodLabel(value));
  return (
    <div className="remix-mood">
      <div id={labelId} className="remix-mood-title">
        {t("play.moodPad")}{" "}<span className="remix-mood-value">{text}</span>
      </div>
      <div
        ref={padRef}
        role="slider"
        tabIndex={locked ? -1 : 0}
        aria-labelledby={labelId}
        aria-disabled={locked || undefined}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(value.x * 100)}
        aria-valuetext={`${text}. Left and right: chill to hype. Up and down: bright to dark.`}
        className={`remix-mood-pad ${dragging ? "is-dragging" : ""} ${
          locked ? "is-locked" : ""
        }`}
        onPointerDown={(event) => {
          if (locked || event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setDragging(true);
          const next = pointFromEvent(event);
          if (next) onChange(next);
        }}
        onPointerMove={(event) => {
          if (!dragging) return;
          const next = pointFromEvent(event);
          if (next) onChange(next);
        }}
        onPointerUp={(event) => {
          if (!dragging) return;
          setDragging(false);
          const next = pointFromEvent(event);
          onCommit?.(next ?? value);
        }}
        onLostPointerCapture={() => setDragging(false)}
        onKeyDown={handleKey}
      >
        <span className="remix-mood-axis remix-mood-axis--left">{t("play.chill")}</span>
        <span className="remix-mood-axis remix-mood-axis--right">{t("play.hype")}</span>
        <span className="remix-mood-axis remix-mood-axis--top">{t("play.bright")}</span>
        <span className="remix-mood-axis remix-mood-axis--bottom">{t("play.dark")}</span>
        <span aria-hidden="true" className="remix-mood-cross" />
        <span aria-hidden="true" className="remix-mood-thumb" style={{ left, top }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Surprise me (#2946).

export function SurpriseMeButton({
  locked,
  onRoll,
}: {
  locked: boolean;
  onRoll(): void;
}) {
  const t = useTranslations("Remix");
  return (
    <button type="button" disabled={locked} className="remix-surprise-roll" onClick={onRoll}>
      <span aria-hidden="true" className="remix-surprise-die">
        ⚄
      </span>
      <span>
        {t("play.surprise")}<span className="remix-surprise-word">{" "}{t("play.me")}</span>
      </span>
    </button>
  );
}

/** The latest roll in words, and earlier rolls to go back to. */
export function SurpriseHistory({
  history,
  locked,
  onReturn,
}: {
  history: readonly SurpriseRoll[];
  locked: boolean;
  onReturn(roll: SurpriseRoll): void;
}) {
  const t = useTranslations("Remix");
  const [latest, ...earlier] = history;
  return (
    <div className="remix-surprise">
      <div aria-live="polite" className="remix-surprise-latest">
        {latest
          ? t("play.rolled", { surpriseLabel: surpriseLabel(latest) })
          : t("play.surpriseHint")}
      </div>
      {earlier.length > 0 && (
        <details className="remix-surprise-history">
          <summary>{t("play.earlier", { count: earlier.length })}</summary>
          <ul>
            {earlier.map((roll, index) => (
              <li key={`${surpriseLabel(roll)}-${index}`}>
                <button
                  type="button"
                  disabled={locked}
                  className="remix-surprise-return"
                  onClick={() => onReturn(roll)}
                >
                  {surpriseLabel(roll)}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The view.

export type RemixPlayViewProps = {
  peaks: number[] | null;
  durationSec: number | null;
  getPositionSec: () => number | null;
  status: "idle" | "loading" | "playing";
  onToggle(): void;
  onSeek(sec: number): void;
  activeVibeId: RemixVibeId | null;
  suggestedVibeId: RemixVibeId | null;
  auditioningVibeId: RemixVibeId | null;
  onAuditionVibe(vibeId: RemixVibeId | null, canStart: boolean): void;
  onApplyVibe(vibeId: RemixVibeId): void;
  mood: MoodPoint;
  onMoodChange(point: MoodPoint): void;
  surpriseHistory: readonly SurpriseRoll[];
  onSurprise(): void;
  onReturnToRoll(roll: SurpriseRoll): void;
  holdOriginal: Omit<HoldOriginalButtonProps, "className">;
  onOpenStudio(): void;
  /** "Make a draft" and the credit meter, from the editor. */
  primary: ReactNode;
  /** Describe it (#2948), from the editor. */
  describe?: ReactNode;
  locked: boolean;
};

export function RemixPlayView(props: RemixPlayViewProps) {
  const t = useTranslations("Remix");
  const playing = props.status === "playing";
  const playLabel =
    props.status === "loading"
      ? t("loading")
      : playing
        ? t("pause")
        : !props.activeVibeId && props.suggestedVibeId
          ? t("play.playSuggested")
          : t("playWord");
  return (
    <section className="remix-play" aria-label={t("playWord")}>
      <div className="remix-play-stage">
        <PlayWaveform
          peaks={props.peaks}
          durationSec={props.durationSec}
          getPositionSec={props.getPositionSec}
          playing={playing}
          onSeek={props.onSeek}
        />
      </div>
      <div className="remix-play-transport">
          <button
            type="button"
            className={`remix-play-toggle ${playing ? "is-playing" : ""}`}
            aria-label={playLabel}
            title={playLabel}
            disabled={props.status === "loading"}
            onClick={props.onToggle}
          >
            <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
          </button>
          <HoldOriginalButton {...props.holdOriginal} />
          <SurpriseMeButton locked={props.locked} onRoll={props.onSurprise} />
      </div>

      <div className="remix-play-body">
        <div className="remix-play-vibes-wrap">
          <h2 className="remix-play-heading">{t("play.pick")}</h2>
          <p className="remix-play-hint">
            <span className="remix-play-hint-pointer">
              {t("play.hoverHint")}
            </span>
            <span className="remix-play-hint-touch">{t("play.tapHint")}</span>
          </p>
          <VibeCards
            activeVibeId={props.activeVibeId}
            suggestedVibeId={props.suggestedVibeId}
            auditioningVibeId={props.auditioningVibeId}
            locked={props.locked}
            onAudition={(vibeId, canStart) => props.onAuditionVibe(vibeId, canStart ?? false)}
            onApply={props.onApplyVibe}
          />
          <SurpriseHistory
            history={props.surpriseHistory}
            locked={props.locked}
            onReturn={props.onReturnToRoll}
          />
          {props.describe}
        </div>
        <div className="remix-play-side">
          <MoodPad value={props.mood} locked={props.locked} onChange={props.onMoodChange} />
          <div className="remix-play-primary">{props.primary}</div>
          <button type="button" className="remix-play-open-studio" onClick={props.onOpenStudio}>
            {t("play.moreControl")}
          </button>
        </div>
      </div>
    </section>
  );
}
