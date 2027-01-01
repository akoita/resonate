import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Roles } from "../auth/roles.decorator";
import { normalizeUserId } from "./user_id";
import {
  ConfigurePaymasterDto,
  FundWalletDto,
  RefreshWalletDto,
  ResetPaymasterDto,
  SetWalletBudgetDto,
  SetWalletProviderDto,
} from "./wallet.dto";
import { WalletService } from "./wallet.service";
import { AdminAudit, auditBody, auditNumber, auditRef } from "../admin_audit/admin_audit.interceptor";
import { auditAdminBranch } from "../admin_audit/admin_branch_audit";
import { RequireSurface } from "../product_surfaces/product_surface.guard";
import type { SignedInRequest, WithHttp } from "../auth/request_user";

@Controller("wallet")
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  /**
   * Wallet writes that take a target user id act on the caller's own wallet;
   * admins may name any user. Ids are compared in their canonical form (#2180).
   * Returns true when the admin branch let the caller in.
   */
  private assertOwnWalletOrAdmin(req: any, userId: string): boolean {
    if (req?.user?.role === "admin") return true;
    if (
      typeof userId !== "string" ||
      normalizeUserId(userId) !== normalizeUserId(req?.user?.userId)
    ) {
      throw new ForbiddenException("You can only change your own wallet");
    }
    return false;
  }

  /**
   * #2380: an admin who changed another user's wallet is recorded once the change
   * succeeded; changing their own wallet, or an owner changing theirs, is not.
   */
  private async recordAdminWalletChange(req: any, userId: string, change: "fund" | "budget") {
    await auditAdminBranch(req.user, "wallet.support_changed", {
      targetUserId: typeof userId === "string" ? normalizeUserId(userId) : null,
      detail: { change },
    });
  }

  @RequireSurface("wallet")
  @Post("fund")
  @UseGuards(AuthGuard("jwt"))
  async fund(@Req() req: SignedInRequest, @Body() body: FundWalletDto) {
    const asAdmin = this.assertOwnWalletOrAdmin(req, body?.userId);
    const result = await this.walletService.fundWallet(body);
    if (asAdmin) await this.recordAdminWalletChange(req, body.userId, "fund");
    return result;
  }

  @RequireSurface("wallet")
  @Post("budget")
  @UseGuards(AuthGuard("jwt"))
  async setBudget(
    @Req() req: SignedInRequest,
    @Body() body: SetWalletBudgetDto,
  ) {
    const asAdmin = this.assertOwnWalletOrAdmin(req, body?.userId);
    const result = await this.walletService.setBudget(body);
    if (asAdmin) await this.recordAdminWalletChange(req, body.userId, "budget");
    return result;
  }

  @RequireSurface("wallet")
  @Post("provider")
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("wallet.provider_set", (c) => ({ targetUserId: auditRef(auditBody(c).userId) ?? null, detail: { provider: auditRef(auditBody(c).provider) } }))
  setProvider(@Body() body: SetWalletProviderDto) {
    return this.walletService.setProvider(body);
  }

  @Post("refresh")
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("wallet.refreshed", (c) => ({ targetUserId: auditRef(auditBody(c).userId) ?? null }))
  refresh(@Body() body: RefreshWalletDto) {
    return this.walletService.refreshWallet(body);
  }


  @Post("aa/enable")
  @UseGuards(AuthGuard("jwt"))
  enableSmartAccount(@Req() req: SignedInRequest) {
    return this.walletService.setProvider({ userId: req.user.userId, provider: "erc4337" });
  }

  @Post("aa/refresh")
  @UseGuards(AuthGuard("jwt"))
  refreshSmartAccount(@Req() req: SignedInRequest) {
    return this.walletService.refreshWallet({ userId: req.user.userId, provider: "erc4337" });
  }


  @Post("paymaster")
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("wallet.paymaster_configured", (c) => ({ detail: { sponsorMaxUsd: auditNumber(auditBody(c).sponsorMaxUsd), paymasterAddress: auditRef(auditBody(c).paymasterAddress) } }))
  configurePaymaster(@Body() body: ConfigurePaymasterDto) {
    this.walletService.configurePaymaster(body);
    return { status: "ok" };
  }

  @Get("paymaster")
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  getPaymasterStatus(@Req() req: WithHttp<SignedInRequest>) {
    return this.walletService.getPaymasterStatus(req.query?.userId as string | undefined);
  }

  @Post("paymaster/reset")
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @AdminAudit("wallet.paymaster_reset", (c) => ({ targetUserId: auditRef(auditBody(c).userId) ?? null }))
  resetPaymaster(@Body() body: ResetPaymasterDto) {
    this.walletService.resetPaymaster(body.userId);
    return { status: "ok" };
  }

  @Get(":userId")
  @UseGuards(AuthGuard("jwt"))
  get(@Req() req: SignedInRequest, @Param("userId") userId: string) {
    // Wallet reads return the caller's own wallet; admins may read any
    // existing wallet. The id may be the user id or the wallet address.
    return this.walletService.getWalletForCaller(req.user, userId);
  }
}
