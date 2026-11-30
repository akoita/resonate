import { Injectable, Logger, Optional } from "@nestjs/common";
import { AgentRuntimePolicyService } from "./agent_runtime.policy.service";
import { AgentRuntimeExecutorService } from "./agent_runtime.executor.service";
import { AgentRuntimeRemoteClient } from "./agent_runtime_remote.client";
import {
  AgentRuntimeCommerceResult,
  AgentRuntimeRunResult,
  normalizeAgentRuntimeResult,
} from "./agent_runtime.types";
import { AgentRuntimeInput } from "./runtime/agent_runtime.adapter";
import { EventBus } from "../shared/event_bus";
import { habitMixAssignment } from "./habit_mix_experiment";
import { resolveListeningLanes } from "./listening_lanes.service";
import {
  MixCoverage,
  resolveMyMixPlan,
  ResolvedMyMixPlan,
} from "./agent_my_mix";
import { getAgentTrackLimit } from "./agent_runtime.config";
import { isRightNowContext, resolveRightNow } from "./agent_right_now";
import { requestScopeFor, requiresSeedEvidence } from "./agent_session_request";
import { RuntimePolicyUnavailableError } from "./runtime/agent_runtime.errors";
import { logDegradedFallback } from "../shared/degraded_fallback";

export interface MyMixLaneDemandObservation {
  laneId: string;
  requested: number;
  genres: string[];
  moods: string[];
  matchedTrackIds: string[];
}

type SessionMixSnapshot = {
  userId: string;
  sessionId: string;
  coverage: MixCoverage;
  demand: MyMixLaneDemandObservation[];
  trackIds: string[];
};

const MY_MIX_SESSION_CACHE_LIMIT = 128;

@Injectable()
export class AgentRuntimeService {
  private readonly logger = new Logger(AgentRuntimeService.name);
  private readonly myMixSessions = new Map<string, SessionMixSnapshot>();

  constructor(
    private readonly executor: AgentRuntimeExecutorService,
    private readonly remoteClient: AgentRuntimeRemoteClient,
    // Policy step for LLM picks (#1456). Absent in lightweight unit wiring.
    @Optional() private readonly policy?: AgentRuntimePolicyService,
    // #1455 WS-8: records the ranker variant on DJ recommendations.
    @Optional() private readonly eventBus?: EventBus,
  ) {}

  /**
   * The single choke point for runtime picks: `AgentConfigController.
   * startSession` and `SessionsService.agentNext` both reach the runtime here,
   * whether it runs in-process or on the remote worker. LLM adapter results
   * (`picks`) pass through the shared policy stage; orchestrator results
   * (`tracks`) already did, inside the selector.
   */
  async run(input: AgentRuntimeInput): Promise<AgentRuntimeRunResult> {
    return (await this.runStage(input, "full")).result;
  }

  /**
   * A session's first batch (#2749): the same route as `run`, except that a batch the model
   * would choose is served by the deterministic selector, so it returns within moments.
   * `refines` says the model would have chosen it: the caller plays a short first batch and
   * lets `run` choose the rest in the background.
   */
  async runFirstBatch(input: AgentRuntimeInput): Promise<{ result: AgentRuntimeRunResult; refines: boolean }> {
    const { result, modelRoute } = await this.runStage(input, "first");
    return { result, refines: modelRoute };
  }

  private async runStage(
    input: AgentRuntimeInput,
    stage: "first" | "full",
  ): Promise<{ result: AgentRuntimeRunResult; modelRoute: boolean }> {
    const assignment = habitMixAssignment(input);
    const resolvedPlan = await this.resolveMyMix(input);
    // "Right now" (#2245): only a session with no filters and no My Mix, from a client
    // that sent its bucket, and only once the habits are enough to weight.
    const rightNowPlan = resolvedPlan ? undefined : await this.resolveRightNowPlan(input);
    const plan = resolvedPlan && assignment.orderingVariant !== "single_profile"
      ? { ...resolvedPlan, orderingVariant: assignment.orderingVariant }
      // Not a My Mix session, so outside the habit-mix experiment: lane quotas by
      // context, in the listener's own order (no habit ordering experiment arm).
      : rightNowPlan ? { ...rightNowPlan, orderingVariant: "neutral" as const } : undefined;
    // A Right now plan keeps no My Mix coverage or demand snapshot: those belong to the My Mix surface.
    if (!plan || rightNowPlan) this.clearMyMixSession(input.userId, input.sessionId);
    const safeInput = withoutMyMix(input);
    const singleProfile = !plan && assignment.sessionSource === "my_mix" && assignment.orderingVariant === "single_profile";
    // "New artists" (#2249) needs the selector's played-artist lookup, which a model's picks never see.
    // A seed-only request (an artist, a seed track or playlist, nothing else; #2463) needs the
    // selector's seed evidence, which a model's picks lack, so the guard could not verify them.
    const deterministicOnly = !plan && !singleProfile &&
      (input.preferences?.newArtists === true || requiresSeedEvidence(requestScopeFor(input.preferences)));
    const adaptive = !plan && !singleProfile && !deterministicOnly;
    const modelRoute = adaptive && this.modelEnabled();
    const result = plan
      ? await this.executor.runWithMyMix(safeInput, plan)
      : singleProfile
        ? await this.executor.runWithSingleProfile(safeInput)
        : deterministicOnly || (stage === "first" && modelRoute)
          ? await this.executor.runDeterministic(safeInput)
          : await this.execute(safeInput);
    const final = await this.applyPolicy(input, safeInput, result);
    if (plan && !rightNowPlan && "tracks" in final) {
      this.rememberMyMixSession(input.userId, input.sessionId, plan, final);
    }
    // A first batch the model refines is cut to a few picks; the refinement records the variant (#2749).
    if (!(stage === "first" && modelRoute)) {
      this.recordVariant(input, final, plan?.orderingVariant ?? "single_profile", assignment);
    }
    return { result: final, modelRoute };
  }

