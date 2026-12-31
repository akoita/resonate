# Agent Platform Refactor Backlog

> **Frozen (ADR-TE-6, 2026-09-30).** ERC-8004 identity and reputation publishing and on-chain curator agents proved the technology but serve no current customer. The identity and reputation publishing code was removed on 2026-12-26, with the agent wallet it signed with; no new work without a new ADR naming a user and a revenue line. See [ADR-TE-6](../strategy/taste-engine-decisions.md).

## Goal

Deliver a unified, policy-bounded commerce agent backend that can route
purchases through AgentCash/x402 and ERC-4337 without requiring a frontend
rewrite.

## Workstream A: Runtime Unification

Status note (May 2026): the Phase 1 backend foundation now routes
`SessionsService.agentNext()` through `AgentRuntimeService.runCommerce()` and
normalizes runtime output for session consumers. The `/agent` dashboard also
exposes a "Next AI Pick" card that calls this runtime-commerce path for the
active session. The legacy
`sessions/agent_orchestration.service.ts` remains in the tree for older isolated
tests and compatibility, but it is no longer the session agent entrypoint.

### A1. Make `AgentRuntimeService` the canonical orchestration entrypoint

- remove business ownership ambiguity between sessions and agents modules
- route session-driven agent decisions through the shared runtime

Acceptance:

- session start uses `AgentRuntimeService`
- no direct decision logic remains in `sessions/agent_orchestration.service.ts`

### A2. Collapse duplicated decision logic

- remove direct local pricing defaults from session orchestration
- ensure quote and negotiation data come from shared tools/services

Acceptance:

- session path no longer computes standalone price defaults
- decision outputs match runtime/orchestrator outputs for the same input

### A3. Normalize runtime outputs

- define one runtime result envelope for recommendations and purchases

Acceptance:

- runtime returns a stable structure for picks, quotes, purchases, and receipts

## Workstream B: Payment Rail Abstraction

Status note (May 2026): `PaymentRouterService` wraps the ERC-4337 marketplace
purchase rail and includes an x402 rail that builds canonical payment
challenges, verifies/settles x402 proofs, records `x402.purchase` provenance,
and returns the same normalized envelope. Public payment-router API exposure is
tracked separately in #812.

### B1. Add `PaymentRouterService`

- centralize rail selection
- route by policy and offer type

Acceptance:

- runtime does not directly branch into x402 vs ERC-4337 execution

### B2. Add `AgentCashX402Rail`

- quote via storefront/x402 info surface
- execute x402 purchase
- normalize receipt

Acceptance:

- x402 purchase returns normalized purchase result

### B3. Add `Erc4337MarketplaceRail`

- quote from marketplace/listing context
- execute UserOp purchase
- normalize receipt/proof

Acceptance:

- ERC-4337 purchase returns the same normalized envelope as x402

### B4. Replace agent-side price computation with storefront quote usage

Acceptance:

- agent pricing decisions always use quote/tool outputs, not embedded defaults

## Workstream C: Policy & Evaluation

Status note (May 2026): an initial `PolicyGuardService` exists for
pre-execution budget, license allowlist, and rail allowlist checks. Post-action
allowlists and replay metrics remain open.

### C1. Add `PolicyGuardService`

- budget policy
- rail allowlist
- license allowlist
- post-action allowlist

Acceptance:

- purchase attempts are blocked before execution when policy fails

### C2. Add replayable commerce-agent evaluations

- fixed catalog fixtures
- fixed quote fixtures
- rail selection assertions
- budget adherence assertions

Acceptance:

- CI can replay purchase decisions deterministically

### C3. Add regression metrics for commerce decisions

Acceptance:

- evaluation output includes task completion, rail selection, and budget metrics

## Deferred

- frontend redesign of `/agent`
- LangGraph adoption
- ERC-8004 identity/reputation expansion (frozen, ADR-TE-6: no new work without a new ADR)
- multiple named agent product variants
