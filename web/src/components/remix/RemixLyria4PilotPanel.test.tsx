import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Lyria4AccompanimentJobView, Lyria4QuoteResponse } from "../../lib/api";
import {
  RemixLyria4PilotPanel,
  type RemixLyria4PilotModel,
} from "./RemixLyria4PilotPanel";

function sampleJob(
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

function sampleQuote(): Lyria4QuoteResponse {
  return {
    quoteId: "l4q-1",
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
    quotedCostCents: 6,
    policyVersion: "2026-12-15.v1",
    grantId: "grant-1",
    expiresAt: "2026-12-15T23:00:00.000Z",
    quoteSignature: "sig",
  };
}

function baseModel(
  overrides: Partial<RemixLyria4PilotModel> = {},
): RemixLyria4PilotModel {
  return {
    trackTitle: "Midnight Piano Study",
    selection: {
      sectionIndex: 0,
      sectionLabel: "Intro (Bars 1–8)",
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      valid: true,
      reason: null,
    },
    sections: [
      { index: 0, label: "Intro · Bar 1" },
      { index: 1, label: "Verse · Bar 5" },
    ],
    selectedSectionIndex: 0,
    onSelectSection: () => undefined,
    bars: 8,
    onBarsChange: () => undefined,
    role: "percussion",
    onRoleChange: () => undefined,
    prompt: "Tight brushed acoustic percussion",
    onPromptChange: () => undefined,
    quote: null,
    quoting: false,
    submitting: false,
    onRequestQuote: () => undefined,
    onCancelQuote: () => undefined,
    onConfirmGenerate: () => undefined,
    jobs: [],
    selectedJobId: null,
    onSelectJob: () => undefined,
    auditionMode: "untouched_a",
    auditionPlaying: false,
    levelMatchEnabled: true,
    levelMatchGainDb: -2.4,
    onSelectAuditionMode: () => undefined,
    onToggleAuditionPlayback: () => undefined,
    onToggleLevelMatch: () => undefined,
    onCancelJob: () => undefined,
    onReconcileJob: () => undefined,
    onDecideJob: () => undefined,
    canUndoDecision: false,
    onUndoDecision: () => undefined,
    preservation: null,
    verifyingPreservation: false,
    onVerifyPreservation: () => undefined,
    error: null,
    busyAction: false,
    ...overrides,
  };
}

describe("RemixLyria4PilotPanel (#2980)", () => {
  it("renders outgoing audio selection, provider, quoted cost, and private AI labels before confirmation", () => {
    const html = renderToStaticMarkup(
      <RemixLyria4PilotPanel
        locked={false}
        model={baseModel({ quote: sampleQuote() })}
      />,
    );

    expect(html).toContain("AI-generated material");
    expect(html).toContain("Private pilot only");
    expect(html).toContain("Midnight Piano Study");
    expect(html).toContain("google-lyria-4 (simulated)");
    expect(html).toContain("6¢");
    expect(html).toContain("Confirm &amp; generate (6¢)");
    expect(html).toContain("role=\"status\"");
    expect(html).toContain("aria-live=\"polite\"");
  });

  it("renders accessible A/B, solo, level-match, preservation verification, keep/discard, and undo for isolated_part takes", () => {
    const html = renderToStaticMarkup(
      <RemixLyria4PilotPanel
        locked={false}
        model={baseModel({
          jobs: [sampleJob()],
          selectedJobId: "job-1",
          auditionMode: "mixed_b",
          canUndoDecision: true,
          preservation: {
            jobId: "job-1",
            sourceOrigin: "simulated_fixture",
            levelMatchGainDb: -2.4,
            fadeSeconds: 0.02,
            report: {
              intact: true,
              checkedSamples: 57600,
              mismatchedSamples: 0,
              firstMismatchSampleIndex: null,
              editStartFrame: 0,
              editEndFrame: 256000,
              fadeFrames: 320,
              sourceSha256: "e".repeat(64),
              compositeSha256: "f".repeat(64),
            },
          },
        })}
      />,
    );

    expect(html).toContain('role="toolbar"');
    expect(html).toContain("A · Untouched");
    expect(html).toContain("B · With AI take");
    expect(html).toContain("Solo · AI take");
    expect(html).toContain("Level-match (-2.4 dB)");
    expect(html).toContain("Source unchanged outside edit fades");
    expect(html).toContain("Keep in private project");
    expect(html).toContain("Discard take");
    expect(html).toContain("Undo decision (0¢)");
    expect(html).not.toContain("Audition separately only");
  });

  it("restricts full_stereo and leaky_candidate takes to separate audition and hides Keep", () => {
    for (const status of ["full_stereo", "leaky_candidate"]) {
      const html = renderToStaticMarkup(
        <RemixLyria4PilotPanel
          locked={false}
          model={baseModel({
            jobs: [sampleJob({ outputIsolationStatus: status, canMixOverSource: false })],
            selectedJobId: "job-1",
          })}
        />,
      );

      expect(html).toContain("Audition separately");
      expect(html).toContain("Audition separately only");
      expect(html).not.toContain("Keep in private project");
      expect(html).not.toContain("B · With AI take");
    }
  });
});
