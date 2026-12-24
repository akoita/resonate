"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type SyntheticEvent } from "react";
import { askDj, previewTasteEdits, type AskDjAnswerLine, type AskDjResponse, type ProposedTasteEdit } from "../../lib/api";
import { recordProductAnalytics, type ProductAnalyticsPayload } from "../../lib/productAnalytics";
import { createSessionPlaylist } from "../../lib/playlistStore";
import { SPEECH_ERROR_KEYS } from "../../lib/speechInput";
import { formatDate } from "../../i18n/format";
import { trackAboutSourceLabel } from "../../lib/trackAbout";
import TasteEditSection from "../settings/TasteEditSection";
import { useToast } from "../ui/Toast";
import { useSpeechInput } from "./useSpeechInput";

/** Longest sentence the server reads. */
export const ASK_DJ_MAX_LENGTH = 200;

export type AskDjReply =
  | { kind: "answer"; lines: AskDjAnswerLine[] }
  | { kind: "note"; text: string; href?: { label: string; to: string } }
  | { kind: "playlist"; status: "confirm" | "saving" | "saved" | "error"; message?: string; playlistId?: string }
  | { kind: "remember"; proposal: { key: string; items: ProposedTasteEdit[] } };

type Props = {
  token: string | null;
  /** The live DJ session, when there is one. */
  sessionId: string | null;
  /** Catalog id of the track playing now. */
  currentTrackId: string | null;
  /** Start or update a session from the sentence; absent shows a link to the AI DJ. */
  onStart?: (text: string) => void;
  /** Steer the live session; absent shows a link to the AI DJ. */
  onSteer?: (text: string) => void;
  /** The session's tracks, for "make a playlist from this session". */
  sessionTrackIds?: readonly string[];
  /** Where the box sits, for analytics. */
  surface: "ai_dj" | "now_playing";
  /** Outside the AI DJ page: carry a start or steer sentence there. */
  onHandOff?: (intent: "start" | "steer", text: string) => void;
  /**
   * Now Playing: a closed "Ask the DJ" row, like About this track, so the console stays
   * about the music. Opening it is remembered on this device.
   */
  collapsible?: boolean;
  className?: string;
};

/** This device remembers an opened Now Playing box (`collapsible`). */
export const ASK_DJ_OPEN_KEY = "resonate.askDj.open.v1";
/** Set once the listener has read the microphone notice and chosen to use it. */
export const ASK_DJ_VOICE_NOTICE_KEY = "resonate.askDj.voiceNotice.v1";

function readFlag(key: string): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean) {
  try {
    if (on) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode or storage off: the choice lasts for this page only.
  }
}

/**
 * What an "Ask the DJ" sentence is counted as (#2773, #2776): labels, flags and the playing
 * track only. The sentence itself never goes into analytics; the server also drops any free
 * text from this event.
 */
export function askDjAnalyticsPayload(
  response: AskDjResponse,
  context: { surface: "ai_dj" | "now_playing"; currentTrackId?: string | null },
): ProductAnalyticsPayload {
  return {
    surface: context.surface,
    ...(context.currentTrackId ? { trackId: context.currentTrackId } : {}),
    intent: response.intent,
    routedBy: response.routedBy,
    ...(response.routeOutcome ? { routeOutcome: response.routeOutcome } : {}),
    topics: response.topics,
    answered: Boolean(response.answer?.length),
    ...(typeof response.grounded === "boolean" ? { grounded: response.grounded } : {}),
  };
}

/**
 * "Ask the DJ" (#2773): one box for asking about what is playing, steering or
 * starting a session, saving the session as a playlist, or a lasting taste
 * edit (confirmed first). Answers use only grounded facts and show where each
 * comes from. The sentence is cleared once sent and never kept.
 */
