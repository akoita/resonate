"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  cancelLyria4Job,
  createLyria4Quote,
  enqueueLyria4Job,
  fetchLyria4JobAudio,
  getLyria4Job,
  listLyria4Jobs,
  reconcileLyria4Job,
  updateLyria4JobDecision,
  verifyLyria4JobPreservation,
  type Lyria4AccompanimentJobView,
  type Lyria4JobDecision,
  type Lyria4PreservationVerification,
  type Lyria4QuoteResponse,
  type RemixProject,
  type RemixSectionGrid,
} from "../../lib/api";
import { sectionColumnLabels } from "./remixLaneModel";
import { apiErrorCode } from "./RemixPartsSection";
import { type RemixLyria4PilotModel } from "./RemixLyria4PilotPanel";
import {
  buildSelectionInputHash,
  createDecisionHistory,
  dbToLinearGain,
  LYRIA4_DEFAULT_BARS,
  popDecisionUndo,
  pushDecisionUndo,
  resolveLyria4SectionSelection,
  type Lyria4AuditionMode,
} from "../../lib/lyria4Comparison";
import { guessSectionKinds } from "../../lib/remixSectionKinds";
import type { RemixTransport } from "./useRemixTransport";

/**
 * The Lyria 4 pilot inside Remix Studio (#2980): quotes, jobs, comparing a
 * take with the original, and keeping or discarding it.
 */
