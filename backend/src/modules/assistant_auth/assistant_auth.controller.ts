import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString, Matches } from "class-validator";
import type { Request, Response } from "express";
import { AuthGuard } from "@nestjs/passport";
import { SkipThrottle } from "@nestjs/throttler";
import { AssistantOAuthService } from "./assistant_oauth.service";
import { AssistantTasteService } from "./assistant_taste.service";
import type { SignedInRequest } from "../auth/request_user";

/** Body of `PATCH /assistant-auth/connections/:id/taste` (#2810). */
export class TasteSharingDto {
  @IsBoolean()
  enabled!: boolean;
}

const TICKET_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

/** #3004: the one-time ticket the web app got back from "Continue with Claude". */
export class ClaudeTicketDto {
  @IsString()
  @Matches(TICKET_PATTERN)
  ticket!: string;
}

/** Body of a signed-in Allow; `claudeTicket` links the Claude account the person continued with (#3004). */
export class AllowAssistantDto {
  @IsOptional()
  @IsString()
  @Matches(TICKET_PATTERN)
  claudeTicket?: string;
}

const UID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const ID_PATTERN = /^[0-9a-f-]{36}$/i;

function checkedUid(uid: string): string {
  if (!UID_PATTERN.test(uid)) throw new BadRequestException("Invalid sign-in request id");
  return uid;
}

/**
 * The consent steps of assistant sign-in (#2807). The web app's consent page
 * calls these with the listener's own Resonate session; the OAuth endpoints
 * themselves are mounted by `AssistantOAuthService`.
 */
@Controller("assistant-auth")
export class AssistantAuthController {
  constructor(
    private readonly oauth: AssistantOAuthService,
    private readonly taste: AssistantTasteService,
  ) {}

  /** Where the authorization server sends the browser that started a sign-in. */
  @Get("consent/:uid")
  consentEntry(@Param("uid") uid: string, @Req() req: Request, @Res() res: Response) {
    return this.oauth.consentEntry(checkedUid(uid), req, res);
  }

  /** The starting browser finishes an approval with its cookie and the one-time secret. */
  @Get("consent/:uid/finish")
  finish(@Param("uid") uid: string, @Query("s") secret: string, @Req() req: Request, @Res() res: Response) {
    const value = typeof secret === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(secret) ? secret : "";
    return this.oauth.finishApproval(checkedUid(uid), value, req, res);
  }

  /** #3004: Claude returns the browser here after "Continue with Claude". */
  @Get("claude/callback")
  claudeCallback(@Query() query: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    return this.oauth.claudeCallback(query, req, res);
  }

  /** #3004: the browser that started the request, back from Claude (its cookie is checked). */
  @Get("consent/:uid/claude")
  claudeReturn(@Param("uid") uid: string, @Query("state") state: string, @Req() req: Request, @Res() res: Response) {
    return this.oauth.claudeReturn(checkedUid(uid), typeof state === "string" ? state : "", req, res);
  }

  @Get("interactions/:uid/claude")
  describeWithClaude(@Param("uid") uid: string, @Query("ticket") ticket: string) {
    if (typeof ticket !== "string" || !TICKET_PATTERN.test(ticket)) throw new BadRequestException("Invalid ticket");
    return this.oauth.describeClaudeInteraction(checkedUid(uid), ticket);
  }

  @Post("interactions/:uid/claude/allow")
  allowWithClaude(@Param("uid") uid: string, @Body() body: ClaudeTicketDto) {
    return this.oauth.approveWithClaude(checkedUid(uid), body.ticket);
  }

  @Post("interactions/:uid/claude/cancel")
  cancelWithClaude(@Param("uid") uid: string, @Body() body: ClaudeTicketDto) {
    return this.oauth.denyWithClaude(checkedUid(uid), body.ticket);
  }

  @Get("interactions/:uid")
  @UseGuards(AuthGuard("jwt"))
  describe(@Param("uid") uid: string) {
    return this.oauth.describeInteraction(checkedUid(uid));
  }

  @Post("interactions/:uid/allow")
  @UseGuards(AuthGuard("jwt"))
  async allow(@Param("uid") uid: string, @Body() body: AllowAssistantDto, @Req() req: SignedInRequest) {
    const checked = checkedUid(uid);
    const claudeSubject = body?.claudeTicket
      ? await this.oauth.claudeSubjectForSignedIn(checked, body.claudeTicket, req.user.userId).catch(() => undefined)
      : undefined;
    return this.oauth.approveInteraction(checked, req.user.userId, { claudeSubject });
  }

  @Post("interactions/:uid/cancel")
  @UseGuards(AuthGuard("jwt"))
  cancel(@Param("uid") uid: string, @Req() req: SignedInRequest) {
    return this.oauth.denyInteraction(checkedUid(uid), req.user.userId);
  }

  @Get("connections")
  @UseGuards(AuthGuard("jwt"))
  async connections(@Req() req: SignedInRequest) {
    return {
      available: this.oauth.enabled,
      connections: await this.oauth.listConnections(req.user.userId),
    };
  }

  /** Exactly what a connected assistant with taste summary access receives (#2810). */
  @Get("taste-preview")
  @UseGuards(AuthGuard("jwt"))
  tastePreview(@Req() req: SignedInRequest) {
    return this.taste.summaryFor(req.user.userId);
  }

  @Patch("connections/:id/taste")
  @UseGuards(AuthGuard("jwt"))
  setTasteSharing(@Param("id") id: string, @Body() body: TasteSharingDto, @Req() req: SignedInRequest) {
    if (!ID_PATTERN.test(id)) throw new BadRequestException("Invalid connection id");
    return this.oauth.setTasteSharing(req.user.userId, id, body.enabled);
  }

  @Delete("connections/:id")
  @UseGuards(AuthGuard("jwt"))
  disconnect(@Param("id") id: string, @Req() req: SignedInRequest) {
    if (!ID_PATTERN.test(id)) throw new BadRequestException("Invalid connection id");
    return this.oauth.disconnect(req.user.userId, id);
  }
}

/** RFC 9728 protected resource metadata for the MCP endpoint. */
@Controller(".well-known")
@SkipThrottle()
export class AssistantResourceMetadataController {
  constructor(private readonly oauth: AssistantOAuthService) {}

  @Get("oauth-protected-resource")
  root() {
    return this.oauth.protectedResourceMetadata();
  }

  @Get("oauth-protected-resource/mcp")
  mcp() {
    return this.oauth.protectedResourceMetadata();
  }
}
