import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ManagementService } from "./management.service";
import { AdminAudit, auditBody, auditCode, auditRef } from "../admin_audit/admin_audit.interceptor";
import { RequireStepUp } from "../admin_step_up/require_step_up.decorator";
import type { SignedInRequest } from "../auth/request_user";

@Controller("management")
@UseGuards(AuthGuard("jwt"))
export class ManagementController {
  constructor(private readonly managementService: ManagementService) {}

  @Get("me")
  getMe(@Req() req: SignedInRequest) {
    return this.managementService.getMe(req.user.userId);
  }

  @Get("invitations/pending")
  getPendingInvitations(@Req() req: SignedInRequest) {
    return this.managementService.getPendingInvitations(req.user.userId);
  }

  @Get("artists/:id/access")
  getArtistAccess(@Req() req: SignedInRequest, @Param("id") artistId: string) {
    return this.managementService.getArtistAccess(req.user.userId, artistId);
  }

  @Get("releases/:id/access")
  getReleaseAccess(@Req() req: SignedInRequest, @Param("id") releaseId: string) {
    return this.managementService.getReleaseAccess(req.user.userId, releaseId);
  }

  @Post("grants")
  createGrant(@Req() req: SignedInRequest, @Body() body: Parameters<ManagementService["createGrant"]>[1]) {
    return this.managementService.createGrant(req.user.userId, body);
  }

  @Patch("grants/:id")
  updateGrant(
    @Req() req: SignedInRequest,
    @Param("id") grantId: string,
    @Body() body: unknown,
  ) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("Grant update body must be an object");
    }
    return this.managementService.updateGrant(
      req.user.userId,
      grantId,
      body as Parameters<ManagementService["updateGrant"]>[2],
    );
  }

  @Post("grants/:id/accept")
  acceptGrant(@Req() req: SignedInRequest, @Param("id") grantId: string) {
    return this.managementService.acceptGrant(req.user.userId, grantId);
  }

  @Post("grants/:id/decline")
  declineGrant(@Req() req: SignedInRequest, @Param("id") grantId: string) {
    return this.managementService.declineGrant(req.user.userId, grantId);
  }

  @Post("grants/:id/revoke")
  revokeGrant(@Req() req: SignedInRequest, @Param("id") grantId: string) {
    return this.managementService.revokeGrant(req.user.userId, grantId);
  }

  @Post("transfers")
  createTransfer(@Req() req: SignedInRequest, @Body() body: Parameters<ManagementService["createTransfer"]>[1]) {
    return this.managementService.createTransfer(req.user.userId, body);
  }

  @Post("transfers/:id/accept")
  acceptTransfer(@Req() req: SignedInRequest, @Param("id") transferId: string) {
    return this.managementService.acceptTransfer(req.user.userId, transferId);
  }

  @Post("transfers/:id/decline")
  declineTransfer(@Req() req: SignedInRequest, @Param("id") transferId: string) {
    return this.managementService.declineTransfer(req.user.userId, transferId);
  }

  @Post("transfers/:id/cancel")
  cancelTransfer(@Req() req: SignedInRequest, @Param("id") transferId: string) {
    return this.managementService.cancelTransfer(req.user.userId, transferId);
  }

  @Post("transfers/:id/recovery-requests")
  createTransferRecoveryRequest(
    @Req() req: SignedInRequest,
    @Param("id") transferId: string,
    @Body() body: unknown,
  ) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("Recovery request body must be an object");
    }
    return this.managementService.createTransferRecoveryRequest(
      req.user.userId,
      transferId,
      (body as { evidence?: unknown }).evidence,
    );
  }

  @Get("recoveries/me")
  getMyTransferRecoveries(@Req() req: SignedInRequest) {
    return this.managementService.getMyTransferRecoveries(req.user.userId);
  }

  @Get("recoveries/pending")
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @AdminAudit("management_recovery.queue_viewed")
  getPendingTransferRecoveries(@Req() req: SignedInRequest) {
    return this.managementService.getPendingTransferRecoveries(req.user.userId, req.user.role ?? "listener");
  }

  @Patch("recoveries/:id")
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @RequireStepUp()
  @AdminAudit("management_recovery.reviewed", (c) => ({ detail: { recoveryId: auditRef(c.params.id), decision: auditCode(auditBody(c).decision, ["approve", "reject"] as const) } }))
  reviewTransferRecoveryRequest(
    @Req() req: SignedInRequest,
    @Param("id") requestId: string,
    @Body() body: unknown,
  ) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("Recovery review body must be an object");
    }
    const review = body as { decision?: unknown; note?: unknown };
    return this.managementService.reviewTransferRecoveryRequest(
      req.user.userId,
      req.user.role ?? "listener",
      requestId,
      review.decision,
      review.note,
    );
  }
}
