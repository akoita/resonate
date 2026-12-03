import { HttpCode, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { AdminAudit, auditNumber, auditRef, auditResult } from "../admin_audit/admin_audit.interceptor";
import { RequireStepUp } from "../admin_step_up/require_step_up.decorator";
import { Roles } from "../auth/roles.decorator";
import { ADMIN_ASSISTANT_WINDOWS, AdminAssistantsService, type AdminAssistantWindow } from "./admin_assistants.service";

function windowOf(raw: unknown): AdminAssistantWindow {
  const days = Number(raw);
  return (ADMIN_ASSISTANT_WINDOWS as readonly number[]).includes(days) ? (days as AdminAssistantWindow) : 30;
}

/**
 * Connected assistants (#2863): outside assistants (Claude, Codex and other
 * MCP clients) that listeners allowed through assistant sign-in. These are not
 * accounts and have no role, so the users directory does not list them.
 *
 * The overview is counts only and open to admins and operators. Taking an
 * assistant's access away from every listener is admin-only and needs a fresh
 * step-up proof, like other actions that change many people's accounts.
 */
@Controller("admin/assistants")
export class AdminAssistantsController {
  constructor(private readonly assistants: AdminAssistantsService) {}

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin", "operator")
  @Get()
  overview(@Query("days") days?: string) {
    return this.assistants.overview(windowOf(days));
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @RequireStepUp()
  @HttpCode(200)
  @Post(":clientId/revoke")
  @AdminAudit("assistant_client.revoked", (c) => ({
    detail: { clientId: auditRef(c.params.clientId), revoked: auditNumber(auditResult(c).revoked) },
  }))
  revoke(@Param("clientId") clientId: string) {
    return this.assistants.revoke(clientId);
  }
}
