import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import { AuthService } from "./auth.service";

/**
 * The signed-in person's sign-in methods (#2877). Read-only for now; a
 * restricted account may still look at how it signs in.
 */
@Controller("me/sign-in-methods")
@UseGuards(AuthGuard("jwt"))
export class SignInMethodsController {
  constructor(private readonly authService: AuthService) {}

  @Get()
  @AllowWhileSuspended()
  list(@Req() req: { user: { userId: string } }) {
    return this.authService.listSignInMethods(req.user.userId);
  }
}
