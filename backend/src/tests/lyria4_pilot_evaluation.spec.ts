import {
  LYRIA4_EVAL_ATTEMPTS_PER_INSTRUMENTAL,
  LYRIA4_EVAL_INSTRUMENTAL_COUNT,
  LYRIA4_EVAL_MAX_BUDGET_CENTS,
  LYRIA4_EVAL_MAX_ISOLATION_CALLS,
  LYRIA4_EVAL_MAX_RENDERS,
  LYRIA4_EVAL_UNIT_COST_CENTS,
  evaluateLyria4PilotGate,
  type Lyria4EvaluationAttempt,
} from "../modules/remix/lyria4-pilot-evaluation";

function makeAttempt(
  index: number,
  attemptNumber: 1 | 2,
  overrides: Partial<Lyria4EvaluationAttempt> = {},
): Lyria4EvaluationAttempt {
  return {
    instrumentalId: `inst-${index + 1}`,
    attemptNumber,
    matchedLevelVerified: true,
    driftMs: 12,
    bleedDetected: false,
    unintendedVocalsDetected: false,
    acceptance: "lyria4",
    rejectionReason: null,
    elapsedMs: 4200,
    renderCostCents: LYRIA4_EVAL_UNIT_COST_CENTS,
    isolationCostCents: LYRIA4_EVAL_UNIT_COST_CENTS,
    ...overrides,
  };
}

function fullCohortAttempts(
  overrides?: (index: number, attemptNumber: 1 | 2) => Partial<Lyria4EvaluationAttempt>,
): Lyria4EvaluationAttempt[] {
  const list: Lyria4EvaluationAttempt[] = [];
  for (let i = 0; i < LYRIA4_EVAL_INSTRUMENTAL_COUNT; i += 1) {
    for (const attemptNum of [1, 2] as const) {
      list.push(makeAttempt(i, attemptNum, overrides?.(i, attemptNum)));
    }
  }
  return list;
}

describe("Lyria 4 pilot quality evaluation & stop-gate rubric (#2982)", () => {
  it("pins the 12x2 ($4.80) budget constants", () => {
    expect(LYRIA4_EVAL_INSTRUMENTAL_COUNT).toBe(12);
    expect(LYRIA4_EVAL_ATTEMPTS_PER_INSTRUMENTAL).toBe(2);
    expect(LYRIA4_EVAL_MAX_RENDERS).toBe(24);
    expect(LYRIA4_EVAL_MAX_ISOLATION_CALLS).toBe(24);
    expect(LYRIA4_EVAL_UNIT_COST_CENTS).toBe(10);
    expect(LYRIA4_EVAL_MAX_BUDGET_CENTS).toBe(480);
  });

  it("reports BLOCKED when only simulated responses or missing approvals exist", () => {
    const decision = evaluateLyria4PilotGate({
      transportMode: "simulated",
      providerClearanceApproved: false,
      fixturePermissionApproved: false,
      spendApprovalApproved: false,
      pricingReconfirmed: false,
      unauthorizedTransfers: 0,
      doubleBillingIncidents: 0,
      sourceSampleMutations: 0,
      publicExposures: 0,
      undoAndReopenVerified: true,
      attempts: fullCohortAttempts(),
    });

    expect(decision.status).toBe("blocked");
    expect(decision.recommendation).toBe("blocked_simulated_only");
    expect(decision.canRecommendMusicianEval).toBe(false);
    expect(decision.allowCustomerRollout).toBe(false);
    expect(decision.blockingReasons).toEqual([
      "simulated_responses_only",
      "missing_provider_clearance",
      "missing_fixture_permission",
      "missing_explicit_spend_approval",
      "pricing_not_reconfirmed",
    ]);
  });

  it("stops immediately on unauthorized transfer, double billing, source alteration, or public exposure", () => {
    for (const field of [
      "unauthorizedTransfers",
      "doubleBillingIncidents",
      "sourceSampleMutations",
      "publicExposures",
    ] as const) {
      const decision = evaluateLyria4PilotGate({
        transportMode: "live",
        providerClearanceApproved: true,
        fixturePermissionApproved: true,
        spendApprovalApproved: true,
        pricingReconfirmed: true,
        unauthorizedTransfers: 0,
        doubleBillingIncidents: 0,
        sourceSampleMutations: 0,
        publicExposures: 0,
        undoAndReopenVerified: true,
        attempts: fullCohortAttempts(),
        [field]: 1,
      });

      expect(decision.status).toBe("stopped");
      expect(decision.recommendation).toBe("stop");
      expect(decision.canRecommendMusicianEval).toBe(false);
      expect(decision.allowCustomerRollout).toBe(false);
      expect(decision.stopReasons.length).toBeGreaterThan(0);
    }
  });

  it("computes matched-level metrics including neither, rejection reasons, cost per accepted edit, and recommends musician eval only when clean", () => {
    const attempts = fullCohortAttempts((idx, attempt) => {
      if (idx === 0 && attempt === 2) {
        return { acceptance: "neither", rejectionReason: "timing_drift" };
      }
      if (idx === 1 && attempt === 1) {
        return { acceptance: "manual_or_existing", rejectionReason: "thin_snare" };
      }
      return {};
    });

    const decision = evaluateLyria4PilotGate({
      transportMode: "live",
      providerClearanceApproved: true,
      fixturePermissionApproved: true,
      spendApprovalApproved: true,
      pricingReconfirmed: true,
      approvedBudgetCents: 480,
      unauthorizedTransfers: 0,
      doubleBillingIncidents: 0,
      sourceSampleMutations: 0,
      publicExposures: 0,
      undoAndReopenVerified: true,
      attempts,
    });

    expect(decision.status).toBe("evaluated");
    expect(decision.recommendation).toBe("advance_to_approved_musician_eval");
    expect(decision.canRecommendMusicianEval).toBe(true);
    expect(decision.allowCustomerRollout).toBe(false);
    expect(decision.metrics).toMatchObject({
      attemptCount: 24,
      instrumentalCount: 12,
      matchedLevelVerifiedCount: 24,
      acceptedLyria4Count: 22,
      acceptedBaselineCount: 1,
      acceptedNeitherCount: 1,
      rejectionReasons: { timing_drift: 1, thin_snare: 1 },
      totalCostCents: 480,
    });
    expect(decision.metrics.costPerAcceptedEditCents).toBeCloseTo(21.82, 2);

    // Requires undo/reopen verification to advance.
    const withoutUndo = evaluateLyria4PilotGate({
      transportMode: "live",
      providerClearanceApproved: true,
      fixturePermissionApproved: true,
      spendApprovalApproved: true,
      pricingReconfirmed: true,
      unauthorizedTransfers: 0,
      doubleBillingIncidents: 0,
      sourceSampleMutations: 0,
      publicExposures: 0,
      undoAndReopenVerified: false,
      attempts,
    });
    expect(withoutUndo.recommendation).toBe("revise");
    expect(withoutUndo.canRecommendMusicianEval).toBe(false);
  });
});
