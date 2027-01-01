import { rememberDjAttribution } from "../discoveryAttribution";
import { withCurrentMyMixContext } from "../agentMyMix";
import type {
  AgentConfig,
  AgentHistorySummary,
  AgentMixCoverage,
  AgentMixVocabulary,
  AgentNextPickResponse,
  AgentNextPreferences,
  AgentRightNow,
  AgentSession,
  AgentSessionRequestParse,
  AgentSessionSteer,
  AgentSteerResponse,
  AskDjResponse,
  AgentSounds,
  DiscoveryJournal,
  ListeningLaneContextKey,
  TasteMemoryResponse,
} from "../../shared/api/types";
import { apiRequest, getReleaseArtworkUrl } from "./core";
import { withJournalArtwork } from "./discovery";

export async function getAgentConfig(token: string): Promise<AgentConfig | null> {
  return apiRequest<AgentConfig | null>("/agents/config", { silentErrorCodes: [404] }, token);
}

export async function createAgentConfig(
  token: string,
  input: { name: string; vibes: string[]; monthlyCapUsd: number }
): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function updateAgentConfig(
  token: string,
  input: { name?: string; vibes?: string[]; stemTypes?: string[]; sessionMode?: "curate" | "buy"; monthlyCapUsd?: number; isActive?: boolean; allowExplicit?: boolean }
): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config",
    { method: "PATCH", body: JSON.stringify(input) },
    token
  );
}

