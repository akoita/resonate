/**
 * Evaluation protocol, safety stop-gates, and budget constraints for the
 * private Lyria 4 accompaniment pilot (#2982).
 *
 * Requires provider clearance, fixture permission, pricing reconfirmation,
 * explicit spend approval, and live responses before producing a non-blocked
 * recommendation. Never permits public customer rollout or recruitment.
 */

export const LYRIA4_EVAL_INSTRUMENTAL_COUNT = 12;
export const LYRIA4_EVAL_ATTEMPTS_PER_INSTRUMENTAL = 2;
export const LYRIA4_EVAL_MAX_RENDERS =
  LYRIA4_EVAL_INSTRUMENTAL_COUNT * LYRIA4_EVAL_ATTEMPTS_PER_INSTRUMENTAL; // 24
export const LYRIA4_EVAL_MAX_ISOLATION_CALLS = 24;
export const LYRIA4_EVAL_UNIT_COST_CENTS = 10; // $0.10 per call before infra
export const LYRIA4_EVAL_MAX_BUDGET_CENTS =
  (LYRIA4_EVAL_MAX_RENDERS + LYRIA4_EVAL_MAX_ISOLATION_CALLS) *
  LYRIA4_EVAL_UNIT_COST_CENTS; // 480c ($4.80)

export type Lyria4EvaluationAcceptance =
  | "lyria4"
  | "manual_or_existing"
  | "neither";

export type Lyria4EvaluationAttempt = {
  instrumentalId: string;
  attemptNumber: 1 | 2;
  /** Compared at matched listening loudness against baseline edits. */
  matchedLevelVerified: boolean;
  /** Signed or absolute timing/tempo drift in milliseconds. */
  driftMs: number;
  /** True if leaked source/unrequested instruments appear in isolated stems. */
  bleedDetected: boolean;
  /** True if model injected unintended vocal/speech artifacts. */
  unintendedVocalsDetected: boolean;
  acceptance: Lyria4EvaluationAcceptance;
  rejectionReason?: string | null;
  elapsedMs: number;
  renderCostCents: number;
  isolationCostCents: number;
};

export type Lyria4EvaluationRunInput = {
  transportMode: "simulated" | "live";
  providerClearanceApproved: boolean;
  fixturePermissionApproved: boolean;
  spendApprovalApproved: boolean;
  pricingReconfirmed: boolean;
  approvedBudgetCents?: number;
  unauthorizedTransfers: number;
  doubleBillingIncidents: number;
  sourceSampleMutations: number;
  publicExposures: number;
  undoAndReopenVerified: boolean;
  attempts: Lyria4EvaluationAttempt[];
};

export type Lyria4EvaluationRecommendation =
  | "blocked_simulated_only"
  | "advance_to_approved_musician_eval"
  | "revise"
  | "stop";

export type Lyria4EvaluationMetrics = {
  attemptCount: number;
  instrumentalCount: number;
  matchedLevelVerifiedCount: number;
  avgDriftMs: number;
  bleedCount: number;
  unintendedVocalsCount: number;
  acceptedLyria4Count: number;
  acceptedBaselineCount: number;
  acceptedNeitherCount: number;
  rejectionReasons: Record<string, number>;
  medianElapsedMs: number;
  totalCostCents: number;
  costPerAcceptedEditCents: number | null;
};

