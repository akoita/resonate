import { BadRequestException, Controller, Get, HttpCode, NotFoundException, Param, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { CatalogService } from "../catalog/catalog.service";
import { FocusSessionError, FocusSessionsService } from "./focus_sessions.service";
import { catalogArtistLinks, creditedArtistUrl, type CreditedArtist } from "./mcp_artist_credit";
import type { SignedInRequest } from "../auth/request_user";

const ID_PATTERN = /^[0-9a-f-]{36}$/i;

/**
 * The listener's side of focus sessions (#2824): the player shows the running
 * session in a banner, and Stop ends it. An assistant starts sessions through
 * the MCP `focus.start` tool only.
 */
@Controller("assistant-focus")
export class FocusSessionsController {
  constructor(
    private readonly focus: FocusSessionsService,
    private readonly catalog: CatalogService,
  ) {}

  /** The credited artist's profile, or the catalog page for the credit name. */
  private readonly artistUrl = (artist: CreditedArtist) => creditedArtistUrl(artist, catalogArtistLinks(this.catalog));

  @Get("current")
  @UseGuards(AuthGuard("jwt"))
  async current(@Req() req: SignedInRequest) {
    return { session: await this.focus.current(req.user.userId, this.artistUrl) };
  }

  @Post(":id/stop")
  @HttpCode(200)
  @UseGuards(AuthGuard("jwt"))
  async stop(@Param("id") id: string, @Req() req: SignedInRequest) {
    if (!ID_PATTERN.test(id)) throw new BadRequestException("Invalid focus session id");
    try {
      return { session: await this.focus.end(req.user.userId, "stopped_by_listener", id, this.artistUrl) };
    } catch (error) {
      if (error instanceof FocusSessionError && error.code === "RESOURCE_NOT_FOUND") {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }
}
