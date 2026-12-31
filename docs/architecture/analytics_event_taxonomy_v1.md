---
title: "Analytics Event Taxonomy v1"
status: implemented
owner: "@akoita"
issue: 960
---

# Analytics Event Taxonomy v1

This is the canonical event vocabulary for Resonate analytics producers,
warehouse transforms, and future reports. The goal is not to predict every
report now. The goal is to capture stable, privacy-safe product and protocol
facts so future listener, artist, marketplace, rights, agent, and operator
analytics can be built from history instead of guesses.

Use this document with:

- [Analytics Event Ledger](../features/analytics_event_ledger.md)
- [Long-Term Analytics Event Ledger RFC](../rfc/analytics-event-ledger.md)
- [Event Taxonomy & Domain Model](event_taxonomy_domain_model.md)

## Envelope Contract

Every analytics event uses the shared envelope from
`backend/src/modules/analytics/analytics_event.ts`.

| Field | Required | Semantics |
| --- | --- | --- |
| `eventId` | yes | Globally unique idempotency key. Producers may supply it, otherwise backend ingestion derives one. |
| `eventName` | yes | Stable dotted name, `family.action`, for example `playback.completed`. |
| `eventVersion` | yes | Positive integer schema version. v1 changes must be additive. |
| `occurredAt` | yes | Source timestamp for the product/domain action. |
| `receivedAt` | backend | Ingestion timestamp. |
| `producer` | yes | Service, worker, indexer, or first-party client producer. |
| `environment` | yes | `local`, `dev`, `staging`, or `prod`. |
| `privacyTier` | yes | `anonymous`, `pseudonymous`, `personal`, or `sensitive`. |
| `subjectType` / `subjectId` | paired | Main entity acted on. Provide both or neither. |
| `actorId` | optional | Pseudonymous actor when behavior should be cohortable by user/account/agent. |
| `sessionId` | optional | Product, playback, checkout, or agent session correlation id. |
| `traceId` | optional | Request/job/runtime trace id. |
| `schemaUri` | optional | Stable schema key when a generated schema exists. |
| `consentBasis` | required for personal/sensitive | Consent or legal-basis snapshot. |
| `payload` | yes | Versioned, compact event facts. |
| `sourceRefs` | optional | Durable source references for replay, idempotency, and audit. |

## Playback habit fields (#2062)

