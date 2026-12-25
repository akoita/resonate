"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { usePlayer } from "../../lib/playerContext";
import type { LocalTrack } from "../../lib/localLibrary";
import { Button } from "../ui/Button";
import { useFocusContainment } from "../ui/useFocusContainment";
import { useToast } from "../ui/Toast";

const MAX_REPEATS = 99;


/**
 * "Set repeats…" from any track menu. The Loop and Repeat panel only reaches
 * the track that is playing; this sets additional repeats for any track. A
 * track that is not playing keeps its count until it next starts, then the
 * count runs exactly like one set from the panel.
 *
 * Given several tracks (a multi-selection), the same count is set on each.
 */
export function TrackRepeatsDialog({ tracks: input, onClose }: { tracks: LocalTrack | LocalTrack[] | null; onClose: () => void }) {
  const t = useTranslations("Repeats");
  const tLabels = useTranslations("Labels");
  const tErrorDetails = useTranslations("ErrorDetails");
  const { currentTrack, finiteRepeat, setTrackRepeats, trackRepeatsFor } = usePlayer();
  const { addToast } = useToast();
  const [value, setValue] = useState("1");
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = useId().replace(/:/g, "");
  const tracks = useMemo(() => (input === null ? [] : Array.isArray(input) ? input : [input]), [input]);
  const track = tracks[0] ?? null;
  const many = tracks.length > 1;
  const isPlaying = (candidate: LocalTrack) => !!currentTrack && (currentTrack.id === candidate.id
    || (!!candidate.catalogTrackId && currentTrack.catalogTrackId === candidate.catalogTrackId));
  const counts = tracks.map((candidate) => trackRepeatsFor(candidate));
  // One shared count to show and seed; mixed counts show none.
  const existing = counts.length > 0 && counts.every((count) => count === counts[0]) ? counts[0] : 0;
  const anySet = counts.some((count) => count > 0);
  const isCurrent = tracks.some(isPlaying);

  useEffect(() => {
    if (tracks.length === 0) return;
    setValue(String(existing || 1));
    setError("");
    // Seed only when the dialog opens for a track, not on every countdown tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  useFocusContainment({ active: tracks.length > 0, containerRef: dialogRef, initialFocusRef: inputRef, onEscape: onClose });

  if (!track) return null;

  const parsed = Number(value);
  const valid = value !== "" && Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_REPEATS;
  const step = (delta: number) => {
    const base = Number.isSafeInteger(parsed) ? parsed : 1;
    setValue(String(Math.min(MAX_REPEATS, Math.max(1, base + delta))));
    setError("");
  };

  const apply = (count: number) => {
    const applied = tracks.filter((candidate) => setTrackRepeats(candidate, count));
    if (applied.length === 0) {
      setError(t("enterRange", { max: MAX_REPEATS }));
      return;
    }
    const subject = many ? tLabels("count.tracks", { count: applied.length }) : track.title;
    addToast(count === 0
      ? { type: "info", title: t("cancelled"), message: subject }
      : {
        type: "success",
        title: t("added", { count }),
        message: many
          ? isCurrent
            ? t("manyFromNow", { subject })
            : t("manyNextTime", { subject })
          : isCurrent ? t("oneFromNow", { title: track.title }) : t("oneNextTime", { title: track.title }),
      });
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) {
      setError(t("enterRange", { max: MAX_REPEATS }));
      return;
    }
    apply(parsed);
  };

  const queueRepeatOn = !isCurrent && finiteRepeat?.target === "queue";

  return (
    <div className="playlist-modal-overlay" style={{ zIndex: 2000 }} onClick={onClose}>
      <div
        className="playlist-modal redesigned"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        aria-describedby={`${ids}-desc`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: "400px" }}
      >
        <form onSubmit={submit}>
          <div className="playlist-modal-header" style={{ paddingBottom: "16px" }}>
            <h3 id={`${ids}-title`} style={{ fontSize: "20px" }}>{many ? t("setMany", { count: tracks.length }) : t("set")}</h3>
            <p id={`${ids}-desc`} className="text-sm text-white/50 mt-1">
              {many
                ? t("sameCount", { playing: isCurrent ? "yes" : "no" })
                : <>{track.title}{track.artist ? ` · ${track.artist}` : ""}.{" "}
                  {isCurrent ? t("startsNow") : t("startsNext")}</>}
            </p>
          </div>
          <div style={{ padding: "24px 32px" }}>
            <label htmlFor={`${ids}-count`} className="text-sm text-white/70">{t("additional")}</label>
            <div className="track-repeats-stepper">
              <button type="button" className="track-repeats-step" aria-label={t("decrease")} disabled={valid && parsed <= 1} onClick={() => step(-1)}>−</button>
              <input
                ref={inputRef}
                id={`${ids}-count`}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_REPEATS}
                step={1}
                value={value}
                onChange={(e) => { setValue(e.target.value); setError(""); }}
                className="playlist-search-input track-repeats-input"
              />
              <button type="button" className="track-repeats-step" aria-label={t("increase")} disabled={valid && parsed >= MAX_REPEATS} onClick={() => step(1)}>+</button>
            </div>
            {!many && existing > 0 && (
              <p className="text-sm text-white/50 mt-2" role="status">
                {isCurrent ? t("leftNow", { count: existing }) : t("alreadySet", { count: existing })}
              </p>
            )}
            {many && anySet && (
              <p className="text-sm text-white/50 mt-2" role="status">
                {t("replaces", { count: counts.filter((count) => count > 0).length })}
              </p>
            )}
            {queueRepeatOn && (
              <p className="text-sm text-white/50 mt-2">{t("queueRepeatOn")}</p>
            )}
            {error && <p className="text-sm mt-2" style={{ color: "var(--color-error, #f87171)" }} role="alert">{error}</p>}
          </div>
          <div className="playlist-modal-footer flex gap-3">
            {anySet
              ? <Button type="button" variant="ghost" onClick={() => apply(0)} className="flex-1">{t("cancel")}</Button>
              : <Button type="button" variant="ghost" onClick={onClose} className="flex-1">{tErrorDetails("close")}</Button>}
            <Button type="submit" className="flex-1" style={{ background: "var(--color-accent)", color: "var(--r-on-primary)", border: "none" }}>
              {anySet ? t("updateShort") : t("set")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
