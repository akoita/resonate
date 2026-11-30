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
    recordPlaybackEvent(token: string, input: PlaybackLifecycleAnalyticsInput) {
      return request<ClientTelemetryResponse>(
        "/analytics/playback/event",
        { method: "POST", body: JSON.stringify(input) },
        token,
      );
    },
  };
}