export function AskDjBox({
  token,
  sessionId,
  currentTrackId,
  onStart,
  onSteer,
  sessionTrackIds = [],
  surface,
  onHandOff,
  collapsible = false,
  className = "",
}: Props) {
  const t = useTranslations("Dj");
  const locale = useLocale();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<AskDjReply | null>(null);
  const inputId = useId();
  const hintId = useId();
  const voiceHintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();
  // #2774: optional voice input; heard words fill the box for the listener to check and send.
  const voice = useSpeechInput({
    maxLength: ASK_DJ_MAX_LENGTH,
    // Ask the DJ reads English only, whatever the page's language.
    lang: "en",
    onText: setText,
    onEnd: () => inputRef.current?.focus(),
  });

  // Read after mount so the server render and the first client render match.
  useEffect(() => {
    if (collapsible && readFlag(ASK_DJ_OPEN_KEY)) setOpen(true);
  }, [collapsible]);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const nowOpen = event.currentTarget.open;
    if (nowOpen === open) return;
    setOpen(nowOpen);
    writeFlag(ASK_DJ_OPEN_KEY, nowOpen);
    if (nowOpen) requestAnimationFrame(() => inputRef.current?.focus());
    else if (voice.listening) voice.cancel();
  };

  const onMic = () => {
    if (voice.listening) {
      voice.stop();
      return;
    }
    // The first time, say where the voice goes before anything listens.
    if (!readFlag(ASK_DJ_VOICE_NOTICE_KEY)) {
      setVoiceNotice(true);
      return;
    }
    voice.start();
  };

  const acceptVoiceNotice = () => {
    writeFlag(ASK_DJ_VOICE_NOTICE_KEY, true);
    setVoiceNotice(false);
    voice.start();
  };

  // Escape stops listening wherever focus is in the box (the input or the mic button).
  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Escape" && voice.listening) {
      event.preventDefault();
      voice.stop();
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sentence = text.trim();
    if (!sentence || busy) return;
    // The sentence is on its way: a late result must not refill the box.
    if (voice.listening) voice.cancel();
    if (!token) {
      setReply({ kind: "note", text: t("ask.signIn") });
      return;
    }
    setBusy(true);
    setText("");
    try {
      const response = await askDj(token, { text: sentence, sessionId, currentTrackId });
      void recordProductAnalytics(token, "agent.ask_dj", {
        source: "ask_dj",
        subjectType: "agent_session",
        subjectId: sessionId ?? undefined,
        payload: askDjAnalyticsPayload(response, { surface, currentTrackId }),
      });
      switch (response.intent) {
        case "ask":
          setReply({ kind: "answer", lines: response.answer ?? [] });
          break;
        case "steer":
          if (onSteer) {
            setReply(null);
            onSteer(sentence);
          } else if (onHandOff) {
            onHandOff("steer", sentence);
          } else {
            setReply({ kind: "note", text: t("ask.steerNeedsSession"), href: { label: t("ask.openDj"), to: "/dj" } });
          }
          break;
        case "start":
          if (onStart) {
            onStart(sentence);
            setReply({ kind: "note", text: t("ask.putInBox", { live: sessionId ? "yes" : "no" }) });
          } else if (onHandOff) {
            onHandOff("start", sentence);
          } else {
            setReply({ kind: "note", text: t("ask.startOnPage"), href: { label: t("ask.openDj"), to: "/dj" } });
          }
          break;
        case "playlist":
          setReply(sessionTrackIds.length > 0
            ? { kind: "playlist", status: "confirm" }
            : { kind: "note", text: t("ask.nothingToSave") });
          break;
        case "remember": {
          const preview = await previewTasteEdits(token, sentence);
          setReply(preview.items.length > 0
            ? { kind: "remember", proposal: { key: `${Date.now()}`, items: preview.items } }
            : { kind: "note", text: t("ask.noTaste") });
          break;
        }
        default:
          setReply({ kind: "note", text: t("ask.unclear") });
      }
    } catch {
      setReply({ kind: "note", text: t("ask.failed") });
    } finally {
      setBusy(false);
    }
  };

  const savePlaylist = async () => {
    setReply({ kind: "playlist", status: "saving" });
    try {
      const name = t("ask.playlistName", {
        date: formatDate(new Date(), { year: "numeric", month: "numeric", day: "numeric" }, locale),
      });
      const playlist = await createSessionPlaylist(name, sessionTrackIds);
      setReply({ kind: "playlist", status: "saved", playlistId: playlist.id });
    } catch (error) {
      setReply({
        kind: "playlist",
        status: "error",
        message: error instanceof Error && error.message ? error.message : t("ask.saveFailed"),
      });
    }
  };

  const voiceStatus = voice.listening
    ? t("ask.listening")
    : voice.error
      ? t(SPEECH_ERROR_KEYS[voice.error])
      : "";

  const form = (
    <form className="ask-dj__form" onSubmit={(event) => void submit(event)} onKeyDown={onFormKeyDown}>
      {collapsible ? null : (
        <label className="ask-dj__label" htmlFor={inputId}>
          {t("ask.label")}
        </label>
      )}
      <div className="ask-dj__row">
        <input
          ref={inputRef}
          id={inputId}
          className="ask-dj__input"
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={ASK_DJ_MAX_LENGTH}
          placeholder={t("ask.placeholder")}
          autoComplete="off"
          enterKeyHint="send"
          aria-label={collapsible ? t("ask.label") : undefined}
          aria-describedby={hintId}
          disabled={busy}
        />
        {voice.supported ? (
          <button
            type="button"
            className="ask-dj__mic"
            aria-pressed={voice.listening}
            aria-label={t("ask.voice")}
            aria-describedby={voiceHintId}
            title={t(voice.listening ? "ask.voiceStop" : "ask.voiceStart")}
            onClick={onMic}
            disabled={busy}
          >
            <MicIcon />
          </button>
        ) : null}
        <button type="submit" className="ask-dj__send" disabled={busy || text.trim().length === 0} aria-busy={busy}>
          {t(busy ? "ask.sending" : "ask.send")}
        </button>
      </div>
      <p id={hintId} className="ask-dj__hint">
        {t("ask.hint")}
      </p>
      {voice.supported && voiceNotice ? (
        <div className="ask-dj__voice-notice">
          <p className="ask-dj__hint">{t("ask.voiceNotice")}</p>
          <div className="ask-dj__actions">
            <button type="button" className="ask-dj__secondary" onClick={acceptVoiceNotice}>
              {t("ask.voiceAccept")}
            </button>
            <button type="button" className="ask-dj__link" onClick={() => setVoiceNotice(false)}>
              {t("ask.notNow")}
            </button>
          </div>
        </div>
      ) : null}
      {voice.supported ? (
        <p id={voiceHintId} className="ask-dj__hint ask-dj__hint--voice" role="status">
          {voiceStatus}
        </p>
      ) : null}
    </form>
  );

  const replyView = (
    <AskDjReplyView
      reply={reply}
      token={token}
      trackCount={sessionTrackIds.length}
      onSave={() => void savePlaylist()}
      onDismiss={() => setReply(null)}
      addToast={addToast}
    />
  );

  if (collapsible) {
    return (
      <details
        className={`ask-dj ask-dj--collapsible ${className}`.trim()}
        data-testid="ask-dj"
        open={open}
        onToggle={onToggle}
      >
        <summary className="ask-dj__summary">
          <ChatIcon />
          <span>{t("ask.label")}</span>
        </summary>
        <div className="ask-dj__body">
          {form}
          {replyView}
        </div>
      </details>
    );
  }

  return (
    <div className={`ask-dj ${className}`.trim()} data-testid="ask-dj">
      {form}
      {replyView}
    </div>
  );
}

