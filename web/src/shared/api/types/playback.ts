/**
 * #1772: every browser telemetry route can answer either way.
 *
 * A 202 with `recorded: false` is not an error and not a retry signal: the
 * server is saying this person has not consented, so the client must stop
 * emitting rather than try again.
 */
export type ClientTelemetryRecorded = {
  status: string;
  eventId: string;
  ingested: number;
};

export type ClientTelemetryRefused = {
  recorded: false;
  reason: "consent_not_granted";
};

export type ClientTelemetryResponse = ClientTelemetryRecorded | ClientTelemetryRefused;

export type PlaybackLocalHourBucket = "night" | "morning" | "afternoon" | "evening";

export type PlaybackWeekdayKind = "weekday" | "weekend";

export type PlaybackCompletedAnalyticsInput = {
  trackId: string;
  artistId?: string;
  releaseId?: string;
  sessionId?: string;
  playbackInstanceId?: string;
  source?: string;
  initiator?: "listener" | "external_agent" | "ai_dj";
  agentOriginated?: boolean;
  agentSessionId?: string;
  playbackCommandId?: string;
  /** #1455: Home rail the play came from (label only). */
  railId?: string;
  /** #1455: ranker variant of the listener who was served the rail. */
  rankerVariant?: string;
  playlistId?: string;
  repeatMode?: "none" | "one" | "all";
  localHourBucket?: PlaybackLocalHourBucket;
  weekdayKind?: PlaybackWeekdayKind;
  completionRatio: number;
  durationMs?: number;
};

export type PlaybackLifecycleAnalyticsInput = {
  reason?: string;
  action: "started" | "heartbeat" | "skipped" | "played_through";
  trackId: string;
  artistId?: string;
  releaseId?: string;
  sessionId?: string;
  playbackInstanceId?: string;
  source?: string;
  initiator?: "listener" | "external_agent" | "ai_dj";
  agentOriginated?: boolean;
  agentSessionId?: string;
  playbackCommandId?: string;
  positionMs?: number;
  durationMs?: number;
  heartbeatIntervalMs?: number;
  queueIndex?: number;
  queueLength?: number;
  repeatMode?: "none" | "one" | "all";
  shuffle?: boolean;
  playlistId?: string;
  localHourBucket?: PlaybackLocalHourBucket;
  weekdayKind?: PlaybackWeekdayKind;
  /** #1455: Home rail the play came from (label only). */
  railId?: string;
  /** #1455: ranker variant of the listener who was served the rail. */
  rankerVariant?: string;
};

export type PlaybackCapabilityScope =
  | "playback.intent"
  | "playback.resolve"
  | "playback.queue"
  | "playback.play"
  | "playback.control"
  | "playback.status";

export type PlaybackIntentOutcome =
  | "queued"
  | "playing"
  | "confirmation_required"
  | "no_active_device"
  | "blocked_by_policy"
  | "unavailable";

export type PlaybackConfirmationMode =
  | "propose_only"
  | "queue_with_confirmation"
  | "remote_control_when_active";

export type PlaybackCapability = {
  id: string;
  ownerUserId: string;
  scopes: PlaybackCapabilityScope[];
  allowedSources: string[];
  confirmationMode: PlaybackConfirmationMode;
  expiresAt?: string;
  revokedAt?: string;
  rateLimitPerMinute: number;
  createdAt: string;
};

export type PlaybackDevice = {
  deviceId: string;
  ownerUserId: string;
  label: string;
  active: boolean;
  supports: PlaybackCapabilityScope[];
  currentTrackId?: string;
  state: "idle" | "playing" | "paused";
  lastSeenAt: string;
};

export type PlaybackIntentCandidate = {
  trackId: string;
  title: string;
  artistId?: string;
  artistName?: string | null;
  releaseId?: string;
  releaseTitle?: string | null;
  explicit: boolean;
  source: "catalog";
  playable: true;
  reasons: string[];
};

export type PlaybackIntentResolveResponse = {
  ownerUserId: string;
  capabilityId: string;
  outcome: PlaybackIntentOutcome;
  policy: {
    capabilityId: string;
    scopes: PlaybackCapabilityScope[];
    allowedSources: string[];
    confirmationMode: PlaybackConfirmationMode;
    paymentOrLicensingAllowed: false;
    requiresActiveDevice: true;
    reason?: string;
  };
  candidates: PlaybackIntentCandidate[];
  nextAllowedCommands: string[];
  redaction: {
    privateLibrary: "redacted";
    privateTaste: "redacted";
    wallet: "redacted";
    ownership: "redacted";
  };
};

export type PlaybackIntentCommand = {
  commandId: string;
  ownerUserId: string;
  action: "queue" | "play" | "pause" | "resume" | "skip" | "seek" | "stop";
  status: "pending" | "pending_confirmation" | "queued" | "playing" | "blocked" | "unavailable";
  outcome: PlaybackIntentOutcome;
  trackIds: string[];
  deviceId?: string;
  sessionId?: string;
  capabilityId: string;
  requiresConfirmation: boolean;
  initiator: "listener" | "external_agent" | "ai_dj";
  agentOriginated: boolean;
  /** The outside assistant's registered name, when an assistant asked. */
  requesterName?: string;
  /** Repeat the player switches to once these tracks start. */
  repeat?: "none" | "one" | "all";
  /** Part of the single track to loop, in milliseconds. */
  loopStartMs?: number;
  loopEndMs?: number;
  createdAt: string;
  updatedAt: string;
  confirmedAt?: string;
  reason?: string;
};

export type ProductAnalyticsInput = {
  eventName: string;
  sessionId?: string;
  traceId?: string;
  subjectType?: string;
  subjectId?: string;
  source?: string;
  clientEventId?: string;
  payload?: Record<string, unknown>;
};
