"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { TRACK_ARTIST_NOTE_MAX_LENGTH, type TrackArtistNote, type TrackNoteDraft } from "../../lib/api";
import type { Translator } from "../../i18n/translator";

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

const BASIS_LABEL: Record<TrackNoteDraft["basis"][number], Parameters<Translator<"ArtistNote">>[0]> = {
  release: "basis.release",
  credits: "basis.credits",
  measurement: "basis.measurement",
  descriptor: "basis.descriptor",
};

/** "your release details and the measured tempo, key and energy". */
export function draftBasisText(basis: TrackNoteDraft["basis"], t: Translator<"ArtistNote">): string {
  const parts = basis.filter((kind) => BASIS_LABEL[kind]).map((kind) => t(BASIS_LABEL[kind]));
  if (parts.length <= 1) return parts[0] ?? t("basis.title");
  return `${parts.slice(0, -1).join(", ")} ${t("basis.and")} ${parts[parts.length - 1]}`;
}

/**
 * The artist's note on one track (#2794), in the release editor. The note is
 * shown to listeners in About this track and in Ask the DJ answers, labelled
 * as the artist's own words.
 */
export function TrackArtistNoteEditor({ trackTitle, note, canEdit, onSave, onRemove, onSuggest, onAddMoods }: TrackArtistNoteEditorProps) {
  const t = useTranslations("ArtistNote");
  const tCommon = useTranslations("Common");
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
      setError(failure instanceof Error ? failure.message : t("failed"));
    } finally {
      setBusy(null);
    }
  };

  if (editing) {
    return (
      <form
        className="track-note-editor"
        aria-label={t("noteFor", { trackTitle })}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (length === 0 || tooLong || busy) return;
          void run("save", () => onSave(draft, suggestion !== null));
        }}
      >
        <label className="track-note-editor__label" htmlFor={`${id}-text`}>
          {t("title")}
        </label>
        <p className="track-note-editor__hint" id={`${id}-hint`}>
          {t("lead")}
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
              {t("suggestedFrom", { draftBasisText: draftBasisText(suggestion.basis, t) })}
            </p>
            {suggestion.thin && (
              <p>{t("notEnough")}</p>
            )}
            {suggestion.moods.length > 0 && onAddMoods && (
              <p className="track-note-editor__moods">
                {t("moods", { moods: suggestion.moods.join(", ") })}{" "}
                {moodsAdded ? (
                  <span>{t("added")}</span>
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
                        setError(failure instanceof Error ? failure.message : t("tagsFailed"));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    {busy === "moods" ? t("adding") : t("addTags")}
                  </button>
                )}
              </p>
            )}
          </div>
        )}
        {error && <p className="track-note-editor__error" id={`${id}-error`} role="alert">{error}</p>}
        <div className="track-note-editor__actions">
          <button type="submit" disabled={busy !== null || length === 0 || tooLong}>
            {busy === "save" ? t("saving") : t("save")}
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
                  setError(failure instanceof Error ? failure.message : t("noSuggestion"));
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === "suggest" ? t("suggesting") : suggestion ? t("suggestAgain") : t("suggest")}
            </button>
          )}
          <button type="button" disabled={busy !== null} onClick={() => { setEditing(false); setError(null); setSuggestion(null); }}>
            {tCommon("cancel")}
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
          {t("removedAfterReport")}
        </p>
      )}
      {error && <p className="track-note-editor__error" role="alert">{error}</p>}
      <div className="track-note__actions">
        <button
          type="button"
          aria-label={t("editNamed", { isNote: (note && !removed) ? "yes" : "no", trackTitle })}
          onClick={() => { setDraft(note && !removed ? note.text : ""); setEditing(true); setError(null); }}
          disabled={busy !== null}
        >
          {note && !removed ? t("edit") : t("add")}
        </button>
        {note && (
          <button
            type="button"
            aria-label={t("removeNamed", { trackTitle })}
            onClick={() => void run("remove", onRemove)}
            disabled={busy !== null}
          >
            {busy === "remove" ? t("removing") : t("remove")}
          </button>
        )}
      </div>
    </div>
  );
}
