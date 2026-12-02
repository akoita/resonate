---
title: "Agent Commerce Runtime"
status: implemented
owner: "@akoita"
issues: [356, 805, 812, 841, 846, 1954, 1964, 2036]
introduced_by: [808, 810, 811, 821, 823, 824]
---

# Agent Commerce Runtime

The Agent Commerce Runtime is the shared backend path for AI DJ recommendations
that need commerce-aware output: selected tracks, license type, normalized price,
runtime status, and payment-rail routing.

It lets Resonate keep the AI DJ product surface, backend agent runtime, and
future machine-commerce integrations aligned around one result shape instead of
each caller inventing its own response contract.

## Who Uses It

| Audience | Use |
| --- | --- |
| Listener | Starts an AI DJ session and receives track recommendations within budget and taste constraints. |
| Backend developer | Calls the session recommendation API or `AgentRuntimeService.runCommerce()` for a normalized commerce result. |
| Agent/API developer | Uses the normalized result and payment-router boundary for x402 and ERC-4337 payment routing. |

## Current Status

Status: `implemented`

Available now:

- `SessionsService.agentNext()` routes through `AgentRuntimeService.runCommerce()`.
- Runtime output is normalized into `status`, `tracks`, `primaryTrack`, `licenseType`, and `priceUsd`.
- Home's **Your AI DJ** section (`/#ai-dj`; `/agent` redirects) shows a "Now & Up next" card (#2243, replacing the Next AI Pick control) whose Not this and More like this actions call the shared runtime-commerce path (`POST /sessions/agent/next`) for the active session. It shows no score, runtime status, license or price: listening sessions have none (#2036).
- The Home page exposes a "Recommended for You" row backed by `GET /recommendations/:userId`, with a seeded "Start session" action that starts a session in place from the seed genre. A first-time listener's DJ is created with the seed as its saved vibes; an existing DJ keeps the vibes saved in Settings and the seed steers that session only (#2036).
- Joined, consented listener cohorts can influence Home recommendations and AI DJ picks as a bounded additive signal. Explanations name only the safe cohort label; member lists, exact raw membership, wallets, and raw listening history are not exposed.
- `SessionsService.agentNext()` searches the listener's learned favorite genres plus the session's genres, as session start does, and passes every track the session already holds (in-memory next picks and the session's licenses) as `recentTrackIds`, so a next pick never repeats a session track.
- Runtime catalog search treats explicit genre/taste queries as hard candidate constraints. A query with no catalog matches returns no candidates instead of falling back to unrelated recent tracks.
- One model runtime remains (#2754): the ADK adapter (`AGENT_RUNTIME=adk`, the default) in front of the deterministic orchestrator. The Vertex and LangGraph adapters and the out-of-process runtime worker were retired; any other `AGENT_RUNTIME` value runs the orchestrator alone. The golden retrieval evaluation is unchanged (mean recall@10 87%, recall@20 95%).
- The ADK model runtime can curate over the shared catalog/pricing/analytics tools when configured. The ADK adapter builds a fresh `InMemoryRunner` per call and creates the ADK session in the runner's session service before `runAsync` (#2075); without it every call failed with `Session not found`. When an LLM adapter fails, the executor serves the deterministic orchestrator's picks and tags them with a categorical `runtimeFallback` (`{ from: "adk" | "vertex" | "langgraph", reason: "not_configured" | "timeout" | "error" }`, never error text). Every `agent.decision_made` event and Next Pick response carries `curatedBy: "llm" | "rules"`; on a fallback the live feed adds "rule-based picks (AI curator unavailable)" and the Next Pick card and toast say the pick is rule-based instead of calling it an AI pick. The current content-understanding layer is still metadata and embedding based, but the current content-understanding layer is still metadata and embedding based. Full audio analysis remains follow-up work, while optional BigQuery-backed collaborative taste scoring is available through [Agent Taste Intelligence](agent_taste_intelligence.md).
- The deterministic selector now produces a bounded scored shortlist with explanation signals for taste match, expanded taste match, learned preference, active listings, text similarity, recent-track exclusion, optional sanitized warehouse taste explanations, joined-cohort context, and versioned metadata-derived audio feature vectors.
- Recommendation ranking now runs behind an adapter contract. `AGENT_RECOMMENDATION_STRATEGY` selects the strategy and defaults to `deterministic`; unsupported values fall back to the deterministic adapter rather than changing user-facing behavior.
- `AGENT_RECOMMENDATION_STRATEGY=model-assisted` enables structured Gemini ranking over a bounded deterministic candidate pool when `GOOGLE_AI_API_KEY` is configured. The model returns ranked decisions, explanations, and rejection reasons; strict post-model guards reject unknown IDs, recent tracks, `none` relevance, and low-confidence selections. Listener-visible pick explanations and `reasonCode` always come from the shared discovery vocabulary (the deterministic shortlist's sentence), never the model's free text; the model's rationale is kept only as a length-bounded internal `trace.modelRationale`. Missing credentials, malformed output, timeouts, and model errors fall back to deterministic ranking.
- Metadata-derived `agentAudioFeatures` are persisted on `Track.generationMetadata` as a first durable feature-vector seed. Current schema version `agent-audio-features/v2` exposes confidence, source, extractor version, tempo/duration/energy bands, normalized genre, descriptors, tags, warnings, and a normalized numeric vector while leaving full DSP/model extraction as a future implementation behind the same service boundary.
- `npm run eval:recommendations` writes replayable JSON and Markdown eval artifacts for exact matches, semantic-near matches, recent-track rejection, sparse/strict no-match behavior, precision thresholds, listing coverage, novelty, and explanation coverage. The generated `eval-results/` directory stays ignored unless an artifact is intentionally promoted into docs.
- `PolicyGuardService` centralizes pre-execution checks for budget and license policy.
- `PaymentRouterService` centralizes ERC-4337 marketplace and x402 rail execution behind one result envelope.
- The x402 rail builds one canonical exact-payment total from `StemPricing` or a matching active stablecoin listing, blocks policy failures before verification, verifies/settles payment proofs, records `X402Settlement` plus `x402.purchase` provenance, and returns a structured receipt with explicit settlement status. Quote, smart-account verification, receipt, and marketplace settlement use that same server-derived amount; client-supplied price, fee, asset, and destination fields are ignored. When contract settlement is enabled, listed-stem x402 redemptions execute marketplace `buyFor` to the requested buyer wallet before download.
- The human smart-account rail (`POST /api/stems/:stemId/x402/smart-account`) requires a signed-in buyer, and a payment is redeemable only by the buyer it belongs to: the payer must be one of the buyer's addresses, or the paying x402 account signs an EIP-712 `PaymentBinding` before the transfer; any other caller gets `403 payer_not_linked` (`x402/x402.payer-binding.ts`, [x402 Payments](../architecture/x402_payments.md)).
- Creator listing flows default to the configured marketplace stablecoin asset when available and convert listing prices with the selected token decimals before calling the marketplace contract.
- The listener purchase modal defaults to the stablecoin x402 rail only when it can execute contract-backed marketplace settlement for the selected listing. It shows the backend-authored platform fee as included in the unchanged total, validates the exact decimal amount, asset, and payout destination before enabling payment, and settles the download in USDC. The direct on-chain option remains available as a separate wallet transaction rail, displays the listing payment asset, and uses a tested approval-plus-buy transaction plan for ERC-20 stablecoin listings.
- Marketplace listings carry an enforced `licenseType`. The listener buy modal switches to the selected tier's active listing ID before quoting or buying, disables tiers without an active listing, and persists the enforced tier onto `StemPurchase` records. The browser x402 checkout remains limited to the personal tier until the x402 stem endpoint accepts tier-specific resources.
- Listing notifications persist the selected payment token and reconcile already-indexed listing rows. Listing reads also backfill native-token fallback rows from stored listing intents, so marketplace cards display the configured stablecoin asset instead of falling back to native ETH when the indexer wins the race.
- AI DJ sessions are curate-only (ADR-TE-1, #1954, #1964): the listener AI DJ no longer buys stems. Autonomous buy mode and its operator flag `AGENT_SESSION_BUY_MODE_ENABLED` were removed once the Crate Digger quote flow shipped; purchases now happen through listener-approved quotes (see [Crate Digger](crate_digger.md)). `PaymentRouterService`, `AgentNegotiatorService`, `AgentPurchaseService`, session keys and the wallet budget code stay in place; bounded watching (#1967) is expected to reuse the session-key purchase path.
- Session recommendation events publish `agent.track_selected` with `strategy: "runtime"`.
- Agents never generate audio ([ADR-TE-4](../strategy/taste-engine-decisions.md)). See [No generation from agents](#no-generation-from-agents-adr-te-4).

Phase 1 is complete for the in-backend runtime-commerce boundary tracked by
#805. Issue #812 resolved the public API surface decision: external clients use
the public storefront x402/MCP surfaces, while `PaymentRouterService` remains a
trusted backend boundary rather than a generic public command endpoint.

Standalone runtime extraction remains a separate Phase 2 follow-up in #424.

## Listener Session Mode (ADR-TE-1)

The listener AI DJ is listening-only. Stem purchases without a quote the
listener approved are not part of the listener product, and the autonomous buy
mode that once existed behind `AGENT_SESSION_BUY_MODE_ENABLED` was removed
(#1964). Purchases now happen through [Crate Digger](crate_digger.md) quotes.

- Every AI DJ session runs as `curate`: no negotiation, no pricing, no `PaymentRouterService` purchase, no session budget or spend limit, and no auto-`accept` signal for the DJ's own picks (#2036). The session's pick-log rows (`License`) stay as the "tracks picked" log, recorded at price 0. A stored `AgentConfig.sessionMode: "buy"` from before the removal is read as `curate`.
- `PATCH /agents/config` accepts `sessionMode: "curate"`, rejects `sessionMode: "buy"` with `buy_mode_disabled`, and rejects any other value with `invalid_session_mode`.
- `GET` and `PATCH /agents/config` no longer return `buyModeEnabled`. The AI DJ page has no Curate/Buy toggle, Finance (budget and smart wallet) card, "Stem Types to Buy" filter, or license and price on Next AI Pick, and (#2036) no spend stat, per-session spend, per-pick license or price badge, or price in the Next AI Pick toast.
- The session intent presets (now named Focus, High energy, Chill, Dark, Calm and more; #2249) are listening-only and no longer carry a licensing posture, a license tier or a "Tempo target" (selection never used it). Starting a preset sends its genres, mood, energy and intent as session preferences and does not overwrite the saved vibes; the session's genres are the learned favorites, then the saved vibes, then the session's requested genres (#2036). The setup wizard has two listening-only steps (name, vibe) with no budget or auto-buy wallet step.

Variable reference: [Environment variables](../deployment/environment.md).

### One open session per listener

A listener has at most one open session. Starting one (the AI DJ start or the
listening-session start) first ends any session the listener still has open,
announces `session.ended` with reason `replaced`, and drops that session's
in-memory state; stopping ends every open session. A new start never fails
because of an old one, so a closed tab, a crash or a second device cannot lock
anyone out, and one account never keeps several model-backed sessions running.
Both start routes are also paced at 6 a minute per listener
(`SESSION_START_LIMIT`). The shared helper is `sessions/open_sessions.ts`.

### Session history

- `GET /agents/config/history` returns the listener's most recent AI DJ sessions, newest first, capped by `AGENT_SESSION_HISTORY_LIMIT` (default 5, maximum 50; invalid or non-positive values fall back to 10).
- `GET /agents/config/page?context=<time bucket>` (#2752) returns, in one response, what the AI DJ page shows at load: `config`, `history`, `historySummary`, `sounds` with `soundsAllowExplicit`, `rightNow` (null without a valid `context`), `mixVocabulary`, `tasteMemory` and `discoveries`, plus `failed` naming any part that could not be read (that part is null and the page asks its own route).
- `GET /agents/config/history/summary` returns lifetime counts across every session (`sessionCount`, `sessionsWithTracks`, `trackCount`) plus the active `historyLimit`. The Your AI DJ section's Sessions/Tracks stats and the Session History count badge read these counts (the Sonic Radar line is session-scoped since #2313 and reads the discovery journal instead), so they stay correct when older sessions fall outside the list. The list shows "Showing your N most recent of M sessions" when it is truncated.

## No Generation From Agents (ADR-TE-4)

Nothing in the agents module can create an AI generation job. Generated filler on
a listening session would put fully AI content on a human-artist promotional
surface (ADR-BM-5.3), and agent-triggered generation would be unmetered
(ADR-BM-3). The sparse-catalog fill, the generative mix path, and the two
Lyria tools were removed ([ADR-TE-4](../strategy/taste-engine-decisions.md)).

- When the catalog cannot fill the requested track count (`AGENT_TRACK_LIMIT`, default 5), the runtime returns fewer tracks and an explicit `shortfall` (requested minus returned). It never pads the selection with generated tracks.
- The unmet intent is recorded on the `agent.decision_made` event: `shortfall` plus `unmetIntent` (`genres`, `mood`, `energy`), both set only when `shortfall > 0`. This is the demand signal for future catalog sourcing.
- An LLM-curated session start publishes one `agent.decision_made` per pick (single `trackId`, `pickIndex`, `pickCount`; reasoning, latency and coverage on the first event only), so a 12-track batch no longer exceeds the 200-character analytics subject cap and is recorded in analytics (#2317). The live feed shows the batch as one line. The analytics bridge records the pick position, curator, latency and a sanitized coverage (counts only; never `reasoning` or `coverageSummary`), which the [operator view of a session's agent events](admin_agent_session_events.md) reads (#2259).
- `AgentMixerService` only plans metadata transitions (`plan()`); it has no generation dependency. The runtime tool registry exposes `catalog.search`, `pricing.quote`, `analytics.signal`, and `embeddings.similarity` only, and the ADK agent is instructed to return fewer tracks rather than generate.
- `AGENT_GENERATION_BUDGET` and the `generationBudgetUsd` runtime input no longer exist. `generationsUsed` and `generationSpendUsd` were removed from runtime results, `POST /sessions/agent/next`, and `agent.decision_made`.
- The `agent.generation_triggered` analytics event is **retired**: nothing emits it, and the analytics bridge keeps its mapping only so historical events still normalize.
- Remix Studio generation is unaffected. `GenerationService` stays, credit-billed under ADR-BM-3, and is reachable only from its own routes. `backend/src/tests/agents_no_generation.spec.ts` fails if any agents source imports it or registers a generation tool.

## End-User Flow

1. Open the deployed app.
2. Go to `/agent`.
3. Connect a wallet and configure the AI DJ.
4. Start a session.
5. Use Not this or More like this in the "Now & Up next" card.
6. Review the queued picks, their artist and reason shown in the card.
7. Watch the activity feed/history for selected tracks and spend.

The activity feed arrives over Socket.IO as `agent.event`. The gateway sends
each event only to the session owner's `user:<userId>` room, which a socket
joins on connect after its handshake access token verifies; the owner comes
from the event or from `Session.userId`, and an event whose owner cannot be
resolved is dropped rather than broadcast (#2078). The web feed
(`useAgentEvents`) connects only while signed in and clears on account change.

This verifies that the user-facing AI DJ operates through the deployed runtime
stack and gives developers a simple manual QA path for `POST
/sessions/agent/next`.

## Developer API Flow

The deployed backend route is authenticated with JWT.

Start a session through the app or API:

```bash
curl -X POST "$API_URL/agents/config/session" \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json"
```

Then request the next commerce-aware recommendation:

```bash
curl -X POST "$API_URL/sessions/agent/next" \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "SESSION_ID_HERE",
    "preferences": {
      "genres": ["electronic"],
      "energy": "medium",
      "licenseType": "remix",
      "allowExplicit": true
    }
  }'
```

Expected success shape:

```json
{
  "status": "ok",
  "track": {
    "id": "track-id",
    "title": "Track title",
    "artistId": "artist-id"
  },
  "licenseType": "remix",
  "priceUsd": 5,
  "runtimeStatus": "approved",
  "tracks": [
    {
      "trackId": "track-id",
      "licenseType": "remix",
      "priceUsd": 5,
      "reason": "within_budget"
    }
  ]
}
```

Other useful responses:

| Status | Meaning |
| --- | --- |
| `session_inactive` | Session does not exist or has ended. |
| `no_tracks` | Runtime found no candidate track. |
| `all_rejected` | Candidates were found but rejected by policy/runtime constraints. |

Recommendation explanations are returned on commerce-aware picks when available:

```json
{
  "score": 72,
  "explanation": ["Nearby vibe match", "Fits this session intent"],
  "reasonCode": "nearby_taste",
  "signals": [
    { "label": "expanded_taste_match", "weight": 28, "reason": "matches nearby taste rap" },
    { "label": "session_intent_fit", "weight": 12, "reason": "fits session intent Hype" }
  ],
  "audioFeatures": {
    "source": "metadata_inferred",
    "confidence": 0.6,
    "tempoBpm": 124,
    "energyBand": "high",
    "warnings": ["fingerprint_unavailable"]
  }
}
```

## External API Decision

Resonate does not expose a generic public payment-router endpoint today.
External clients should use the protocol-native surfaces that already map to a
stable public contract:

- Discover purchasable stems with `GET /api/storefront/stems` or `POST /mcp/pro` (the producer MCP endpoint).
- Inspect quote, license, rights, and x402 metadata with `GET /api/stems/:stemId/x402/info`.
- Purchase and download through `GET /api/stems/:stemId/x402` by satisfying the
  `PAYMENT-REQUIRED` challenge with `PAYMENT-SIGNATURE` or `X-PAYMENT`.
- Use `/.well-known/x402`, `/.well-known/mcp.json`, and `/openapi.json` for
  machine-readable discovery.

Public registry validation for these machine-readable surfaces is intentionally
deferred until an approved hardened validation or launch origin exists. Do not
point x402scan, mppscan, Agentic.Market, or AgentCash registry checks at
unpublished staging hosts. The current receipt and validation-window checklist
live in [x402 Registry Submission Receipt](../architecture/x402_registry_registration.md).

The generic router stays internal because it accepts trusted runtime context
such as `userId`, `sessionId`, budget state, allowed rails, marketplace listing
data, and rail-specific proof material. Exposing that as a public endpoint now
would freeze an authenticated command API before Resonate has a concrete first
external client that needs one. When that client exists, the new API should be
designed as a narrow command surface that still returns the existing normalized
router result envelope and enforces `PolicyGuardService` before rail execution.

### Tool identity binding

Runtime tools act on behalf of the session user, so identity never comes from
model output. The runtime binds `userId` from the server-built
`AgentRuntimeInput`: the Vertex adapter passes it to `executeTool`, which
overrides any model-supplied `userId`, drops `artistId`, and dispatches only the
tools declared to the model (undeclared names, including any `generation_*`
name, return `unknown_tool`). The registry has no generation tools
([ADR-TE-4](../strategy/taste-engine-decisions.md)), so there is no agent-artist
attribution path to bind.

The `/agents/*` developer routes accept a `userId` in the body and are
admin-only. `@Roles(...)` is enforced by the global `RolesGuard`, which
authenticates the JWT itself before checking the role, because global guards run
before route-level `AuthGuard("jwt")`.

## Quick Demo: discover → quote → pay → receipt

A copy-paste curl walkthrough showing the full x402 purchase flow. Set a base
URL, a stem ID, and an `X_PAYMENT` proof from the x402-capable client you use
to settle the challenge.

```bash
export RESONATE_API_BASE="${RESONATE_API_BASE:-http://localhost:3000}"
export STEM_ID="<stem-id>"
export X_PAYMENT="<payment proof from your x402-capable client>"

# 1. Discover the catalog
curl "$RESONATE_API_BASE/openapi.json"
curl "$RESONATE_API_BASE/api/storefront/stems?limit=3"
curl "$RESONATE_API_BASE/api/storefront/stems/$STEM_ID"
```

```bash
# 2. Get quote and trigger payment challenge
curl "$RESONATE_API_BASE/api/stems/$STEM_ID/x402/info"
curl -i "$RESONATE_API_BASE/api/stems/$STEM_ID/x402"
```

```bash
# 3. Pay and receive receipt
curl -sS -D /tmp/resonate-headers.txt \
  -H "X-PAYMENT: $X_PAYMENT" \
  "$RESONATE_API_BASE/api/stems/$STEM_ID/x402" \
  -o /tmp/resonate-stem.mp3

# Decode the structured receipt
node -e 'const fs = require("fs"); const raw = fs.readFileSync("/tmp/resonate-headers.txt", "utf8"); const line = raw.split("\\n").find((entry) => entry.toLowerCase().startsWith("x-resonate-receipt:")); if (!line) { throw new Error("Missing X-Resonate-Receipt header"); } const encoded = line.split(":").slice(1).join(":").trim(); const receipt = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); console.log(JSON.stringify(receipt, null, 2));'
```

Expected flow:

1. `openapi.json` and `/api/storefront/stems` expose the discovery surface
2. `/api/stems/:stemId/x402/info` returns storefront-grade quote metadata
3. The first paid `curl` returns the `402 Payment Required` challenge
4. The retried paid `curl` downloads the stem and returns a structured receipt in `X-Resonate-Receipt`
5. The final `node` command decodes that receipt into JSON

If you use an x402-capable client such as AgentCash, it can automate the proof
exchange for you. The raw `curl` path above is here so reviewers can inspect
the underlying commerce surface directly.

For the personal license, treat `price.amount` as the exact total. Its
`licenseOptions[].breakdown.platformFee` is already included and must never be
added again. Contract-backed listing quotes use the active listing's exact
stablecoin units and the marketplace contract's current `protocolFeeBps`;
facilitator-only quotes use the configured personal x402 fee. Clients should
fail closed if the personal price, currency, payout destination, or fee
breakdown is missing or inconsistent.

## Developer Payment-Router Flow

Use `PaymentRouterService.purchase(input)` when trusted backend code needs one
policy and result envelope across supported rails. This is a backend service
contract, not a public HTTP endpoint.

ERC-4337 marketplace purchase:

```typescript
await paymentRouter.purchase({
  sessionId,
  userId,
  rail: "erc4337_marketplace",
  licenseType: "remix",
  listingId,
  tokenId,
  amount: 1n,
  totalPriceWei,
  priceUsd,
  budgetRemainingUsd,
});
```

x402 purchase challenge:

```typescript
const challenge = await paymentRouter.purchase({
  sessionId,
  userId,
  rail: "x402",
  stemId,
  licenseType: "remix",
  budgetRemainingUsd,
});
```

When no proof is supplied, the result has `status: "payment_required"` and
contains `paymentChallenge.paymentRequirements`. An x402-capable client such as
AgentCash can satisfy that challenge.

x402 settlement with proof:

```typescript
const result = await paymentRouter.purchase({
  sessionId,
  userId,
  rail: "x402",
  stemId,
  licenseType: "remix",
  budgetRemainingUsd,
  paymentProof,
  paymentRequirements,
});
```

Expected confirmed x402 result:

```json
{
  "success": true,
  "rail": "x402",
  "status": "confirmed",
  "reason": "payment_confirmed",
  "stemId": "stem-id",
  "licenseType": "remix",
  "priceUsd": 5,
  "receiptId": "x402r_...",
  "receipt": {
    "type": "resonate.x402.purchase_receipt",
    "protocol": "x402"
  }
}
```

Policy failures return `status: "rejected"` before any x402 verification or
chain/payment call.

Today the x402 rail grants the paid download entitlement, records durable
`X402Settlement` state, and writes `x402.purchase` provenance after facilitator
settlement. Nothing is granted unless the facilitator confirms the settlement
(`success: true` from `/settle`); a non-2xx answer, an unconfirmed settlement or
an unreachable facilitator fails the purchase with a `settle_failed` reason, on
the HTTP, agent-router and MCP rails alike. Receipts include `settlement.status` so clients can distinguish
`download_only`, `contract_required_missing`, `contract_backed`, and
`contract_failed` outcomes. Issue #841 still tracks the remaining license-NFT
work and non-matching payment-asset cases; active marketplace ownership
purchases can now be contract-backed when `X402_CONTRACT_SETTLEMENT_ENABLED`
is enabled and the listing is priced in the configured x402 stablecoin.
The browser marketplace modal disables x402 for remix and commercial tier
selection today so those tiers cannot accidentally settle as personal licenses.
For finite marketplace listings, x402 is also disabled unless the backend
reports contract-backed settlement is configured for the selected listing; this
prevents download-only x402 purchases from leaving the marketplace listing
active.

## Developer Service Flow

Use `AgentRuntimeService.runCommerce(input)` when backend code needs normalized
commerce output from whichever runtime is configured.

Key inputs:

- `sessionId`
- `userId`
- `recentTrackIds`
- `budgetRemainingUsd`
- `preferences.genres`
- `preferences.stemTypes`
- `preferences.energy`
- `preferences.allowExplicit`
- `preferences.licenseType`

Key output fields:

- `status`
- `tracks`
- `primaryTrack`
- `licenseType`
- `priceUsd`
- `reason`
- `shortfall`

## Main Code References

| Concern | File |
| --- | --- |
| `/agent` UI card | `web/src/components/agent/AgentNextPickCard.tsx` |
| Frontend API helper | `web/src/lib/api.ts` |
| Session API route | `backend/src/modules/sessions/sessions.controller.ts` |
| Session integration | `backend/src/modules/sessions/sessions.service.ts` |
| Home recommendation surface | `web/src/app/page.tsx` |
| Recommendation API surface | `backend/src/modules/recommendations/recommendations.controller.ts` |
| Recommendation preference mapper | `backend/src/modules/recommendations/recommendations.service.ts` |
| Runtime entrypoint | `backend/src/modules/agents/agent_runtime.service.ts` |
| Normalized result contract | `backend/src/modules/agents/agent_runtime.types.ts` |
| Recommendation adapter contract | `backend/src/modules/agents/agent_recommendation.adapter.ts` |
| Deterministic recommendation adapter | `backend/src/modules/agents/deterministic_recommendation.adapter.ts` |
| Model-assisted recommendation adapter | `backend/src/modules/agents/model_assisted_recommendation.adapter.ts` |
| Recommendation strategy switch | `backend/src/modules/agents/agent_recommendation.service.ts` |
| Track feature vectors | `backend/src/modules/agents/agent_audio_feature.service.ts` |
| Policy guard | `backend/src/modules/agents/policy_guard.service.ts` |
| Payment routing boundary | `backend/src/modules/agents/payment_router.service.ts` |
| x402 challenge/verification helper | `backend/src/modules/x402/x402.payment.service.ts` |
| x402 receipt builder | `backend/src/modules/x402/x402.receipt.ts` |
| Runtime providers | `backend/src/modules/agents/agent_runtime.providers.ts` |

## Current Recommendation Limits

The runtime is intentionally a hybrid foundation, not a Spotify-scale
recommendation system yet. The live stack can use ADK/Gemini or other runtime
adapters to call tools and reason over candidates, while recommendation ranking
itself now has a smaller adapter boundary for deterministic, model-assisted, or
future specialized ranking strategies. The default deterministic strategy uses
bounded taste expansion, persists metadata-derived audio feature vectors, and
ranks candidates with explainable signals. The optional model-assisted strategy
uses Gemini structured output to rerank or refuse that bounded candidate pool,
then applies backend relevance guards so no-match remains valid. The feature
vector is lazily backfilled with
`getOrCreate()` and old schema versions are recomputed into the current schema
without blocking recommendations. Confidence and source fields indicate whether
the vector came from fingerprint metadata, generated metadata, or metadata-only
inference. It does not yet extract audio spectrogram features or train
collaborative models from behavior logs.

For investor-facing demos, the reliable claim is: policy-bounded agent commerce
with taste-constrained candidate retrieval, tool-mediated LLM curation, budget
guards, and purchase routing. The follow-up product claim is: richer taste
matching through audio features, stronger embeddings, collaborative learning,
and evaluation-backed recommendation quality.

## Recommendation Evals

Run:

```bash
cd backend
npm run eval:recommendations
```

The command writes:

- `eval-results/agent-recommendation-results.json` for machine-readable replay.
- `eval-results/agent-recommendation-summary.md` for product-readable review.

Important metrics:

- `precision`: selected candidates marked exact or semantic divided by selected candidates with known relevance.
- `refusalCorrectness`: strict no-match cases that correctly selected zero tracks.
- `listingCoverage`: selected candidates with known active listing availability. Informational only: it is reported, never scored and never a pass/fail or promotion gate (ADR-TE-2 rule 6).
- `noveltyCoverage`: selected candidates that were not recently played.
- `explanationCoverage`: selected candidates with explanation text or top scoring signals.

The eval suite intentionally fails if a strict no-match case selects unrelated
catalog inventory, or if a semantic-match case falls below its configured
precision threshold.

## Tests

Run the focused tests:

```bash
cd backend
npx jest --runInBand src/tests/agent_recommendation_adapter.spec.ts src/tests/agent_runtime_normalization.spec.ts src/tests/policy_guard.spec.ts src/tests/payment_router.spec.ts
npm run eval:recommendations
npx jest --runInBand --forceExit --config jest.integration.config.js --testPathPattern='agent_session_history.integration|agent_audio_feature.integration|payment_router_x402.integration|sessions.integration|flow3_session.integration'
```

Run the focused frontend API test:

```bash
cd web
npx vitest run src/lib/api.test.ts
```

Run the broader backend suite:

```bash
cd backend
npm run lint
npm run test
```

## Related Docs

- [Feature catalog](README.md)
- [Taste Engine decisions (ADR-TE-1)](../strategy/taste-engine-decisions.md)
- [Agent Platform Refactor RFC](../rfc/agent-platform-refactor.md)
- [Agent Platform Refactor Backlog](agent-platform-refactor-backlog.md)
- [Agent Runtime Worker (retired)](../architecture/agent-runtime-worker.md)
- [x402 Payments](../architecture/x402_payments.md)
- [x402 Registry Submission Receipt](../architecture/x402_registry_registration.md)
- [Public payment-router API decision](https://github.com/akoita/resonate/issues/812)
