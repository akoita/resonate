import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { UsageService } from "./usage.service";
import type { SignedInRequest } from "../auth/request_user";

@Controller("usage")
export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  /**
   * Unified usage summary (#1422): credits balance + per-kind usage limits +
   * plan tier for the authenticated user. Powers the Usage & Billing surface.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("summary")
  async summary(@Req() req: SignedInRequest) {
    const userId = req.user.userId;
    return this.usageService.getSummary(userId);
  }
}
