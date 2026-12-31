import { Body, Controller, Delete, Get, Param, Put, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { IsBoolean } from "class-validator";
import { AdminAudit, auditBoolean, auditCount, auditNumber, auditRef, auditResult } from "../admin_audit/admin_audit.interceptor";
import { RequireStepUp } from "../admin_step_up/require_step_up.decorator";
import { Roles } from "../auth/roles.decorator";
import { PersonalUploadAdminService } from "./personal_upload_admin.service";

export class PersonalUploadBlockDto {
  @IsBoolean()
  blocked!: boolean;
}

/**
 * Operator view of listeners' own music (#3081). Admin only, audited. Taking a
 * listener's copies offline cannot be undone, so it needs a fresh step-up proof.
 */
@Controller("admin/personal-uploads")
export class PersonalUploadAdminController {
  constructor(private readonly admin: PersonalUploadAdminService) {}

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("personal_uploads.viewed", (c) => ({
    detail: { entries: auditCount(auditResult(c).listeners) },
  }))
  @Get()
  report() {
    return this.admin.report();
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("personal_uploads.block_set", (c) => ({
    targetUserId: auditRef(c.params.userId) ?? null,
    detail: { blocked: auditBoolean(auditResult(c).blocked) },
  }))
  @Put("listeners/:userId/block")
  setBlocked(@Param("userId") userId: string, @Body() body: PersonalUploadBlockDto) {
    return this.admin.setBlocked(userId, body.blocked);
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @RequireStepUp()
  @AdminAudit("personal_uploads.files_removed", (c) => ({
    targetUserId: auditRef(c.params.userId) ?? null,
    detail: { removed: auditNumber(auditResult(c).removed) },
  }))
  @Delete("listeners/:userId/files")
  removeFiles(@Param("userId") userId: string) {
    return this.admin.removeFiles(userId);
  }
}
