"use client";

import { useId, useState } from "react";
import { TRACK_ARTIST_NOTE_MAX_LENGTH, type TrackArtistNote, type TrackNoteDraft } from "../../lib/api";

/** Characters, not UTF-16 units, the same count the server uses. */
export function noteLength(text: string): number {
  return Array.from(text.replace(/\s+/g, " ").trim()).length;
}

export type TrackArtistNoteEditorProps = {
  trackTitle: string;
  note?: TrackArtistNote | null;
  /** Owner or a manager with track-metadata rights. Nothing shows for anyone else. */
  canEdit: boolean;
  /** Saves the text; `assisted` when it started from a suggestion. Rejects with an Error whose message is shown. */
  onSave: (text: string, assisted: boolean) => Promise<void>;
  /** Removes the note; rejects with an Error whose message is shown. */
  onRemove: () => Promise<void>;
  /** The drafting assistant (#2798): a suggestion from stored facts. Nothing is saved by it. */
  onSuggest?: () => Promise<TrackNoteDraft>;
  /** Adds suggested mood tags to the release, only when the artist chooses to. */
  onAddMoods?: (moods: string[]) => Promise<void>;
};

const BASIS_LABEL: Record<TrackNoteDraft["basis"][number], string> = {
  release: "your release details",
  credits: "your credits",
  measurement: "the measured tempo, key and energy",
  descriptor: "the genre and vocal tags you confirmed",
};

/** "your release details and the measured tempo, key and energy". */
export function draftBasisText(basis: TrackNoteDraft["basis"]): string {
  const parts = basis.map((kind) => BASIS_LABEL[kind]).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "the track title";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * The artist's note on one track (#2794), in the release editor. The note is
 * shown to listeners in About this track and in Ask the DJ answers, labelled
 * as the artist's own words.
 */
export function TrackArtistNoteEditor({ trackTitle, note, canEdit, onSave, onRemove, onSuggest, onAddMoods }: TrackArtistNoteEditorProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | "suggest" | "moods" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<TrackNoteDraft | null>(null);
  const [moodsAdded, setMoodsAdded] = useState(false);

  if (!canEdit) return null;

  const removed = note?.status === "removed";
  const length = noteLength(draft);
  const tooLong = length > TRACK_ARTIST_NOTE_MAX_LENGTH;

  const run = async (kind: "save" | "remove", action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
      setEditing(false);
      setSuggestion(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That did not work. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  if (editing) {
    return (
      <form
        className="track-note-editor"
        aria-label={`Note for ${trackTitle}`}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (length === 0 || tooLong || busy) return;
          void run("save", () => onSave(draft, suggestion !== null));
        }}
      >
        <label className="track-note-editor__label" htmlFor={`${id}-text`}>
          Your note about this track
        </label>
        <p className="track-note-editor__hint" id={`${id}-hint`}>
          A line or two in your own words: how it was made, what it is about. Listeners see it in About this track and
          when they ask the AI DJ. No links.
        </p>
        <textarea
          id={`${id}-text`}
          className="track-note-editor__text"
          value={draft}
          rows={3}
          onChange={(event) => setDraft(event.target.value)}
          aria-describedby={`${id}-hint ${id}-count${error ? ` ${id}-error` : ""}`}
          aria-invalid={tooLong || error ? "true" : "false"}
          disabled={busy !== null}
          autoFocus
        />
        <p className={`track-note-editor__count${tooLong ? " is-over" : ""}`} id={`${id}-count`} aria-live="polite">
          {length} / {TRACK_ARTIST_NOTE_MAX_LENGTH}
        </p>
        {suggestion && (
          <div className="track-note-editor__suggestion" role="status">
            <p>
              Suggested from {draftBasisText(suggestion.basis)}. It uses only what Resonate stores about this track, so
              check every word and make it yours before you save. Nothing is shown to listeners until you save.
            </p>
            {suggestion.thin && (
              <p>There is not much to go on yet. Add the genre, credits or tags to your release, or write the note yourself.</p>
            )}
            {suggestion.moods.length > 0 && onAddMoods && (
              <p className="track-note-editor__moods">
                Suggested mood tags for the release: {suggestion.moods.join(", ")}.{" "}
                {moodsAdded ? (
                  <span>Added.</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={async () => {
                      setBusy("moods");
                      setError(null);
                      try {
                        await onAddMoods(suggestion.moods);
                        setMoodsAdded(true);
                      } catch (failure) {
                        setError(failure instanceof Error ? failure.message : "The tags could not be added. Please try again.");
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    {busy === "moods" ? "Adding..." : "Add these tags"}
                  </button>
                )}
              </p>
            )}
          </div>
        )}
        {error && <p className="track-note-editor__error" id={`${id}-error`} role="alert">{error}</p>}
        <div className="track-note-editor__actions">
          <button type="submit" disabled={busy !== null || length === 0 || tooLong}>
            {busy === "save" ? "Saving..." : "Save note"}
          </button>
          {onSuggest && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                setBusy("suggest");
                setError(null);
                try {
                  const next = await onSuggest();
                  setSuggestion(next);
                  setMoodsAdded(false);
                  if (next.note) setDraft(next.note);
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : "No suggestion right now. Please try again.");
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === "suggest" ? "Suggesting..." : suggestion ? "Suggest again" : "Suggest a draft"}
            </button>
          )}
          <button type="button" disabled={busy !== null} onClick={() => { setEditing(false); setError(null); setSuggestion(null); }}>
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="track-note" onClick={(event) => event.stopPropagation()}>
      {note && !removed && <p className="track-note__text">“{note.text}”</p>}
      {removed && (
        <p className="track-note__removed" role="status">
          Your note was removed after a report. You can write a new one.
        </p>
      )}
      {error && <p className="track-note-editor__error" role="alert">{error}</p>}
      <div className="track-note__actions">
        <button
          type="button"
          aria-label={`${note && !removed ? "Edit" : "Add"} your note for ${trackTitle}`}
          onClick={() => { setDraft(note && !removed ? note.text : ""); setEditing(true); setError(null); }}
          disabled={busy !== null}
        >
          {note && !removed ? "Edit note" : "Add a note"}
        </button>
        {note && (
          <button
            type="button"
            aria-label={`Remove your note for ${trackTitle}`}
            onClick={() => void run("remove", onRemove)}
            disabled={busy !== null}
          >
            {busy === "remove" ? "Removing..." : "Remove note"}
          </button>
        )}
      </div>
    </div>
  );
}
