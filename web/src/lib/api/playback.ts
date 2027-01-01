import type {
  ClientTelemetryResponse,
  PlaybackDevice,
  PlaybackIntentCommand,
  PlaybackIntentOutcome,
  PlaybackIntentResolveResponse,
  ProductAnalyticsInput,
} from "../../shared/api/types";
import { apiRequest, sharedApi } from "./core";

export const {
  recordPlaybackCompleted,
  recordPlaybackEvent,
  startCountedPlay,
  finishCountedPlay,
} = sharedApi.playback;

export async function registerPlaybackDevice(
  token: string,
  input: Partial<Pick<PlaybackDevice, "deviceId" | "label" | "active" | "supports" | "currentTrackId" | "state">>,
) {
  return apiRequest<PlaybackDevice>(
    "/sessions/playback/device",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function resolvePlaybackIntent(
  token: string,
  input: {
    query?: string;
    constraints?: {
      maxTracks?: number;
      explicit?: boolean;
      source?: "resonate_catalog" | "library" | "purchased" | "preview";
      genres?: string[];
      mood?: string;
    };
    capabilityId?: string;
    initiator?: "listener" | "external_agent" | "ai_dj";
    sessionId?: string;
  },
) {
  return apiRequest<PlaybackIntentResolveResponse>(
    "/sessions/playback/resolve",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function queuePlaybackIntent(
  token: string,
  input: {
    trackIds: string[];
    deviceId?: string;
    sessionId?: string;
    capabilityId?: string;
    source?: "resonate_catalog" | "library" | "purchased" | "preview";
    initiator?: "listener" | "external_agent" | "ai_dj";
    agentOriginated?: boolean;
  },
) {
  return apiRequest<PlaybackIntentCommand>(
    "/sessions/playback/queue",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function playPlaybackIntent(
  token: string,
  input: Parameters<typeof queuePlaybackIntent>[1],
) {
  return apiRequest<PlaybackIntentCommand>(
    "/sessions/playback/play",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function confirmPlaybackCommand(
  token: string,
  commandId: string,
  input: {
    deviceId?: string;
    outcome: PlaybackIntentOutcome;
    status?: PlaybackIntentCommand["status"];
    currentTrackId?: string;
    reason?: string;
  },
) {
  return apiRequest<PlaybackIntentCommand>(
    `/sessions/playback/commands/${encodeURIComponent(commandId)}/confirm`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

/** A focus session an assistant started (#2824), as the player banner shows it. */
export interface AssistantFocusSession {
  id: string;
  state: "waiting_for_listener" | "playing" | "declined" | "ended";
  minutes: number;
  energy: "low" | "medium" | "high" | null;
  vocals: boolean;
  trackCount: number;
  startedAt: string;
  endsAt: string;
  minutesLeft: number;
  endReason: string | null;
  artists: Array<{ artistId: string | null; name: string; trackCount: number; url: string | null }>;
}

export async function getCurrentFocusSession(token: string) {
  return apiRequest<{ session: AssistantFocusSession | null }>("/assistant-focus/current", { cache: "no-store" }, token);
}

export async function stopFocusSession(token: string, sessionId: string) {
  return apiRequest<{ session: AssistantFocusSession }>(
    `/assistant-focus/${encodeURIComponent(sessionId)}/stop`,
    { method: "POST" },
    token,
  );
}

export async function getPlaybackIntentStatus(token: string, commandId?: string) {
  const search = commandId ? `?commandId=${encodeURIComponent(commandId)}` : "";
  return apiRequest<PlaybackIntentCommand | {
    ownerUserId: string;
    activeDevices: PlaybackDevice[];
    commands: PlaybackIntentCommand[];
  }>(`/sessions/playback/status${search}`, { cache: "no-store" }, token);
}

export async function recordProductAnalyticsEvent(
  token: string,
  input: ProductAnalyticsInput,
) {
  return apiRequest<ClientTelemetryResponse>(
    "/analytics/product/event",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}
