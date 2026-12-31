# Agent Identity And Reputation

> **Off-chain only since 2026-12-26.** ERC-8004 identity registration and
> reputation publishing were frozen by
> [ADR-TE-6](../strategy/taste-engine-decisions.md) on 2026-09-30 and removed on
> 2026-12-26, together with the agent wallet and session key they signed with.
> What remains is the reputation snapshot the backend computes and stores. No
> new on-chain agent identity work without a new ADR naming a user and a
> revenue line.

## Scope

Every agent config carries a computed reputation snapshot and a JSON identity
credential. Both are computed and stored by the backend. Nothing is written to
a chain, and the backend holds no key for an agent.

## Backend

`AgentConfig` owns the state:

- `identityCredential`: JSON description of the agent and its reputation
  snapshot. It is not signed.
- `learnedTasteProfile`, `tasteScore`, `tasteUpdatedAt`
- `reputationScore`, `reputationSnapshot`
- `identityStatus`, `identityChainId`, `identityRegistry`, `identityTokenId`,
  `identityTxHash`, `reputationAttestedAt`, `reputationTxHash`: left from the
  removed ERC-8004 path. No code writes them; rows minted before the removal
  keep their values until a later migration drops the columns.

`StemQualityRating` records curator quality work (issue #322):

- `stemId`, `curatorUserId`, and optional `curatorAgentConfigId`
- score plus RMS energy, spectral density, silence ratio, musical salience,
  and confidence metrics
- task metadata: `taskType = stem.quality_rating`, `analysisMetadata`,
  `analysisUri`, and a task hash. The `onchain*` columns stay; new ratings are
  stored with `onchainStatus = "local"` and are never published.
- validation counters and `reputationDelta` derived from purchase and skip
  signals on approved quotes

`AgentIdentityService.enrichConfig` adds a fresh reputation snapshot to
`GET/POST/PATCH /agents/config` responses. The score is computed from recent
sessions, the session pick log, spend against the configured budget, learned
taste signals, genre diversity, curator quality ratings and independent
validation. When there are no signal-derived genres yet, the selected vibes
seed the profile.

Endpoints:

- `POST /agents/curator/stems/:stemId/quality` runs the curator quality
  analyzer for a stem and stores the score.
- `GET /agents/curator/stems/:stemId/quality` returns stored quality ratings.

Removed on 2026-12-26: `POST /agents/config/identity/mint`,
`POST /agents/config/identity/attest`,
`GET /agents/config/identity/reputation-attestation`,
`GET /agents/config/identity/registration-file`, the reputation attestation
scheduler, the `ERC8004_*` settings and `contracts/src/interfaces/IERC8004.sol`.

The negotiator reads `StemQualityRating` when it ranks listings for a quote. It
filters ratings below the default quality threshold, then sorts the remaining
listings by quality score, confidence, and stem-type priority. A listing with
no rating stays eligible with a neutral rank.

## Independent Validation

Issue #701 adds a non-owner feedback channel so reputation becomes increasingly
credible beyond backend-computed metadata. Validation events are stored in
`AgentReputationFeedback`, separately from the platform-computed
`AgentConfig.reputationSnapshot`, and are replayable.

`AgentReputationFeedbackService` enforces:

- self-feedback rejection: a submitter cannot feed back on the agent they own,
  whether the submitter is identified by their internal user ID or by an
  external wallet/identifier matching the agent owner
- duplicate rejection: the same `(subject, submitter, reference, kind)` tuple
  is hashed into `replayHash`, which is unique
- daily submission cap: each submitter is limited to a fixed number of
  feedback events per 24 hours (default 5)
- weighted contribution: each event carries a `weight` derived from the
  submitter role (`PlatformReviewer 1.0`, `CuratorAgent 0.7`, `BuyerAgent 0.5`,
  `ExternalClient 0.3`) scaled by the submitted score
- role-share cap: when summarized, no single submitter role can contribute
  more than 60% of the weighted score, so a flood of one role cannot dominate
- bounded boost: the weighted summary feeds at most +10 points into the
  blended reputation score, leaving the platform-computed component visible
  in `reputationSnapshot.platformComputedScore`

Endpoints (all under `/agents/:agentConfigId/reputation/feedback`):

- `POST` submits feedback. Requires authenticated submitter; subject is the
  path parameter. Rejects self-feedback with `400`. Rejects duplicates and
  exceeded daily cap with `409`.
- `GET` lists the most recent 200 feedback events for the subject agent.
- `GET summary` returns the aggregated `IndependentValidationSummary` that is
  folded into the next reputation snapshot.

`onchainStatus` on each feedback row stays `Pending`: feedback is not published
to a chain.
