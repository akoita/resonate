"use client";

import { useId, useState } from "react";
import { TRACK_ARTIST_NOTE_MAX_LENGTH, type TrackArtistNote } from "../../lib/api";

/** Characters, not UTF-16 units, the same count the server uses. */
export function noteLength(text: string): number {
  return Array.from(text.replace(/\s+/g, " ").trim()).length;
}

export type TrackArtistNoteEditorProps = {
  trackTitle: string;
  note?: TrackArtistNote | null;
  /** Owner or a manager with track-metadata rights. Nothing shows for anyone else. */
  canEdit: boolean;
  /** Saves the text; rejects with an Error whose message is shown to the artist. */
  onSave: (text: string) => Promise<void>;
  /** Removes the note; rejects with an Error whose message is shown. */
  onRemove: () => Promise<void>;
};

/**
 * The artist's note on one track (#2794), in the release editor. The note is
 * shown to listeners in About this track and in Ask the DJ answers, labelled
 * as the artist's own words.
 */
export function TrackArtistNoteEditor({ trackTitle, note, canEdit, onSave, onRemove }: TrackArtistNoteEditorProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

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
          void run("save", () => onSave(draft));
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
        {error && <p className="track-note-editor__error" id={`${id}-error`} role="alert">{error}</p>}
        <div className="track-note-editor__actions">
          <button type="submit" disabled={busy !== null || length === 0 || tooLong}>
            {busy === "save" ? "Saving..." : "Save note"}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => { setEditing(false); setError(null); }}>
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