  /** Whether an adaptive batch is chosen by a model (in process or on the worker), not the selector alone. */
  private modelEnabled(): boolean {
    if (this.remoteClient.enabled) return true;
    const mode = process.env.AGENT_RUNTIME ?? "adk";
    return mode === "adk" || mode === "vertex" || mode === "langgraph";
  }

  /**
   * LLM picks go through the policy step. When it cannot verify them (#2462) the
   * model's reply is dropped and the deterministic orchestrator serves the batch:
   * that path applies every rule itself. A My Mix plan returns `tracks`, so it
   * never reaches the policy step.
   */
  private async applyPolicy(
    input: AgentRuntimeInput,
    safeInput: AgentRuntimeInput,
    result: AgentRuntimeRunResult,
  ): Promise<AgentRuntimeRunResult> {
    if (!this.policy || "tracks" in result) return result;
    try {
      return await this.policy.apply(input, result);
    } catch (error) {
      if (!(error instanceof RuntimePolicyUnavailableError)) throw error;
      logDegradedFallback({
        component: "agent_runtime.policy",
        reason: "policy_unavailable",
        error,
      });
      this.logger.warn(
        `runtime policy step unavailable (${error.policyCause}) - serving the deterministic result`,
      );
      return this.executor.runDeterministic(safeInput);
    }
  }

  getInitialMixCoverage(userId: string, sessionId: string): MixCoverage | undefined {
    const key = this.sessionCacheKey(userId, sessionId);
    const cached = this.myMixSessions.get(key);
    if (!cached || cached.userId !== userId || cached.sessionId !== sessionId) return undefined;
    this.myMixSessions.delete(key);
    this.myMixSessions.set(key, cached);
    return structuredClone(cached.coverage);
  }

  /** Latest ordered batch; private, owner-bound and ephemeral like coverage. */
  getMyMixTrackOrder(userId: string, sessionId: string): string[] | undefined {
    const cached = this.myMixSessions.get(this.sessionCacheKey(userId, sessionId));
    if (!cached || cached.userId !== userId || cached.sessionId !== sessionId) return undefined;
    return [...cached.trackIds];
  }

  takeMyMixDemandObservations(userId: string, sessionId: string): MyMixLaneDemandObservation[] {
    const key = this.sessionCacheKey(userId, sessionId);
    const cached = this.myMixSessions.get(key);
    if (!cached || cached.userId !== userId || cached.sessionId !== sessionId) return [];
    return structuredClone(cached.demand);
  }

  clearMyMixSession(userId: string, sessionId: string): void {
    this.myMixSessions.delete(this.sessionCacheKey(userId, sessionId));
  }

  /** Each returned DJ pick gets server-owned labels; telemetry cannot fail a pick. */
  private recordVariant(input: AgentRuntimeInput, result: AgentRuntimeRunResult,
    orderingVariant: "habit" | "neutral" | "single_profile",
    assignment: ReturnType<typeof habitMixAssignment>) {
    if (!this.eventBus || !input.userId) return;
    try {
      const tracks = normalizeAgentRuntimeResult(result).tracks;
      for (const track of tracks) {
        this.eventBus.publish({
          eventName: "recommendation.generated",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          userId: input.userId,
          trackId: track.trackId,
          trackIds: [track.trackId],
          agentSessionId: input.sessionId,
          strategy: "ai_dj",
          surface: "dj",
          sessionSource: assignment.sessionSource,
          rankerVariant: assignment.rankerVariant,
          orderingVariant,
          explorationPick: track.reasonCode === "discovery_pick",
          ...(assignment.experimentKey ? { experimentKey: assignment.experimentKey } : {}),
        });
      }
    } catch (error) {
      this.logger.warn(`ranker variant not recorded: ${String(error)}`);
    }
  }

