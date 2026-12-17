import type { ApiContext } from "./context";
import type {
  ClientTelemetryRefused,
  ClientTelemetryResponse,
  PlaybackCompletedAnalyticsInput,
  PlaybackLifecycleAnalyticsInput,
} from "./types";

export function isClientTelemetryRefused(
  response: ClientTelemetryResponse | null | undefined,
): response is ClientTelemetryRefused {
  return Boolean(response && (response as ClientTelemetryRefused).recorded === false);
}

/** Play events the listener lets Resonate remember (listening stats, artist payouts). */
export function createPlaybackApi({ request }: ApiContext) {
  return {
    recordPlaybackCompleted(token: string, input: PlaybackCompletedAnalyticsInput) {
      return request<ClientTelemetryResponse>(
        "/analytics/playback/completed",
        { method: "POST", body: JSON.stringify(input) },
        token,
      );
    },
    /**
     * #3012: counted plays for artist reporting. Recorded under the terms of
     * service, not product analytics, so they do not depend on that consent.
     */
    startCountedPlay(
      token: string,
      input: { trackId: string; initiator?: "listener" | "external_agent" | "ai_dj"; playbackCommandId?: string },
    ) {
      return request<{ playToken: string; requiredSeconds: number } | { playToken: null; reason: string }>(
        "/plays/start",
        { method: "POST", body: JSON.stringify(input) },
        token,
      );
    },
    finishCountedPlay(token: string, input: { playToken: string; listenedSeconds: number }) {
      return request<{ counted: boolean; reason?: string }>(
        "/plays/finish",
        { method: "POST", body: JSON.stringify(input) },
        token,
      );
    },
    recordPlaybackEvent(token: string, input: PlaybackLifecycleAnalyticsInput) {
      return request<ClientTelemetryResponse>(
        "/analytics/playback/event",
        { method: "POST", body: JSON.stringify(input) },
        token,
      );
    },
  };
}