export function AskDjReplyView({
  reply,
  token,
  trackCount,
  onSave,
  onDismiss,
  addToast,
}: {
  reply: AskDjReply | null;
  token: string | null;
  trackCount: number;
  onSave: () => void;
  onDismiss: () => void;
  addToast: Parameters<typeof TasteEditSection>[0]["addToast"];
}) {
  const t = useTranslations("Dj");
  const tAbout = useTranslations("TrackAbout");
  return (
    <div className="ask-dj__reply" role="status" aria-live="polite">
      {reply?.kind === "answer" ? (
        <ul className="ask-dj__answer">
          {reply.lines.map((line, index) => (
            <li key={index}>
              <span>{line.text}</span>
              {line.source ? <span className="ask-dj__source">{trackAboutSourceLabel(line.source, tAbout)}</span> : null}
            </li>
          ))}
        </ul>
      ) : reply?.kind === "note" ? (
        <p className="ask-dj__note">
          {reply.text}
          {reply.href ? <> <Link href={reply.href.to}>{reply.href.label}</Link></> : null}
        </p>
      ) : reply?.kind === "playlist" ? (
        reply.status === "saved" ? (
          <p className="ask-dj__note">
            {t("ask.saved")}{" "}
            {reply.playlistId ? <Link href={`/playlist/${encodeURIComponent(reply.playlistId)}`}>{t("ask.openIt")}</Link> : null}
          </p>
        ) : reply.status === "error" ? (
          <p className="ask-dj__note">{reply.message}</p>
        ) : (
          <div className="ask-dj__confirm">
            <p className="ask-dj__note">
              {t("ask.confirmSave", { count: trackCount })}
            </p>
            <div className="ask-dj__actions">
              <button type="button" className="ask-dj__send" onClick={onSave} disabled={reply.status === "saving"}>
                {t(reply.status === "saving" ? "ask.saving" : "ask.savePlaylist")}
              </button>
              <button type="button" className="ask-dj__secondary" onClick={onDismiss} disabled={reply.status === "saving"}>
                {t("ask.notNow")}
              </button>
            </div>
          </div>
        )
      ) : reply?.kind === "remember" ? (
        <div className="ask-dj__remember">
          <p className="ask-dj__note">{t("ask.remember")}</p>
          <TasteEditSection token={token} addToast={addToast} onApplied={onDismiss} proposal={reply.proposal} />
        </div>
      ) : null}
    </div>
  );
}

function ChatIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}
