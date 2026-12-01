"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { askDj, previewTasteEdits, type AskDjAnswerLine, type AskDjResponse, type ProposedTasteEdit } from "../../lib/api";
import { recordProductAnalytics, type ProductAnalyticsPayload } from "../../lib/productAnalytics";
import { createSessionPlaylist } from "../../lib/playlistStore";
import { trackAboutSourceLabel } from "../../lib/trackAbout";
import TasteEditSection from "../settings/TasteEditSection";
import { useToast } from "../ui/Toast";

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
  className?: string;
};

const UNCLEAR =
  "I didn't catch that. Ask who this is or what key it's in, say \"a bit slower\" or \"no more drill\", or describe what you want to hear.";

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
  className = "",
}: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<AskDjReply | null>(null);
  const inputId = useId();
  const hintId = useId();
  const { addToast } = useToast();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sentence = text.trim();
    if (!sentence || busy) return;
    if (!token) {
      setReply({ kind: "note", text: "Sign in to ask the DJ." });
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
            setReply({ kind: "note", text: "Steering works while an AI DJ session is live.", href: { label: "Open AI DJ", to: "/dj" } });
          }
          break;
        case "start":
          if (onStart) {
            onStart(sentence);
            setReply({ kind: "note", text: sessionId
              ? "I put that in the session box. Press Update session to play it."
              : "I put that in the session box. Press Start session to play it." });
          } else if (onHandOff) {
            onHandOff("start", sentence);
          } else {
            setReply({ kind: "note", text: "Start a session on the AI DJ page.", href: { label: "Open AI DJ", to: "/dj" } });
          }
          break;
        case "playlist":
          setReply(sessionTrackIds.length > 0
            ? { kind: "playlist", status: "confirm" }
            : { kind: "note", text: "There's no DJ session with tracks to save yet." });
          break;
        case "remember": {
          const preview = await previewTasteEdits(token, sentence);
          setReply(preview.items.length > 0
            ? { kind: "remember", proposal: { key: `${Date.now()}`, items: preview.items } }
            : { kind: "note", text: "I couldn't find a taste to remember in that. Try \"less drill\" or \"more jazz\"." });
          break;
        }
        default:
          setReply({ kind: "note", text: UNCLEAR });
      }
    } catch {
      setReply({ kind: "note", text: "The DJ couldn't answer just now. Your music keeps playing; try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  const savePlaylist = async () => {
    setReply({ kind: "playlist", status: "saving" });
    try {
      const name = `AI DJ session, ${new Date().toLocaleDateString()}`;
      const playlist = await createSessionPlaylist(name, sessionTrackIds);
      setReply({ kind: "playlist", status: "saved", playlistId: playlist.id });
    } catch (error) {
      setReply({
        kind: "playlist",
        status: "error",
        message: error instanceof Error && error.message ? error.message : "Could not save. Please try again.",
      });
    }
  };

  return (
    <div className={`ask-dj ${className}`.trim()} data-testid="ask-dj">
      <form className="ask-dj__form" onSubmit={(event) => void submit(event)}>
        <label className="ask-dj__label" htmlFor={inputId}>
          Ask the DJ
        </label>
        <div className="ask-dj__row">
          <input
            id={inputId}
            className="ask-dj__input"
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={ASK_DJ_MAX_LENGTH}
            placeholder="who is this? a bit slower, save this as a playlist"
            autoComplete="off"
            enterKeyHint="send"
            aria-describedby={hintId}
            disabled={busy}
          />
          <button type="submit" className="ask-dj__send" disabled={busy || text.trim().length === 0} aria-busy={busy}>
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
        <p id={hintId} className="ask-dj__hint">
          Ask about what&apos;s playing, steer the session, save it as a playlist, or tell the DJ something to remember.
          What you type isn&apos;t saved.
        </p>
      </form>
      <AskDjReplyView
        reply={reply}
        token={token}
        trackCount={sessionTrackIds.length}
        onSave={() => void savePlaylist()}
        onDismiss={() => setReply(null)}
        addToast={addToast}
      />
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
  return (
    <div className="ask-dj__reply" role="status" aria-live="polite">
      {reply?.kind === "answer" ? (
        <ul className="ask-dj__answer">
          {reply.lines.map((line, index) => (
            <li key={index}>
              <span>{line.text}</span>
              {line.source ? <span className="ask-dj__source">{trackAboutSourceLabel(line.source)}</span> : null}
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
            Saved as a playlist.{" "}
            {reply.playlistId ? <Link href={`/playlist/${encodeURIComponent(reply.playlistId)}`}>Open it</Link> : null}
          </p>
        ) : reply.status === "error" ? (
          <p className="ask-dj__note">{reply.message}</p>
        ) : (
          <div className="ask-dj__confirm">
            <p className="ask-dj__note">
              Save the {trackCount} track{trackCount === 1 ? "" : "s"} of this session as a playlist?
            </p>
            <div className="ask-dj__actions">
              <button type="button" className="ask-dj__send" onClick={onSave} disabled={reply.status === "saving"}>
                {reply.status === "saving" ? "Saving…" : "Save playlist"}
              </button>
              <button type="button" className="ask-dj__secondary" onClick={onDismiss} disabled={reply.status === "saving"}>
                Not now
              </button>
            </div>
          </div>
        )
      ) : reply?.kind === "remember" ? (
        <div className="ask-dj__remember">
          <p className="ask-dj__note">Here&apos;s what I would remember about your taste. Nothing changes until you apply it.</p>
          <TasteEditSection token={token} addToast={addToast} onApplied={onDismiss} proposal={reply.proposal} />
        </div>
      ) : null}
    </div>
  );
}
