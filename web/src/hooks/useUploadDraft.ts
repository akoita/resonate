"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deleteUploadDraft, saveUploadDraft, type UploadDraftContent } from "../lib/uploadDrafts";

export type DraftSaveState = "saving" | "saved" | "failed";

const SAVE_AFTER_MS = 600;

/**
 * Saves the release on the Upload page as it changes, and at once when the
 * artist leaves the page. `content` is null while there is nothing to keep;
 * memoize it, since every new object is saved.
 */
export function useUploadDraft(owner: string | null, content: UploadDraftContent | null) {
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [state, setState] = useState<DraftSaveState>("saving");
  const pending = useRef<{ id: string; owner: string; content: UploadDraftContent } | null>(null);
  const latest = useRef(0);

  /** Saves what is waiting. False when this browser could not keep it. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    const waiting = pending.current;
    if (!waiting) return true;
    pending.current = null;
    const turn = ++latest.current;
    try {
      await saveUploadDraft(waiting.id, waiting.owner, waiting.content);
      if (turn === latest.current && !pending.current) setState("saved");
      return true;
    } catch (error) {
      console.warn("[Upload] The draft could not be saved in this browser:", error);
      // Kept for the next try, unless something newer is already waiting.
      pending.current ??= waiting;
      if (turn === latest.current) setState("failed");
      return false;
    }
  }, []);

  useEffect(() => {
    if (!owner || !content) return;
    pending.current = { id, owner, content };
    setState((prev) => (prev === "failed" ? prev : "saving"));
    const timer = setTimeout(() => void saveNow(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, owner, content, saveNow]);

  useEffect(() => {
    const leaving = () => {
      if (document.visibilityState === "hidden") void saveNow();
    };
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("pagehide", saveNow);
    return () => {
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("pagehide", saveNow);
      void saveNow();
    };
  }, [saveNow]);

  /** Moves on to another draft: a saved one, or a new one. */
  const switchTo = useCallback((next: string = crypto.randomUUID()) => {
    pending.current = null;
    setId(next);
    setState("saving");
  }, []);

  /** Published or thrown away: nothing of it stays in this browser. */
  const discard = useCallback((draftId: string) => {
    if (pending.current?.id === draftId) pending.current = null;
    return deleteUploadDraft(draftId).catch((error) => {
      console.warn("[Upload] The draft could not be deleted:", error);
    });
  }, []);

  return { id, state, saveNow, switchTo, discard };
}
