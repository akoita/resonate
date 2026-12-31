import { Body, Controller, HttpCode, Post, Request, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { FinishPlayDto, StartPlayDto } from "./plays.dto";
import { PlaysService } from "./plays.service";

type AuthenticatedRequest = { user: { userId: string } };

/**
 * Counted plays (#3012). Both routes act for the JWT subject only. They are
 * not product analytics and do not depend on that consent.
 */
@Controller("plays")
@UseGuards(AuthGuard("jwt"))
export class PlaysController {
  constructor(private readonly plays: PlaysService) {}

  @Post("start")
  @HttpCode(200)
  start(@Request() req: AuthenticatedRequest, @Body() body: StartPlayDto) {
    return this.plays.start(req.user.userId, body);
  }

  @Post("finish")
  @HttpCode(200)
  finish(@Request() req: AuthenticatedRequest, @Body() body: FinishPlayDto) {
    return this.plays.finish(req.user.userId, body);
  }
}
