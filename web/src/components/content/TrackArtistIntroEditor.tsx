"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { TrackArtistIntro } from "../../lib/api";
import {
  checkIntroFile,
  formatIntroSeconds,
  INTRO_FILE_ACCEPT,
  INTRO_MAX_SECONDS,
  INTRO_MIN_SECONDS,
  INTRO_OWN_VOICE_TEXT,
  introFilename,
  localBlobUrl,
  microphoneErrorMessage,
  pickRecorderMimeType,
} from "../../lib/introRecorder";

type Draft = { blob: Blob; filename: string; recordedMs: number | null };

export type TrackArtistIntroEditorProps = {
  trackTitle: string;
  intro?: TrackArtistIntro | null;
  /** Owner or a manager with track-metadata rights. Nothing shows for anyone else. */
  canEdit: boolean;
  /** Uploads the draft; rejects with an Error whose message is shown. */
  onSave: (audio: Blob, filename: string) => Promise<void>;
  onRemove: () => Promise<void>;
  /** Loads the saved intro as an object URL to listen to. */
  loadSaved: () => Promise<string | undefined>;
};

/**
 * The artist's spoken intro for one track (#2795), in the release editor:
 * record in the browser or upload a file, listen back, confirm it is their
 * own voice, save. The AI DJ plays it before the track (#2796).
 */