  private async execute(input: AgentRuntimeInput): Promise<AgentRuntimeRunResult> {
    if (!this.remoteClient.enabled) {
      return this.executor.run(input);
    }

    try {
      return await this.remoteClient.run(input);
    } catch (error: any) {
      if (this.remoteClient.required) {
        throw error;
      }
      logDegradedFallback({
        component: "agent_runtime.remote_worker",
        reason: "error",
        error,
      });
      this.logger.warn(
        `agent runtime worker failed (${error.message}) - falling back to in-process executor`
      );
      return this.executor.run(input);
    }
  }

  private async resolveMyMix(input: AgentRuntimeInput): Promise<ResolvedMyMixPlan | undefined> {
    if (input.preferences?.myMix == null) return undefined;
    const visibleLanes = await resolveListeningLanes(input.userId);
    return resolveMyMixPlan(input.preferences.myMix, visibleLanes, getAgentTrackLimit());
  }

  /**
   * The context-weighted lane plan of a session with no filters (#2245), or
   * undefined for every other session: My Mix, a session with a request (a
   * genre, mood, energy, tempo, seed, named artist or sentence), a starter's
   * intent, a client that sent no valid bucket, or a listener without enough
   * history (the saved vibes stay the fallback). Reading lanes fails open.
   */
  private async resolveRightNowPlan(input: AgentRuntimeInput): Promise<ResolvedMyMixPlan | undefined> {
    const preferences = input.preferences;
    if (!preferences || preferences.myMix != null) return undefined;
    const context = preferences.listeningContext;
    if (!isRightNowContext(context)) return undefined;
    if (preferences.sessionIntent || preferences.sessionIntentName) return undefined;
    if (preferences.newArtists === true) return undefined;
    if (requestScopeFor(preferences)) return undefined;
    try {
      const lanes = await resolveListeningLanes(input.userId);
      return resolveRightNow(lanes, context, getAgentTrackLimit()).plan;
    } catch (error) {
      this.logger.warn(`Right now lanes unavailable; using saved vibes: ${String(error)}`);
      return undefined;
    }
  }

  private rememberMyMixSession(
    userId: string,
    sessionId: string,
    plan: ResolvedMyMixPlan,
    result: Extract<AgentRuntimeRunResult, { tracks: unknown[] }>,
  ) {
    const trackIdsByLane = new Map<string, string[]>();
    for (const track of result.tracks as Array<{ trackId: string; mixLaneId?: string }>) {
      if (!track.mixLaneId) continue;
      trackIdsByLane.set(track.mixLaneId, [...(trackIdsByLane.get(track.mixLaneId) ?? []), track.trackId]);
    }
    const coverage = result.mixCoverage ?? {
      lanes: plan.lanes.map((lane) => ({
        id: lane.id,
        label: lane.label,
        requested: lane.requested,
        matched: trackIdsByLane.get(lane.id)?.length ?? 0,
      })),
    };
    const demand = plan.lanes.map((lane) => ({
      laneId: lane.id,
      requested: lane.requested,
      genres: Object.keys(lane.genreWeights),
      moods: Object.keys(lane.genreWeights).length > 0 ? [] : Object.keys(lane.moodWeights),
      matchedTrackIds: trackIdsByLane.get(lane.id) ?? [],
    }));
    const key = this.sessionCacheKey(userId, sessionId);
    this.myMixSessions.delete(key);
    this.myMixSessions.set(key, { userId, sessionId, coverage, demand, trackIds: result.tracks.map((track) => track.trackId) });
    if (this.myMixSessions.size > MY_MIX_SESSION_CACHE_LIMIT) {
      this.myMixSessions.delete(this.myMixSessions.keys().next().value!);
    }
  }

  private sessionCacheKey(userId: string, sessionId: string) {
    return `${userId}\0${sessionId}`;
  }

  async runCommerce(input: AgentRuntimeInput): Promise<AgentRuntimeCommerceResult> {
    return normalizeAgentRuntimeResult(await this.run(input));
  }
}

function withoutMyMix(input: AgentRuntimeInput): AgentRuntimeInput {
  const { myMix: _myMix, listeningContext: _listeningContext, ...preferences } = input.preferences ?? {};
  return {
    sessionId: input.sessionId,
    userId: input.userId,
    recentTrackIds: input.recentTrackIds,
    budgetRemainingUsd: input.budgetRemainingUsd,
    preferences,
  };
}
