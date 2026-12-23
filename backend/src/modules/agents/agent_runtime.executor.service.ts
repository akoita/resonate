import { Injectable, Logger } from "@nestjs/common";
import { AgentOrchestratorService } from "./agent_orchestrator.service";
import { type AgentRuntimeRunResult } from "./agent_runtime.types";
import { type AgentRuntimeInput } from "./runtime/agent_runtime.adapter";
import { AdkAdapter } from "./runtime/adk_adapter";
import { logDegradedFallback } from "../shared/degraded_fallback";
import { agentRuntimeFallbackReason } from "./runtime/agent_runtime.errors";
import { getAgentTrackLimit } from "./agent_runtime.config";
import { resolveListeningLanes } from "./listening_lanes.service";
import { resolveMyMixPlan, type ResolvedMyMixPlan } from "./agent_my_mix";

@Injectable()
export class AgentRuntimeExecutorService {
  private readonly logger = new Logger(AgentRuntimeExecutorService.name);

  constructor(
    private readonly orchestrator: AgentOrchestratorService,
    private readonly adkAdapter: AdkAdapter
  ) {}

  async run(input: AgentRuntimeInput): Promise<AgentRuntimeRunResult> {
    const plan = input.preferences?.myMix == null
      ? undefined
      : resolveMyMixPlan(
          input.preferences.myMix,
          await resolveListeningLanes(input.userId),
          getAgentTrackLimit(),
        );
    const safeInput = withoutMyMix(input);
    if (plan) return this.runWithMyMix(safeInput, plan);

    // One model runtime (ADK) in front of the deterministic orchestrator (#2754).
    // Any other AGENT_RUNTIME value runs the orchestrator alone.
    const adapter = agentModelRuntimeEnabled() ? this.adkAdapter : undefined;
    if (!adapter) {
      return this.orchestrator.orchestrate(safeInput);
    }
    try {
      return await adapter.run(safeInput);
    } catch (error: any) {
      // Categorical only: the raw error text stays in the log, never on the
      // decision event or the Next Pick response (#2075).
      const runtimeFallback = {
        from: adapter.name,
        reason: agentRuntimeFallbackReason(error),
      };
      logDegradedFallback({
        component: `agent_runtime.${adapter.name}`,
        reason: runtimeFallback.reason,
        error,
      });
      this.logger.warn(
        `${adapter.name} adapter failed (${runtimeFallback.reason}: ${error?.message}) - falling back to deterministic orchestrator`
      );
      return this.orchestrator.orchestrate(safeInput, { runtimeFallback });
    }
  }

  /** The deterministic shared selector, with no adapter in front (a "New artists" session, #2249). */
  runDeterministic(input: AgentRuntimeInput): Promise<AgentRuntimeRunResult> {
    return this.orchestrator.orchestrate(withoutMyMix(input));
  }

  /** Single-profile control uses the deterministic shared selector, avoiding adapter confounding. */
  runWithSingleProfile(input: AgentRuntimeInput): Promise<AgentRuntimeRunResult> {
    return this.orchestrator.orchestrate(withoutMyMix(input));
  }

  /** The API runtime calls this only after resolving the lane plan for the owner. */
  runWithMyMix(input: AgentRuntimeInput, plan: ResolvedMyMixPlan): Promise<AgentRuntimeRunResult> {
    return this.orchestrator.orchestrate({ ...input, myMixPlan: plan });
  }
}

/** Whether the model runtime (ADK) chooses adaptive batches; `AGENT_RUNTIME` defaults to "adk". */
export function agentModelRuntimeEnabled(): boolean {
  return (process.env.AGENT_RUNTIME ?? "adk") === "adk";
}

function withoutMyMix(input: AgentRuntimeInput): AgentRuntimeInput {
  const { myMix: _myMix, listeningContext: _listeningContext, ...preferences } = input.preferences ?? {};
  return {
    sessionId: input.sessionId,
    userId: input.userId,
    recentTrackIds: input.recentTrackIds,
    budgetRemainingUsd: input.budgetRemainingUsd,
    ...(input.serveCount === undefined ? {} : { serveCount: input.serveCount }),
    preferences,
  };
}
