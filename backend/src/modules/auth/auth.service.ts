import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHash } from "crypto";
import { prisma } from "../../db/prisma";
import { AuditService } from "../audit/audit.service";
import { parseEnvList } from "../../config/env";
import { normalizeUserId } from "../identity/user_id";

export type SignInMethods = {
  passkeys: Array<{ id: string; addedAt: string; lastUsedAt: string }>;
  /** Email sign-ins added next to a passkey. The address itself is not known here. */
  emails: Array<{ id: string; addedAt: string }>;
  /** A passkey added to an account whose main key is an email sign-in. */
  addedPasskeys: Array<{ id: string; addedAt: string }>;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService
  ) { }

  issueToken(rawUserId: string, role = "listener") {
    const userId = normalizeUserId(rawUserId);
    const allowedRole = this.resolveRole(userId, role);
    console.log(`[Auth] Issuing token for ${userId} with role ${allowedRole}`);
    const token = this.jwtService.sign({ sub: userId, role: allowedRole });
    this.auditService.log({
      action: "auth.login",
      actorId: userId,
      resource: "auth",
      metadata: { role: allowedRole },
    });
    return { accessToken: token };
  }

  issueTokenForAddress(address: string, role = "listener") {
    return this.issueToken(address.toLowerCase(), role);
  }

  /**
   * Verify a bearer token for non-HTTP transports and return only the
   * server-derived identity. Callers must not use claims other than `sub` for
   * authorization decisions.
   */
  verifyAccessToken(rawToken: unknown): { userId: string } | null {
    if (typeof rawToken !== "string" || !rawToken.trim()) {
      return null;
    }

    try {
      const payload = this.jwtService.verify(rawToken);
      if (!payload || typeof payload !== "object") {
        return null;
      }

      const userId = (payload as { sub?: unknown }).sub;
      if (typeof userId !== "string" || !userId.trim()) {
        return null;
      }

      return { userId: userId.trim() };
    } catch {
      // Keep token-validation failures indistinguishable to transport callers.
      return null;
    }
  }

  /**
   * Resolve whether a claimed wallet address belongs to the authenticated
   * identity.  Passkey users can have a JWT subject that is the owner EOA
   * while the persisted wallet row contains the derived smart account (or
   * vice versa), so subject equality alone is not sufficient.
   */
  async isAddressForUser(userId: string, claimedAddress: string): Promise<boolean> {
    if (
      typeof userId !== "string" ||
      typeof claimedAddress !== "string" ||
      !userId ||
      !claimedAddress
    ) {
      return false;
    }

    if (userId.toLowerCase() === claimedAddress.toLowerCase()) {
      return true;
    }

    const wallet = await prisma.wallet.findFirst({
      where: {
        userId: { equals: userId, mode: "insensitive" },
        OR: [
          { address: { equals: claimedAddress, mode: "insensitive" } },
          { ownerAddress: { equals: claimedAddress, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });

    return wallet !== null;
  }

  /**
   * The address this person is expected to sign with, or `null` if they have
   * none.
   *
   * Deliberately the sign-in flow's own notion of "your address" rather than a
   * fresh query: whatever this returns is handed back to a caller who will sign
   * with it and then be checked by {@link isAddressForUser}, so the two must
   * agree. Returns the smart-account address — the same one `/auth/verify`
   * receives — because that is what the browser signs with; `isAddressForUser`
   * accepts the owner EOA too, so a client that signs with the owner instead is
   * not locked out.
   *
   * Falls back to the subject itself when it is an address, because a
   * wallet-authenticated user id *is* the lowercased address and a `Wallet` row
   * can be missing after a redeploy.
   */
  async findSigningAddressForUser(userId: string): Promise<string | null> {
    if (typeof userId !== "string" || !userId.trim()) {
      return null;
    }

    const subject = userId.trim();
    const wallet = await prisma.wallet.findFirst({
      where: { userId: { equals: subject, mode: "insensitive" } },
      select: { address: true },
    });

    const address = wallet?.address?.trim();
    if (address) {
      return address.toLowerCase();
    }

    return /^0x[0-9a-fA-F]{40}$/.test(subject) ? subject.toLowerCase() : null;
  }

  /**
   * Whether this sign-in reaches an account that already exists (#2662): the
   * passkey is already linked to one, or the address is an account id. Used to
   * tell a sign-in from a registration in invitation mode.
   */
  async accountExists(input: { userId: string; pubKeyX?: string | null; pubKeyY?: string | null }): Promise<boolean> {
    const publicKeyHash = this.getPasskeyPublicKeyHash(input.pubKeyX, input.pubKeyY);
    if (publicKeyHash) {
      const identity = await prisma.passkeyIdentity.findUnique({ where: { publicKeyHash }, select: { id: true } });
      if (identity) return true;
    }
    const user = await prisma.user.findUnique({ where: { id: input.userId.toLowerCase() }, select: { id: true } });
    return user !== null;
  }

  /**
   * The ways the signed-in person can sign in (#2877). Today that is the
   * passkeys recorded for the account; `lastUsedAt` is the last sign-in that
   * proved the passkey. Never returns key material.
   */
  async listSignInMethods(userId: string): Promise<SignInMethods> {
    const passkeys = await prisma.passkeyIdentity.findMany({
      where: { userId: userId.toLowerCase() },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdAt: true, updatedAt: true },
    });
    const emails = await prisma.emailSignInSigner.findMany({
      where: { userId: userId.toLowerCase() },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdAt: true },
    });
    const addedPasskeys = await prisma.passkeySignInSigner.findMany({
      where: { userId: userId.toLowerCase() },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdAt: true },
    });
    return {
      passkeys: passkeys.map((passkey) => ({
        id: passkey.id,
        addedAt: passkey.createdAt.toISOString(),
        lastUsedAt: passkey.updatedAt.toISOString(),
      })),
      emails: emails.map((email) => ({ id: email.id, addedAt: email.createdAt.toISOString() })),
      addedPasskeys: addedPasskeys.map((passkey) => ({ id: passkey.id, addedAt: passkey.createdAt.toISOString() })),
    };
  }

  async upsertWalletIdentity(input: {
    userId: string;
    walletAddress: string;
    chainId?: number;
    ownerAddress?: string | null;
    pubKeyX?: string | null;
    pubKeyY?: string | null;
  }) {
    const walletUserId = input.userId.toLowerCase();
    const walletAddress = input.walletAddress.toLowerCase();
    const chainId = input.chainId ?? Number(process.env.AA_CHAIN_ID ?? 11155111);
    const publicKeyHash = this.getPasskeyPublicKeyHash(input.pubKeyX, input.pubKeyY);
    const existingPasskeyIdentity = publicKeyHash
      ? await prisma.passkeyIdentity.findUnique({ where: { publicKeyHash } })
      : null;
    const userId = existingPasskeyIdentity?.userId.toLowerCase() ?? walletUserId;
    const ownerAddress =
      input.ownerAddress === null
        ? null
        : (input.ownerAddress?.toLowerCase() ?? (userId === walletAddress ? null : userId));

    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        email: `${userId}@wallet.resonate`,
      },
    });

    if (publicKeyHash) {
      await prisma.passkeyIdentity.upsert({
        where: { publicKeyHash },
        update: {
          lastWalletAddress: walletAddress,
        },
        create: {
          publicKeyHash,
          userId,
          firstWalletAddress: walletAddress,
          lastWalletAddress: walletAddress,
        },
      });
    }

    // Sign-in is the authority for the wallet address: mark it verified so a
    // later provider refresh keeps it instead of deriving a pseudo-address (#2023).
    const addressVerifiedAt = new Date();
    return prisma.wallet.upsert({
      where: { userId },
      update: {
        address: walletAddress,
        chainId,
        accountType: "erc4337",
        provider: "erc4337",
        ownerAddress,
        entryPoint: process.env.AA_ENTRY_POINT,
        factory: process.env.AA_FACTORY,
        paymaster: process.env.AA_PAYMASTER,
        bundler: process.env.AA_BUNDLER,
        salt: process.env.AA_SALT,
        addressVerifiedAt,
      },
      create: {
        userId,
        address: walletAddress,
        chainId,
        accountType: "erc4337",
        provider: "erc4337",
        ownerAddress,
        entryPoint: process.env.AA_ENTRY_POINT,
        factory: process.env.AA_FACTORY,
        paymaster: process.env.AA_PAYMASTER,
        bundler: process.env.AA_BUNDLER,
        salt: process.env.AA_SALT,
        addressVerifiedAt,
      },
    });
  }

  private getPasskeyPublicKeyHash(pubKeyX?: string | null, pubKeyY?: string | null) {
    const x = pubKeyX?.trim().toLowerCase();
    const y = pubKeyY?.trim().toLowerCase();
    const hexCoordinate = /^[0-9a-f]{64}$/;

    if (!x || !y || !hexCoordinate.test(x) || !hexCoordinate.test(y)) {
      return null;
    }

    return createHash("sha256").update(`${x}:${y}`).digest("hex");
  }

  /**
   * Privileged roles a caller may only receive if their wallet is present in
   * the mapped deployment-managed address allowlist. Any request for one of
   * these roles from an unlisted wallet fails closed to {@link SAFE_ROLE}.
   */
  private static readonly ALLOWLISTED_ROLES: Record<string, string> = {
    admin: "ADMIN_ADDRESSES",
    agent: "AGENT_ADDRESSES",
    operator: "OPERATOR_ADDRESSES",
  };

  /** Role granted when a requested role is not authorized. */
  private static readonly SAFE_ROLE = "listener";

  /**
   * Roles a caller is trusted to request for themselves without an allowlist.
   * Everything else — including privileged roles like `artist` and `curator`
   * that lack an allowlist source — fails closed to {@link SAFE_ROLE} so a
   * self-declared `role` in an auth request can never be an escalation.
   */
  private static readonly SELF_ASSIGNABLE_ROLES = new Set([AuthService.SAFE_ROLE]);

  private addressAllowList(envName: string) {
    return parseEnvList(process.env[envName], { lowercase: true });
  }

  /**
   * The lowercased wallet allowlist behind a privileged role (#2166), read from
   * the same source `resolveRole` uses so a directory's role chips can never
   * disagree with what sign-in grants.
   */
  static allowlistedAddresses(role: "admin" | "operator" | "agent"): string[] {
    return parseEnvList(process.env[AuthService.ALLOWLISTED_ROLES[role]], { lowercase: true });
  }

  private resolveRole(userId: string, role: string) {
    const normalizedUserId = userId.toLowerCase();

    // Admin allow list auto-promotes matching wallets regardless of the
    // requested role, and always wins.
    if (this.addressAllowList("ADMIN_ADDRESSES").includes(normalizedUserId)) {
      return "admin";
    }

    // Allowlist-gated roles: grant only when the wallet is listed, else fail closed.
    const allowlistEnv = AuthService.ALLOWLISTED_ROLES[role];
    if (allowlistEnv) {
      return this.addressAllowList(allowlistEnv).includes(normalizedUserId)
        ? role
        : AuthService.SAFE_ROLE;
    }

    // Any other requested role must be explicitly self-assignable; otherwise
    // fail closed so callers cannot mint themselves artist/curator/operator/etc.
    return AuthService.SELF_ASSIGNABLE_ROLES.has(role) ? role : AuthService.SAFE_ROLE;
  }
}
