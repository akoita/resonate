"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ArtistDjRequestRow, ArtistDjRequests } from "../../shared/api/types";
import type { Translator } from "../../i18n/translator";

const ENERGY_LABEL: Record<NonNullable<ArtistDjRequestRow["energy"]>, Parameters<Translator<"ArtistAnalytics">>[0]> = {
  low: "dj.energy.low",
  medium: "dj.energy.medium",
  high: "dj.energy.high",
};
const TEMPO_LABEL: Record<NonNullable<ArtistDjRequestRow["tempoBand"]>, Parameters<Translator<"ArtistAnalytics">>[0]> = {
  slow: "dj.tempo.slow",
  mid: "dj.tempo.mid",
  fast: "dj.tempo.fast",
};

/** "Ambient / Lo-fi · Zen · low energy · slow tempo", "Vocals or instrumentals". */
export function djRequestLabel(row: ArtistDjRequestRow, t: Translator<"ArtistAnalytics">): string {
  const parts = [
    row.genreFamilyLabel,
    row.mood,
    row.energy ? t(ENERGY_LABEL[row.energy]) : null,
    row.tempoBand ? t(TEMPO_LABEL[row.tempoBand]) : null,
    row.vocals ? t("dj.vocals") : null,
  ].filter((part): part is string => Boolean(part));
  const label = parts.join(" · ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}


/**
 * #2797: what listeners asked the AI DJ for while it played, across the whole
 * catalog. Only fixed choices are counted, never what anyone typed, and a
 * combination shows only when enough different listeners asked for it.
 */
export function DjRequestsPanel({ state }: { state?: ArtistDjRequests }) {
  const t = useTranslations("ArtistAnalytics");
  if (!state) return null;
  const rows = state.status === "ready" ? state.rows : [];
  return (
    <section className="artist-action-cockpit scene-scout-status dj-requests" aria-labelledby="dj-requests-heading">
      <div className="artist-action-cockpit__header">
        <div>
          <p className="artist-action-cockpit__eyebrow">{t("scout.title")}</p>
          <h2 id="dj-requests-heading">{t("dj.title")}</h2>
        </div>
        <Link className="scene-scout-status__help" href="/help/artist-analytics#dj-requests">
          {t("dj.counted")}
        </Link>
      </div>
      <p className="dj-requests__note">
        {t("dj.note", { minimumListeners: state.minimumListeners, windowDays: state.windowDays })}
      </p>
      {state.status === "unavailable" ? (
        <p className="dj-requests__empty">{t("dj.unavailable")}</p>
      ) : rows.length === 0 ? (
        <p className="dj-requests__empty">
          {t("dj.notEnough", { minimumListeners: state.minimumListeners })}
        </p>
      ) : (
        <ul className="scene-scout-status__list">
          {rows.map((row) => (
            <li key={djRequestLabel(row, t)}>
              <strong>{djRequestLabel(row, t)}</strong>
              <span>
                {t("dj.asked", { listeners: row.listeners, misses: row.nothingFits })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