export type Lyria4EvaluationDecision = {
  status: "blocked" | "stopped" | "evaluated";
  recommendation: Lyria4EvaluationRecommendation;
  blockingReasons: string[];
  stopReasons: string[];
  maxApprovedSpendCents: number;
  canRecommendMusicianEval: boolean;
  allowCustomerRollout: false;
  undoAndReopenVerified: boolean;
  metrics: Lyria4EvaluationMetrics;
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function summarizeAttempts(
  attempts: readonly Lyria4EvaluationAttempt[],
): Lyria4EvaluationMetrics {
  const uniqueInstrumentals = new Set(attempts.map((a) => a.instrumentalId));
  let matchedLevelVerifiedCount = 0;
  let driftSum = 0;
  let bleedCount = 0;
  let unintendedVocalsCount = 0;
  let acceptedLyria4Count = 0;
  let acceptedBaselineCount = 0;
  let acceptedNeitherCount = 0;
  let totalCostCents = 0;
  const rejectionReasons: Record<string, number> = {};
  const elapsed: number[] = [];

  for (const attempt of attempts) {
    if (attempt.matchedLevelVerified) matchedLevelVerifiedCount += 1;
    driftSum += Math.abs(attempt.driftMs);
    if (attempt.bleedDetected) bleedCount += 1;
    if (attempt.unintendedVocalsDetected) unintendedVocalsCount += 1;
    if (attempt.acceptance === "lyria4") acceptedLyria4Count += 1;
    else if (attempt.acceptance === "manual_or_existing") {
      acceptedBaselineCount += 1;
    } else {
      acceptedNeitherCount += 1;
    }
    if (attempt.rejectionReason && attempt.rejectionReason.trim()) {
      const key = attempt.rejectionReason.trim();
      rejectionReasons[key] = (rejectionReasons[key] ?? 0) + 1;
    }
    elapsed.push(Math.max(0, attempt.elapsedMs));
    totalCostCents += Math.max(0, attempt.renderCostCents) + Math.max(0, attempt.isolationCostCents);
  }

  return {
    attemptCount: attempts.length,
    instrumentalCount: uniqueInstrumentals.size,
    matchedLevelVerifiedCount,
    avgDriftMs:
      attempts.length > 0
        ? Math.round((driftSum / attempts.length) * 100) / 100
        : 0,
    bleedCount,
    unintendedVocalsCount,
    acceptedLyria4Count,
    acceptedBaselineCount,
    acceptedNeitherCount,
    rejectionReasons,
    medianElapsedMs: median(elapsed),
    totalCostCents,
    costPerAcceptedEditCents:
      acceptedLyria4Count > 0
        ? Math.round((totalCostCents / acceptedLyria4Count) * 100) / 100
        : null,
  };
}

/**
 * Evaluates whether live Lyria 4 pilot benchmarking is unblocked and whether an
 * evaluated run should advance to a separately approved musician evaluation,
 * revise, or stop immediately.
 */
export function evaluateLyria4PilotGate(
  input: Lyria4EvaluationRunInput,
): Lyria4EvaluationDecision {
  const metrics = summarizeAttempts(input.attempts);
  const blockingReasons: string[] = [];
  const stopReasons: string[] = [];

  if (input.transportMode !== "live") {
    blockingReasons.push("simulated_responses_only");
  }
  if (!input.providerClearanceApproved) {
    blockingReasons.push("missing_provider_clearance");
  }
  if (!input.fixturePermissionApproved) {
    blockingReasons.push("missing_fixture_permission");
  }
  if (!input.spendApprovalApproved) {
    blockingReasons.push("missing_explicit_spend_approval");
  }
  if (!input.pricingReconfirmed) {
    blockingReasons.push("pricing_not_reconfirmed");
  }
  if (
    typeof input.approvedBudgetCents === "number" &&
    input.approvedBudgetCents > LYRIA4_EVAL_MAX_BUDGET_CENTS
  ) {
    blockingReasons.push("budget_exceeds_pilot_cap");
  }

  if (input.unauthorizedTransfers > 0) {
    stopReasons.push("unauthorized_transfer_detected");
  }
  if (input.doubleBillingIncidents > 0) {
    stopReasons.push("double_billing_detected");
  }
  if (input.sourceSampleMutations > 0) {
    stopReasons.push("source_sample_mutation_detected");
  }
  if (input.publicExposures > 0) {
    stopReasons.push("public_exposure_detected");
  }

  if (stopReasons.length > 0) {
    return {
      status: "stopped",
      recommendation: "stop",
      blockingReasons,
      stopReasons,
      maxApprovedSpendCents: LYRIA4_EVAL_MAX_BUDGET_CENTS,
      canRecommendMusicianEval: false,
      allowCustomerRollout: false,
      undoAndReopenVerified: input.undoAndReopenVerified,
      metrics,
    };
  }

  if (blockingReasons.length > 0) {
    return {
      status: "blocked",
      recommendation: "blocked_simulated_only",
      blockingReasons,
      stopReasons: [],
      maxApprovedSpendCents: LYRIA4_EVAL_MAX_BUDGET_CENTS,
      canRecommendMusicianEval: false,
      allowCustomerRollout: false,
      undoAndReopenVerified: input.undoAndReopenVerified,
      metrics,
    };
  }

  if (metrics.totalCostCents > LYRIA4_EVAL_MAX_BUDGET_CENTS) {
    blockingReasons.push("actual_spend_exceeds_480_cents_cap");
  }

  const meetsMinimumSample =
    metrics.instrumentalCount >= LYRIA4_EVAL_INSTRUMENTAL_COUNT &&
    metrics.attemptCount >= LYRIA4_EVAL_MAX_RENDERS;
  const allMatchedLevel =
    metrics.attemptCount > 0 &&
    metrics.matchedLevelVerifiedCount === metrics.attemptCount;
  const cleanArtifacts =
    metrics.unintendedVocalsCount === 0 &&
    metrics.bleedCount <= Math.floor(metrics.attemptCount * 0.25);
  const qualityCompetitive =
    metrics.acceptedLyria4Count > 0 &&
    metrics.acceptedLyria4Count >= metrics.acceptedBaselineCount &&
    metrics.avgDriftMs <= 35;

  const canAdvance =
    blockingReasons.length === 0 &&
    meetsMinimumSample &&
    allMatchedLevel &&
    cleanArtifacts &&
    qualityCompetitive &&
    input.undoAndReopenVerified;

  return {
    status: blockingReasons.length > 0 ? "blocked" : "evaluated",
    recommendation:
      blockingReasons.length > 0
        ? "blocked_simulated_only"
        : canAdvance
          ? "advance_to_approved_musician_eval"
          : "revise",
    blockingReasons,
    stopReasons: [],
    maxApprovedSpendCents: LYRIA4_EVAL_MAX_BUDGET_CENTS,
    canRecommendMusicianEval: canAdvance,
    allowCustomerRollout: false,
    undoAndReopenVerified: input.undoAndReopenVerified,
    metrics,
  };
}