export function useLyria4Pilot({
  token,
  project,
  sectionGrid,
  transport,
  musicalSummary,
  published,
}: {
  token: string | null;
  project: RemixProject;
  sectionGrid: RemixSectionGrid | null;
  transport: RemixTransport;
  musicalSummary: { bpm: number | null; key: string | null };
  published: boolean;
}) {
  const t = useTranslations("Remix");
  // Lyria 4 private pilot (#2980): compare & keep/discard state without recharge.
  const [lyria4Jobs, setLyria4Jobs] = useState<Lyria4AccompanimentJobView[]>([]);
  const [lyria4SelectedJobId, setLyria4SelectedJobId] = useState<string | null>(
    null,
  );
  const [lyria4SectionIndex, setLyria4SectionIndex] = useState(0);
  const [lyria4Bars, setLyria4Bars] = useState(LYRIA4_DEFAULT_BARS);
  const [lyria4Role, setLyria4Role] = useState("percussion");
  const [lyria4Prompt, setLyria4Prompt] = useState(
    "Tight brushed acoustic percussion following the piano groove",
  );
  const [lyria4Quote, setLyria4Quote] = useState<Lyria4QuoteResponse | null>(
    null,
  );
  const [lyria4Quoting, setLyria4Quoting] = useState(false);
  const [lyria4Submitting, setLyria4Submitting] = useState(false);
  const [lyria4AuditionMode, setLyria4AuditionMode] =
    useState<Lyria4AuditionMode>("untouched_a");
  const [lyria4AuditionPlaying, setLyria4AuditionPlaying] = useState(false);
  const [lyria4LevelMatchEnabled, setLyria4LevelMatchEnabled] = useState(true);
  const [lyria4LevelMatchGainDb, setLyria4LevelMatchGainDb] = useState<
    number | null
  >(0);
  const [lyria4DecisionHistory, setLyria4DecisionHistory] = useState(() =>
    createDecisionHistory(),
  );
  const [lyria4Preservation, setLyria4Preservation] =
    useState<Lyria4PreservationVerification | null>(null);
  const [lyria4Verifying, setLyria4Verifying] = useState(false);
  const [lyria4Busy, setLyria4Busy] = useState(false);
  const [lyria4Error, setLyria4Error] = useState<{
    code?: string | null;
    message: string;
  } | null>(null);
  const lyria4AudioRef = useRef<{
    ctx: AudioContext | null;
    source: AudioBufferSourceNode | null;
    gain: GainNode | null;
    bufferCache: Record<string, AudioBuffer>;
  }>({ ctx: null, source: null, gain: null, bufferCache: {} });

  // Lyria 4 private pilot (#2980): restore saved takes on project open (0c).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void listLyria4Jobs(token, project.id)
      .then((jobs) => {
        if (cancelled) return;
        setLyria4Jobs(jobs);
        if (jobs.length > 0) {
          setLyria4SelectedJobId((prev) => prev ?? jobs[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token, project.id]);

  // Poll an active queued/running Lyria 4 job until it completes or fails.
  const lyria4ActiveJob = useMemo(
    () =>
      lyria4Jobs.find(
        (job) => job.status === "queued" || job.status === "running",
      ) ?? null,
    [lyria4Jobs],
  );
  useEffect(() => {
    if (!token || !lyria4ActiveJob) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void getLyria4Job(token, project.id, lyria4ActiveJob.id)
        .then((fresh) => {
          if (cancelled) return;
          setLyria4Jobs((prev) =>
            prev.map((entry) => (entry.id === fresh.id ? fresh : entry)),
          );
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, project.id, lyria4ActiveJob]);

  useEffect(() => {
    const audioState = lyria4AudioRef.current;
    return () => {
      try {
        audioState.source?.stop();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode.
      }
      audioState.source = null;
      audioState.gain = null;
      if (audioState.ctx && audioState.ctx.state !== "closed") {
        void audioState.ctx.close().catch(() => undefined);
      }
      audioState.ctx = null;
    };
  }, []);

  const stopLyria4Audition = () => {
    try {
      lyria4AudioRef.current.source?.stop();
    } catch {
      // Already stopped.
    }
    lyria4AudioRef.current.source = null;
    lyria4AudioRef.current.gain = null;
    setLyria4AuditionPlaying(false);
  };

  const lyria4SectionKinds = useMemo(() => {
    if (!sectionGrid) return null;
    return guessSectionKinds({
      sections: sectionGrid.sections,
      durationSeconds: sectionGrid.durationSeconds,
      stems: project.stems.map((stem) => ({
        type: stem.type,
        peaks: transport.peaks?.[stem.stemId] ?? null,
      })),
    });
  }, [sectionGrid, project.stems, transport.peaks]);

  const lyria4SectionOptions = useMemo(() => {
    if (!sectionGrid) {
      return [{ index: 0, label: t("editor.bar1") }];
    }
    const labels = sectionColumnLabels(sectionGrid);
    return sectionGrid.sections.map((_, index) => {
      const kind = lyria4SectionKinds?.[index];
      const kindPrefix =
        kind && kind !== "section" ? `${t("lanes.kind", { kind })} · ` : "";
      const barLabel = labels[index] ?? String(index + 1);
      return {
        index,
        label: t("editor.barLabel", { kindPrefix, isBarLabel: (barLabel === "Pickup") ? "yes" : "no", barLabel }),
      };
    });
  }, [sectionGrid, lyria4SectionKinds, t]);

  const lyria4Selection = useMemo(
    () =>
      resolveLyria4SectionSelection(sectionGrid, lyria4SectionIndex, {
        bars: lyria4Bars,
        bpm: musicalSummary.bpm,
        trackDurationSeconds: transport.durationSec,
        sectionKinds: lyria4SectionKinds,
      }),
    [
      sectionGrid,
      lyria4SectionIndex,
      lyria4Bars,
      musicalSummary.bpm,
      transport.durationSec,
      lyria4SectionKinds,
    ],
  );

  const upsertLyria4Job = (updated: Lyria4AccompanimentJobView) => {
    setLyria4Jobs((prev) => {
      const idx = prev.findIndex((entry) => entry.id === updated.id);
      if (idx < 0) return [updated, ...prev];
      return prev.map((entry) => (entry.id === updated.id ? updated : entry));
    });
    setLyria4SelectedJobId(updated.id);
  };

  const extractLyria4Error = (error: unknown, fallback: string) => {
    const { code } = apiErrorCode(error);
    const message = error instanceof Error ? error.message : fallback;
    return { code, message };
  };

  const handleRequestLyria4Quote = async () => {
    if (!token || lyria4Quoting || published || !lyria4Selection.valid) return;
    setLyria4Quoting(true);
    setLyria4Error(null);
    try {
      const inputHash = buildSelectionInputHash({
        sourceTrackId: project.sourceTrackId,
        startBar: lyria4Selection.startBar,
        bars: lyria4Selection.bars,
        startSeconds: lyria4Selection.startSeconds,
        durationSeconds: lyria4Selection.durationSeconds,
      });
      const quote = await createLyria4Quote(token, project.id, {
        inputHash,
        startBar: lyria4Selection.startBar,
        bars: lyria4Selection.bars,
        startSeconds: lyria4Selection.startSeconds,
        durationSeconds: lyria4Selection.durationSeconds,
        accompanimentRole: lyria4Role,
        prompt: lyria4Prompt.trim(),
        stemIds: project.stems.map((stem) => stem.stemId),
      });
      setLyria4Quote(quote);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.quoteFailed")));
    } finally {
      setLyria4Quoting(false);
    }
  };

  const handleConfirmLyria4Generate = async () => {
    if (!token || !lyria4Quote || lyria4Submitting || published) return;
    setLyria4Submitting(true);
    setLyria4Error(null);
    try {
      const job = await enqueueLyria4Job(token, project.id, {
        quoteId: lyria4Quote.quoteId,
        quoteSignature: lyria4Quote.quoteSignature,
        expiresAt: lyria4Quote.expiresAt,
        quotedCostCents: lyria4Quote.quotedCostCents,
        policyVersion: lyria4Quote.policyVersion,
        grantId: lyria4Quote.grantId,
        userApprovedQuote: true,
        idempotencyKey: `studio-${lyria4Quote.quoteId}-${Date.now()}`,
        inputHash: lyria4Quote.inputHash,
        startBar: lyria4Quote.startBar,
        bars: lyria4Quote.bars,
        startSeconds: lyria4Quote.startSeconds,
        durationSeconds: lyria4Quote.durationSeconds,
        accompanimentRole: lyria4Quote.accompanimentRole,
        prompt: lyria4Prompt.trim(),
        stemIds: project.stems.map((stem) => stem.stemId),
      });
      upsertLyria4Job(job);
      setLyria4Quote(null);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.submitFailed")));
    } finally {
      setLyria4Submitting(false);
    }
  };

  const handleCancelLyria4Job = async (jobId: string) => {
    if (!token || lyria4Busy) return;
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await cancelLyria4Job(token, project.id, jobId);
      upsertLyria4Job(updated);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.cancelFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const handleReconcileLyria4Job = async (jobId: string) => {
    if (!token || lyria4Busy) return;
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await reconcileLyria4Job(token, project.id, jobId);
      upsertLyria4Job(updated);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.reconcileFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const applyLyria4Decision = async (
    jobId: string,
    decision: Lyria4JobDecision,
    recordUndo: boolean,
  ) => {
    if (!token || lyria4Busy) return;
    const target = lyria4Jobs.find((job) => job.id === jobId);
    const previousDecision: Lyria4JobDecision =
      target?.decisionState === "kept" || target?.decisionState === "discarded"
        ? target.decisionState
        : "undecided";
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await updateLyria4JobDecision(
        token,
        project.id,
        jobId,
        decision,
      );
      upsertLyria4Job(updated);
      if (recordUndo) {
        setLyria4DecisionHistory((prev) =>
          pushDecisionUndo(prev, {
            jobId,
            previousDecision,
            nextDecision: decision,
          }),
        );
      }
      if (decision === "discarded") {
        stopLyria4Audition();
      }
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.decisionFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const handleUndoLyria4Decision = async () => {
    const popped = popDecisionUndo(lyria4DecisionHistory);
    if (!popped.entry) return;
    setLyria4DecisionHistory(popped.history);
    await applyLyria4Decision(
      popped.entry.jobId,
      popped.entry.previousDecision,
      false,
    );
  };

  const handleVerifyLyria4Preservation = async (jobId: string) => {
    if (!token || lyria4Verifying) return;
    setLyria4Verifying(true);
    setLyria4Error(null);
    try {
      const result = await verifyLyria4JobPreservation(token, project.id, jobId);
      setLyria4Preservation(result);
      setLyria4LevelMatchGainDb(result.levelMatchGainDb);
    } catch (error) {
      setLyria4Error(
        extractLyria4Error(error, t("editor.lyria.checkFailed")),
      );
    } finally {
      setLyria4Verifying(false);
    }
  };

  const playLyria4CandidateAudio = async (
    jobId: string,
    mode: Lyria4AuditionMode,
    levelMatched: boolean,
  ) => {
    stopLyria4Audition();
    if (!token || mode === "untouched_a") {
      return;
    }
    try {
      const Ctx =
        typeof window !== "undefined"
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext
          : undefined;
      if (!Ctx) return;
      const ctx = lyria4AudioRef.current.ctx ?? new Ctx();
      lyria4AudioRef.current.ctx = ctx;
      let decoded = lyria4AudioRef.current.bufferCache[jobId];
      if (!decoded) {
        const bytes = await fetchLyria4JobAudio(token, project.id, jobId);
        decoded = await ctx.decodeAudioData(bytes.slice(0));
        lyria4AudioRef.current.bufferCache[jobId] = decoded;
      }
      const gain = ctx.createGain();
      const trimDb = levelMatched ? (lyria4LevelMatchGainDb ?? 0) : 0;
      gain.gain.value = dbToLinearGain(trimDb);
      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.loop = true;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start();
      lyria4AudioRef.current.source = source;
      lyria4AudioRef.current.gain = gain;
      setLyria4AuditionPlaying(true);
    } catch (error) {
      setLyria4Error(
        extractLyria4Error(error, t("editor.lyria.audioFailed")),
      );
    }
  };

  const lyria4PilotModel: RemixLyria4PilotModel = {
    trackTitle: project.source.trackTitle,
    selection: lyria4Selection,
    sections: lyria4SectionOptions,
    selectedSectionIndex: lyria4SectionIndex,
    onSelectSection: (index) => {
      setLyria4SectionIndex(index);
      setLyria4Quote(null);
    },
    bars: lyria4Bars,
    onBarsChange: (bars) => {
      setLyria4Bars(bars);
      setLyria4Quote(null);
    },
    role: lyria4Role,
    onRoleChange: (role) => {
      setLyria4Role(role);
      setLyria4Quote(null);
    },
    prompt: lyria4Prompt,
    onPromptChange: (prompt) => {
      setLyria4Prompt(prompt);
      setLyria4Quote(null);
    },
    quote: lyria4Quote,
    quoting: lyria4Quoting,
    submitting: lyria4Submitting,
    onRequestQuote: () => void handleRequestLyria4Quote(),
    onCancelQuote: () => setLyria4Quote(null),
    onConfirmGenerate: () => void handleConfirmLyria4Generate(),
    jobs: lyria4Jobs,
    selectedJobId: lyria4SelectedJobId,
    onSelectJob: (jobId) => {
      stopLyria4Audition();
      setLyria4SelectedJobId(jobId);
      setLyria4AuditionMode("untouched_a");
    },
    auditionMode: lyria4AuditionMode,
    auditionPlaying: lyria4AuditionPlaying,
    levelMatchEnabled: lyria4LevelMatchEnabled,
    levelMatchGainDb: lyria4LevelMatchGainDb,
    onSelectAuditionMode: (mode) => {
      setLyria4AuditionMode(mode);
      const current =
        lyria4Jobs.find((job) => job.id === lyria4SelectedJobId) ??
        lyria4Jobs[0];
      if (lyria4AuditionPlaying && current) {
        if (mode === "untouched_a") {
          stopLyria4Audition();
          if (transport.status !== "playing") transport.toggle();
        } else {
          void playLyria4CandidateAudio(
            current.id,
            mode,
            lyria4LevelMatchEnabled,
          );
        }
      }
    },
    onToggleAuditionPlayback: () => {
      const current =
        lyria4Jobs.find((job) => job.id === lyria4SelectedJobId) ??
        lyria4Jobs[0];
      if (!current) return;
      if (lyria4AuditionPlaying) {
        stopLyria4Audition();
        return;
      }
      if (lyria4AuditionMode === "untouched_a") {
        transport.toggle();
        setLyria4AuditionPlaying(true);
      } else {
        void playLyria4CandidateAudio(
          current.id,
          lyria4AuditionMode,
          lyria4LevelMatchEnabled,
        );
      }
    },
    onToggleLevelMatch: () => {
      setLyria4LevelMatchEnabled((prev) => {
        const next = !prev;
        if (lyria4AudioRef.current.gain) {
          lyria4AudioRef.current.gain.gain.value = dbToLinearGain(
            next ? (lyria4LevelMatchGainDb ?? 0) : 0,
          );
        }
        return next;
      });
    },
    onCancelJob: (jobId) => void handleCancelLyria4Job(jobId),
    onReconcileJob: (jobId) => void handleReconcileLyria4Job(jobId),
    onDecideJob: (jobId, decision) =>
      void applyLyria4Decision(jobId, decision, true),
    canUndoDecision: lyria4DecisionHistory.past.length > 0,
    onUndoDecision: () => void handleUndoLyria4Decision(),
    preservation: lyria4Preservation,
    verifyingPreservation: lyria4Verifying,
    onVerifyPreservation: (jobId) =>
      void handleVerifyLyria4Preservation(jobId),
    error: lyria4Error,
    busyAction: lyria4Busy,
  };

  const hasKeptLyria4PilotTake = lyria4Jobs.some(
    (job) => job.decisionState === "kept",
  );

  return { lyria4PilotModel, hasKeptLyria4PilotTake };
}
