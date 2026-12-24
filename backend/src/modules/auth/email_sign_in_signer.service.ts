import { BadRequestException, ConflictException, Inject, Injectable, Optional } from "@nestjs/common";
import { createHash } from "crypto";
import { getAddress, isAddress as isChecksummedAddress, type Address, type PublicClient } from "viem";
import { prisma } from "../../db/prisma";
import { AuditService } from "../audit/audit.service";
import { NoticeService } from "../notifications/notice.service";

/**
 * The ECDSA validator Kernel 0.3.1 accounts install for a second signer. Like
 * the passkey validators in `kernel_passkey_signature.ts`, the address is the
 * same on every chain and is allowlisted here rather than taken from a request.
 */
export const KERNEL_ECDSA_VALIDATOR: Address = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57";

const ECDSA_VALIDATOR_ABI = [
  {
    type: "function",
    name: "ecdsaValidatorStorage",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "owner", type: "address" }],
  },
] as const;

/** Any 20-byte hex address; the case is normalised before use. */
const isAddress = (value: string): value is Address => isChecksummedAddress(value, { strict: false });

const COORDINATE = /^[0-9a-f]{64}$/;
const HASH = /^0x[0-9a-f]{64}$/;

export type AddEmailSignerInput = {
  signerAddress: string;
  passkeyPubX: string;
  passkeyPubY: string;
  passkeyIdHash: string;
  /** The account this signer would control alone if it had signed up with email. */
  ownAccountAddress?: string;
};

export type EmailSignerAccount = {
  accountAddress: string;
  chainId: number;
  passkey: { pubX: string; pubY: string; idHash: string };
};

function refuse(Exception: typeof BadRequestException | typeof ConflictException, code: string, message: string): never {
  throw new Exception({ code, message });
}

/**
 * Email sign-in added next to a passkey (#2877).
 *
 * The chain decides who may sign for an account: the person's passkey installs
 * the email signer on their smart account, and sign-in keeps proving every
 * signature against the account itself. What is stored here is only a
 * directory, so a browser that proved an email address can find the account
 * to sign in to. A row is written only after the chain shows the signer on the
 * caller's own account.
 */
@Injectable()
export class EmailSignInSignerService {
  constructor(
    @Inject("PUBLIC_CLIENT") private readonly publicClient: PublicClient,
    private readonly auditService: AuditService,
    @Optional() private readonly notices?: NoticeService,
  ) {}

  /**
   * Everything `add` checks before it asks the chain, so the browser can find
   * out that an email cannot be added before the passkey approves anything.
   */
  async check(rawUserId: string, input: AddEmailSignerInput) {
    await this.prepare(rawUserId, input);
    return { ok: true as const };
  }

  private async prepare(rawUserId: string, input: AddEmailSignerInput) {
    const userId = rawUserId.toLowerCase();
    if (!isAddress(input.signerAddress ?? "")) refuse(BadRequestException, "invalid_signer", "That sign-in key is not valid.");
    const signerAddress = input.signerAddress.toLowerCase();
    const pubX = String(input.passkeyPubX ?? "").trim().toLowerCase();
    const pubY = String(input.passkeyPubY ?? "").trim().toLowerCase();
    const idHash = String(input.passkeyIdHash ?? "").trim().toLowerCase();
    if (!COORDINATE.test(pubX) || !COORDINATE.test(pubY) || !HASH.test(idHash)) {
      refuse(BadRequestException, "invalid_passkey", "The passkey details are not valid.");
    }

    // The passkey named must be one this account signs in with.
    const publicKeyHash = createHash("sha256").update(`${pubX}:${pubY}`).digest("hex");
    const passkey = await prisma.passkeyIdentity.findUnique({ where: { publicKeyHash } });
    if (!passkey || passkey.userId.toLowerCase() !== userId) {
      refuse(BadRequestException, "passkey_mismatch", "That passkey does not belong to this account.");
    }

    const wallet = await prisma.wallet.findUnique({ where: { userId } });
    const account = wallet?.address ?? (isAddress(userId) ? userId : null);
    if (!account || !isAddress(account)) refuse(BadRequestException, "no_account", "This account has no wallet yet.");
    const accountAddress = account.toLowerCase();

    // One email, one account: an address that already signs in to its own
    // account cannot also become a second method of this one.
    const ownAccount = isAddress(input.ownAccountAddress ?? "") ? input.ownAccountAddress!.toLowerCase() : null;
    if (ownAccount && ownAccount !== accountAddress) {
      const [ownUser, ownWallet] = await Promise.all([
        prisma.user.findUnique({ where: { id: ownAccount }, select: { id: true } }),
        prisma.wallet.findFirst({ where: { address: { equals: ownAccount, mode: "insensitive" } }, select: { id: true } }),
      ]);
      if (ownUser || ownWallet) {
        refuse(ConflictException, "email_has_account", "This email address already signs in to another account.");
      }
    }
    const existing = await prisma.emailSignInSigner.findUnique({ where: { signerAddress } });
    if (existing && existing.userId !== userId) {
      refuse(ConflictException, "email_in_use", "This email address is already a sign-in method of another account.");
    }

    return { userId, signerAddress, accountAddress, pubX, pubY, idHash, existing };
  }

