import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { seconds } from "../shared/rate_limits";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import { AddEmailSignerDto, EmailSignerLookupDto } from "./auth.dto";
import { AuthService } from "./auth.service";
import { EmailSignInSignerService } from "./email_sign_in_signer.service";

/**
 * The signed-in person's sign-in methods (#2877). A restricted account may
 * still look at how it signs in, but not add a method.
 */
@Controller()
export class SignInMethodsController {
  constructor(
    private readonly authService: AuthService,
    private readonly emailSigners: EmailSignInSignerService,
  ) {}

  @Get("me/sign-in-methods")
  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  list(@Req() req: { user: { userId: string } }) {
    return this.authService.listSignInMethods(req.user.userId);
  }

  /** Whether this email could be added, asked before the passkey approves anything. */
  @Post("me/sign-in-methods/email/check")
  @HttpCode(200)
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 10, ttl: seconds(60) } })
  checkEmail(@Req() req: { user: { userId: string } }, @Body() body: AddEmailSignerDto) {
    return this.emailSigners.check(req.user.userId, body);
  }

  /** Records an email sign-in once the chain shows the passkey approved it. */
  @Post("me/sign-in-methods/email")
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 10, ttl: seconds(60) } })
  addEmail(@Req() req: { user: { userId: string } }, @Body() body: AddEmailSignerDto) {
    return this.emailSigners.add(req.user.userId, body);
  }

  /**
   * Public, for the sign-in window: which account an email signer was added
   * to. It grants nothing; sign-in still proves a signature against the account.
   */
  @Post("auth/email-signer/lookup")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: seconds(60) } })
  async lookup(@Body() body: EmailSignerLookupDto) {
    return { account: await this.emailSigners.lookup(body.signerAddress) };
  }
}
