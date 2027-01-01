import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { minutes } from "../shared/rate_limits";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";
import { PayeeVerificationService } from "./payee_verification.service";
import { StartPayeeOnboardingDto } from "./payee_verification.dto";
import type { MaybeSignedInRequest, SignedInRequest, WithHttp } from "../auth/request_user";

/**
 * Settings → Get paid (#2895): the caller's identity-check status and the
 * link to the payment provider's onboarding form. Resonate never receives the
 * identity details themselves.
 */
@Controller("payee-verification")
export class PayeeVerificationController {
  constructor(private readonly payees: PayeeVerificationService) {}

  @Get("me")
  @UseGuards(AuthGuard("jwt"))
  async me(@Req() req: SignedInRequest) {
    return this.payees.getForUser(req.user.userId);
  }

  @Post("onboarding")
  @HttpCode(200)
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  async start(@Req() req: SignedInRequest, @Body() body: StartPayeeOnboardingDto) {
    return this.payees.startOnboarding(req.user.userId, body.country);
  }
}

/**
 * The provider's connected-account webhook (#2895). Public but authorised by
 * the `Stripe-Signature` header over the raw body; it reads the raw body
 * itself and declares no `@Body()` (see `docs/engineering/request-body-validation.md`).
 */
@SkipCatalogScope()
@Controller("payee-verification/stripe")
export class PayeeVerificationWebhookController {
  constructor(private readonly payees: PayeeVerificationService) {}

  @Post("webhook")
  @HttpCode(200)
  @Throttle({ default: { limit: 300, ttl: minutes(1) } })
  async webhook(@Req() req: WithHttp<MaybeSignedInRequest>) {
    return this.payees.handleWebhook(req.rawBody, req.headers?.["stripe-signature"]);
  }
}
