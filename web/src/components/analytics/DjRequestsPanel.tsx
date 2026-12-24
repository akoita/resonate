"use client";

import Link from "next/link";
import type { ArtistDjRequestRow, ArtistDjRequests } from "../../shared/api/types";
import { activeLocale } from "../../i18n/format";

const ENERGY_LABEL: Record<NonNullable<ArtistDjRequestRow["energy"]>, string> = {
  low: "low energy",
  medium: "medium energy",
  high: "high energy",
};
const TEMPO_LABEL: Record<NonNullable<ArtistDjRequestRow["tempoBand"]>, string> = {
  slow: "slow tempo",
  mid: "mid tempo",
  fast: "fast tempo",
};

/** "Ambient / Lo-fi · Zen · low energy · slow tempo", "Vocals or instrumentals". */
export function djRequestLabel(row: ArtistDjRequestRow): string {
  const parts = [
    row.genreFamilyLabel,
    row.mood,
    row.energy ? ENERGY_LABEL[row.energy] : null,
    row.tempoBand ? TEMPO_LABEL[row.tempoBand] : null,
    row.vocals ? "vocals or instrumentals" : null,
  ].filter((part): part is string => Boolean(part));
  const label = parts.join(" · ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function times(count: number): string {
  return count === 1 ? "once" : `${count.toLocaleString(activeLocale())} times`;
}

/**
 * #2797: what listeners asked the AI DJ for while it played, across the whole
 * catalog. Only fixed choices are counted, never what anyone typed, and a
 * combination shows only when enough different listeners asked for it.
 */
export function DjRequestsPanel({ state }: { state?: ArtistDjRequests }) {
  if (!state) return null;
  const rows = state.status === "ready" ? state.rows : [];
  return (
    <section className="artist-action-cockpit scene-scout-status dj-requests" aria-labelledby="dj-requests-heading">
      <div className="artist-action-cockpit__header">
        <div>
          <p className="artist-action-cockpit__eyebrow">Scene Scout</p>
          <h2 id="dj-requests-heading">What listeners asked the DJ for</h2>
        </div>
        <Link className="scene-scout-status__help" href="/help/artist-analytics#dj-requests">
          What is counted
        </Link>
      </div>
      <p className="dj-requests__note">
        When listeners steer the AI DJ (slower, calmer, more energy) or ask it for something, the request is counted as a
        combination of fixed choices: genre family, mood, energy, tempo and vocals. Nothing a listener typed is kept or
        shown, and a combination appears only when at least {state.minimumListeners} different listeners asked for it in
        the last {state.windowDays} days.
      </p>
      {state.status === "unavailable" ? (
        <p className="dj-requests__empty">This view is not available right now. Your other analytics are unaffected.</p>
      ) : rows.length === 0 ? (
        <p className="dj-requests__empty">
          Not enough requests yet. Combinations appear once at least {state.minimumListeners} listeners have asked for the
          same thing.
        </p>
      ) : (
        <ul className="scene-scout-status__list">
          {rows.map((row) => (
            <li key={djRequestLabel(row)}>
              <strong>{djRequestLabel(row)}</strong>
              <span>
                {row.listeners.toLocaleString(activeLocale())} listeners asked
                {row.nothingFits > 0 ? `; nothing in the catalog fit ${times(row.nothingFits)}` : "; the catalog had tracks for it"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
