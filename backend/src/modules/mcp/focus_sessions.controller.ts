import { BadRequestException, Controller, Get, HttpCode, NotFoundException, Param, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { CatalogService } from "../catalog/catalog.service";
import { FocusSessionError, FocusSessionsService } from "./focus_sessions.service";

type AuthedRequest = { user: { userId: string } };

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

  @Get("current")
  @UseGuards(AuthGuard("jwt"))
  async current(@Req() req: AuthedRequest) {
    return { session: await this.focus.current(req.user.userId, (id) => this.catalog.buildMcpArtistDeeplink(id)) };
  }

  @Post(":id/stop")
  @HttpCode(200)
  @UseGuards(AuthGuard("jwt"))
  async stop(@Param("id") id: string, @Req() req: AuthedRequest) {
    if (!ID_PATTERN.test(id)) throw new BadRequestException("Invalid focus session id");
    try {
      return { session: await this.focus.end(req.user.userId, "stopped_by_listener", id, (a) => this.catalog.buildMcpArtistDeeplink(a)) };
    } catch (error) {
      if (error instanceof FocusSessionError && error.code === "RESOURCE_NOT_FOUND") {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }
}
