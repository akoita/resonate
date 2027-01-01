import { Body, Controller, Delete, Get, HttpCode, Post, Put, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import { hours, trackByUser } from "../shared/rate_limits";
import { ContactEmailService } from "./contact_email.service";
import { ContactEmailPreferencesDto, SetContactEmailDto, SignInEmailProofDto } from "./email.dto";
import { emailOfSignIn, signInEmailProofConfig } from "./sign_in_email_proof";
import type { SignedInRequest } from "../auth/request_user";

/**
 * Tracked per person (see `trackByUser`). These limits are a second layer; the
 * durable per-account limit is enforced in
 * `ContactEmailService.reserveConfirmationSend`.
 */
const perUser = trackByUser;

/**
 * The signed-in person's optional notice-email address (#2169). Every mutating
 * route works for a suspended or closed account too (`@AllowWhileSuspended`):
 * a restricted person must stay reachable, and these routes only manage how
 * the platform contacts them.
 */
@Controller("me/contact-email")
@UseGuards(AuthGuard("jwt"))
export class ContactEmailController {
  constructor(private readonly contactEmail: ContactEmailService) {}

  @Get()
  get(@Req() req: SignedInRequest) {
    return this.contactEmail.getState(req.user.userId);
  }

  @Put()
  @AllowWhileSuspended()
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: hours(1), getTracker: perUser } })
  set(@Req() req: SignedInRequest, @Body() body: SetContactEmailDto) {
    return this.contactEmail.setAddress(req.user.userId, body.address);
  }

  /**
   * #2876: an account opened with an emailed code gets that address as its
   * notice address, with no second email. The provider, not the browser, says
   * which address the sign-in belongs to. Answers `{ saved }` only: the address
   * itself is read back through `GET`, and a refused proof looks like any
   * other "nothing saved".
   */
  @Post("from-sign-in")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: hours(1), getTracker: perUser } })
  async fromSignIn(@Req() req: SignedInRequest, @Body() body: SignInEmailProofDto) {
    const config = signInEmailProofConfig();
    if (!config) {
      throw new ServiceUnavailableException({ code: "not_configured", message: "Not available on this deployment" });
    }
    const outcome = await emailOfSignIn(config, body);
    if (!outcome.ok) return { saved: false };
    return { saved: (await this.contactEmail.confirmFromSignIn(req.user.userId, outcome.email)) === "saved" };
  }

  @Post("resend")
  @AllowWhileSuspended()
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: hours(1), getTracker: perUser } })
  resend(@Req() req: SignedInRequest) {
    return this.contactEmail.resend(req.user.userId);
  }

  @Delete()
  @AllowWhileSuspended()
  @HttpCode(204)
  async remove(@Req() req: SignedInRequest) {
    await this.contactEmail.remove(req.user.userId);
  }

  @Put("preferences")
  @AllowWhileSuspended()
  @HttpCode(200)
  setPreferences(@Req() req: SignedInRequest, @Body() body: ContactEmailPreferencesDto) {
    return this.contactEmail.setPreferences(req.user.userId, body.optOuts);
  }
}
