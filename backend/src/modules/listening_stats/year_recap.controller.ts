import { BadRequestException, Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { defaultRecapYear, recapYears } from "./year_recap.aggregate";
import { YearRecapService } from "./year_recap.service";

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
 */
@Controller("listening/recap")
export class YearRecapController {
  constructor(private readonly recaps: YearRecapService) {}

  @Get()
  @UseGuards(AuthGuard("jwt"))
  getRecap(@Req() req: any, @Query("year") year?: string) {
    return this.recaps.getRecap(req.user.userId, { year: parseRecapYear(year) });
  }

  @Get("artist")
  @UseGuards(AuthGuard("jwt"))
  getArtistRecap(@Req() req: any, @Query("year") year?: string, @Query("artistId") artistId?: string) {
    return this.recaps.getArtistRecap(req.user.userId, {
      year: parseRecapYear(year),
      artistId: parseArtistId(artistId),
    });
  }
}
