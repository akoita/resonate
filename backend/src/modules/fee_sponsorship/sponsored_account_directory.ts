import { Injectable } from "@nestjs/common";
import { getAddress } from "viem";
import { prisma } from "../../db/prisma";
import { AccountStandingService } from "../accounts/account_standing.service";

/**
 * Whether an address is the account of someone signed up to Resonate and in
 * good standing.
 *
 * Fees are sponsored for Resonate accounts only. Without this check any
 * address could ask, and a daily cap per account would cap nothing: a fresh
 * address costs nothing to make. A closed, erased, suspended or
 * operator-closed account is not sponsored.
 */
@Injectable()
export class SponsoredAccountDirectory {
  constructor(private readonly standing: AccountStandingService) {}

  async isResonateAccount(address: string): Promise<boolean> {
    const userId = await this.userIdOf(address);
    if (!userId) return false;
    return (await this.standing.getEffective(userId)).status === "active";
  }

  private async userIdOf(address: string): Promise<string | null> {
    const lower = address.toLowerCase();
    // Wallet and passkey accounts use their account address as the user id.
    const user = await prisma.user.findUnique({
      where: { id: lower },
      select: { id: true, closedAt: true, erasedAt: true },
    });
    if (user) return user.closedAt || user.erasedAt ? null : user.id;

    // Otherwise the address is the wallet a sign-in recorded for the person.
    const wallet = await prisma.wallet.findFirst({
      where: { address: { in: [lower, getAddress(lower)] }, user: { closedAt: null, erasedAt: null } },
      select: { userId: true },
    });
    return wallet?.userId ?? null;
  }
}
