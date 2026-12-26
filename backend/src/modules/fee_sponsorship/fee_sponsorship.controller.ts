import { Body, Controller, HttpCode, Logger, NotFoundException, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";
import { minutes } from "../shared/rate_limits";
import { FeeSponsorshipService } from "./fee_sponsorship.service";

/**
 * The paymaster provider's policy webhook: it posts an account operation and
 * is told whether Resonate sponsors its network fee.
 *
 * The provider sends no credential of its own, so the secret is the last part
 * of the address it is given. A wrong or missing secret answers 404, as if the
 * route did not exist, and so does a deployment with no secret set. The answer
 * is only ever yes or no: the reason for a no stays in the server log.
 */
@Controller("fee-sponsorship")
export class FeeSponsorshipController {
  private readonly logger = new Logger(FeeSponsorshipController.name);

  constructor(private readonly feeSponsorship: FeeSponsorshipService) {}

  // The provider calls from a handful of addresses, so the limit per address is
  // well above an ordinary route's. It still stops a stranger flooding the path.
  @Throttle({ default: { limit: 6_000, ttl: minutes(1) } })
  @SkipCatalogScope()
  @Post("policy/:token")
  @HttpCode(200)
  async policy(@Param("token") token: string, @Body() body: unknown): Promise<{ proceed: boolean }> {
    if (!this.feeSponsorship.tokenMatches(token)) {
      throw new NotFoundException();
    }
    try {
      const decision = await this.feeSponsorship.decide(body);
      return { proceed: decision.proceed };
    } catch (error) {
      // Any failure is a no: the person's action still goes through with their own fee money.
      this.logger.warn(`Fee sponsorship check failed: ${error instanceof Error ? error.message : String(error)}`);
      return { proceed: false };
    }
  }
}
