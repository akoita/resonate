/**
 * Pure state, comparison, level-matching, sample-preservation, and shortcut
 * logic for the Remix Studio Lyria 4 private pilot (#2980).
 *
 * Kept hook-free so both server-rendered component tests and browser Web Audio
 * playback share the exact same rules.
 */
import type {
  Lyria4AccompanimentJobView,
  Lyria4JobDecision,
  RemixSectionGrid,
} from "./api";
import { REMIX_SECTION_KIND_LABELS, type RemixSectionKind } from "./remixSectionKinds";

export const LYRIA4_MAX_SELECTION_SECONDS = 30;
export const LYRIA4_BARS_PER_SECTION = 8;
export const LYRIA4_DEFAULT_BARS = 8;
export const LYRIA4_PILOT_ROLES = [
  "percussion",
  "drums",
  "bass",
  "keys",
  "strings",
  "pad",
] as const;

export type Lyria4SectionSelection = {
  sectionIndex: number;
  sectionLabel: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  valid: boolean;
  reason: string | null;
};

export type Lyria4JobStateSummary = {
  category: "idle" | "pending" | "denied" | "cancelled" | "failed" | "ready";
  badge: string;
  headline: string;
  explanation: string;
  canCancel: boolean;
  canReconcile: boolean;
  canCompare: boolean;
};

export type Lyria4IsolationCapability = {
  canMixOverSource: boolean;
  canKeepInProject: boolean;
  canAuditionSeparately: boolean;
  badge: string;
  explanation: string;
};

export type Lyria4AuditionMode =
  | "untouched_a"
  | "mixed_b"
  | "solo_ai"
  | "separate_candidate";

export type Lyria4DecisionUndoEntry = {
  jobId: string;
  previousDecision: Lyria4JobDecision;
  nextDecision: Lyria4JobDecision;
};

export type Lyria4DecisionHistory = {
  past: Lyria4DecisionUndoEntry[];
  future: Lyria4DecisionUndoEntry[];
};

const ELIGIBILITY_ERROR_MESSAGES: Readonly<Record<string, { headline: string; explanation: string }>> = {
  pilot_disabled: {
    headline: "Lyria 4 private pilot is turned off",
    explanation:
      "This workspace is not accepting Lyria 4 pilot jobs until the trial flag is enabled.",
  },
  grant_missing: {
    headline: "Source lacks a private pilot grant",
    explanation:
      "Only cleared instrumental recordings with an active creator pilot grant may enter this trial.",
  },
  grant_revoked: {
    headline: "Pilot authorization was withdrawn",
    explanation:
      "The artist or rights holder withdrew consent for this recording. Pending or stored takes cannot be used.",
  },
  consent_withdrawn: {
    headline: "Creator consent was withdrawn",
    explanation:
      "Generation and audition are blocked because the source creator revoked consent.",
  },
  vocals_present: {
    headline: "Instrumental recordings only",
    explanation:
      "The Lyria 4 private trial excludes recordings with vocals.",
  },
  external_transfer_blocked: {
    headline: "External provider transfer is blocked",
    explanation:
      "Live provider transfer is not authorized without clearance; only approved simulated runs are active.",
  },
  selection_too_long: {
    headline: "Selection exceeds 30 seconds",
    explanation:
      "Shorten the bar selection so the outgoing reference clip stays within 30 seconds.",
  },
  insufficient_credits: {
    headline: "Not enough generation credits",
    explanation:
      "Your credit balance is lower than the quoted cost. No job was started and nothing was charged.",
  },
};

function normalizeDecision(value: string | null | undefined): Lyria4JobDecision {
  if (value === "kept" || value === "discarded") return value;
  return "undecided";
}

/**
 * Reuses Vision Sprint 70's section grid to resolve an aligned bar selection
 * (defaulting to 8 bars) within the 30-second pilot ceiling.
 */
