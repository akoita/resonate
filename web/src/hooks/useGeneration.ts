"use client";

import { useState, useCallback, useRef } from "react";
import {
  createGeneration,
  getGenerationStatus,
  isGenerationStatusComplete,
  type LyriaSongPlan,
  type SupportedGenerationDuration,
} from "../lib/api";
import { useWebSockets, GenerationStatusUpdate, GenerationProgressUpdate } from "./useWebSockets";

export type GenerationState =
  | "idle"
  | "submitting"
  | "queued"
  | "generating"
  | "storing"
  | "complete"
  | "failed";

export interface GenerationResult {
  trackId: string;
  releaseId: string;
  provider?: "lyria-002" | "lyria-3-pro-preview" | "lyria-4";
  songPlan?: LyriaSongPlan;
  parentTrackId?: string | null;
  rootTrackId?: string | null;
  versionNumber?: number;
  editInstruction?: string | null;
  targetSection?: string | null;
  durationSeconds?: number;
  costCents?: number;
}

export function useGeneration(token: string | null, artistId: string | null) {
  const [state, setState] = useState<GenerationState>("idle");
  const [jobId, setJobId] = useState<string | null>(null);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeJobRef = useRef<string | null>(null);
  const completedRef = useRef(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const finalizeCompletedJob = useCallback(
    async (completedJobId: string, base: { trackId: string; releaseId: string }) => {
      if (token) {
        try {
          const details = await getGenerationStatus(token, completedJobId);
          if (details.trackId && details.releaseId) {
            setResult({
              trackId: details.trackId,
              releaseId: details.releaseId,
              provider: details.provider,
              songPlan: details.songPlan,
              parentTrackId: details.parentTrackId,
              rootTrackId: details.rootTrackId,
              versionNumber: details.versionNumber,
              editInstruction: details.editInstruction,
              targetSection: details.targetSection,
              durationSeconds: details.durationSeconds,
              costCents: details.costCents,
            });
            setState("complete");
            return;
          }
        } catch {
          // Fall back to base track/release identifiers below.
        }
      }
      setResult({ trackId: base.trackId, releaseId: base.releaseId });
      setState("complete");
    },
    [token],
  );

  const handleGenerationStatus = useCallback((data: GenerationStatusUpdate) => {
    if (activeJobRef.current && data.jobId === activeJobRef.current) {
      if (data.trackId && data.releaseId) {
        completedRef.current = true;
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        void finalizeCompletedJob(data.jobId, {
          trackId: data.trackId,
          releaseId: data.releaseId,
        });
      } else if (data.error) {
        setError(data.error);
        setState("failed");
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      }
    }
  }, [finalizeCompletedJob]);

  const handleGenerationProgress = useCallback((data: GenerationProgressUpdate) => {
    if (activeJobRef.current && data.jobId === activeJobRef.current) {
      setState(data.phase === "generating" ? "generating" : "storing");
    }
  }, []);

  useWebSockets(
    undefined, // onStatusUpdate
    undefined, // onProgressUpdate
    undefined, // onTrackStatusUpdate
    undefined, // onMarketplaceUpdate
    handleGenerationStatus,
    handleGenerationProgress
  );

  const startGeneration = useCallback(
    async (
      prompt: string,
      options?: {
        negativePrompt?: string;
        seed?: number;
        durationSeconds?: SupportedGenerationDuration;
        parentTrackId?: string;
        editInstruction?: string;
        targetSection?: string;
      },
    ) => {
      if (!token || !artistId) {
        setError("Please sign in and set up an artist profile first.");
        setState("failed");
        return;
      }

      completedRef.current = false;
      setState("submitting");
      setError(null);

      try {
        const res = await createGeneration(token, {
          prompt,
          artistId,
          negativePrompt: options?.negativePrompt,
          seed: options?.seed,
          durationSeconds: options?.durationSeconds,
          parentTrackId: options?.parentTrackId,
          editInstruction: options?.editInstruction,
          targetSection: options?.targetSection,
        });
        setJobId(res.jobId);
        activeJobRef.current = res.jobId;
        setState("queued");

        // Poll for status in case WebSocket misses
        const pollInterval = setInterval(async () => {
          // If already completed (via WebSocket), stop polling immediately
          if (completedRef.current) {
            clearInterval(pollInterval);
            pollRef.current = null;
            return;
          }
          try {
            const status = await getGenerationStatus(token, res.jobId);
            if (completedRef.current) return; // Double-check after async call
            if (isGenerationStatusComplete(status.status) && status.trackId && status.releaseId) {
              completedRef.current = true;
              setResult({
                trackId: status.trackId,
                releaseId: status.releaseId,
                provider: status.provider,
                songPlan: status.songPlan,
                parentTrackId: status.parentTrackId,
                rootTrackId: status.rootTrackId,
                versionNumber: status.versionNumber,
                editInstruction: status.editInstruction,
                targetSection: status.targetSection,
                durationSeconds: status.durationSeconds,
                costCents: status.costCents,
              });
              setState("complete");
              clearInterval(pollInterval);
              pollRef.current = null;
            } else if (status.status === "failed") {
              // Ignore "Job not found" if we already have a result or it completed
              if (status.error === "Job not found" && completedRef.current) return;
              setError(status.error || "Generation failed");
              setState("failed");
              clearInterval(pollInterval);
              pollRef.current = null;
            } else if (status.status === "generating" || status.status === "storing" || status.status === "finalizing") {
              setState(status.status === "finalizing" ? "storing" : status.status);
            }
          } catch {
            // Ignore polling errors
          }
        }, 3000);
        pollRef.current = pollInterval;

        // Stop polling after 5 minutes
        setTimeout(() => { clearInterval(pollInterval); pollRef.current = null; }, 5 * 60 * 1000);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to start generation";
        setError(message);
        setState("failed");
      }
    },
    [token, artistId]
  );

  const reset = useCallback(() => {
    setState("idle");
    setJobId(null);
    setResult(null);
    setError(null);
    activeJobRef.current = null;
    completedRef.current = false;
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  return {
    state,
    jobId,
    result,
    error,
    startGeneration,
    reset,
    restoreState: useCallback((restoredState: GenerationState, restoredResult: GenerationResult | null) => {
      setState(restoredState);
      setResult(restoredResult);
    }, []),
  };
}
