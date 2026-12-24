"use client";

import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import type { MessageKey, Translator } from "../../i18n/translator";

/*
 * Home v3 Tuner — the genre/mood filter and the one-tap vibe session in one
 * panel. Replaces the old chip row and the separate "Vibe session" strip.
 *
 * - The greeting is computed after hydration so server and first client
 *   render agree ("Tune your home"), then it switches to the listener's
 *   local time.
 * - The energy meter is decorative (aria-hidden); its readable caption states
 *   the active filter's energy.
 * - The deck action is always real: "Go to your AI DJ" opens the AI DJ page
 *   (#2746) for the all filter; any other filter starts a vibe session via `onStartSession`.
 */

export type TunerFilter = {
  id: string;
  label: string;
  kind: "all" | "genre" | "mood";
  energy?: "low" | "medium" | "high";
};

const ENERGY_LABEL: Record<"low" | "medium" | "high", MessageKey<"HomeTuner">> = {
  low: "energy.low",
  medium: "energy.medium",
  high: "energy.high",
};

const EQ_BARS = [0, 1, 2, 3, 4, 5, 6];

/**
 * Re-check the hour once a minute so a long-open tab keeps the right greeting;
 * paused while the tab is hidden, re-checked on return (#2436).
 */
function subscribeToClock(onChange: () => void): () => void {
  return registerVisibleInterval(onChange, 60_000);
}

function readLocalHour(): number {
  return new Date().getHours();
}

function readServerHour(): null {
  return null;
}

export function greetingForHour(hour: number, t: Translator<"HomeTuner">): string {
  if (hour >= 5 && hour < 12) return t("greeting.morning");
  if (hour >= 12 && hour < 18) return t("greeting.afternoon");
  if (hour >= 18 && hour < 23) return t("greeting.evening");
  return t("greeting.night");
}

export function HomeTuner({
  filters,
  activeId,
  onSelect,
  matchCount,
  starting,
  onStartSession,
}: {
  filters: TunerFilter[];
  activeId: string;
  onSelect: (id: string) => void;
  matchCount: number;
  starting: boolean;
  onStartSession: () => void;
}) {
  const t = useTranslations("HomeTuner");
  // Server snapshot is null, so SSR and hydration render "Tune your home";
  // the client then switches to the local-time greeting (no mismatch).
  const hour = useSyncExternalStore(subscribeToClock, readLocalHour, readServerHour);
  const greeting = hour === null ? t("title") : greetingForHour(hour, t);

  const active = filters.find((filter) => filter.id === activeId) ?? filters[0];
  const isAll = !active || active.kind === "all";
  const energy = isAll ? "medium" : active.energy ?? "medium";
  const allFilters = filters.filter((filter) => filter.kind === "all");
  const genreFilters = filters.filter((filter) => filter.kind === "genre");
  const moodFilters = filters.filter((filter) => filter.kind === "mood");

  const renderChip = (filter: TunerFilter) => {
    const selected = filter.id === activeId;
    return (
      <button
        key={filter.id}
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(filter.id)}
        className={`ng-chip ${selected ? "ng-chip--active" : ""}`}
      >
        {filter.label}
      </button>
    );
  };

  return (
    <section className="ng-tuner" aria-label={t("title")}>
      <div className="ng-tuner__intro">
        <span className="ng-kicker ng-kicker--primary">{t("kicker")}</span>
        <h2 className="ng-tuner__title">{greeting}</h2>
        <p className="ng-tuner__sub" aria-live="polite">
          {isAll
            ? t("hint")
            : t("matches", { matchCount, label: active.label })}
        </p>
      </div>

      <div className="ng-tuner__groups" role="group" aria-label={t("filterLabel")}>
        {allFilters.length + genreFilters.length > 0 ? (
          <div className="ng-tuner__row">
            <span className="ng-tuner__label">{t("genre")}</span>
            {/* "All" resets both groups; it leads the first row. */}
            <div className="ng-tuner__chips">{[...allFilters, ...genreFilters].map(renderChip)}</div>
          </div>
        ) : null}
        {moodFilters.length > 0 ? (
          <div className="ng-tuner__row">
            <span className="ng-tuner__label">{t("mood")}</span>
            <div className="ng-tuner__chips">{moodFilters.map(renderChip)}</div>
          </div>
        ) : null}
      </div>

      <div className="ng-tuner__deck">
        <div className="ng-tuner__meter">
          <div className="ng-tuner__eq" data-energy={energy} aria-hidden>
            {EQ_BARS.map((bar) => (
              <span key={bar} />
            ))}
          </div>
          <span className="ng-tuner__energy">{t("energyLine", { level: t(ENERGY_LABEL[energy]) })}</span>
        </div>
        {isAll ? (
          <Link href={AI_DJ_HREF} className="ng-btn ng-btn--glass ng-tuner__action">
            <span className="ms-icon" aria-hidden>auto_awesome</span>
            {t("goToDj")}
          </Link>
        ) : (
          <button
            type="button"
            className="ng-btn ng-btn--primary ng-tuner__action"
            onClick={onStartSession}
            disabled={starting}
          >
            <span className="ms-icon" data-fill="1" aria-hidden>
              {starting ? "hourglass_top" : "play_arrow"}
            </span>
            {starting ? t("starting") : t("start", { label: active.label })}
          </button>
        )}
      </div>
    </section>
  );
}
