import { BadRequestException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { minutes, trackByUser } from "../shared/rate_limits";
import { defaultRecapYear, recapYears, SHARE_TOKEN_PATTERN } from "./year_recap.aggregate";
import { YearRecapService } from "./year_recap.service";
import type { SignedInRequest } from "../auth/request_user";

export function parseRecapYear(raw: unknown, now: Date = new Date()): number {
  if (raw === undefined || raw === "") return defaultRecapYear(now);
  const value = typeof raw === "string" && /^\d{4}$/.test(raw.trim()) ? Number(raw) : NaN;
  const years = recapYears(now);
  if (!years.includes(value)) {
    throw new BadRequestException(`year must be one of ${years.join(", ")}`);
  }
  return value;
}

function parseArtistId(raw: unknown): string | undefined {
  if (raw === undefined || raw === "") return undefined;
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(raw)) {
    throw new BadRequestException("artistId is not valid");
  }
  return raw;
}

/**
 * Resonance, the year in review. The listener is always the authenticated JWT
 * user; there is no userId parameter to tamper with. The artist recap only
 * opens an artist profile this account runs.
 *
 * Public links: a listener can make one link per year (`share`), and anyone
 * holding it reads a reduced copy of that year (`shared/:token`) without
 * signing in. Deleting the link stops it.
 */
@Controller("listening/recap")
export class YearRecapController {
  constructor(private readonly recaps: YearRecapService) {}

  @Get()
  @UseGuards(AuthGuard("jwt"))
  getRecap(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return this.recaps.getRecap(req.user.userId, { year: parseRecapYear(year) });
  }

  @Get("artist")
  @UseGuards(AuthGuard("jwt"))
  getArtistRecap(@Req() req: SignedInRequest, @Query("year") year?: string, @Query("artistId") artistId?: string) {
    return this.recaps.getArtistRecap(req.user.userId, {
      year: parseRecapYear(year),
      artistId: parseArtistId(artistId),
    });
  }

  @Post("share")
  @UseGuards(AuthGuard("jwt"))
  @HttpCode(200)
  createShare(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return this.recaps.createShare(req.user.userId, parseRecapYear(year));
  }

  @Get("share")
  @UseGuards(AuthGuard("jwt"))
  async getShare(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return { share: await this.recaps.getShare(req.user.userId, parseRecapYear(year)) };
  }

  @Delete("share")
  @UseGuards(AuthGuard("jwt"))
  revokeShare(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return this.recaps.revokeShare(req.user.userId, parseRecapYear(year));
  }

  @Get("playlist")
  @UseGuards(AuthGuard("jwt"))
  async getYearPlaylist(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return { playlist: await this.recaps.getYearPlaylist(req.user.userId, parseRecapYear(year)) };
  }

  /** Saves (or refreshes) the year's top songs as the "Resonance <year>" playlist. */
  @Post("playlist")
  @UseGuards(AuthGuard("jwt"))
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(1), getTracker: trackByUser } })
  saveYearPlaylist(@Req() req: SignedInRequest, @Query("year") year?: string) {
    return this.recaps.saveYearPlaylist(req.user.userId, parseRecapYear(year));
  }

  /** Public: no sign-in. Per IP, generous enough for a link preview crawler and a few viewers behind one address. */
  @Get("shared/:token")
  @Throttle({ default: { limit: 60, ttl: minutes(1) } })
  getPublicShare(@Param("token") token: string) {
    if (!SHARE_TOKEN_PATTERN.test(token)) throw new NotFoundException("This Resonance link doesn't exist.");
    return this.recaps.getPublicShare(token);
  }
}
