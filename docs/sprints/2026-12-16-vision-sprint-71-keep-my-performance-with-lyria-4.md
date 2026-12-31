# Vision Sprint 71: Keep my performance with Lyria 4

**Status:** 🚧 In progress. Started 2026-12-15.
**Milestone:** [70](https://github.com/akoita/resonate/milestone/70), no due
date (the live evaluation waits on outside approvals).
**Goal:** A musician can hear one private Lyria 4 accompaniment around their
own instrumental and keep or discard it, and Create with AI uses Lyria 4
correctly and fully.

**Business model:** ADR-BM-6 line 2, Phase 2 (creator tools, metered credits),
with vision-neutral safeguards. Songs made in Create stay fully AI-generated
and are never sold or paid (ADR-BM-5 amendment). No price changes.

## Track 1: private accompaniment trial (Remix Studio)

| Item | Issue | State |
| --- | --- | --- |
| Retired live sessions keep mixes and credits | [#2977](https://github.com/akoita/resonate/issues/2977) | ✅ PR #2983 |
| Default-off eligibility gate, instrumentals only | [#2978](https://github.com/akoita/resonate/issues/2978) | ✅ PR #2984 |
| One quoted asynchronous accompaniment job | [#2979](https://github.com/akoita/resonate/issues/2979) | ✅ PR #2985 |
| Compare a take with the untouched performance | [#2980](https://github.com/akoita/resonate/issues/2980) | ✅ PR #2986 |
| Consent withdrawal, disclosure and protections end to end | [#2981](https://github.com/akoita/resonate/issues/2981) | ✅ PR #2987 |
| Evaluate quality and decide on expansion | [#2982](https://github.com/akoita/resonate/issues/2982) | ⏸ Blocked: harness and live transport merged (PRs #2988, #2989); owner approvals given 2026-12-16, the benchmark still needs paid-tier provider access (see [the evaluation record](../rfc/lyria-4-pilot-evaluation.md)) |
| A quota refusal is not an uncertain timeout | [#3003](https://github.com/akoita/resonate/issues/3003) | Open |

## Track 2: Create with AI on Lyria 4

The upgrade shipped in PR #2991 (#2990): Lyria 4 by default, song plan,
section selector, version history, per-edit quotes. A review against the
provider's developer guide on 2026-12-16 produced this follow-up scope.

| Order | Tier | Issue | Outcome |
| --- | --- | --- | --- |
| 1 | P0 | [#2992](https://github.com/akoita/resonate/issues/2992) | Edits are real edit turns; provider blocks refund at once; five-minute timeout |
| 2 | P0 | [#2993](https://github.com/akoita/resonate/issues/2993) | A paid render with an unknown outcome is never re-sent blindly |
| 3 | P1 | [#2998](https://github.com/akoita/resonate/issues/2998) | Lengths offered match what each model supports |
| 4 | P1 | [#2994](https://github.com/akoita/resonate/issues/2994) | Continuation signatures are deleted with their song; old ones leave track rows |
| 5 | P1 | [#2995](https://github.com/akoita/resonate/issues/2995) | Guided edits: replace a passage, extend, add an intro, change one layer, restyle |
| 6 | P2 | [#2996](https://github.com/akoita/resonate/issues/2996) | Own lyrics, and translation of a generated song's lyrics |
| 5b | P1 | [#3000](https://github.com/akoita/resonate/issues/3000) | Listeners can reach Create, behind a one-time 18+ confirmation |
| 7 | P2 | [#2997](https://github.com/akoita/resonate/issues/2997) | Lossless 48 kHz download; provider provenance kept intact |

## Out of scope

Public release of trial audio, uploaded vocals, voice imitation, third-party
catalog processing, paid derivatives, price changes, generated filler in
listening sessions.

## Exit

Track 2 closes when #2992–#2998 and #3000 are merged. The milestone and its release wait
for the #2982 decision, whatever its outcome; a recorded "stop" is a valid
result.
