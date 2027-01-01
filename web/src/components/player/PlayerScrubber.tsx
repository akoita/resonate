"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { usePlayer } from "../../lib/playerContext";
import { usePlayerPosition } from "../../lib/playerPosition";

function formatTime(seconds: number) {
  if (isNaN(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** The player console's time and scrub track. Its own component, so the page does not re-render as the song moves. */
export function PlayerScrubber() {
  const t = useTranslations("PlayerPage");
  const { currentTrack, duration, segmentLoop, seek } = usePlayer();
  const { progress, currentTime } = usePlayerPosition();
  const [isDragging, setIsDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);
  const shownTime = isDragging ? (dragValue / 100) * duration : currentTime;

  const handleSeekStart = (e: React.PointerEvent<HTMLInputElement>) => {
    setIsDragging(true);
    setDragValue(progress);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextProgress = parseFloat(e.target.value);
    setDragValue(nextProgress);
    // Keyboard changes do not emit pointer-up, so commit them immediately.
    if (!isDragging) {
      seek(nextProgress);
    }
  };

  const handleSeekEnd = (e: React.PointerEvent<HTMLInputElement>) => {
    seek(dragValue);
    e.currentTarget.releasePointerCapture(e.pointerId);

    // Small delay to prevent jitter where the UI jumps back to old progress
    // before the audio engine reports the new time
    setTimeout(() => {
      setIsDragging(false);
    }, 200);
  };

  return (
    <div className="player-progress" style={{ marginBottom: "var(--space-2)" }}>
      <div className="studio-label" style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
        <span>{t("progress")}</span>
        {currentTrack ? (
          <span>{formatTime(shownTime)} / {formatTime(duration)}</span>
        ) : null}
      </div>
      {/* The A–B marker sits on the scrub track itself, so the highlight reads against the playhead. */}
      <div className="player-range-wrap">
        {segmentLoop && duration > 0 && <div className="segment-timeline" aria-label={t("loopRange", { start: segmentLoop.start.toFixed(1), end: segmentLoop.end.toFixed(1) })}><span style={{ marginLeft: `${segmentLoop.start / duration * 100}%`, width: `${(segmentLoop.end - segmentLoop.start) / duration * 100}%` }} /></div>}
        <input
          className="player-range"
          type="range"
          min="0"
          max="100"
          step="0.1"
          value={currentTrack ? (isDragging ? dragValue : (progress || 0)) : 0}
          disabled={!currentTrack}
          onPointerDown={handleSeekStart}
          onChange={handleSeekChange}
          onPointerUp={handleSeekEnd}
          aria-label={t("position")}
          aria-valuetext={`${formatTime(shownTime)} of ${formatTime(duration)}`}
        />
      </div>
    </div>
  );
}

/** The hairline along the bottom edge in the immersive view. */
export function ImmersiveProgress() {
  const { progress } = usePlayerPosition();
  return (
    <div className="immersive-progress" aria-hidden="true">
      <span style={{ transform: `scaleX(${Math.max(0, Math.min(100, progress || 0)) / 100})` }} />
    </div>
  );
}
