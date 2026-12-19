import { Body, Controller, Get, Optional, Param, Post, Query, Request, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import {
  type PlaybackCommandAction,
  type PlaybackConfirmationMode,
  PlaybackIntentsService,
  type PlaybackIntentOutcome,
  type PlaybackSource,
} from "./playback_intents.service";
import { AgentAskDto, AgentNextDto, AgentSteerDto, PlayTrackDto, StartSessionDto, StopSessionDto } from "./sessions.dto";
import { SessionsService } from "./sessions.service";
import { AskDjService } from "./ask_dj.service";
import { minutes, SESSION_START_LIMIT, trackByUser } from "../shared/rate_limits";


@Controller("sessions")
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly playbackIntentsService?: PlaybackIntentsService,
    @Optional() private readonly askDjService?: AskDjService,
  ) {}

  @UseGuards(AuthGuard("jwt"))
  // Not allowed while suspended: an AI DJ session can spend model tokens.
  // Plain playback below stays open to a suspended account (#2167).
  // Starting a session resolves a seed, sets a budget and plans picks, so it
  // is paced per listener (the AI DJ start in AgentConfigController has the same limit).
  @Throttle({ default: { limit: SESSION_START_LIMIT.limit, ttl: SESSION_START_LIMIT.ttl, getTracker: trackByUser } })
  @Post("start")
  start(
    @Body() body: StartSessionDto,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.sessionsService.startSession({ ...body, userId: authenticatedUserId(req) });
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("stop")
  stop(@Body() body: StopSessionDto, @Request() req: AuthenticatedPlaybackRequest) {
    return this.sessionsService.stopSession(authenticatedUserId(req), body?.sessionId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("play")
  play(
    @Body() body: PlayTrackDto,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    // Only these fields: the on-chain purchase inputs are never taken from the body.
    return this.sessionsService.playTrack(authenticatedUserId(req), {
      sessionId: body?.sessionId,
      trackId: body?.trackId,
      priceUsd: body?.priceUsd,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  // Not allowed while suspended: each pick can spend model tokens.
  // Skip, "Not this" and "More like this" on the AI DJ card each ask for picks (#2243).
  @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
  @Post("agent/next")
  agentNext(
    @Body() body: AgentNextDto,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.sessionsService.agentNext({ ...body, userId: authenticatedUserId(req) });
  }

  @UseGuards(AuthGuard("jwt"))
  // "Steer the DJ" (#2772): rules only, no model call; the picks it leads to go through agent/next.
  @Throttle({ default: { limit: 20, ttl: minutes(1), getTracker: trackByUser } })
  @Post("agent/steer")
  agentSteer(
    @Body() body: AgentSteerDto,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.sessionsService.steerSession({
      sessionId: body.sessionId,
      text: body.text,
      currentTrackId: body.currentTrackId,
      steer: body.steer,
      userId: authenticatedUserId(req),
    });
  }

  @UseGuards(AuthGuard("jwt"))
  // "Ask the DJ" (#2773): rules route first; a model routes only what they leave
  // unclear, inside a per-listener budget. Answers come from grounded facts only.
  @Throttle({ default: { limit: 20, ttl: minutes(1), getTracker: trackByUser } })
  @Post("agent/ask")
  agentAsk(
    @Body() body: AgentAskDto,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    if (!this.askDjService) throw new ServiceUnavailableException("Ask the DJ is unavailable");
    return this.askDjService.ask({
      text: body.text,
      sessionId: body.sessionId,
      currentTrackId: body.currentTrackId,
      userId: authenticatedUserId(req),
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("playlist")
  playlist(@Query("limit") limit?: string) {
    const parsed = limit ? Number(limit) : 10;
    return this.sessionsService.getPlaylist(Number.isNaN(parsed) ? 10 : parsed);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("playback/capabilities")
  playbackCapabilities(@Request() req: AuthenticatedPlaybackRequest) {
    return this.playbackIntents().capabilitiesForOwner(authenticatedUserId(req));
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("playback/capabilities")
  createPlaybackCapability(
    @Body()
    body: {
      scopes?: unknown;
      allowedSources?: unknown;
      confirmationMode?: unknown;
      expiresAt?: unknown;
      rateLimitPerMinute?: unknown;
    },
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().createCapability(authenticatedUserId(req), {
      scopes: Array.isArray(body.scopes) ? body.scopes as any : undefined,
      allowedSources: Array.isArray(body.allowedSources)
        ? body.allowedSources.map(normalizePlaybackSource).filter(Boolean) as PlaybackSource[]
        : undefined,
      confirmationMode: normalizePlaybackConfirmationMode(body.confirmationMode),
      expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : undefined,
      rateLimitPerMinute: typeof body.rateLimitPerMinute === "number" ? body.rateLimitPerMinute : undefined,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("playback/capabilities/:capabilityId/revoke")
  revokePlaybackCapability(
    @Param("capabilityId") capabilityId: string,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().revokeCapability(authenticatedUserId(req), capabilityId);
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/device")
  registerPlaybackDevice(
    @Body()
    body: {
      deviceId?: unknown;
      label?: unknown;
      active?: unknown;
      supports?: unknown;
      currentTrackId?: unknown;
      state?: unknown;
    },
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().registerDevice(authenticatedUserId(req), {
      deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
      label: typeof body.label === "string" ? body.label : undefined,
      active: typeof body.active === "boolean" ? body.active : undefined,
      supports: Array.isArray(body.supports) ? body.supports as any : undefined,
      currentTrackId: typeof body.currentTrackId === "string" ? body.currentTrackId : undefined,
      state: body.state === "playing" || body.state === "paused" || body.state === "idle" ? body.state : undefined,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/resolve")
  resolvePlaybackIntent(
    @Body()
    body: {
      query?: unknown;
      constraints?: unknown;
      capabilityId?: unknown;
      initiator?: unknown;
      sessionId?: unknown;
    },
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().resolve(authenticatedUserId(req), {
      query: typeof body.query === "string" ? body.query : undefined,
      constraints: sanitizePlaybackConstraints(body.constraints),
      capabilityId: typeof body.capabilityId === "string" ? body.capabilityId : undefined,
      initiator: normalizePlaybackInitiator(body.initiator),
      sessionId: typeof body.sessionId === "string" ? body.sessionId : undefined,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/queue")
  queuePlaybackIntent(
    @Body() body: PlaybackCommandRequestBody,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().requestQueue(authenticatedUserId(req), sanitizePlaybackCommandBody(body));
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/play")
  playPlaybackIntent(
    @Body() body: PlaybackCommandRequestBody,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().requestPlay(authenticatedUserId(req), sanitizePlaybackCommandBody(body));
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/control")
  controlPlaybackIntent(
    @Body() body: PlaybackCommandRequestBody & { action?: unknown },
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().requestControl(authenticatedUserId(req), {
      ...sanitizePlaybackCommandBody(body),
      action: normalizePlaybackControlAction(body.action),
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Post("playback/commands/:commandId/confirm")
  confirmPlaybackCommand(
    @Param("commandId") commandId: string,
    @Body()
    body: {
      deviceId?: unknown;
      outcome?: unknown;
      status?: unknown;
      currentTrackId?: unknown;
      reason?: unknown;
    },
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().confirmCommand(authenticatedUserId(req), {
      commandId,
      deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
      outcome: normalizePlaybackOutcome(body.outcome),
      status: typeof body.status === "string" ? body.status as any : undefined,
      currentTrackId: typeof body.currentTrackId === "string" ? body.currentTrackId : undefined,
      reason: typeof body.reason === "string" ? body.reason : undefined,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("playback/status")
  playbackStatus(
    @Query("commandId") commandId: string | undefined,
    @Request() req: AuthenticatedPlaybackRequest,
  ) {
    return this.playbackIntents().status(authenticatedUserId(req), commandId);
  }

  private playbackIntents() {
    if (!this.playbackIntentsService) {
      throw new Error("PlaybackIntentsService is not configured");
    }
    return this.playbackIntentsService;
  }
}

type AuthenticatedPlaybackRequest = { user?: { userId?: string; sub?: string } };

type PlaybackCommandRequestBody = {
  trackIds?: unknown;
  deviceId?: unknown;
  sessionId?: unknown;
  capabilityId?: unknown;
  source?: unknown;
  initiator?: unknown;
  agentOriginated?: unknown;
};

function authenticatedUserId(req: AuthenticatedPlaybackRequest) {
  const userId = req.user?.userId || req.user?.sub;
  if (!userId) {
    throw new Error("Authenticated user id is missing");
  }
  return userId;
}

function sanitizePlaybackConstraints(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const constraints = value as Record<string, unknown>;
  return {
    maxTracks: typeof constraints.maxTracks === "number" ? constraints.maxTracks : undefined,
    explicit: typeof constraints.explicit === "boolean" ? constraints.explicit : undefined,
    source: normalizePlaybackSource(constraints.source),
    genres: Array.isArray(constraints.genres) ? constraints.genres as any : undefined,
    mood: typeof constraints.mood === "string" ? constraints.mood : undefined,
  };
}

function sanitizePlaybackCommandBody(body: PlaybackCommandRequestBody) {
  return {
    trackIds: Array.isArray(body.trackIds) ? body.trackIds as string[] : undefined,
    deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
    sessionId: typeof body.sessionId === "string" ? body.sessionId : undefined,
    capabilityId: typeof body.capabilityId === "string" ? body.capabilityId : undefined,
    source: normalizePlaybackSource(body.source),
    initiator: normalizePlaybackInitiator(body.initiator),
    agentOriginated: typeof body.agentOriginated === "boolean" ? body.agentOriginated : undefined,
  };
}

function normalizePlaybackInitiator(value: unknown): "listener" | "external_agent" | "ai_dj" | undefined {
  if (value === "listener" || value === "external_agent" || value === "ai_dj") {
    return value;
  }
  return undefined;
}

function normalizePlaybackOutcome(value: unknown): PlaybackIntentOutcome {
  if (
    value === "queued" ||
    value === "playing" ||
    value === "confirmation_required" ||
    value === "no_active_device" ||
    value === "blocked_by_policy" ||
    value === "unavailable"
  ) {
    return value;
  }
  return "unavailable";
}

function normalizePlaybackSource(value: unknown): PlaybackSource | undefined {
  if (value === "resonate_catalog" || value === "library" || value === "purchased" || value === "preview") {
    return value;
  }
  return undefined;
}

function normalizePlaybackConfirmationMode(value: unknown): PlaybackConfirmationMode | undefined {
  if (value === "propose_only" || value === "queue_with_confirmation" || value === "remote_control_when_active") {
    return value;
  }
  return undefined;
}

function normalizePlaybackControlAction(value: unknown): PlaybackCommandAction | undefined {
  if (value === "pause" || value === "resume" || value === "skip" || value === "seek" || value === "stop") {
    return value;
  }
  return undefined;
}
