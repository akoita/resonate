import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import {
  DismissCreditRequestDto,
  GrantCreditRequestDto,
  GrantCreditsDto,
  ListCreditRequestsQueryDto,
  RequestCreditsDto,
} from "./credits.dto";
import { GenerationCreditsService } from "./generation-credits.service";
import { AdminAudit, auditBody, auditCode, auditNumber, auditRef, auditResult } from "../admin_audit/admin_audit.interceptor";
import { RequireStepUp } from "../admin_step_up/require_step_up.decorator";
import type { SignedInRequest } from "../auth/request_user";

/**
 * The global ValidationPipe (#1888) already rejects DTO violations; this
 * route-scoped pipe additionally whitelists and transforms the credits bodies
 * and queries (a missing body becomes an empty DTO instance).
 */
const validate = new ValidationPipe({ whitelist: true, transform: true });

/**
 * Generation-credit meter endpoints (#1334).
 *
 * - GET  /credits/balance — the caller's own balance + recent ledger entries.
 * - POST /credits/request — a user out of credits queues a request for an
 *   operator top-up (#1885: persisted, one pending request per user).
 * - POST /credits/grant   — operator/promo seed path (staging). Mirrors the
 *   operator-only lifecycle routes on the shows controller. Live fiat top-up is
 *   the deferred production flip and is intentionally NOT exposed here.
 * - GET  /credits/requests, POST /credits/requests/:id/{grant,dismiss} — the
 *   operator credit-request queue (#1885), admin/operator only.
 */
@Controller("credits")
export class CreditsController {
  constructor(private readonly credits: GenerationCreditsService) {}

  @UseGuards(AuthGuard("jwt"))
  @Get("balance")
  getBalance(@Request() req: SignedInRequest) {
    return this.credits.getBalance(req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("request")
  async request(@Request() req: SignedInRequest, @Body(validate) dto: RequestCreditsDto) {
    await this.credits.requestOperatorCredits(req.user.userId, dto.note);
    return { status: "notified" };
  }

  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Post("grant")
  @RequireStepUp()
  @AdminAudit("credits.granted", (c) => ({
    targetUserId: auditRef(auditBody(c).userId) ?? null,
    detail: { amountCents: auditNumber(auditBody(c).amountCents) },
  }))
  async grant(@Body(validate) dto: GrantCreditsDto) {
    const balanceCents = await this.credits.grant(
      dto.userId,
      dto.amountCents,
      dto.reason,
    );
    return { userId: dto.userId, balanceCents };
  }

  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Get("requests")
  @AdminAudit("credit_requests.viewed", (c) => ({
    detail: { status: auditCode(c.query.status, ["pending", "resolved", "all"] as const) },
  }))
  listRequests(@Query(validate) query: ListCreditRequestsQueryDto) {
    return this.credits.listCreditRequests(query.status ?? "pending");
  }

  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Post("requests/:id/grant")
  @RequireStepUp()
  @AdminAudit("credit_request.granted", (c) => ({
    targetUserId: auditRef(auditResult(c).userId) ?? null,
    detail: { requestId: auditRef(c.params.id), amountCents: auditNumber(auditBody(c).amountCents) },
  }))
  grantRequest(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body(validate) dto: GrantCreditRequestDto,
  ) {
    return this.credits.grantCreditRequest(
      id,
      req.user.userId,
      dto.amountCents,
      dto.reason,
    );
  }

  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Post("requests/:id/dismiss")
  @AdminAudit("credit_request.dismissed", (c) => ({
    targetUserId: auditRef(auditResult(c).userId) ?? null,
    detail: { requestId: auditRef(c.params.id) },
  }))
  dismissRequest(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body(validate) dto: DismissCreditRequestDto,
  ) {
    return this.credits.dismissCreditRequest(id, req.user.userId, dto.note);
  }
}
