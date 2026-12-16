---
title: "Lyria 4 Private Pilot — Accompaniment Quality Evaluation & Expansion Gate"
status: blocked
issue: "https://github.com/akoita/resonate/issues/2982"
milestone: "Vision Sprint 71 (Milestone 70)"
related:
  - docs/rfc/lyria-3-5-evaluation.md
  - docs/rfc/lyria-4-private-trial-eligibility.md
  - docs/rfc/lyria-4-private-trial-verification.md
date: 2026-12-16
---

# Lyria 4 Private Pilot — Quality Evaluation & Decision Record (#2982)

> **Status: BLOCKED (simulated-only).**
> **Decision: Do NOT run live requests, expand the pilot, recruit customers, or roll out.**
> Prior context: [#1542 / `lyria-3-5-evaluation.md`](lyria-3-5-evaluation.md).

## 1. Current Blocking Verdict

Under `evaluateLyria4PilotGate` (`backend/src/modules/remix/lyria4-pilot-evaluation.ts`), live evaluation is **blocked** (`status: "blocked"`, `recommendation: "blocked_simulated_only"`) because only the local `SimulatedLyria4AccompanimentTransport` (`LYRIA_4_EXTERNAL_REQUESTS_ENABLED=false`) has been exercised:

1. **Provider clearance (`providerClearanceApproved`):** Missing written/API clearance and enterprise data-processing indemnity terms from Google for sending licensed instrumental audio clips to Lyria 4.
2. **Fixture permission (`fixturePermissionApproved`):** Requires explicit per-fixture permission on the 12 internal instrumental tracks (`LyriaPilotSourceGrant`) for live transfer testing.
3. **Spend approval & pricing reconfirmation (`spendApprovalApproved`, `pricingReconfirmed`):** No spend authorization has been issued for live API calls (`maxApprovedSpendCents = 480`, i.e., `$4.80` before infrastructure).

Until every prerequisite above is signed off and live responses exist, **no customer recruitment, rollout, or expansion is permitted**.

### Update 2026-12-16

- The owner approved provider clearance (published paid-tier terms), the fixture set and the `$4.80` spend. Per-call pricing was reconfirmed at `$0.10`, blocked requests unbilled.
- Fixtures are redefined in [§3a of the eligibility record](lyria-4-private-trial-eligibility.md): CC0-dedicated instrumental recordings plus locally rendered pieces, reported as two groups.
- **Still blocked on one item:** the benchmark needs paid-tier provider access. A first request was refused with a quota error before any audio was sent back; nothing was billed and no render exists yet.
- Finding from that refusal: the live transport reports a quota refusal as `timeout_uncertain`, although it is a definite, unbilled refusal (#3003).

## 2. Safeguards & Protection Verification (#2977–#2981 Baseline)

Before any live spend occurs, all automated structural, privacy, disclosure, sample-preservation, and billing gates have been verified locally under simulated responses:

- **#2977 (Lyria RealTime retired sessions):** Handles retired sessions/graceful fallback without losing user mixes or charging credits for failed connects.
- **#2978 (Private trial eligibility gate):** Default-off feature & transfer flags (`LYRIA_4_PILOT_ENABLED=false`, `LYRIA_4_EXTERNAL_REQUESTS_ENABLED=false`), version-specific `LyriaPilotSourceGrant`, strict vocal/third-party/`ALL`-AI exclusion.
- **#2979 (Quoted async job):** Separate `LYRIA4_ACCOMPANIMENT_TRANSPORT`, HMAC-SHA256 signed quotes, BullMQ `attempts: 1`, dispatch/completion/audition permission rechecks, idempotent debit/refund, `uncertain_timeout` reconciliation, audio validation/quarantine, private prompt hash-only persistence.
- **#2980 (Remix Studio comparison):** Pre-confirm outgoing selection/provider/quote UI, level-matched A/B (`isolated_part` mix/keep gating vs separate-only audition for `full_stereo`/`leaky_candidate`), bit-exact source preservation outside edit fades (`lyria4-sample-preservation.ts`), undo/discard/reopen at `0¢`, private-only publish/export blocks (`lyria4_pilot_private_only`).
- **#2981 (Consent withdrawal, disclosure & protections E2E):** Revoked queued jobs, mid-render quarantine, old-branch replay rejection, `evaluateLyria4PilotDisclosure` (reference upload alone never grants `PARTLY`), 8-surface privacy isolation (sharing, export, publish, catalog, paid listings, agent purchases, payouts, recommendations, fan analytics), preserved original artist visibility/earnings, and exact credit ledger reconciliation.

## 3. Approved Live Benchmark Protocol (When Unblocked)

Once provider clearance, 12 fixture permissions, pricing reconfirmation, and `$4.80` spend approval are granted:

### Sample & Cost Budget
- **Cohort:** `12` internal cleared instrumental fixtures (no vocals, no speech, no third-party samples).
- **Attempts:** `2` renders per instrumental = **24 renders**.
- **Isolation calls:** Up to **24** separately approved isolation calls (only where needed/approved).
- **Pricing ceiling:** Reconfirm vendor price prior to execution. At **`$0.10` per call**, `24` renders + up to `24` isolation calls = **at most `$4.80` (`480¢`)** before compute/storage infrastructure.

### Comparison Baselines & Metrics
Compare every Lyria 4 attempt at **matched listening loudness** (`computeLevelMatchGainDb` / RMS-matched trim) against:
1. Manual Remix Studio `stem_mix` edits (Beat maker, Vibe/FX, Structure).
2. Existing authorized studio engines (Stable Audio 3 `AudioConditionedRemixGenerationProvider` and Lyria 3 Pro).

Record per-attempt (`Lyria4EvaluationAttempt`):
- **Timing/tempo drift** (`driftMs` against grid downbeats)
- **Bleed** (`bleedDetected` vs `isolated_part` requirement)
- **Unintended vocals / speech** (`unintendedVocalsDetected`)
- **Forced-choice acceptance including neither** (`"lyria4" | "manual_or_existing" | "neither"`)
- **Rejection reason** (`rejectionReason`)
- **Elapsed wall time** (`elapsedMs`, reporting median latency)
- **Cost per accepted edit** (`totalCostCents / acceptedLyria4Count`)
- **Reversibility** (`undoAndReopenVerified`: confirm discard, undo, and reopen without re-charging credits)

### Hard Stop Triggers
Stop immediately (`recommendation: "stop"`) on ANY occurrence of:
1. `unauthorizedTransfers > 0`
2. `doubleBillingIncidents > 0`
3. `sourceSampleMutations > 0` (any change to source samples outside edit fades)
4. `publicExposures > 0` (any pilot asset reaching sharing, export, catalog, listing, purchase, payout, recommendation, or fan analytics)

## 4. Decision Outcomes & Unblock Checklist

- **Current outcome:** `blocked` (`blocked_simulated_only`). Zero live API spend occurred.
- **To re-run #2982:**
  1. Obtain written/API provider clearance and resolve all entries in `LYRIA_4_RESOLVED_REQUIREMENTS`.
  2. Obtain owner/creator grant permission on all 12 internal instrumental fixtures.
  3. Reconfirm per-call pricing (`<= $0.10`/call, total cap `<= $4.80`) and record explicit operator spend approval.
  4. Execute the 12x2 live comparison, verify undo/reopen + 0 stop triggers, update this document with real-output findings, and — only if `advance_to_approved_musician_eval` is reached — request a **separately approved** musician evaluation (still zero customer recruitment or rollout).
