import { Injectable, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { CatalogService } from "../catalog/catalog.service";
import type { TrackAbout } from "../catalog/track_about";
import { answerAskDj, isAskDjAnswerGrounded, type AskDjAnswerLine, type AskDjIntent, type AskDjTopic } from "../agents/ask_dj";
import { AskDjRouter, type AskDjRoutedBy, type AskDjRouteOutcome } from "../agents/ask_dj_router";

export type AskDjResponse = {
  intent: AskDjIntent;
  topics: AskDjTopic[];
  routedBy: AskDjRoutedBy;
  /** How the route was reached (model off, budget spent, fallback…); counted on the quality dashboard (#2776). */
  routeOutcome: AskDjRouteOutcome;
  /** Only for `ask`: whether every line cites its source or states no fact (#2776). */
  grounded?: boolean;
  /** Only for `ask`: the answer, each line with the source of its fact. */
  answer?: AskDjAnswerLine[];
  /** The track the answer is about. */
  trackId?: string | null;
};

/** Short: a show, a pick note or a take-down can change at any time. */
const ABOUT_CACHE_TTL_MS = 60_000;
const ABOUT_CACHE_MAX_ENTRIES = 500;

/**
 * "Ask the DJ" (#2773). Routes one sentence and, for a question, answers from
 * the track's grounded facts (#2771) only. Start, steer, playlist and remember
 * are carried out by the client with the existing flows (the steer route, the
 * session start, Save as playlist and the confirmed taste edits), so this call
 * changes nothing. The sentence is never stored or logged.
 */
@Injectable()
export class AskDjService {
  private readonly router: AskDjRouter;
  /** Grounded facts per (track, listener, session), memory only, for a minute: cached answers per track. */
  private readonly aboutCache = new Map<string, { about: TrackAbout | null; at: number }>();

  constructor(
    private readonly catalog: CatalogService,
    @Optional() router?: AskDjRouter,
  ) {
    this.router = router ?? new AskDjRouter();
  }

  async ask(input: {
    userId: string;
    text: string;
    sessionId?: string;
    currentTrackId?: string;
  }): Promise<AskDjResponse> {
    const liveSessionId = input.sessionId ? await this.liveSessionOf(input.userId, input.sessionId) : null;
    const route = await this.router.route(
      input.text,
      { sessionLive: Boolean(liveSessionId), hasCurrentTrack: Boolean(input.currentTrackId) },
      input.userId,
    );
    if (route.intent !== "ask") {
      return { intent: route.intent, topics: [], routedBy: route.routedBy, routeOutcome: route.routeOutcome };
    }

    const about = input.currentTrackId
      ? await this.aboutFor(input.currentTrackId, input.userId, liveSessionId ?? input.sessionId ?? null)
      : null;
    const answer = answerAskDj(route.topics, about);
    return {
      intent: "ask",
      topics: route.topics,
      routedBy: route.routedBy,
      routeOutcome: route.routeOutcome,
      answer,
      grounded: isAskDjAnswerGrounded(answer, about),
      trackId: about?.trackId ?? null,
    };
  }

  private async liveSessionOf(userId: string, sessionId: string): Promise<string | null> {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, endedAt: true },
    });
    return session && session.userId === userId && !session.endedAt ? session.id : null;
  }

  private async aboutFor(trackId: string, userId: string, sessionId: string | null): Promise<TrackAbout | null> {
    const key = `${trackId}\0${userId}\0${sessionId ?? ""}`;
    const cached = this.aboutCache.get(key);
    if (cached && Date.now() - cached.at < ABOUT_CACHE_TTL_MS) return cached.about;
    const about = await this.catalog.getTrackAbout(trackId, { userId, sessionId: sessionId ?? undefined });
    // A missing or hidden track is not remembered: it may be published a moment later.
    if (!about) return null;
    this.aboutCache.delete(key);
    this.aboutCache.set(key, { about, at: Date.now() });
    if (this.aboutCache.size > ABOUT_CACHE_MAX_ENTRIES) {
      this.aboutCache.delete(this.aboutCache.keys().next().value as string);
    }
    return about;
  }
}