export async function recordAgentSignal(
  token: string,
  input: {
    trackId: string;
    action: "accept" | "skip" | "complete" | "save" | "replay" | "add_to_playlist" | "purchase";
    sessionId?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ status: string; profile?: AgentConfig["learnedTasteProfile"]; config?: AgentConfig | null }> {
  return apiRequest<{ status: string; profile?: AgentConfig["learnedTasteProfile"]; config?: AgentConfig | null }>(
    "/agents/config/signals",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

/**
 * A session start (#2749). `firstTrackIds` are picks already recorded for the session, so playback
 * can begin at once; `refining` says more picks follow as live session events.
 */
export interface AgentSessionStartResult {
  status: string;
  sessionId?: string;
  firstTrackIds?: string[];
  refining?: boolean;
  /** The run failed (unlike a run that found nothing to play). */
  failed?: boolean;
}

export async function startAgentSession(
  token: string,
  input?: { preferences?: AgentNextPreferences },
): Promise<AgentSessionStartResult> {
  return apiRequest<AgentSessionStartResult>(
    "/agents/config/session",
    { method: "POST", body: JSON.stringify(input ?? {}) },
    token
  );
}

/** Owner-only initial coverage for a session's first My Mix batch (#2065). */
export async function getAgentMixCoverage(
  token: string,
  sessionId: string,
): Promise<{ mixCoverage?: AgentMixCoverage }> {
  return apiRequest<{ mixCoverage?: AgentMixCoverage }>(
    `/agents/config/session/${encodeURIComponent(sessionId)}/mix-coverage`,
    {},
    token,
  );
}

/** Canonical catalog choices for session-only My Mix additions (#2065). */
/**
 * "Right now" (#2245): what a session with no filters follows at this coarse
 * time of day, and why. Only the bucket is sent; the server reads the listener's
 * own habits and stores nothing about the bucket.
 */
export async function getAgentRightNow(
  token: string,
  context: ListeningLaneContextKey,
): Promise<AgentRightNow> {
  return apiRequest<AgentRightNow>(
    `/agents/config/session/right-now?context=${encodeURIComponent(context)}`,
    {},
    token,
  );
}

export async function getAgentMixVocabulary(token: string): Promise<AgentMixVocabulary> {
  return apiRequest<AgentMixVocabulary>("/agents/config/session/mix-vocabulary", {}, token);
}

/**
 * The Sounds row (#2249): genre families with playable-track counts for this
 * listener, ordered by their taste. `allowExplicit` previews the explicit
 * choice before it is saved; omitted, the saved choice applies.
 */
export async function getAgentSounds(token: string, allowExplicit?: boolean): Promise<AgentSounds> {
  const query = allowExplicit === undefined ? "" : `?allowExplicit=${allowExplicit ? "true" : "false"}`;
  return apiRequest<AgentSounds>(`/agents/config/session/sounds${query}`, {}, token);
}

export async function stopAgentSession(token: string): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(
    "/agents/config/session/stop",
    { method: "POST" },
    token
  );
}

export async function getAgentHistory(token: string): Promise<AgentSession[]> {
  return withHistoryArtwork(await apiRequest<AgentSession[]>("/agents/config/history", {}, token));
}

/** Everything the AI DJ page shows at load, in one request (#2752); see `lib/agentPage`. */
export type AgentPageData = {
  config: AgentConfig | null;
  history: AgentSession[] | null;
  historySummary: AgentHistorySummary | null;
  sounds: AgentSounds | null;
  /** The explicit choice the Sounds counts were read with. */
  soundsAllowExplicit: boolean | null;
  rightNow: AgentRightNow | null;
  mixVocabulary: AgentMixVocabulary;
  tasteMemory: TasteMemoryResponse | null;
  discoveries: DiscoveryJournal | null;
  /** Parts that failed (null above); the page asks for each of them on its own. */
  failed: string[];
};

export async function getAgentPage(token: string, context: ListeningLaneContextKey): Promise<AgentPageData> {
  const page = await apiRequest<AgentPageData>(
    `/agents/config/page?context=${encodeURIComponent(context)}`,
    { cache: "no-store" },
    token,
  );
  if (page.history) withHistoryArtwork(page.history);
  if (page.discoveries) withJournalArtwork(page.discoveries);
  return page;
}

function withHistoryArtwork(sessions: AgentSession[]): AgentSession[] {
  // Compute artworkUrl from release id, same pattern as getRelease/getTrack
  for (const session of sessions) {
    for (const lic of session.licenses) {
      if (lic.track.release?.artworkMimeType) {
        lic.track.release.artworkUrl = getReleaseArtworkUrl(lic.track.release.id, {
          artworkRevision: lic.track.release.artworkRevision,
        });
      }
    }
  }
  return sessions;
}

export async function getAgentHistorySummary(token: string): Promise<AgentHistorySummary> {
  return apiRequest<AgentHistorySummary>("/agents/config/history/summary", {}, token);
}

/**
 * #2037: turn a sentence into editable session filters. The text travels only
 * in this request body; the server neither stores nor logs it.
 */
export async function parseAgentSessionRequest(
  token: string,
  text: string,
): Promise<AgentSessionRequestParse> {
  return apiRequest<AgentSessionRequestParse>(
    "/agents/config/session/parse",
    { method: "POST", body: JSON.stringify({ text }), silentErrorCodes: [400, 429] },
    token,
  );
}

/**
 * "Ask the DJ" (#2773): routes one sentence and, for a question, answers from
 * the playing track's grounded facts. Changes nothing; the sentence is not kept.
 */
export async function askDj(
  token: string,
  input: { text: string; sessionId?: string | null; currentTrackId?: string | null },
): Promise<AskDjResponse> {
  return apiRequest<AskDjResponse>(
    "/sessions/agent/ask",
    {
      method: "POST",
      body: JSON.stringify({
        text: input.text,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.currentTrackId ? { currentTrackId: input.currentTrackId } : {}),
      }),
      silentErrorCodes: [400, 429],
    },
    token,
  );
}

/**
 * #2772: steer the live session in a sentence ("a bit slower", "no more drill").
 * The text travels only in this request body; the server reads it once and
 * neither stores nor logs it. The answer is the steer to send with each pick.
 */
export async function steerAgentSession(
  token: string,
  input: { sessionId: string; text: string; currentTrackId?: string; steer?: AgentSessionSteer | null },
): Promise<AgentSteerResponse> {
  const { steer, ...rest } = input;
  return apiRequest<AgentSteerResponse>(
    "/sessions/agent/steer",
    {
      method: "POST",
      body: JSON.stringify({ ...rest, ...(steer ? { steer } : {}) }),
      silentErrorCodes: [400, 429],
    },
    token,
  );
}

export async function getAgentNextPick(
  token: string,
  /** `count`: how many picks to serve; a full batch when absent. */
  input: { sessionId: string; preferences?: AgentNextPreferences; count?: number },
): Promise<AgentNextPickResponse> {
  const request = input.preferences
    ? { ...input, preferences: withCurrentMyMixContext(input.preferences) }
    : input;
  const pick = await apiRequest<AgentNextPickResponse>(
    "/sessions/agent/next",
    { method: "POST", body: JSON.stringify(request) },
    token,
  );
  // #2005: remember the variant so this pick's play, skip and save are
  // attributed to the AI DJ surface and the listener's ranker variant.
  if (pick.status === "ok" && pick.track?.id) {
    rememberDjAttribution(pick.track.id, {
      rankerVariant: pick.rankerVariant,
      experimentKey: pick.experimentKey,
    });
  }
  return pick;
}
