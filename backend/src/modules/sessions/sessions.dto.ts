import { ASK_DJ_TEXT_MAX_LENGTH } from "../agents/ask_dj";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { DISCOVERY_LEVELS, type DiscoveryLevel } from "../recommendations/discovery-policy";
import {
  SESSION_SEED_ID_MAX_LENGTH,
  SESSION_SEED_KINDS,
  SESSION_SEED_LABEL_MAX_LENGTH,
  type SessionSeedKind,
} from "../agents/agent_session_seed";
import type { AgentSessionRequest } from "../agents/agent_session_request";
import { SESSION_STEER_TEXT_MAX_LENGTH, type SessionSteer } from "../agents/agent_session_steer";
import { SHORT_TEXT_MAX_LENGTH, TERM_LIST_MAX_ITEMS, TERM_MAX_LENGTH } from "../shared/request_bounds";
import { MY_MIX_CONTEXTS, type MyMixContext, type MyMixPreferences } from "../agents/agent_my_mix";

/**
 * Session bodies (#1890). The global pipe keeps unknown fields and does not
 * coerce, so these reject wrong types and oversized lists and strings: the
 * services keep their own value checks. `request` and `myMix` are left undecorated because the agent runtime
 * sanitizes and validates them.
 */
/**
 * The seed of a seeded AI DJ session (#2244). The server looks the subject up,
 * checks the caller may use it (own or public playlist) and replaces `label`
 * with the catalog's own, so the label sent is only a display fallback.
 */
export class SessionSeedDto {
  @IsIn(SESSION_SEED_KINDS)
  kind!: SessionSeedKind;

  @IsString()
  @IsNotEmpty()
  @MaxLength(SESSION_SEED_ID_MAX_LENGTH)
  id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(SESSION_SEED_LABEL_MAX_LENGTH)
  label?: string;
}

export class SessionPreferencesDto {
  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  mood?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  energy?: "low" | "medium" | "high";

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TERM_LIST_MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(TERM_MAX_LENGTH, { each: true })
  genres?: string[];

  @IsOptional()
  @IsBoolean()
  allowExplicit?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  licenseType?: "personal" | "remix" | "commercial";

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  sessionIntent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  sessionIntentName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  queueStyle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SHORT_TEXT_MAX_LENGTH)
  source?: string;

  /**
   * "More like this" (#2243): a track already picked in this session whose
   * stored-embedding neighbours steer this one pick. Used by `agent/next`
   * only, never remembered, checked by the service.
   */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  seedTrackId?: string;

  /** Listening filters from the listener's own words (#2037); sanitized by the service. */
  request?: AgentSessionRequest;

  /** The listener's sentence (#2241): joins this session's semantic query only; never stored or logged. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  requestText?: string;

  /** Catalog artists the sentence named (#2241); the service bounds the list. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TERM_LIST_MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(TERM_MAX_LENGTH, { each: true })
  artists?: string[];

  /**
   * What the session started from (#2244): a track, an artist or a playlist.
   * Kept for the whole live session (unlike `seedTrackId`); `null` clears it.
   * The service resolves it and refuses a playlist the caller may not use.
   */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SessionSeedDto)
  seed?: SessionSeedDto | null;

  /**
   * "Fill with similar sounds" (#2316): allow marked off-request tracks to fill
   * a batch the catalog cannot fill with matches. Off unless `true`.
   */
  @IsOptional()
  @IsBoolean()
  fillSimilar?: boolean;

  /** "New artists" (#2249): only artists the listener has never interacted with. Off unless `true`. */
  @IsOptional()
  @IsBoolean()
  newArtists?: boolean;

  /**
   * The Discovery control (#2327): how much of the session is reserved for artists the
   * listener has not played. Absent means Mixed (today's share); remembered for the live session.
   */
  @IsOptional()
  @IsIn([...DISCOVERY_LEVELS])
  discovery?: DiscoveryLevel;

  /** Session-only taste lanes (#2065); validated by the service. `null` clears them. */
  myMix?: MyMixPreferences | null;

  /**
   * "Right now" (#2245): the client's coarse time/day bucket, one of the eight
   * My Mix buckets. Read only by a session with no filters; never stored.
   */
  @IsOptional()
  @IsIn([...MY_MIX_CONTEXTS])
  listeningContext?: MyMixContext;

  /**
   * A live-session steer (#2772): the values `POST /sessions/agent/steer`
   * returned. Sanitized by the service on every request; never remembered.
   */
  @IsOptional()
  @IsObject()
  steer?: SessionSteer;
}

/** POST /sessions/start. `userId` in the body is ignored: the caller is the owner. */
export class StartSessionDto {
  /** Ignored: the controller always uses the authenticated caller. */
  userId?: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  budgetCapUsd!: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SessionPreferencesDto)
  preferences?: SessionPreferencesDto;
}

/** POST /sessions/stop. */
export class StopSessionDto {
  @IsString()
  @IsNotEmpty()
  sessionId!: string;
}

/** POST /sessions/play. The service re-checks the price before any spend. */
export class PlayTrackDto {
  @IsString()
  @IsNotEmpty()
  sessionId!: string;

  @IsString()
  @IsNotEmpty()
  trackId!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  priceUsd!: number;
}

/** POST /sessions/agent/next. */
export class AgentNextDto {
  @IsString()
  @IsNotEmpty()
  sessionId!: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SessionPreferencesDto)
  preferences?: SessionPreferencesDto;

  /**
   * How many picks to serve; absent means a full batch. "Not this" asks for one,
   * so the picks it does not queue are not recorded as played in the session.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  count?: number;
}

/**
 * POST /sessions/agent/steer (#2772). The sentence is read once by rules and
 * never stored or logged; `steer` is the steer already in force (sanitized by
 * the service); `currentTrackId` is the session track playing now.
 */
export class AgentSteerDto {
  @IsString()
  @IsNotEmpty()
  sessionId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(SESSION_STEER_TEXT_MAX_LENGTH)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  currentTrackId?: string;

  @IsOptional()
  @IsObject()
  steer?: SessionSteer;
}

/**
 * POST /sessions/agent/ask (#2773). The sentence is routed and, for a question,
 * answered from the playing track's grounded facts; it is never stored or logged.
 */
export class AgentAskDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(ASK_DJ_TEXT_MAX_LENGTH)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  sessionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  currentTrackId?: string;
}
