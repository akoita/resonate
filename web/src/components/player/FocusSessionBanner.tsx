"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getCurrentFocusSession, stopFocusSession, type AssistantFocusSession } from "../../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { usePlayer } from "../../lib/playerContext";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import type { Translator } from "../../i18n/translator";
import type { MessageKey } from "../../i18n/translator";

// A focus session lasts 10 minutes or more, so a slow poll is enough; it
// pauses while the tab is hidden and catches up when it returns.
const FOCUS_POLL_MS = 30_000;
// While the play prompt is open the answer is seconds away: the banner must not
// keep saying "Waiting for you to confirm" after Play or Decline.
const FOCUS_WAITING_POLL_MS = 3_000;
// A prompt nobody answers must not be polled fast for the whole session.
const FOCUS_WAITING_FAST_FOR_MS = 2 * 60_000;

const ENERGY_LABELS: Record<NonNullable<AssistantFocusSession["energy"]>, MessageKey<"FocusSession">> = {
  low: "low",
  medium: "medium",
  high: "high",
};

/** Whole minutes left, from the end time, so the banner counts down between polls. */
export function minutesLeft(session: AssistantFocusSession, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(session.endsAt) - now) / 60_000));
}

/** "30 min · Instrumental · Low energy" */
export function focusChoicesLabel(session: AssistantFocusSession, t: Translator<"FocusSession">) {
  const parts = [`${session.minutes} min`, session.vocals ? t("vocals") : t("instrumental")];
  if (session.energy) parts.push(t(ENERGY_LABELS[session.energy]));
  return parts.join(" · ");
}

/** "Artists in this set: A, B and 3 more." */
export function focusArtistsLine(session: AssistantFocusSession, t: Translator<"FocusSession">) {
  const names = session.artists.map((artist) => artist.name);
  if (names.length === 0) return "";
  const shown = names.slice(0, 3).join(", ");
  return t("artists", { shown, more: Math.max(0, names.length - 3) });
}

/**
 * Shows a focus session an assistant started (#2824) above the player bar,
 * with the time left and Stop. The play itself is confirmed in the usual
 * assistant playback prompt; this banner never starts sound.
 */
export default function FocusSessionBanner() {
  const t = useTranslations("FocusSession");
  const { status, token, sessionChecked } = useAuth();
  const { addToast } = useToast();
  const { stop } = usePlayer();
  const [session, setSession] = useState<AssistantFocusSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState(false);

  const waiting =
    session?.state === "waiting_for_listener" && now - Date.parse(session.startedAt) < FOCUS_WAITING_FAST_FOR_MS;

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
    return registerVisibleInterval(() => void refresh(), waiting ? FOCUS_WAITING_POLL_MS : FOCUS_POLL_MS);
  }, [refresh, sessionChecked, status, token, waiting]);

  const onStop = useCallback(async () => {
    if (!token || !session) return;
    setStopping(true);
    try {
      const { session: ended } = await stopFocusSession(token, session.id);
      if (session.state === "playing") stop();
      setSession(ended);
      addToast({ type: "info", title: t("ended"), message: focusArtistsLine(ended, t) || t("endedBody") });
    } catch {
      addToast({ type: "error", title: t("endFailed"), message: t("tryAgain") });
    } finally {
      setStopping(false);
    }
  }, [addToast, session, stop, token, t]);

  if (!session || (session.state !== "playing" && session.state !== "waiting_for_listener")) return null;
  const left = minutesLeft(session, now);
  if (session.state === "playing" && left === 0) return null;

  return (
    <aside className="focus-banner" aria-label={t("title")} data-testid="focus-banner">
      <span className="focus-banner__dot" aria-hidden="true" />
      <div className="focus-banner__text" role="status">
        <strong>{t("title")}</strong>
        <span>
          {session.state === "waiting_for_listener"
            ? t("waiting", { focusChoicesLabel: focusChoicesLabel(session, t) })
            : t("left", { left, focusChoicesLabel: focusChoicesLabel(session, t) })}
        </span>
      </div>
      <button type="button" className="focus-banner__stop" onClick={onStop} disabled={stopping}>
        {stopping ? t("stopping") : t("stop")}
      </button>
    </aside>
  );
}
