import { BadRequestException, Body, Controller, Delete, Get, Put, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { RECENT_DEFAULT_LIMIT, RECENT_MAX_LIMIT } from "./listening_recent.aggregate";
import { SaveRecentPagesDto } from "./listening_recent_pages.dto";
import { ListeningRecentPagesService } from "./listening_recent_pages.service";
import { ListeningRecentService } from "./listening_recent.service";
import type { SignedInRequest } from "../auth/request_user";

function parseLimit(raw: unknown): number {
  if (raw === undefined || raw === "") return RECENT_DEFAULT_LIMIT;
  const value = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 1 || value > RECENT_MAX_LIMIT) {
    throw new BadRequestException(`limit must be between 1 and ${RECENT_MAX_LIMIT}`);
  }
  return value;
}

/**
 * What the listener played and opened most recently (Home's "Jump back in"),
 * the same on each of their devices. The listener is always the authenticated
 * JWT user; there is no userId parameter.
 */
@Controller("listening/recent")
export class ListeningRecentController {
  constructor(
    private readonly recent: ListeningRecentService,
    private readonly pages: ListeningRecentPagesService,
  ) {}

  @Get()
  @UseGuards(AuthGuard("jwt"))
  async getRecent(@Req() req: SignedInRequest, @Query("limit") limit?: string) {
    const options = { limit: parseLimit(limit) };
    const [recent, opened] = await Promise.all([
      this.recent.getRecent(req.user.userId, options),
      this.pages.read(req.user.userId),
    ]);
    return { ...recent, ...opened };
  }

  /** Adds pages opened on one device to the account's list. */
  @Put("pages")
  @UseGuards(AuthGuard("jwt"))
  savePages(@Req() req: SignedInRequest, @Body() body: SaveRecentPagesDto) {
    return this.pages.save(req.user.userId, body.pages);
  }

  /** Clear: empties the row on every device. Play history is not touched. */
  @Delete()
  @UseGuards(AuthGuard("jwt"))
  clear(@Req() req: SignedInRequest) {
    return this.pages.clear(req.user.userId);
  }
}
