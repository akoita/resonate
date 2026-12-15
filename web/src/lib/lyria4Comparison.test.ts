import { describe, expect, it } from "vitest";
import type { Lyria4AccompanimentJobView, RemixSectionGrid } from "./api";
import {
  buildSelectionInputHash,
  computeLevelMatchedTrimDb,
  createDecisionHistory,
  dbToLinearGain,
  describeLyria4IsolationMode,
  describeLyria4JobState,
  lyria4ComparisonShortcut,
  popDecisionUndo,
  pushDecisionUndo,
  resolveAvailableAuditionModes,
  resolveLyria4SectionSelection,
  verifySamplesUnchangedOutsideFades,
} from "./lyria4Comparison";

function baseJob(
  overrides: Partial<Lyria4AccompanimentJobView> = {},
): Lyria4AccompanimentJobView {
  return {
    id: "job-1",
    remixProjectId: "proj-1",
    sourceTrackId: "track-1",
    sourceVersion: "rev-1",
    inputHash: "a".repeat(64),
    startBar: 1,
    bars: 8,
    startSeconds: 0,
    durationSeconds: 16,
    accompanimentRole: "percussion",
    promptHash: "b".repeat(64),
    provider: "google-lyria-4",
    operation: "private_accompaniment",
    transportMode: "simulated",
    quoteId: "l4q-1",
    quotedCostCents: 6,
    policyVersion: "2026-12-15.v1",
    grantId: "grant-1",
    status: "completed",
    attemptCount: 1,
    creditStatus: "debited",
    creditDebitedCents: 6,
    creditRefundedCents: 0,
    audioAvailable: true,
    outputMimeType: "audio/wav",
    outputBytes: 640044,
    outputSha256: "d".repeat(64),
    outputDurationSeconds: 16,
    outputIsolationStatus: "isolated_part",
    quarantineReason: null,
    lineageEvidence: null,
    markingEvidence: null,
    failureCode: null,
    failureMessage: null,
    cancelledAt: null,
    completedAt: "2026-12-15T22:00:00.000Z",
    reconciledAt: null,
    decisionState: "undecided",
    decidedAt: null,
    canMixOverSource: true,
    privatePilotOnly: true,
    createdAt: "2026-12-15T21:59:50.000Z",
    updatedAt: "2026-12-15T22:00:00.000Z",
    ...overrides,
  };
}