  async add(rawUserId: string, input: AddEmailSignerInput) {
    const { userId, signerAddress, accountAddress, pubX, pubY, idHash, existing } = await this.prepare(rawUserId, input);

    const owner = await this.publicClient.readContract({
      address: KERNEL_ECDSA_VALIDATOR,
      abi: ECDSA_VALIDATOR_ABI,
      functionName: "ecdsaValidatorStorage",
      args: [getAddress(accountAddress)],
    });
    if (owner.toLowerCase() !== signerAddress) {
      refuse(ConflictException, "not_installed", "Your passkey has not approved this email sign-in yet.");
    }

    const chainId = await this.publicClient.getChainId();
    const data = { userId, accountAddress, chainId, passkeyPubX: pubX, passkeyPubY: pubY, passkeyIdHash: idHash };
    const row = await prisma.emailSignInSigner.upsert({
      where: { signerAddress },
      update: data,
      create: { ...data, signerAddress },
    });
    if (!existing) {
      this.auditService.log({
        action: "auth.sign_in_method_added",
        actorId: userId,
        resource: "auth",
        metadata: { method: "email" },
      });
      // #2878: the person hears about every change to their ways in. Never
      // fails the change itself, which the chain has already made.
      await this.notices?.notifySignInMethodChange(userId, { method: "email", change: "added" }).catch(() => undefined);
    }
    return { id: row.id, addedAt: row.createdAt.toISOString() };
  }

  /**
   * Forgets the email sign-in once the chain shows the account no longer
   * accepts it. The removal itself is the account's own transaction, approved
   * by the passkey. Replacing the email is this, then `add` with the new one.
   */
  async remove(rawUserId: string) {
    const userId = rawUserId.toLowerCase();
    const rows = await prisma.emailSignInSigner.findMany({ where: { userId } });
    if (rows.length === 0) return { removed: false };
    // Fail closed: when the chain cannot be read, the directory stays.
    const owner = await this.publicClient.readContract({
      address: KERNEL_ECDSA_VALIDATOR,
      abi: ECDSA_VALIDATOR_ABI,
      functionName: "ecdsaValidatorStorage",
      args: [getAddress(rows[0].accountAddress)],
    });
    const installed = owner.toLowerCase();
    if (rows.some((row) => row.signerAddress === installed)) {
      refuse(ConflictException, "still_installed", "The email sign-in is still on the account.");
    }
    await prisma.emailSignInSigner.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    this.auditService.log({
      action: "auth.sign_in_method_removed",
      actorId: userId,
      resource: "auth",
      metadata: { method: "email" },
    });
    // #2878: the person hears about every change to their ways in.
    await this.notices?.notifySignInMethodChange(userId, { method: "email", change: "removed" }).catch(() => undefined);
    return { removed: true };
  }

  /** The account an email signer was added to, for the sign-in window. Null when none. */
  async lookup(rawSigner: unknown): Promise<EmailSignerAccount | null> {
    if (typeof rawSigner !== "string" || !isAddress(rawSigner)) return null;
    const row = await prisma.emailSignInSigner.findUnique({ where: { signerAddress: rawSigner.toLowerCase() } });
    if (!row) return null;
    return {
      accountAddress: row.accountAddress,
      chainId: row.chainId,
      passkey: { pubX: row.passkeyPubX, pubY: row.passkeyPubY, idHash: row.passkeyIdHash },
    };
  }
}