export function resolveLyria4SectionSelection(
  grid: RemixSectionGrid | null | undefined,
  sectionIndex: number,
  options?: {
    bars?: number;
    bpm?: number | null;
    trackDurationSeconds?: number | null;
    sectionKinds?: readonly RemixSectionKind[] | null;
  },
): Lyria4SectionSelection {
  const requestedBars = Math.max(1, Math.min(16, Math.round(options?.bars ?? LYRIA4_DEFAULT_BARS)));
  const bpm =
    (typeof grid?.bpm === "number" && grid.bpm > 0 ? grid.bpm : null) ??
    (typeof options?.bpm === "number" && options.bpm > 0 ? options.bpm : null) ??
    120;
  const barSeconds = 240 / bpm;

  if (!grid || grid.sections.length === 0) {
    const startBar = Math.max(1, sectionIndex * LYRIA4_BARS_PER_SECTION + 1);
    const startSeconds = Math.max(0, (startBar - 1) * barSeconds);
    const maxAvail =
      typeof options?.trackDurationSeconds === "number" && options.trackDurationSeconds > 0
        ? Math.max(0.5, options.trackDurationSeconds - startSeconds)
        : requestedBars * barSeconds;
    const durationSeconds = Math.min(
      LYRIA4_MAX_SELECTION_SECONDS,
      maxAvail,
      requestedBars * barSeconds,
    );
    const valid = durationSeconds >= 0.5 && durationSeconds <= LYRIA4_MAX_SELECTION_SECONDS;
    return {
      sectionIndex: Math.max(0, sectionIndex),
      sectionLabel: `Bars ${startBar}–${startBar + requestedBars - 1}`,
      startBar,
      bars: requestedBars,
      startSeconds: Math.round(startSeconds * 1000) / 1000,
      durationSeconds: Math.round(durationSeconds * 1000) / 1000,
      valid,
      reason: valid ? null : "Selected bar window is too short or exceeds 30 seconds.",
    };
  }

  const clampedIndex = Math.max(0, Math.min(grid.sections.length - 1, sectionIndex));
  const startSection = grid.sections[clampedIndex];
  const first = grid.sections[0];
  const hasPickup =
    grid.kind === "bars" &&
    first !== undefined &&
    grid.sectionSeconds > 0 &&
    first.endSec - first.startSec < 0.75 * grid.sectionSeconds;
  const firstFullIndex = hasPickup ? 1 : 0;

  let startBar = 1;
  if (grid.kind === "bars") {
    startBar =
      clampedIndex < firstFullIndex
        ? 1
        : 1 + LYRIA4_BARS_PER_SECTION * (clampedIndex - firstFullIndex);
  } else {
    startBar = Math.max(1, Math.floor(startSection.startSec / barSeconds) + 1);
  }

  const kind = options?.sectionKinds?.[clampedIndex];
  const kindLabel =
    kind && kind !== "section" ? REMIX_SECTION_KIND_LABELS[kind] : null;
  const barRangeLabel = `Bars ${startBar}–${startBar + requestedBars - 1}`;
  const sectionLabel = kindLabel ? `${kindLabel} (${barRangeLabel})` : barRangeLabel;

  const targetEndSec = startSection.startSec + requestedBars * barSeconds;
  const maxTrackEnd =
    grid.durationSeconds > 0 ? grid.durationSeconds : targetEndSec;
  const rawDuration = Math.max(0, Math.min(maxTrackEnd, targetEndSec) - startSection.startSec);

  if (rawDuration <= 0.1) {
    return {
      sectionIndex: clampedIndex,
      sectionLabel,
      startBar,
      bars: requestedBars,
      startSeconds: Math.round(startSection.startSec * 1000) / 1000,
      durationSeconds: 0,
      valid: false,
      reason: "Selection reaches past the end of the track.",
    };
  }

  if (rawDuration > LYRIA4_MAX_SELECTION_SECONDS) {
    return {
      sectionIndex: clampedIndex,
      sectionLabel,
      startBar,
      bars: requestedBars,
      startSeconds: Math.round(startSection.startSec * 1000) / 1000,
      durationSeconds: Math.round(rawDuration * 1000) / 1000,
      valid: false,
      reason: `${requestedBars} bars lasts ${rawDuration.toFixed(1)}s, above the 30s pilot cap. Choose fewer bars.`,
    };
  }

  return {
    sectionIndex: clampedIndex,
    sectionLabel,
    startBar,
    bars: requestedBars,
    startSeconds: Math.round(startSection.startSec * 1000) / 1000,
    durationSeconds: Math.round(rawDuration * 1000) / 1000,
    valid: true,
    reason: null,
  };
}

/**
 * Produces deterministic 64-hex SHA-style fingerprint of the outgoing selection
 * metadata + track context when raw client bytes are not hashed synchronously.
 */
