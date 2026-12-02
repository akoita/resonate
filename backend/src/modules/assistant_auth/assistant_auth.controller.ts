import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { IsBoolean } from "class-validator";
import type { Request, Response } from "express";
import { AuthGuard } from "@nestjs/passport";
import { SkipThrottle } from "@nestjs/throttler";
import { AssistantOAuthService } from "./assistant_oauth.service";
import { AssistantTasteService } from "./assistant_taste.service";

/** Body of `PATCH /assistant-auth/connections/:id/taste` (#2810). */
export class TasteSharingDto {
  @IsBoolean()
  enabled!: boolean;
}

type AuthedRequest = { user: { userId: string } };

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

  @Get("interactions/:uid")
  @UseGuards(AuthGuard("jwt"))
  describe(@Param("uid") uid: string) {
    return this.oauth.describeInteraction(checkedUid(uid));
  }

  @Post("interactions/:uid/allow")
  @UseGuards(AuthGuard("jwt"))
  allow(@Param("uid") uid: string, @Req() req: AuthedRequest) {
    return this.oauth.approveInteraction(checkedUid(uid), req.user.userId);
  }

  @Post("interactions/:uid/cancel")
  @UseGuards(AuthGuard("jwt"))
  cancel(@Param("uid") uid: string, @Req() req: AuthedRequest) {
    return this.oauth.denyInteraction(checkedUid(uid), req.user.userId);
  }

  @Get("connections")
  @UseGuards(AuthGuard("jwt"))
  async connections(@Req() req: AuthedRequest) {
    return {
      available: this.oauth.enabled,
      connections: await this.oauth.listConnections(req.user.userId),
    };
  }

  /** Exactly what a connected assistant with taste summary access receives (#2810). */
  @Get("taste-preview")
  @UseGuards(AuthGuard("jwt"))
  tastePreview(@Req() req: AuthedRequest) {
    return this.taste.summaryFor(req.user.userId);
  }

  @Patch("connections/:id/taste")
  @UseGuards(AuthGuard("jwt"))
  setTasteSharing(@Param("id") id: string, @Body() body: TasteSharingDto, @Req() req: AuthedRequest) {
    if (!ID_PATTERN.test(id)) throw new BadRequestException("Invalid connection id");
    return this.oauth.setTasteSharing(req.user.userId, id, body.enabled);
  }

  @Delete("connections/:id")
  @UseGuards(AuthGuard("jwt"))
  disconnect(@Param("id") id: string, @Req() req: AuthedRequest) {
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