export function TrackArtistIntroEditor({ trackTitle, intro, canEdit, onSave, onRemove, loadSaved }: TrackArtistIntroEditorProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [recorderType, setRecorderType] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Kept apart from the draft (and its file name), so only an object URL reaches the player.
  const [draftUrl, setDraftUrl] = useState<string | null>(null);
  const [ownVoice, setOwnVoice] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | "load" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlsRef = useRef<string[]>([]);

  // Recording support is a browser fact, read after mount so server and first client render match.
  useEffect(() => setRecorderType(pickRecorderMimeType()), []);

  useEffect(() => () => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  if (!canEdit) return null;

  const remember = (url: string) => {
    urlsRef.current.push(url);
    return url;
  };

  const releaseMicrophone = () => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    stopTimerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const startRecording = async () => {
    if (!recorderType || recording) return;
    setError(null);
    setDraft(null);
    setDraftUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { mimeType: recorderType });
      const chunks: Blob[] = [];
      const startedAt = performance.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
        setElapsedMs(performance.now() - startedAt);
      };
      recorder.onstop = () => {
        releaseMicrophone();
        setRecording(false);
        const recordedMs = performance.now() - startedAt;
        const blob = new Blob(chunks, { type: recorderType });
        setDraft({ blob, filename: introFilename(recorderType), recordedMs });
        setDraftUrl(remember(URL.createObjectURL(blob)));
      };
      recorderRef.current = recorder;
      recorder.start(500);
      setElapsedMs(0);
      setRecording(true);
      // Stops on its own at the limit, so a forgotten recording never runs on.
      stopTimerRef.current = setTimeout(() => recorder.state === "recording" && recorder.stop(), INTRO_MAX_SECONDS * 1000);
    } catch (failure) {
      releaseMicrophone();
      setError(microphoneErrorMessage(failure));
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    const problem = checkIntroFile(file);
    setError(problem);
    if (problem) return;
    setDraft({ blob: file, filename: file.name || "intro", recordedMs: null });
    setDraftUrl(null);
    // Listen back to a copy of the bytes, so nothing of the picked file but its audio reaches the player.
    void file.arrayBuffer().then(
      (bytes) => setDraftUrl(remember(URL.createObjectURL(new Blob([bytes], { type: file.type })))),
      () => setError("That file could not be read. Try another one."),
    );
  };

  const close = () => {
    stopRecording();
    releaseMicrophone();
    setOpen(false);
    setDraft(null);
    setDraftUrl(null);
    setOwnVoice(false);
    setError(null);
  };

  const save = async () => {
    if (!draft || !ownVoice || busy) return;
    setBusy("save");
    setError(null);
    try {
      await onSave(draft.blob, draft.filename);
      setSavedUrl(null);
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The intro could not be saved. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    setError(null);
    try {
      await onRemove();
      setSavedUrl(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The intro could not be removed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const listen = async () => {
    setBusy("load");
    setError(null);
    try {
      const url = await loadSaved();
      if (url) setSavedUrl(remember(url));
      else setError("The intro could not be loaded.");
    } finally {
      setBusy(null);
    }
  };

  const removed = intro?.status === "removed";
  const tooShort = typeof draft?.recordedMs === "number" && draft.recordedMs < INTRO_MIN_SECONDS * 1000;

  return (
    <div className="track-intro" onClick={(event) => event.stopPropagation()}>
      {intro && !removed && (
        <p className="track-intro__status">Intro in your voice · {formatIntroSeconds(intro.durationMs)}</p>
      )}
      {removed && (
        <p className="track-intro__status" role="status">
          Your intro was removed after a report. It no longer plays. You can record a new one.
        </p>
      )}
      {savedUrl && <audio className="track-intro__audio" controls src={localBlobUrl(savedUrl) || undefined} aria-label={`Your intro for ${trackTitle}`} />}

      {!open && (
        <div className="track-intro__actions">
          <button type="button" onClick={() => { setOpen(true); setError(null); }} disabled={busy !== null}
            aria-label={`${intro ? "Replace" : "Record"} your intro for ${trackTitle}`}>
            {intro ? "Replace intro" : "Record an intro"}
          </button>
          {intro && (
            <button type="button" onClick={() => void listen()} disabled={busy !== null}>
              {busy === "load" ? "Loading..." : "Listen"}
            </button>
          )}
          {intro && (
            <button type="button" onClick={() => void remove()} disabled={busy !== null}
              aria-label={`Remove your intro for ${trackTitle}`}>
              {busy === "remove" ? "Removing..." : "Remove intro"}
            </button>
          )}
        </div>
      )}

      {open && (
        <section className="track-intro__panel" aria-labelledby={`${id}-title`}>
          <h4 id={`${id}-title`} className="track-intro__title">Your intro for {trackTitle}</h4>
          <p className="track-intro__hint">
            Say a few words before your track: who you are, what it is about. {INTRO_MIN_SECONDS} to {INTRO_MAX_SECONDS}{" "}
            seconds, in your own voice. The AI DJ plays it before the track for listeners who keep intros on.
          </p>

          <div className="track-intro__actions">
            {recorderType && !recording && (
              <button type="button" onClick={() => void startRecording()} disabled={busy !== null}>
                {draft ? "Record again" : "Record"}
              </button>
            )}
            {recording && (
              <button type="button" className="track-intro__stop" onClick={stopRecording}>Stop</button>
            )}
            {!recording && (
              <label className="track-intro__file">
                <span>{recorderType ? "Or upload a file" : "Upload a recording"}</span>
                <input type="file" accept={INTRO_FILE_ACCEPT} onChange={(event) => pickFile(event.target.files?.[0])} disabled={busy !== null} />
              </label>
            )}
          </div>
          {!recorderType && (
            <p className="track-intro__hint">This browser can&apos;t record here. Record a voice memo on your phone and upload it.</p>
          )}
          {recording && (
            <p className="track-intro__timer" role="status" aria-live="polite">
              Recording {formatIntroSeconds(elapsedMs)} / {formatIntroSeconds(INTRO_MAX_SECONDS * 1000)}
            </p>
          )}

          {draft && !recording && (
            <>
              {draftUrl && <audio className="track-intro__audio" controls src={localBlobUrl(draftUrl) || undefined} aria-label="Listen back" />}
              {tooShort && (
                <p className="track-intro__error" role="alert">That is shorter than {INTRO_MIN_SECONDS} seconds. Record a little more.</p>
              )}
              <label className="track-intro__attest">
                <input type="checkbox" checked={ownVoice} onChange={(event) => setOwnVoice(event.target.checked)} disabled={busy !== null} />
                <span>{INTRO_OWN_VOICE_TEXT}</span>
              </label>
            </>
          )}

          {error && <p className="track-intro__error" role="alert">{error}</p>}
          <div className="track-intro__actions">
            <button type="button" onClick={() => void save()} disabled={!draft || !ownVoice || recording || tooShort || busy !== null}>
              {busy === "save" ? "Saving..." : "Save intro"}
            </button>
            <button type="button" onClick={close} disabled={busy === "save"}>Cancel</button>
          </div>
        </section>
      )}
      {!open && error && <p className="track-intro__error" role="alert">{error}</p>}
    </div>
  );
}
