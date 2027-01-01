import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { minutes } from "../shared/rate_limits";
import { StartSubscriptionCheckoutDto } from "./billing.dto";
import { BillingService } from "./billing.service";
import { SubmitWithdrawalDto } from "./contract_withdrawal.dto";
import { ContractWithdrawalService } from "./contract_withdrawal.service";
import type { SignedInRequest } from "../auth/request_user";

/**
 * The signed-in person's Artist Pro subscription (#2407). Checkout and the
 * Portal answer 503 `billing_unavailable` when Stripe is not configured; the
 * state route always answers, with `available: false`, so the app can say so.
 */
@Controller("billing")
@UseGuards(AuthGuard("jwt"))
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly withdrawals: ContractWithdrawalService,
  ) {}

  @Get("subscription")
  state(@Req() req: SignedInRequest) {
    return this.billing.getState(req.user.userId);
  }

  @Post("subscription/checkout")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  checkout(@Req() req: SignedInRequest, @Body() body: StartSubscriptionCheckoutDto) {
    return this.billing.startCheckout(req.user.userId, body);
  }

  /** #2594: what can be withdrawn from now, the form labels and past withdrawals. */
  @Get("withdrawals")
  withdrawalState(@Req() req: SignedInRequest) {
    return this.withdrawals.getState(req.user.userId);
  }

  /** #2594: the withdrawal statement, sent after the bare confirmation step. */
  @Post("withdrawals")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  withdraw(@Req() req: SignedInRequest, @Body() body: SubmitWithdrawalDto) {
    return this.withdrawals.withdraw(req.user.userId, body);
  }

  @Post("portal")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  portal(@Req() req: SignedInRequest) {
    return this.billing.openPortal(req.user.userId);
  }
}