The additive playback contract accepts the following optional fields on
`playback.started`, `playback.heartbeat`, `playback.skipped`,
`playback.played_through` (#2097) and `playback.completed`:

| Field | Accepted values | Meaning |
| --- | --- | --- |
| `localHourBucket` | `night`, `morning`, `afternoon`, `evening` | Browser-local hours 0–5, 6–11, 12–17, 18–23 respectively. |
| `weekdayKind` | `weekday`, `weekend` | Browser-local Monday–Friday or Saturday–Sunday. |
| `playlistId` | Short identifier | Playlist provenance for tracks belonging to the source playlist. |
| `playbackInstanceId` | Short identifier | One play cycle; completion retries keep the same ID. |
| `repeatMode` | `none`, `one`, `all` | Player repeat setting, also carried by completion events. |

Absent fields remain compatible with older callers. Invalid context enums
(including null or arbitrary text) return 400 on authenticated telemetry routes.
The browser sends no time zone or exact local clock. Coarse context reaches
signal metadata and both warehouse fact transforms; existing UTC envelope
timestamps are unchanged.

Playback starts retain a single `accept` signal, including playlist context;
`playlist.played` is not mirrored again. Completion maps to `complete` or
`replay` based on recent successful history. Segment-loop enable and
finite-repeat set share one `loop` reinforcement per track/browser session;
`library.removed` maps to `unsave`. For consent, deduplication, weights and reset
semantics, see [the learning-loop contract](../features/agent_taste_intelligence.md#learning-from-listening-habits-2062).

The browser now forwards the existing optional `agentSessionId` for tracks in
its active DJ set (#2066). Playback-start/skip mirrors preserve it, as completion
mirrors already do. This associates actual playback with owner-scoped batch
ordering; it does not mark listener playback as agent-originated. Lane-pair
counts remain private derived state, with no new domain event or warehouse field.

## Naming Rules

- Use lowercase dotted event names: `family.action`.
- Preserve existing domain event names when a backend EventBus event already
  has a clear owner.
- Use past-tense facts for durable outcomes, for example
  `payment.settled`, `playlist.track_added`, `artist.upload_step_completed`.
- Use present-tense lifecycle names only when the event is inherently a state
  observation, for example `playback.heartbeat`.
- Do not encode UI wording, button text, experiment copy, or route paths in
  `eventName`; put stable dimensions in `payload`.
- New event families require adding support to both backend warehouse export
  and Dataflow before production emission.

## Actor And Subject Semantics

| Concept | Use |
| --- | --- |
| `actorId` | The pseudonymous user, artist account, wallet, curator, agent, or contract participant that caused the event. Frontend clients must not submit actor IDs; backend controllers derive them from auth. |
| `subjectType` | Entity type that the event is about: `track`, `release`, `playlist`, `payment`, `listing`, `generation_job`, `session`, `user_wallet`, `dispute`, `token`, `notification`, `address`. |
| `subjectId` | Stable id for the subject entity. Use a pseudonymous or protocol-safe id when needed. |
| `sessionId` | Correlates behavior in time. It is not a replacement for `actorId`; it answers "during which journey?" rather than "which cohort/user?". |
| `sourceRefs` | References durable source records, transactions, client event ids, block numbers, job ids, or idempotency keys. |

For multi-party events, choose the primary actor that initiated the action and
keep counterparties in payload/source refs only when they are necessary for
reporting or audit.

### Artist Attribution For Client-Emitted Product Events

The browser never asserts which artist a product event credits. For events that
reach the warehouse through the product-event endpoint, the backend resolves
`artistId` at ingest from identifiers the payload already carries:

- a `trackId` (payload field or `track` subject) resolves through catalog
  metadata and also fills `creditedArtistId` and `creditedArtistName` when the
  payload does not already carry them;
- otherwise a `dropId` resolves through the punchline drop's artist.

A server-resolved value replaces any `artistId` the client sent. When nothing
resolves, the payload keeps whatever it already had, so server-produced events
that set `artistId` themselves are unaffected. Resolutions are cached in memory
for a few minutes, misses included, because these are impression-rate events;
any lookup failure is swallowed and leaves the event unattributed rather than
failing or delaying the caller.

`recommendation.served` is deliberately left unattributed: it is a rail-level
impression carrying several `trackIds`, so no single `artistId` is correct, and
emitting one fact per track would multiply impression volume without helping the
artist dashboard. `recommendation.clicked` carries a single `trackId` and is
attributed normally.

## Privacy Tiers

| Tier | Examples | Default Handling |
| --- | --- | --- |
| `anonymous` | Aggregate counters, unauthenticated public page impressions without session linkage. | No user-level actor. Long retention is usually acceptable. |
| `pseudonymous` | Playback, product funnels, playlist actions, wallet budget changes, purchase behavior keyed by pseudonymous actor. | Default for product analytics. Governed long-term facts are allowed. |
| `personal` | Email-linked identity events, generation prompts, exact user support data. | Requires `consentBasis`; minimize and shorten raw retention. |
| `sensitive` | Legal, biometric, abuse, or high-risk personal data. | Avoid unless explicitly approved; requires `consentBasis` and stricter retention. |

Most analytics should be `pseudonymous`. Do not downgrade personal content by
hashing it into a pseudonymous payload; remove the content or produce a
separate governed personal event.

## Do Not Collect

Analytics payloads must not include:

- secrets, API keys, private keys, session cookies, auth tokens, or passkeys
- raw prompts, notification bodies, support messages, lyrics, or user free text
- browser fingerprints, exact IP addresses, or raw user-agent strings
- realtime audio chunks or unbounded media metadata
- raw wallet private data or seed material
- full files, buffers, stems, artwork, or large nested objects
- exact location unless a privacy review approves it; prefer coarse regions

When in doubt, collect a stable category or count instead of raw content.

## Source Refs And Idempotency

`sourceRefs` should include the smallest stable set of fields needed to dedupe
or audit an event:

- database row ids: `paymentId`, `releaseId`, `playlistId`
- chain refs: `chainId`, `contractAddress`, `transactionHash`, `blockNumber`
- product refs: `sessionId`, `playbackInstanceId`, `clientEventId`
- job refs: `jobId`, `modelVersion`

Avoid timestamps as the only source ref. For frontend product events, include a
client-generated `clientEventId` when repeated clicks or retries are possible.

For `player.action_impression` and `player.action_selected`, event IDs exclude
the server receipt timestamp and include the authenticated actor, event name,
producer, session, track subject, and client event ID. Reusing that identity
deduplicates retries; deliberate actions must use a fresh client event ID.
This rule is specific to these two events, not a promise for all product events.

## Player Action Events

Both events are version 1, produced by `web-app`, and use the `pseudonymous`
privacy tier. The authenticated product endpoint requires a `track` subject
and fixes payload source to `player`.

| Event | Payload | Meaning |
| --- | --- | --- |
| `player.action_impression` | `actionKeys`, `actionStatuses`, `source` | A displayed action set; paired arrays of up to eight unique known action keys and their `available`, `disabled`, or `planned` statuses. |
| `player.action_selected` | `actionKey`, `actionStatus`, `source` | A deliberate selection of an `available` action; it does not prove the underlying action succeeded. |

Known keys are `save`, `add_to_playlist`, `inspect_stems`, `buy_license`,
`remix`, `artist_room`, `shows_campaign`, and `collect_drop`. Payloads exclude
titles, reasons, URLs, and wallet details. Both warehouse transforms retain the
action dimensions as `player_event` facts with zero play count and payout.

## Versioning

Event v1 schemas may add optional fields. Breaking changes require a new
`eventVersion` and parallel support in:

- backend event validation/examples
- warehouse export
- Dataflow transform
- BigQuery marts/views that read the event
- docs and tests

Do not repurpose an existing field with a new meaning.

## Canonical Families

| Family | Owner | Purpose |
| --- | --- | --- |
| `identity.*` | Auth/account services | Signup, auth, account, role, passkey, profile milestones. |
| `onboarding.*` | Web app/auth | First-run and guided setup funnels. |
| `wallet.*` | Wallet service | Funding, spend, budget, account abstraction wallet state. |
| `catalog.*` | Catalog service | Release/track metadata, status, publish readiness, visibility. |
| `artist.*` | Web app/catalog | Artist-facing UI funnels, uploads, catalog views. |
| `stems.*` | Ingestion/stem services | Upload, separation, encryption, storage, processing outcomes. |
| `ipnft.*` | Catalog/contracts | Tokenization and provenance observations. |
| `session.*` | Session/agent runtime | Listener and agent commerce session lifecycle. |
| `playback.*` | Playback service/web player | Starts, heartbeats, completions, skip/quality signals. |
| `playlist.*` | Web app/library | Playlist creation, edits, additions, removals, plays. |
| `library.*` | Library service/web app | Saves, removes, follows, listener collection actions. |
| `search.*` | Web app/search | Search submissions and result clicks. |
| `marketplace.*` | Marketplace/storefront | Listing views, checkout starts, purchase intent, notifications. |
| `community.*` | Community service/web app | Profile visibility, artist rooms, holder access, benefits, messages, reports, and moderation actions. |
| `commerce.*` | Commerce/payments | Quotes, purchases, settlement, refunds, revenue events. |
| `payment.*` | Payments service | Payment initiation, settlement, accounting rails. |
| `contract.*` | Contract indexers | On-chain mint/list/sale/royalty/stake/dispute/escrow observations. |
| `x402.*` | x402 service | Challenge, verification, settlement, replay protection. |
| `license.*` | Session/rights services | License grants and license lifecycle. |
| `rights.*` | Rights service | Rights routing, evidence, disputes, moderation decisions. |
| `release_rights.*` | Rights service | Release-scoped rights request workflow. |
| `agent.*` | Agent runtime/wallet | Selections, evaluations, decisions, purchases, budget alerts. |
| `recommendation.*` | Recommendation service | Candidate generation and preference updates outside agent runtime. |
| `curator.*` | Curation service | Curator stake, reports, review, reputation. |
| `remix.*` | Remix service | Remix creation, eligibility, lineage, minting. |
| `generation.*` | Generation service | AI generation lifecycle and publish outcomes. |
| `notification.*` | Notification service | Notification creation, delivery, preference, status. |
| `realtime.*` | Realtime service | Realtime transport/session status without audio payloads. |
| `experiment.*` | Experiment framework | Assignment, exposure, conversion. |
| `system.*` | Platform jobs | Imports, exports, backfills, pipeline health. |

## Canonical Event List

The table below defines the current v1 vocabulary. `Required payload` lists the
fields expected in long-lived facts. Optional fields may be added as needed
when they follow the privacy and versioning rules above.

| Event | Producer | Subject | Actor | Required payload | Optional payload/source refs |
| --- | --- | --- | --- | --- | --- |
| `onboarding.started` | `web-app` | none | auth user | `source` | `step`, `surface`, `clientEventId` |
| `onboarding.step_viewed` | `web-app` | none | auth user | `step`, `source` | `surface`, `clientEventId` |
| `onboarding.step_completed` | `web-app` | none | auth user | `step`, `source` | `surface`, `durationMs`, `clientEventId` |
| `onboarding.completed` | `web-app` | none | auth user | `source` | `durationMs`, `stepsCompleted`, `clientEventId` |
| `onboarding.abandoned` | `web-app` | none | auth user | `step`, `source` | `durationMs`, `reasonCategory`, `clientEventId` |
| `wallet.connected` | `web-app` | `user_wallet` | auth user | `source` | `provider`, `chainId`, `clientEventId` |
| `wallet.faucet_requested` | `web-app` | `user_wallet` | auth user | `source` | `chainId`, `assetSymbol`, `clientEventId` |
| `wallet.budget_set` | `wallet-service` | `user_wallet` | `userId` | `userId`, `monthlyCapUsd` | `source`, `clientEventId` |
| `wallet.funded` | `wallet-service` | `user_wallet` | `userId` | `userId`, `amountUsd`, `balanceUsd` | `asset`, `chainId`, `txHash` |
| `wallet.spent` | `wallet-service` | `user_wallet` | `userId` | `userId`, `amountUsd`, `spentUsd`, `balanceUsd` | `asset`, `paymentId` |
| `artist.upload_started` | `web-app` | `release` when known | auth user | `source` | `releaseId`, `entryPoint`, `clientEventId` |
| `artist.upload_step_completed` | `web-app` | `release` when known | auth user | `step`, `source` | `releaseId`, `fileCount`, `trackCount`, `stemCount`, `clientEventId` |
| `artist.catalog_viewed` | `web-app` | `artist` | auth user | `source` | `releaseCount`, `filter`, `clientEventId` |
| `artist.action_card_impression` | `web-app` | `artist` | auth user | `cardId`, `cardType`, `priority`, `sourceCategory`, `source` | `disabled`, `clientEventId` |
| `artist.action_card_clicked` | `web-app` | `artist` | auth user | `cardId`, `cardType`, `priority`, `sourceCategory`, `source` | `disabled`, `clientEventId` |
| `stems.uploaded` | `ingestion-service` | `release` | `artistId` | `releaseId`, `artistId`, `sourceType`, `trackIds` | `trackCount`, `stemCount`, `retry` |
| `stems.processed` | `ingestion-service` | `release` | `artistId` | `releaseId`, `artistId`, `modelVersion`, `trackIds`, `stemIds` | `trackCount`, `stemCount` |
| `stems.failed` | `ingestion-service` | `release` | `artistId` | `releaseId`, `artistId`, `status`, `error` | none |
| `catalog.track_status` | `catalog-service` | `track` | none | `releaseId`, `trackId`, `status` | `error` |
| `catalog.release_ready` | `catalog-service` | `release` | `artistId` | `releaseId`, `artistId`, `status`, `trackIds` | `trackCount`, `stemCount` |
| `catalog.ai_disclosure_recorded` | `catalog-service` | `track` | none | `releaseId`, `trackId`, `level`, `source` | bounded contribution `facets`; never prompts or free text |
| `playlist.created` | `web-app` | `playlist` | auth user | `playlistId`, `source` | `trackCount`, `clientEventId` |
| `playlist.updated` | `web-app` | `playlist` | auth user | `playlistId`, `source` | `field`, `trackCount`, `clientEventId` |
| `playlist.track_added` | `web-app` | `playlist` | auth user | `playlistId`, `trackId`, `source` | `position`, `releaseId`, `artistId`, `clientEventId` |
| `playlist.track_removed` | `web-app` | `playlist` | auth user | `playlistId`, `trackId`, `source` | `position`, `clientEventId` |
| `playlist.played` | `web-app` | `playlist` | auth user | `playlistId`, `source` | `trackCount`, `shuffle`, `clientEventId` |
| `library.saved` | `library-service` / `web-app` | `track` | user cohort/auth user | `trackId`, `source` | `releaseId`, `playlistId`, `clientEventId`, `agentSessionId` (a save in Now Playing of a track from the live AI DJ set; #2776) |
| `library.removed` | `web-app` | `track` | auth user | `trackId`, `source` | `releaseId`, `clientEventId` |
| `search.submitted` | `web-app` | none | auth user | `source` | `queryLength`, `resultCount`, `surface`, `clientEventId` |
| `search.result_clicked` | `web-app` | `track` / `release` / `artist` | auth user | `resultType`, `resultId`, `source` | `rank`, `queryLength`, `clientEventId` |
| `playback.started` | `playback-service` | `track` | auth user | `trackId`, `playbackInstanceId`, `source` | `artistId`, `releaseId`, `queueIndex`, `queueLength`, `repeatMode`, `shuffle` |
| `playback.heartbeat` | `playback-service` | `track` | auth user | `trackId`, `playbackInstanceId`, `positionMs`, `heartbeatIntervalMs` | `artistId`, `releaseId`, `durationMs` |
| `playback.completed` | `playback-service` | `track` | auth user | `trackId`, `completionRatio`, `source` | `artistId`, `releaseId`, `durationMs` |
| `marketplace.listing_viewed` | `web-app` | `listing` | auth user | `listingId`, `source` | `tokenId`, `licenseType`, `priceUsd`, `clientEventId` |
| `marketplace.checkout_started` | `web-app` | `listing` | auth user | `listingId`, `source` | `licenseType`, `priceUsd`, `paymentAssetSymbol`, `clientEventId` |
| `marketplace.purchase_intent` | `web-app` | `listing` | auth user | `listingId`, `source` | `licenseType`, `priceUsd`, `rail`, `clientEventId` |
| `marketplace.listing_notify` | `marketplace-service` | `listing` | seller address | `tokenId`, `sellerAddress`, `amount`, `pricePerUnit` | `listingId`, `paymentToken`, `licenseType`, `stemId`, `transactionHash` |
| `license.granted` | `sessions-service` | `license` | none/session user | `licenseId`, `type`, `priceUsd`, `sessionId`, `trackId` | `artistId`, `releaseId`, `title` |
| `payment.initiated` | none (legacy prototype, removed in December 2026; the name stays accepted for stored events) | `payment` | none/session user | `paymentId`, `amountUsd`, `sessionId` | `trackId`, `artistId`, `releaseId`, `chainId`, `paymentAssetSymbol` |
| `payment.settled` | none (legacy prototype, removed in December 2026; the name stays accepted for stored events) | `payment` | none/session user | `paymentId`, `txHash`, `status` | `amountUsd`, `trackId`, `artistId`, `releaseId`, `chainId`, `settlementAmount` |
| `commerce.settled` | `payments-service` | `track` when known | none | `paymentId`, `canonicalAmountUsd` | `artistId`, `trackId`, `settlementAsset`, `txHash` |
| `contract.stem_minted` | `contracts-indexer` | `token` | creator address | `tokenId`, `creatorAddress`, `chainId`, `contractAddress`, `transactionHash` | `parentIds`, `blockNumber` |
| `contract.stem_listed` | `contracts-indexer` | `listing` | seller address | `listingId`, `sellerAddress`, `tokenId`, `amount`, `pricePerUnit` | `paymentToken`, `expiresAt`, `chainId`, `contractAddress`, `transactionHash`, `blockNumber` |
| `contract.stem_sold` | `contracts-indexer` | `listing` | buyer address | `listingId`, `buyerAddress`, `amount`, `totalPaid` | `chainId`, `contractAddress`, `transactionHash`, `blockNumber` |
| `contract.royalty_paid` | `contracts-indexer` | `token` | recipient address | `tokenId`, `recipientAddress`, `amount` | `chainId`, `contractAddress`, `transactionHash`, `blockNumber` |
| `contract.stake_deposited` | `contracts-indexer` | `token` | staker address | `tokenId`, `stakerAddress`, `amount` | `paymentToken`, `chainId`, `contractAddress`, `transactionHash` |
| `contract.stake_slashed` | `contracts-indexer` | `token` | reporter address | `tokenId`, `reporterAddress`, `reporterAmount`, `treasuryAmount`, `burnedAmount` | `paymentToken`, `chainId`, `transactionHash` |
| `contract.dispute_filed` | `contracts-indexer` | `dispute` | reporter address | `disputeId`, `tokenId`, `reporterAddress`, `counterStake` | `creatorAddress`, `paymentToken`, `chainId`, `transactionHash` |
| `contract.dispute_resolved` | `contracts-indexer` | `dispute` | resolver address | `disputeId`, `tokenId`, `outcome`, `resolverAddress` | `chainId`, `transactionHash` |
| `rights.route_decided` | `rights-service` | `release` | none/operator when known | `releaseId`, `artistId`, `route`, `evidenceTypes` | `decisionReason` |
| `release_rights.request_updated` | `rights-service` | `release_rights_request` | none/operator when known | `requestId`, `releaseId`, `status` | none |
| `agent.track_selected` | `agent-runtime` | `track` | agent/user when known | `sessionId`, `trackId`, `strategy` | `artistId`, `releaseId`, `source`, aggregate `cohortInfluence` |
| `agent.intent_viewed` | `web-app` | `agent_session` when known | auth user | `source` | `presetCount`, `intents`, `clientEventId` |
| `agent.intent_selected` | `web-app` | `agent_session` when known | auth user | `intent`, `intentName`, `source` | `mood`, `energy`, `licenseType`, `queueStyle`, `commercePosture`, `clientEventId` |
| `agent.session_started` | `web-app` | `agent_session` | auth user | `source` | `intent`, `intentName`, `mood`, `energy`, `licenseType`, `queueStyle`, `commercePosture`, `seedKind` (`track`, `artist`, `playlist`; seeded sessions only, #2244: never the seed id or label), `clientEventId` |
| `agent.session_stopped` | `web-app` | `agent_session` | auth user | `source` | `intent`, `intentName`, `sessionDurationMs`, `clientEventId` |
| `agent.next_pick_requested` | `web-app` | `agent_session` | auth user | `status`, `source` | `intent`, `intentName`, `trackId`, `runtimeStatus`, `score`, `rankerVariant`, `experimentKey`, `clientEventId` |
| `agent.up_next_action` | `web-app` | `agent_session` | auth user | `source`, `action` (`skip`, `not_this`, `more_like_this`, `steer`, `steer_undo`, `steer_clear`), `trackId` | `surface`, `intent`, `added`, `changed`, `steerKinds`, `steerStatus` (`ok`, `nothing_fits`, or why the steer was not read; a fact dimension since #2776), `clientEventId`; never the steer sentence |
| `agent.ask_dj` | `web-app` | `agent_session` when a session is live | auth user | `source`, `intent`, `routedBy` | `surface`, `trackId`, `routeOutcome` (`rules`, `off`, `model`, `cache`, `limit`, `fallback`), `topics`, `answered`, `grounded` (#2776). The product route keeps only these keys, so the sentence never reaches an event; `routedBy`, `routeOutcome`, `answered` and `grounded` are fact dimensions |
| `agent.first_track_played` | `web-app` | `agent_session` | auth user | `source`, `msToFirstTrack` (from pressing Start, or a starter auto-start, to the first DJ track queued for play; #2749) | `surface`, `fromStartReply` (the picks came with the start reply), `clientEventId`; `msToFirstTrack` is a fact dimension for the AI DJ quality dashboard (#2753) |

`agent.next_pick_requested` is the DJ-impression / accepted-pick event (`status` `ok` with a `trackId`; the discovery-quality report and the `accepted_pick` agent-quality metric read it). Since #2243 the web app sends it every time the AI DJ adds picks to the player queue from a next-pick response triggered by the listener (the refill after "Not this" and "More like this"), with the same payload and meaning as when the Next AI Pick button sent it; the background continuation and re-plan never sent it. `agent.up_next_action` is the separate per-click event of the Now & Up next card (what the listener did, ids only); it feeds no DJ-quality metric.
| `agent.evaluated` | `agent-runtime` | `track` | agent/user when known | `sessionId`, `trackId`, `licenseType`, `priceUsd`, `reason` | none |
| `agent.mix_planned` | `agent-runtime` | `track` | agent/user when known | `sessionId`, `trackId`, `transition` | none; the track title is not recorded (#2337) |
| `agent.negotiated` | `agent-runtime` | `track` | agent/user when known | `sessionId`, `trackId`, `licenseType`, `priceUsd`, `reason` | none; the track title is not recorded (#2337) |
| `agent.decision_made` | `agent-runtime` | `track` | agent/user when known | `sessionId`, `reason` | `trackId`, `artistId`, `releaseId`, `licenseType`, `priceUsd`, `shortfall`, `unmetIntent` (the unfilled filter keys only, e.g. `["genres","mood"]`, never their values, #2337), `trackCount`, `pickIndex`, `pickCount`, `curatedBy`, `latencyMs`, `runtimeFallback` (`from`, `reason` codes), `coverage` (`picks`, `gaps[{filter, matched}]`, `heldBack`, `capRelaxed.artists`, `shortfallReason`; counts and filter keys only, #2259) |
| `agent.purchase_completed` | `agent-purchase-service` | `listing` | `userId` | `sessionId`, `userId`, `listingId`, `tokenId`, `amount`, `priceUsd`, `txHash` | `mode` |
| `agent.purchase_failed` | `agent-purchase-service` | `listing` | `userId` | `sessionId`, `userId`, `listingId`, `error` | `tokenId`, `amount`, `priceUsd` |
| `recommendation.generated` | `recommendations-service` | none | pseudonymous actor for DJ measurement | `trackIds`, `strategy` | Home: `userId`, `candidateCount`, aggregate `cohortInfluence`; DJ: per-pick `trackId`, `agentSessionId`, `sessionSource`, `rankerVariant`, `orderingVariant`, `experimentKey`, `explorationPick` (#2067) |
| `recommendation.preferences_updated` | `recommendations-service` | none | `userId` | `userId`, `preferences` | none |
| `generation.started` | `generation-service` | `generation_job` | `userId` | `jobId`, `userId` | `artistId`, `durationSeconds`, `seed` |
| `generation.progress` | `generation-service` | `generation_job` | none | `jobId`, `phase` | none |
| `generation.completed` | `generation-service` | `generation_job` | `userId` | `jobId`, `userId`, `trackId`, `releaseId` | `artistId`, `provider`, `model` |
| `generation.failed` | `generation-service` | `generation_job` | `userId` | `jobId`, `userId`, `error` | `artistId` |
| `generation.created` | `generation-service` | `generation` | `userId` | `generationId`, `userId` | `trackId`, `artistId`, `model`, `promptPolicy` |
| `curator.staked` | none (in-memory prototype, removed in December 2026; the name stays accepted for stored events) | `curator` | `curatorId` | `curatorId`, `amountUsd` | none |
| `curator.reported` | none (in-memory prototype, removed in December 2026; the name stays accepted for stored events) | `report` | `curatorId` | `reportId`, `curatorId`, `trackId`, `reason` | none |
| `remix.created` | `remix-service` | `remix` | `creatorId` | `remixId`, `creatorId`, `sourceTrackId`, `stemIds` | `txHash` |
| `notification.created` | `notification-service` | `notification` | wallet address | `notificationId`, `walletAddress`, `type` | `disputeId`, `releaseId` |
| `settings.updated` | `web-app` | none | auth user | `setting`, `source` | `surface`, `clientEventId` |

`agent.decision_made` carries at most one track: its subject is the `trackId`, and the envelope caps `subjectId` at 200 characters. A session start whose runtime picks several tracks (12 by default) emits one event per pick (#2317), each with a single `trackId`; it must never join the ids into one subject, which the bridge rejects. A batch-level decision (rules curation, an empty catalog) has no `trackId` and no subject. A mart that counts decisions per session or per track reads per-pick events; count distinct sessions for per-session metrics.

The LLM's `reasoning` and the pre-rendered `coverageSummary` ride on the in-process event for the live feed only; the bridge never records them (free text, #2259). The operator view of a session's raw agent events ([feature page](../features/admin_agent_session_events.md)) reads `agent.*` events by `sessionId` and shows a whitelist of identifiers, codes and counts.

## Examples

### Listener Playback Heartbeat

```json
{
  "eventName": "playback.heartbeat",
  "eventVersion": 1,
  "producer": "playback-service",
  "privacyTier": "pseudonymous",
  "subjectType": "track",
  "subjectId": "track_123",
  "actorId": "user_4f7c...",
  "sessionId": "playback_session_abc",
  "payload": {
    "trackId": "track_123",
    "artistId": "artist_123",
    "releaseId": "release_123",
    "playbackInstanceId": "playback_instance_abc",
    "positionMs": 90000,
    "durationMs": 240000,
    "heartbeatIntervalMs": 30000,
    "source": "web_player"
  },
  "sourceRefs": {
    "sessionId": "playback_session_abc",
    "playbackInstanceId": "playback_instance_abc",
    "positionMs": "90000"
  }
}
```

### Artist Upload Step

```json
{
  "eventName": "artist.upload_step_completed",
  "eventVersion": 1,
  "producer": "web-app",
  "privacyTier": "pseudonymous",
  "subjectType": "release",
  "subjectId": "release_123",
  "actorId": "user_9aa2...",
  "payload": {
    "releaseId": "release_123",
    "step": "stems",
    "fileCount": 8,
    "trackCount": 2,
    "stemCount": 8,
    "source": "web_app"
  },
  "sourceRefs": {
    "clientEventId": "client_event_123"
  }
}
```

### Marketplace Purchase Intent

```json
{
  "eventName": "marketplace.purchase_intent",
  "eventVersion": 1,
  "producer": "web-app",
  "privacyTier": "pseudonymous",
  "subjectType": "listing",
  "subjectId": "listing_123",
  "actorId": "user_22cd...",
  "payload": {
    "listingId": "listing_123",
    "licenseType": "personal",
    "priceUsd": 1.25,
    "rail": "x402",
    "source": "web_app"
  },
  "sourceRefs": {
    "clientEventId": "client_event_456"
  }
}
```

### Rights Route Decision

```json
{
  "eventName": "rights.route_decided",
  "eventVersion": 1,
  "producer": "rights-service",
  "privacyTier": "pseudonymous",
  "subjectType": "release",
  "subjectId": "release_123",
  "payload": {
    "releaseId": "release_123",
    "artistId": "artist_123",
    "route": "STANDARD_ESCROW",
    "evidenceTypes": ["rights_metadata"],
    "decisionReason": "verified uploader"
  },
  "sourceRefs": {
    "releaseId": "release_123"
  }
}
```

## Producer Checklist

Before adding a new event:

1. Confirm the family exists in this taxonomy.
2. Choose stable `subjectType` and `subjectId` semantics.
3. Decide whether the actor should be anonymous, pseudonymous, personal, or
   omitted.
4. Add a compact payload with no free-form personal content.
5. Add source refs for idempotency and audit.
6. Add or update tests covering ingestion, warehouse/Dataflow promotion, and
   any report that reads the event.
7. Update this document if the event name or required fields are new.

### Habit Mix attribution (#2067)

DJ generation emits one categorical impression per returned pick. Its ledger
actor uses the browser playback pseudonym; raw user IDs are removed from the
impression payload and source references. Canonical playlist additions also
use that pseudonym so recent playback can be joined for resonance, retaining
the added track IDs. Warehouse facts preserve owner-session attribution and
experiment labels equally in TypeScript and Python. The authorized quality
endpoint returns aggregate source and variant metrics only; see the
[measurement definitions](../features/agent_taste_intelligence.md#habit-mix-measurement-2067).
