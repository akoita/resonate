"use client";

import { useCallback, useEffect, useState } from "react";
import { getCurrentFocusSession, stopFocusSession, type AssistantFocusSession } from "../../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { usePlayer } from "../../lib/playerContext";
import { registerVisibleInterval } from "../../lib/visibleInterval";

// A focus session lasts 10 minutes or more, so a slow poll is enough; it
// pauses while the tab is hidden and catches up when it returns.
const FOCUS_POLL_MS = 30_000;

const ENERGY_LABELS: Record<NonNullable<AssistantFocusSession["energy"]>, string> = {
  low: "Low energy",
  medium: "Medium energy",
  high: "High energy",
};

/** Whole minutes left, from the end time, so the banner counts down between polls. */
export function minutesLeft(session: AssistantFocusSession, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(session.endsAt) - now) / 60_000));
}

/** "30 min · Instrumental · Low energy" */
export function focusChoicesLabel(session: AssistantFocusSession) {
  const parts = [`${session.minutes} min`, session.vocals ? "With vocals" : "Instrumental"];
  if (session.energy) parts.push(ENERGY_LABELS[session.energy]);
  return parts.join(" · ");
}

/** "Artists in this set: A, B and 3 more." */
export function focusArtistsLine(session: AssistantFocusSession) {
  const names = session.artists.map((artist) => artist.name);
  if (names.length === 0) return "";
  const shown = names.slice(0, 3).join(", ");
  return `Artists in this set: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ""}.`;
}

/**
 * Shows a focus session an assistant started (#2824) above the player bar,
 * with the time left and Stop. The play itself is confirmed in the usual
 * assistant playback prompt; this banner never starts sound.
 */
export default function FocusSessionBanner() {
  const { status, token, sessionChecked } = useAuth();
  const { addToast } = useToast();
  const { stop } = usePlayer();
  const [session, setSession] = useState<AssistantFocusSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const { session: current } = await getCurrentFocusSession(token);
      setSession(current);
      setNow(Date.now());
    } catch {
      // A failed poll keeps what is shown; the next one tries again.
    }
  }, [token]);

  useEffect(() => {
    if (!sessionChecked || status !== "authenticated" || !token) {
      setSession(null);
      return;
    }
    void refresh();
    return registerVisibleInterval(() => void refresh(), FOCUS_POLL_MS);
  }, [refresh, sessionChecked, status, token]);

  const onStop = useCallback(async () => {
    if (!token || !session) return;
    setStopping(true);
    try {
      const { session: ended } = await stopFocusSession(token, session.id);
      if (session.state === "playing") stop();
      setSession(ended);
      addToast({ type: "info", title: "Focus session ended", message: focusArtistsLine(ended) || "Nothing more will play from it." });
    } catch {
      addToast({ type: "error", title: "Could not end the focus session", message: "Try again in a moment." });
    } finally {
      setStopping(false);
    }
  }, [addToast, session, stop, token]);

  if (!session || (session.state !== "playing" && session.state !== "waiting_for_listener")) return null;
  const left = minutesLeft(session, now);
  if (session.state === "playing" && left === 0) return null;

  return (
    <aside className="focus-banner" aria-label="Focus session" data-testid="focus-banner">
      <span className="focus-banner__dot" aria-hidden="true" />
      <div className="focus-banner__text" role="status">
        <strong>Focus session</strong>
        <span>
          {session.state === "waiting_for_listener"
            ? `Waiting for you to confirm · ${focusChoicesLabel(session)}`
            : `${left} min left · ${focusChoicesLabel(session)}`}
        </span>
      </div>
      <button type="button" className="focus-banner__stop" onClick={onStop} disabled={stopping}>
        {stopping ? "Stopping…" : "Stop"}
      </button>
    </aside>
  );
}