export function buildSelectionInputHash(input: {
  sourceTrackId: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
}): string {
  const seed = `${input.sourceTrackId}:${input.startBar}:${input.bars}:${input.startSeconds.toFixed(3)}:${input.durationSeconds.toFixed(3)}`;
  const words = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    for (let w = 0; w < words.length; w += 1) {
      words[w] = (Math.imul(words[w] ^ (code + w * 31), 0x01000193) >>> 0);
    }
  }
  return words.map((w) => w.toString(16).padStart(8, "0")).join("");
}

/**
 * Plain-language explanation of pending, denied, cancelled, failed, and ready states.
 */
export function describeLyria4JobState(
  job: Pick<
    Lyria4AccompanimentJobView,
    | "status"
    | "failureCode"
    | "failureMessage"
    | "creditRefundedCents"
    | "creditDebitedCents"
    | "quarantineReason"
    | "audioAvailable"
    | "outputIsolationStatus"
  > | null,
  error?: { code?: string | null; message?: string | null } | null,
): Lyria4JobStateSummary {
  if (error?.code && ELIGIBILITY_ERROR_MESSAGES[error.code]) {
    const known = ELIGIBILITY_ERROR_MESSAGES[error.code];
    return {
      category: "denied",
      badge: "Denied",
      headline: known.headline,
      explanation: error.message?.trim() ? `${known.explanation} (${error.message})` : known.explanation,
      canCancel: false,
      canReconcile: false,
      canCompare: false,
    };
  }
  if (error?.message) {
    return {
      category: "failed",
      badge: "Unavailable",
      headline: "Request did not succeed",
      explanation: error.message,
      canCancel: false,
      canReconcile: false,
      canCompare: false,
    };
  }
  if (!job) {
    return {
      category: "idle",
      badge: "Ready to quote",
      headline: "No accompaniment take yet",
      explanation:
        "Choose a section and instrument role, review the quoted cost, then generate a private pilot take.",
      canCancel: false,
      canReconcile: false,
      canCompare: false,
    };
  }

  switch (job.status) {
    case "queued":
    case "running":
      return {
        category: "pending",
        badge: job.status === "queued" ? "Queued" : "Generating",
        headline:
          job.status === "queued"
            ? "Queued for accompaniment generation"
            : "Generating private accompaniment",
        explanation:
          "Your untouched source recording stays intact. You can cancel while queued or running for an automatic credit refund.",
        canCancel: true,
        canReconcile: false,
        canCompare: false,
      };
    case "uncertain_timeout":
      return {
        category: "pending",
        badge: "Needs reconciliation",
        headline: "Provider timed out — outcome uncertain",
        explanation:
          "Reconcile status before retrying so you are never charged twice for a timed-out attempt.",
        canCancel: false,
        canReconcile: true,
        canCompare: false,
      };
    case "cancelled":
      return {
        category: "cancelled",
        badge: "Cancelled",
        headline: "Take cancelled before completion",
        explanation:
          job.creditRefundedCents > 0
            ? `Cancelled by you. ${job.creditRefundedCents}¢ refunded to your balance.`
            : "Cancelled by you with no charge kept.",
        canCancel: false,
        canReconcile: false,
        canCompare: false,
      };
    case "rejected":
    case "revoked":
      return {
        category: "denied",
        badge: job.status === "revoked" ? "Consent revoked" : "Rejected",
        headline:
          job.status === "revoked"
            ? "Stopped because authorization changed"
            : "Provider rejected this request",
        explanation:
          job.failureMessage ||
          "Access or prompt policy prevented completion. Unused credits were refunded.",
        canCancel: false,
        canReconcile: false,
        canCompare: false,
      };
    case "quarantined":
      return {
        category: "failed",
        badge: "Quarantined",
        headline: "Generated take failed safety checks",
        explanation:
          job.quarantineReason
            ? `Output failed audio validation (${job.quarantineReason}) and was quarantined instead of entering your project. Credits refunded.`
            : "Output failed audio validation and was quarantined. Credits refunded.",
        canCancel: false,
        canReconcile: false,
        canCompare: false,
      };
    case "failed":
      return {
        category: "failed",
        badge: "Failed",
        headline: "Generation failed",
        explanation:
          job.failureMessage ||
          "The accompaniment job did not finish cleanly. Unused credits were refunded.",
        canCancel: false,
        canReconcile: false,
        canCompare: false,
      };
    case "completed": {
      const isolation = describeLyria4IsolationMode(job.outputIsolationStatus);
      return {
        category: "ready",
        badge: isolation.canMixOverSource ? "AI · Isolated part" : "AI · Audition only",
        headline: isolation.canMixOverSource
          ? "AI accompaniment ready to compare"
          : "Candidate returned non-isolated audio",
        explanation: isolation.explanation,
        canCancel: false,
        canReconcile: false,
        canCompare: job.audioAvailable,
      };
    }
    default:
      return {
        category: "pending",
        badge: job.status,
        headline: `Job status: ${job.status}`,
        explanation: job.failureMessage ?? "Waiting for update.",
        canCancel: false,
        canReconcile: false,
        canCompare: false,
      };
  }
}