describe("lyria4Comparison (#2980)", () => {
  const barGrid: RemixSectionGrid = {
    kind: "bars",
    bpm: 120,
    sectionSeconds: 16,
    durationSeconds: 64,
    sections: [
      { startSec: 0, endSec: 16 },
      { startSec: 16, endSec: 32 },
      { startSec: 32, endSec: 48 },
      { startSec: 48, endSec: 64 },
    ],
  };

  it("reuses Vision Sprint 70 section grids for 8-bar selection and enforces <=30s cap", () => {
    const sel = resolveLyria4SectionSelection(barGrid, 1, {
      bars: 8,
      sectionKinds: ["intro", "verse", "chorus", "outro"],
    });
    expect(sel.valid).toBe(true);
    expect(sel.startBar).toBe(9);
    expect(sel.bars).toBe(8);
    expect(sel.startSeconds).toBe(16);
    expect(sel.durationSeconds).toBe(16);
    expect(sel.sectionLabel).toBe("Verse (Bars 9–16)");

    // 16 bars at 90 BPM = 42.67s > 30s ceiling.
    const slowGrid: RemixSectionGrid = { ...barGrid, bpm: 90, durationSeconds: 64 };
    const tooLong = resolveLyria4SectionSelection(slowGrid, 0, { bars: 16 });
    expect(tooLong.valid).toBe(false);
    expect(tooLong.reason).toContain("30s");

    const digest = buildSelectionInputHash({
      sourceTrackId: "track-1",
      startBar: sel.startBar,
      bars: sel.bars,
      startSeconds: sel.startSeconds,
      durationSeconds: sel.durationSeconds,
    });
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
  });

  it("explains pending, denied, cancelled, timeout reconciliation, and failed states", () => {
    expect(describeLyria4JobState(baseJob({ status: "queued" }))).toMatchObject({
      category: "pending",
      canCancel: true,
    });
    expect(
      describeLyria4JobState(baseJob({ status: "uncertain_timeout" })),
    ).toMatchObject({
      category: "pending",
      canReconcile: true,
    });
    expect(
      describeLyria4JobState(
        baseJob({ status: "cancelled", creditRefundedCents: 6 }),
      ).explanation,
    ).toContain("6¢ refunded");
    expect(
      describeLyria4JobState(null, { code: "consent_withdrawn" }),
    ).toMatchObject({
      category: "denied",
      canCompare: false,
    });
    expect(
      describeLyria4JobState(
        baseJob({ status: "quarantined", quarantineReason: "invalid_wav_header" }),
      ).explanation,
    ).toContain("invalid_wav_header");
  });

  it("allows mixing/keeping only isolated_part outputs and restricts full_stereo/leaky_candidate", () => {
    expect(describeLyria4IsolationMode("isolated_part")).toMatchObject({
      canMixOverSource: true,
      canKeepInProject: true,
    });
    expect(
      resolveAvailableAuditionModes(baseJob({ outputIsolationStatus: "isolated_part" })),
    ).toEqual(["untouched_a", "mixed_b", "solo_ai"]);

    for (const status of ["full_stereo", "leaky_candidate"]) {
      expect(describeLyria4IsolationMode(status)).toMatchObject({
        canMixOverSource: false,
        canKeepInProject: false,
        canAuditionSeparately: true,
      });
      expect(
        resolveAvailableAuditionModes(baseJob({ outputIsolationStatus: status })),
      ).toEqual(["untouched_a", "separate_candidate"]);
    }
  });

  it("computes clamped level-match trim and verifies untouched samples outside edit fades", () => {
    const src = new Float32Array(2000).fill(0.5);
    const cand = new Float32Array(500).fill(0.25);
    const trimDb = computeLevelMatchedTrimDb(src, cand);
    expect(trimDb).toBeCloseTo(6.02, 1);
    expect(dbToLinearGain(trimDb)).toBeCloseTo(2, 1);

    const intactCopy = new Float32Array(src);
    intactCopy[500] = 0.75; // Inside edit window [400, 900)
    expect(
      verifySamplesUnchangedOutsideFades(src, intactCopy, {
        startSample: 400,
        endSample: 900,
        fadeSamples: 20,
      }),
    ).toEqual({
      intact: true,
      checkedSamples: 1460,
      mismatchedSamples: 0,
      firstMismatchIndex: null,
    });

    const alteredCopy = new Float32Array(intactCopy);
    alteredCopy[50] = 0.42; // Strictly outside fade bounds!
    expect(
      verifySamplesUnchangedOutsideFades(src, alteredCopy, {
        startSample: 400,
        endSample: 900,
        fadeSamples: 20,
      }),
    ).toMatchObject({
      intact: false,
      mismatchedSamples: 1,
      firstMismatchIndex: 50,
    });
  });

  it("tracks decision undo stack without recharge and maps comparison keyboard shortcuts", () => {
    let history = createDecisionHistory();
    history = pushDecisionUndo(history, {
      jobId: "job-1",
      previousDecision: "undecided",
      nextDecision: "kept",
    });
    const popped = popDecisionUndo(history);
    expect(popped.entry).toEqual({
      jobId: "job-1",
      previousDecision: "undecided",
      nextDecision: "kept",
    });

    const job = baseJob();
    expect(
      lyria4ComparisonShortcut({ key: "a", typing: false, job }),
    ).toEqual({ kind: "switch_mode", mode: "untouched_a" });
    expect(
      lyria4ComparisonShortcut({ key: "b", typing: false, job }),
    ).toEqual({ kind: "switch_mode", mode: "mixed_b" });
    expect(
      lyria4ComparisonShortcut({ key: "s", typing: false, job }),
    ).toEqual({ kind: "switch_mode", mode: "solo_ai" });
    expect(
      lyria4ComparisonShortcut({ key: "k", typing: false, job }),
    ).toEqual({ kind: "keep" });
    expect(
      lyria4ComparisonShortcut({ key: "d", typing: false, job }),
    ).toEqual({ kind: "discard" });
    expect(
      lyria4ComparisonShortcut({ key: "z", ctrlKey: true, typing: false, job }),
    ).toEqual({ kind: "undo" });
    // Typing into an input suppresses comparison keys.
    expect(
      lyria4ComparisonShortcut({ key: "b", typing: true, job }),
    ).toBeNull();
    // Non-isolated output maps B to separate audition and disables Keep.
    const leaky = baseJob({ outputIsolationStatus: "leaky_candidate" });
    expect(
      lyria4ComparisonShortcut({ key: "b", typing: false, job: leaky }),
    ).toEqual({ kind: "switch_mode", mode: "separate_candidate" });
    expect(
      lyria4ComparisonShortcut({ key: "k", typing: false, job: leaky }),
    ).toBeNull();
  });
});
