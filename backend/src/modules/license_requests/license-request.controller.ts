import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { hours, trackByUser } from "../shared/rate_limits";
import { AnswerLicenseRequestDto, CreateLicenseRequestDto } from "./license-request.dto";
import { LicenseRequestService } from "./license-request.service";
import type { SignedInRequest } from "../auth/request_user";

/**
 * "Ask the artist" (ADR-LD-12 §5, #3133): requests for business use of a song
 * and for releasing a remix outside Resonate. Signed-in people only. Nothing
 * here takes a payment or grants a licence.
 */
@Controller("license-requests")
@UseGuards(AuthGuard("jwt"))
export class LicenseRequestController {
  constructor(private readonly requests: LicenseRequestService) {}

  /** Send a request to the artist of a track. */
  @Throttle({ default: { limit: 20, ttl: hours(1), getTracker: trackByUser } })
  @Post()
  create(@Req() req: SignedInRequest, @Body() body: CreateLicenseRequestDto) {
    return this.requests.create(req.user.userId, body);
  }

  /** Requests the caller sent. */
  @Get("sent")
  listSent(@Req() req: SignedInRequest) {
    return this.requests.listSent(req.user.userId);
  }

  /** Requests for the artists the caller answers for. */
  @Get("incoming")
  listIncoming(@Req() req: SignedInRequest, @Query("status") status?: string) {
    return this.requests.listIncoming(req.user.userId, status || undefined);
  }

  /** How many requests wait on the caller's answer. */
  @Get("incoming/count")
  countIncoming(@Req() req: SignedInRequest) {
    return this.requests.countPendingIncoming(req.user.userId);
  }

  /** The artist answers one request, once. */
  @Post(":id/answer")
  @HttpCode(200)
  answer(@Req() req: SignedInRequest, @Param("id") id: string, @Body() body: AnswerLicenseRequestDto) {
    return this.requests.answer(req.user.userId, id, body);
  }
}
