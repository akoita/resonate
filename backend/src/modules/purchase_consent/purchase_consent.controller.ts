import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { LinkPurchaseConsentDto, RecordPurchaseConsentDto } from "./purchase_consent.dto";
import { PurchaseConsentService } from "./purchase_consent.service";
import { RequireSurface } from "../product_surfaces/product_surface.guard";
import type { SignedInRequest } from "../auth/request_user";

/**
 * Immediate-delivery consent at checkout (#1776). The wording is public so the
 * checkout can render it; everything else is the signed-in buyer's own record.
 */
@Controller("purchase-consents")
export class PurchaseConsentController {
  constructor(private readonly consents: PurchaseConsentService) {}

  @Get("wording")
  wording() {
    return this.consents.wording();
  }

  @UseGuards(AuthGuard("jwt"))
  @Get()
  list(@Req() req: SignedInRequest) {
    return this.consents.listForUser(req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @RequireSurface("stemPurchases")
  @Post()
  record(@Req() req: SignedInRequest, @Body() body: RecordPurchaseConsentDto) {
    return this.consents.record(req.user.userId, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @HttpCode(200)
  @Post(":id/link")
  link(@Req() req: SignedInRequest, @Param("id") id: string, @Body() body: LinkPurchaseConsentDto) {
    return this.consents.link(req.user.userId, id, body);
  }
}
