---
title: "Lyria 4 Private Accompaniment Trial — Consent, Disclosure & Artist Protections Verification"
status: verified-simulated-only
issue: "https://github.com/akoita/resonate/issues/2981"
milestone: "Vision Sprint 71 (Milestone 70)"
date: 2026-12-16
---

# Lyria 4 Private Trial — End-to-End Verification & Expansion Gates (#2981)

## Purpose

Records automated verification of consent withdrawal, AI disclosure policy enforcement (`backend/src/modules/catalog/ai-disclosure.policy.ts`), privacy/exclusion boundaries, evidence trail integrity, and credit ledger reconciliation across Issues `#2978`, `#2979`, `#2980`, and `#2981`.

## Verified Protection Matrix

| Control / Failure Mode | Enforcing Gate | Automated Verification | Status |
| --- | --- | --- | --- |
| Revoked queued job | `Lyria4PilotEligibilityService.assertDispatch` before transport invocation | `lyria4_accompaniment_job.integration.spec.ts`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (0 transfers, credits refunded) |
| Revocation during rendering | `Lyria4PilotEligibilityService.assertCompletion` post-transport before publishing draft URI | `lyria4_accompaniment_job.integration.spec.ts`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (late result quarantined, credits refunded) |
| Old branch / version replay | `sourceVersion` mismatch against `Track.activeAudioRevision` | `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (`ForbiddenException`, 0 transfers) |
| Denied material (vocals, third-party, `ALL` AI, missing grant) | `lyria4-pilot-eligibility.policy.ts` + `Lyria4PilotSourceGrant` | `lyria4_pilot_eligibility.policy.spec.ts`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified before transport |
| Unauthorized caller / non-owner | Owner-only JWT + `ownerUserId` checks on all `lyria4/*` routes & service methods | `lyria4_accompaniment.controller.http.spec.ts`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (`401`/`403`) |
| Sharing / artist approval block | `RemixApprovalService.requestApproval` + `assertNoKeptLyria4PilotTake` | `lyria4_disclosure_and_protections.spec.ts`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (`403 lyria4_pilot_private_only`) |
| Publish & export block | `RemixProjectService.publishProject` & `exportDraft` + Studio UI gates | `lyria4_accompaniment_job.integration.spec.ts`, `RemixStudioEditor.test.tsx`, `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified (`403` + UI disabled) |
| Catalog, listings, agent purchases, payouts, recs, fan analytics exclusion | Private storage/model boundary (`LyriaPilotAccompanimentJob`), zero catalog/listing/event rows | `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified |
| Original artist access, visibility & earnings retained | `Track.aiDisclosureLevel === "NONE"`, `AI_PROMOTIONAL_ELIGIBILITY_WHERE`, `isEarningEligible` | `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified |
| Evidence trail & credit ledger reconciliation | `policySnapshot`, `lineageEvidence`, `markingEvidence`, `promptHash` only, sum(txns) === balance | `lyria4_pilot_protections_e2e.integration.spec.ts` | Verified |

## AI Disclosure Policy Matrix (`evaluateLyria4PilotDisclosure`)

Evaluated alongside existing `#1164` and `#2884` rules (`isPromotionEligible`, `isEarningEligible`, `AI_PROMOTIONAL_ELIGIBILITY_WHERE`, `FULLY_AI_NOT_PAID_REFUSAL`):

| Scenario | Uploaded Ref Audio | Retained Human Verified | Human Audible | Preserved Outside Fades | Origin Disputed / Uncertain | Classified Level | Held for Review | Pilot Distribution / Earning |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Reference upload only | Yes | No | No | Yes | No | `ALL` | Yes | Blocked (`false`) |
| Isolated AI part without verified human survival | Yes | No | No | Yes | No | `ALL` | Yes | Blocked (`false`) |
| Retained verified audible human layers + isolated AI part | Yes | Yes | Yes | Yes | No | `PARTLY` (`["instruments"]`) | No | Blocked (`false` — private pilot) |
| Muted / token human layer | Yes | Yes | No | Yes | No | `ALL` | Yes | Blocked (`false`) |
| Disputed origin or altered samples outside fades | Yes | Yes | Yes | No / Disputed | Yes | `ALL` | Yes | Blocked (`false`) |

## Blocking Gate Before Pilot Expansion

All automated safety, consent withdrawal, disclosure, and credit-reconciliation gates pass under the simulated transport (`LYRIA_4_PILOT_ENABLED=true`, `LYRIA_4_EXTERNAL_REQUESTS_ENABLED=false`).

**Pilot expansion remains BLOCKED** until:
1. External Google Lyria 4 provider clearance and legal/indemnity sign-off are recorded (`LYRIA_4_RESOLVED_REQUIREMENTS`).
2. Fixture creator permissions and live spend budget are explicitly approved.
3. Quality evaluation against live audio outputs completes under [#2982](https://github.com/akoita/resonate/issues/2982).
