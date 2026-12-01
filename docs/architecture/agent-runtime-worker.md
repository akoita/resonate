# Agent Runtime Worker (retired)

**Status:** retired in [#2754](https://github.com/akoita/resonate/issues/2754)
(Vision Sprint 63, December 2026).

The AI DJ runtime used to be able to run in a separate NestJS worker process
(`backend/src/agent-worker.ts`, `POST /agent-runtime/execute`, configured with
`AGENT_RUNTIME_WORKER_URL`). No environment ran it, and every selection change
had to be kept working on both sides, so it was removed together with the
Vertex and LangGraph adapters.

The runtime now runs in the backend process only:

- `AgentRuntimeService` is the one entry point for session starts and next
  picks.
- `AgentRuntimeExecutorService` runs the ADK model runtime when
  `AGENT_RUNTIME=adk` (the default) and falls back to the deterministic
  orchestrator when the model is unavailable. Any other `AGENT_RUNTIME` value
  runs the deterministic orchestrator alone.
- Model picks still pass the runtime policy step before they reach a listener.

See [Agent commerce runtime](../features/agent-commerce-runtime.md) and
[AI DJ taste intelligence](../features/agent_taste_intelligence.md) for the
current behavior. The previous design is in the Git history of this file.