/**
 * Enforces the #2980 rule: only `isolated_part` candidates can be mixed over
 * the untouched performance or kept in the project. `full_stereo` or
 * `leaky_candidate` outputs may only be auditioned separately.
 */
export function describeLyria4IsolationMode(
  outputIsolationStatus: string | null | undefined,
): Lyria4IsolationCapability {
  if (outputIsolationStatus === "isolated_part") {
    return {
      canMixOverSource: true,
      canKeepInProject: true,
      canAuditionSeparately: true,
      badge: "Isolated & aligned part",
      explanation:
        "This AI-generated part is isolated and aligned to your selection, so you can level-match A/B over the untouched recording and keep or discard it privately.",
    };
  }
  if (outputIsolationStatus === "full_stereo") {
    return {
      canMixOverSource: false,
      canKeepInProject: false,
      canAuditionSeparately: true,
      badge: "Full stereo candidate (audition separately)",
      explanation:
        "Provider returned a full stereo mix rather than an isolated stem. You can audition it separately, but it cannot be mixed over or replace your untouched performance.",
    };
  }
  if (outputIsolationStatus === "leaky_candidate") {
    return {
      canMixOverSource: false,
      canKeepInProject: false,
      canAuditionSeparately: true,
      badge: "Leaky candidate (audition separately)",
      explanation:
        "Bleed from non-requested instruments was detected. Audition it separately only; it is blocked from mixing into your project.",
    };
  }
  return {
    canMixOverSource: false,
    canKeepInProject: false,
    canAuditionSeparately: false,
    badge: "Isolation unverified",
    explanation:
      "Isolation status is unknown, so mixing over your source recording is blocked.",
  };
}

/** Returns allowed A/B/solo audition buttons for a completed job. */
export function resolveAvailableAuditionModes(
  job: Pick<Lyria4AccompanimentJobView, "status" | "audioAvailable" | "outputIsolationStatus"> | null,
): Lyria4AuditionMode[] {
  if (!job || job.status !== "completed" || !job.audioAvailable) {
    return [];
  }
  const cap = describeLyria4IsolationMode(job.outputIsolationStatus);
  if (cap.canMixOverSource) {
    return ["untouched_a", "mixed_b", "solo_ai"];
  }
  if (cap.canAuditionSeparately) {
    return ["untouched_a", "separate_candidate"];
  }
  return [];
}

/** Linear RMS helper for browser Float32 buffers. */
export function computeFloatRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Computes clamped level-match trim (dB) so A/B comparison matches perceived
 * loudness between source and candidate buffers without automatic boosts > 12 dB.
 */
export function computeLevelMatchedTrimDb(
  sourceSamples: Float32Array,
  candidateSamples: Float32Array,
  maxAbsDb = 12,
): number {
  const srcRms = computeFloatRms(sourceSamples);
  const candRms = computeFloatRms(candidateSamples);
  if (srcRms <= 1e-6 || candRms <= 1e-6) return 0;
  const db = 20 * Math.log10(srcRms / candRms);
  const clamped = Math.max(-maxAbsDb, Math.min(maxAbsDb, db));
  return Math.round(clamped * 100) / 100;
}

export function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

/**
 * Browser-side pre-mastering sanity check verifying samples outside `[startSample -
 * fadeSamples, endSample + fadeSamples)` remain identical to the untouched source.
 */
