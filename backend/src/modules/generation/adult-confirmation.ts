import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Equals } from "class-validator";
import { prisma } from "../../db/prisma";
import type { SignedInRequest } from "../auth/request_user";

export const ADULT_CONFIRMATION_REQUIRED = "adult_confirmation_required";

export class ConfirmAdultDto {
  /** Only an explicit yes is recorded. */
  @Equals(true)
  confirmed!: true;
}

/** The one-time "I am 18 or older" confirmation AI generation needs (#3000). */
@Injectable()
export class AdultConfirmationService {
  async confirmedAt(userId: string): Promise<Date | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { adultConfirmedAt: true },
    });
    return user?.adultConfirmedAt ?? null;
  }

  /** Records the confirmation. The first date is kept when it is sent again. */
  async confirm(userId: string): Promise<Date | null> {
    await prisma.user.updateMany({
      where: { id: userId, adultConfirmedAt: null },
      data: { adultConfirmedAt: new Date() },
    });
    return this.confirmedAt(userId);
  }
}

/** Refuses a generation route until the account has confirmed. Runs after the JWT guard. */
@Injectable()
export class AdultConfirmedGuard implements CanActivate {
  constructor(private readonly confirmations: AdultConfirmationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user;
    const userId = user?.userId || user?.id || user?.sub;
    if (userId && (await this.confirmations.confirmedAt(userId))) return true;
    throw new ForbiddenException({
      code: ADULT_CONFIRMATION_REQUIRED,
      message: "Confirm that you are 18 or older on the Create with AI page first.",
    });
  }
}

@UseGuards(AuthGuard("jwt"))
@Controller("generation/adult-confirmation")
export class AdultConfirmationController {
  constructor(private readonly confirmations: AdultConfirmationService) {}

  @Get()
  async status(@Req() req: SignedInRequest) {
    return { confirmedAt: await this.confirmations.confirmedAt(req.user.userId) };
  }

  @Post()
  @HttpCode(200)
  async confirm(@Req() req: SignedInRequest, @Body() _body: ConfirmAdultDto) {
    return { confirmedAt: await this.confirmations.confirm(req.user.userId) };
  }
}
