import { getAssistantPlayAttribution } from "./assistantPlayAttribution";
import type { LocalTrack } from "./localLibrary";
import { catalogTrackIdOf } from "./trackIdentity";

/**
 * Counted plays (#3012): the server issues a token when a catalog track starts
 * and decides, on its own clock, whether the play counts once the listener
 * has heard 30 seconds (or the whole of a shorter track). This is the count
 * behind artist reporting. It is recorded under the terms of service, not as
 * product analytics, so it does not wait for that consent; it carries no
 * surface, ranking, place or session data.
 */
export interface CountedPlayApi {
  start(
    token: string,
    input: { trackId: string; initiator?: "listener" | "external_agent" | "ai_dj"; playbackCommandId?: string },
  ): Promise<{ playToken: string | null; requiredSeconds?: number }>;
  finish(token: string, input: { playToken: string; listenedSeconds: number }): Promise<unknown>;
}

type OpenPlay = {
  instanceId: string;
  /** Resolves to the server's token, or null when the play cannot count. */
  started: Promise<{ playToken: string; requiredSeconds: number } | null>;
  finishing: boolean;
  /** Seconds actually played in this instance (seeks and resumes excluded). */
  heard: number;
  /** Last playback position seen, or null before the first update. */
  lastPosition: number | null;
};

/** Largest forward step between two updates that still counts as listening. */
const MAX_PLAYED_STEP_SECONDS = 2;

export class CountedPlayTracker {
  private open: OpenPlay | null = null;

  constructor(private readonly api: CountedPlayApi) {}

  /** A new playback instance of `track` started. Local files are never counted. */
  begin(authToken: string | null | undefined, track: LocalTrack | null, instanceId: string | null | undefined) {
    if (!authToken || !track || !instanceId) return;
    if (this.open?.instanceId === instanceId) return;
    const trackId = catalogTrackIdOf(track);
    if (!trackId) {
      this.open = null;
      return;
    }
    const attribution = getAssistantPlayAttribution(trackId);
    const started = this.api
      .start(authToken, {
        trackId,
        ...("initiator" in attribution && attribution.initiator === "external_agent"
          ? { initiator: "external_agent" as const, playbackCommandId: attribution.playbackCommandId }
          : {}),
      })
      .then((response): { playToken: string; requiredSeconds: number } | null =>
        response.playToken ? { playToken: response.playToken, requiredSeconds: response.requiredSeconds ?? 30 } : null,
      )
      .catch(() => null);
    this.open = { instanceId, started, finishing: false, heard: 0, lastPosition: null };
  }

  /**
   * Called as playback progresses with the current position. Only small
   * forward steps count as listening, so a resumed position or a seek forward
   * never counts as time heard. Sends the finish once the listener has heard
   * the required seconds of this instance; the server checks its own clock as
   * well.
   */
  progress(authToken: string | null | undefined, instanceId: string | null | undefined, position: number) {
    const open = this.open;
    if (!authToken || !open || open.instanceId !== instanceId) return;
    if (!Number.isFinite(position) || position < 0) return;
    const previous = open.lastPosition;
    open.lastPosition = position;
    if (previous !== null) {
      const step = position - previous;
      if (step > 0 && step <= MAX_PLAYED_STEP_SECONDS) open.heard += step;
    }
    if (open.finishing || open.heard <= 0) return;
    open.finishing = true;
    const jwt = authToken;
    void open.started.then(async (started) => {
      const listenedSeconds = open.heard;
      if (!started || listenedSeconds < started.requiredSeconds) {
        // Not there yet (or not countable): allow a later progress call.
        open.finishing = !started;
        return;
      }
      try {
        await this.api.finish(jwt, { playToken: started.playToken, listenedSeconds: Math.round(listenedSeconds) });
      } catch {
        // A lost finish only loses one count; never interrupt playback.
      }
    });
  }
}