export function verifySamplesUnchangedOutsideFades(
  sourceSamples: Float32Array,
  compositeSamples: Float32Array,
  window: { startSample: number; endSample: number; fadeSamples: number },
): {
  intact: boolean;
  checkedSamples: number;
  mismatchedSamples: number;
  firstMismatchIndex: number | null;
} {
  if (sourceSamples.length !== compositeSamples.length) {
    return {
      intact: false,
      checkedSamples: sourceSamples.length,
      mismatchedSamples: Math.abs(sourceSamples.length - compositeSamples.length) || 1,
      firstMismatchIndex: 0,
    };
  }
  const protectedStart = Math.max(0, window.startSample - window.fadeSamples);
  const protectedEnd = Math.min(sourceSamples.length, window.endSample + window.fadeSamples);
  let checkedSamples = 0;
  let mismatchedSamples = 0;
  let firstMismatchIndex: number | null = null;
  for (let i = 0; i < sourceSamples.length; i += 1) {
    if (i >= protectedStart && i < protectedEnd) continue;
    checkedSamples += 1;
    if (sourceSamples[i] !== compositeSamples[i]) {
      mismatchedSamples += 1;
      if (firstMismatchIndex === null) firstMismatchIndex = i;
    }
  }
  return {
    intact: mismatchedSamples === 0,
    checkedSamples,
    mismatchedSamples,
    firstMismatchIndex,
  };
}

export function createDecisionHistory(): Lyria4DecisionHistory {
  return { past: [], future: [] };
}

export function pushDecisionUndo(
  history: Lyria4DecisionHistory,
  entry: Lyria4DecisionUndoEntry,
): Lyria4DecisionHistory {
  if (entry.previousDecision === entry.nextDecision) return history;
  return {
    past: [...history.past, entry].slice(-50),
    future: [],
  };
}

export function popDecisionUndo(history: Lyria4DecisionHistory): {
  history: Lyria4DecisionHistory;
  entry: Lyria4DecisionUndoEntry | null;
} {
  if (history.past.length === 0) {
    return { history, entry: null };
  }
  const entry = history.past[history.past.length - 1];
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [entry, ...history.future].slice(0, 50),
    },
    entry,
  };
}

export type Lyria4ShortcutCommand =
  | { kind: "switch_mode"; mode: Lyria4AuditionMode }
  | { kind: "keep" }
  | { kind: "discard" }
  | { kind: "undo" };

/**
 * Keyboard shortcuts inside the Lyria 4 comparison toolbar/region:
 * - A: untouched A
 * - B: mixed B (when isolated) or separate candidate (when non-isolated)
 * - S: solo AI take (when isolated)
 * - K: keep take (when isolated)
 * - D: discard take
 * - Ctrl/Cmd+Z: undo last decision (no recharge)
 */
export function lyria4ComparisonShortcut(input: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  typing: boolean;
  job: Pick<
    Lyria4AccompanimentJobView,
    "status" | "audioAvailable" | "outputIsolationStatus" | "decisionState"
  > | null;
}): Lyria4ShortcutCommand | null {
  if (input.typing || input.altKey) return null;
  const mod = Boolean(input.ctrlKey || input.metaKey);
  const key = input.key.toLowerCase();

  if (mod && key === "z" && !input.shiftKey) {
    return { kind: "undo" };
  }
  if (mod || !input.job) return null;

  const modes = resolveAvailableAuditionModes(input.job);
  if (modes.length === 0) return null;

  if (key === "a" && modes.includes("untouched_a")) {
    return { kind: "switch_mode", mode: "untouched_a" };
  }
  if (key === "b") {
    if (modes.includes("mixed_b")) return { kind: "switch_mode", mode: "mixed_b" };
    if (modes.includes("separate_candidate")) {
      return { kind: "switch_mode", mode: "separate_candidate" };
    }
  }
  if (key === "s" && modes.includes("solo_ai")) {
    return { kind: "switch_mode", mode: "solo_ai" };
  }
  const iso = describeLyria4IsolationMode(input.job.outputIsolationStatus);
  if (key === "k" && iso.canKeepInProject && normalizeDecision(input.job.decisionState) !== "kept") {
    return { kind: "keep" };
  }
  if (key === "d" && normalizeDecision(input.job.decisionState) !== "discarded") {
    return { kind: "discard" };
  }
  return null;
}
