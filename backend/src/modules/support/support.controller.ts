import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { Throttle } from "@nestjs/throttler";
import { AdminAudit, auditBody, auditCode, auditRef } from "../admin_audit/admin_audit.interceptor";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { Roles } from "../auth/roles.decorator";
import { RequireSurface } from "../product_surfaces/product_surface.guard";
import { getArtworkMaxBytes } from "../shared/artwork-validation";
import { hours, trackByUser } from "../shared/rate_limits";
import {
  CreateFeedbackDto,
  CreateSupportRequestDto,
  SUPPORT_KINDS,
  SUPPORT_STATUSES,
  UpdateSupportRequestDto,
} from "./support.dto";
import { SupportService } from "./support.service";
import type { MaybeSignedInRequest, SignedInRequest } from "../auth/request_user";

/**
 * Support requests (#2667). Anyone may write, signed in or not; operators
 * read them and mark them answered or closed.
 */
@Controller()
export class SupportController {
  constructor(private readonly support: SupportService) {}

  /**
   * POST /support/requests — public; a valid session links the request to the
   * person. Rate limited per IP here and per person/address in the service.
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @Post("support/requests")
  create(@Req() req: MaybeSignedInRequest, @Body() body: CreateSupportRequestDto) {
    return this.support.create(req.user?.userId ?? null, body);
  }

  /**
   * POST /support/feedback — "Tell us" (#3034): how a page feels, from someone
   * signed in, with a sentence or a picture if they want. Off with its switch.
   */
  @RequireSurface("feedback")
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 20, ttl: hours(1), getTracker: trackByUser } })
  @Post("support/feedback")
  @UseInterceptors(FileInterceptor("screenshot", { limits: { fileSize: getArtworkMaxBytes(), files: 1 } }))
  createFeedback(
    @Req() req: SignedInRequest,
    @Body() body: CreateFeedbackDto,
    @UploadedFile() screenshot?: Express.Multer.File,
  ) {
    return this.support.createFeedback(req.user.userId, body, screenshot);
  }

  /** GET /admin/support/requests — operator list, including reply addresses. */
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin", "operator")
  @AdminAudit("support.requests_viewed", (c) => ({
    detail: { status: auditCode(c.query.status, SUPPORT_STATUSES), kind: auditCode(c.query.kind, SUPPORT_KINDS) },
  }))
  @Get("admin/support/requests")
  list(@Query("status") status?: string, @Query("kind") kind?: string, @Query("page") page?: string) {
    return this.support.list({ status, kind, page });
  }

  /** GET /admin/support/requests/:id/screenshot — the picture someone added to their feedback. */
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin", "operator")
  @AdminAudit("support.screenshot_viewed", (c) => ({ detail: { requestId: auditRef(c.params.id) } }))
  @Get("admin/support/requests/:id/screenshot")
  async screenshot(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const image = await this.support.getScreenshot(id);
    if (!image) throw new NotFoundException("Picture not found");
    res.set({ "Content-Type": image.mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    return new StreamableFile(image.data);
  }

  /** PATCH /admin/support/requests/:id — set new, answered or closed. */
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin", "operator")
  @AdminAudit("support.request_status_changed", (c) => ({
    detail: { requestId: auditRef(c.params.id), status: auditCode(auditBody(c).status, SUPPORT_STATUSES) },
  }))
  @Patch("admin/support/requests/:id")
  setStatus(@Req() req: SignedInRequest, @Param("id") id: string, @Body() body: UpdateSupportRequestDto) {
    return this.support.setStatus(id, body.status, req.user.userId);
  }
}
