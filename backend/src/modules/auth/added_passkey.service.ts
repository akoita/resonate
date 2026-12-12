import { BadRequestException, ConflictException, Inject, Injectable, Optional } from "@nestjs/common";
import { createHash } from "crypto";
import { concatHex, getAddress, isAddress as isChecksummedAddress, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { KernelV3_1AccountAbi } from "@zerodev/sdk";
import { prisma } from "../../db/prisma";
import { AuditService } from "../audit/audit.service";
import { NoticeService } from "../notifications/notice.service";
import { LOCAL_CHAIN_ID, LOCAL_UNIVERSAL_SIG_VALIDATOR } from "../shared/local_signature_validator";
import { KERNEL_ECDSA_VALIDATOR } from "./email_sign_in_signer.service";

/**
 * The ZeroDev passkey validator an added passkey is installed with (contract
 * version 0.0.3, the same address on every chain). Unlike the version passkey
 * accounts were created with, it answers ERC-1271, so sign-in proves an added
 * passkey through the account itself. Allowlisted here, never taken from a
 * request.
 */
export const ADDED_PASSKEY_VALIDATOR: Address = "0x7ab16Ff354AcB328452F1D445b3Ddee9a91e9e69";

/** Kernel's identifier of a validator: type byte 0x01, then its address. */
const validatorId = (validator: Address) => concatHex(["0x01", validator]).toLowerCase();

const WEBAUTHN_VALIDATOR_ABI = [
  {
    type: "function",
    name: "webAuthnValidatorStorage",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "pubKeyX", type: "uint256" },
      { name: "pubKeyY", type: "uint256" },
    ],
  },
] as const;

const ECDSA_VALIDATOR_ABI = [
  {
    type: "function",
    name: "ecdsaValidatorStorage",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "owner", type: "address" }],
  },
] as const;

const isAddress = (value: string): value is Address => isChecksummedAddress(value, { strict: false });
const COORDINATE = /^[0-9a-f]{64}$/;
const HASH = /^0x[0-9a-f]{64}$/;
const word = (value: bigint) => value.toString(16).padStart(64, "0");

export type AddPasskeyInput = {
  pubX: string;
  pubY: string;
  idHash: string;
  /** When the passkey signed {@link addedPasskeyProofMessage}, and that signature. */
  issuedAt: string;
  signature: string;
};

/** How long a proof signature stays acceptable. */
export const ADDED_PASSKEY_PROOF_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * What the new passkey signs, through the account, to show that the person
 * adding it holds it. A public key alone is not enough: anyone can read one
 * from the chain and install it on an account of their own.
 */
export function addedPasskeyProofMessage(accountAddress: string, issuedAt: string): string {
  return `Resonate: add this passkey to my account\nAccount: ${accountAddress.toLowerCase()}\nIssued At: ${issuedAt}`;
}

export type AddedPasskeyAccount = {
  accountAddress: string;
  chainId: number;
  /** The account's main key. Public; it only describes the account. */
  ownerAddress: string;
};

function refuse(Exception: typeof BadRequestException | typeof ConflictException, code: string, message: string): never {
  throw new Exception({ code, message });
}

/**
 * A passkey added to an account whose main key is an email sign-in (#2877).
 *
 * The chain decides who may sign for an account: the main key installs the
 * passkey on the smart account, and sign-in keeps proving every signature
 * against the account itself. What is stored here is only a directory, so a
 * device that holds the passkey can find the account to sign in to. A row is
 * written only after the chain shows that passkey on the caller's own account.
 */
@Injectable()
export class AddedPasskeyService {
  constructor(
    @Inject("PUBLIC_CLIENT") private readonly publicClient: PublicClient,
    private readonly auditService: AuditService,
    @Optional() private readonly notices?: NoticeService,
  ) {}

  /**
   * Whether this account can take a passkey as a second method at all, asked
   * before the device creates one, so a refusal never leaves an unused passkey
   * behind.
   */
  async check(rawUserId: string) {
    await this.account(rawUserId);
    return { ok: true as const };
  }

  private async account(rawUserId: string) {
    const userId = rawUserId.toLowerCase();
    const wallet = await prisma.wallet.findUnique({ where: { userId } });
    const account = wallet?.address ?? (isAddress(userId) ? userId : null);
    if (!account || !isAddress(account)) refuse(BadRequestException, "no_account", "This account has no wallet yet.");
    // An account created with a passkey already has one as its main key.
    const own = await prisma.passkeyIdentity.count({ where: { userId } });
    if (own > 0) refuse(ConflictException, "passkey_account", "This account already signs in with a passkey.");
    return { userId, accountAddress: account.toLowerCase() };
  }

  private async installedKey(accountAddress: string): Promise<{ x: string; y: string } | null> {
    const [x, y] = await this.publicClient.readContract({
      address: ADDED_PASSKEY_VALIDATOR,
      abi: WEBAUTHN_VALIDATOR_ABI,
      functionName: "webAuthnValidatorStorage",
      args: [getAddress(accountAddress)],
    });
    return x === 0n && y === 0n ? null : { x: word(x), y: word(y) };
  }

  async add(rawUserId: string, input: AddPasskeyInput) {
    const { userId, accountAddress } = await this.account(rawUserId);
    const pubX = String(input.pubX ?? "").trim().toLowerCase();
    const pubY = String(input.pubY ?? "").trim().toLowerCase();
    const idHash = String(input.idHash ?? "").trim().toLowerCase();
    if (!COORDINATE.test(pubX) || !COORDINATE.test(pubY) || !HASH.test(idHash)) {
      refuse(BadRequestException, "invalid_passkey", "The passkey details are not valid.");
    }

    // One passkey, one account.
    const publicKeyHash = createHash("sha256").update(`${pubX}:${pubY}`).digest("hex");
    const [identity, existing] = await Promise.all([
      prisma.passkeyIdentity.findUnique({ where: { publicKeyHash }, select: { id: true } }),
      prisma.passkeySignInSigner.findUnique({ where: { publicKeyHash } }),
    ]);
    if (identity) refuse(ConflictException, "passkey_has_account", "That passkey already opens another account.");
    if (existing && existing.userId !== userId) {
      refuse(ConflictException, "passkey_in_use", "That passkey is already a sign-in method of another account.");
    }

    // The chain must show this passkey on the caller's own account, and the
    // account's main key must be an email signer.
    const installed = await this.installedKey(accountAddress).catch(() => null);
    if (!installed || installed.x !== pubX || installed.y !== pubY) {
      refuse(ConflictException, "not_installed", "The passkey has not reached the account yet.");
    }
    const account = getAddress(accountAddress);
    const [root, owner] = await Promise.all([
      this.publicClient.readContract({ address: account, abi: KernelV3_1AccountAbi, functionName: "rootValidator" }) as Promise<Hex>,
      this.publicClient.readContract({
        address: KERNEL_ECDSA_VALIDATOR,
        abi: ECDSA_VALIDATOR_ABI,
        functionName: "ecdsaValidatorStorage",
        args: [account],
      }),
    ]);
    if (root.toLowerCase() !== validatorId(KERNEL_ECDSA_VALIDATOR) || owner.toLowerCase() === zeroAddress) {
      refuse(ConflictException, "passkey_account", "This account's main key is not an email sign-in.");
    }

    // The person adding the passkey holds it: it signed for this account
    // just now, and the account accepted the signature through the passkey
    // validator (not through its main key).
    const chainId = await this.publicClient.getChainId();
    if (!(await this.provenByPasskey(account, chainId, input))) {
      refuse(ConflictException, "passkey_not_proven", "The new passkey did not confirm the change.");
    }

    const data = {
      userId,
      accountAddress,
      chainId,
      pubX,
      pubY,
      idHash,
      ownerAddress: owner.toLowerCase(),
      validatorAddress: ADDED_PASSKEY_VALIDATOR.toLowerCase(),
    };
    // The validator keeps one passkey per account, so an earlier row of this
    // account describes a passkey the chain no longer accepts.
    const [, row] = await prisma.$transaction([
      prisma.passkeySignInSigner.deleteMany({ where: { userId, publicKeyHash: { not: publicKeyHash } } }),
      prisma.passkeySignInSigner.upsert({ where: { publicKeyHash }, update: data, create: { ...data, publicKeyHash } }),
    ]);
    if (!existing) {
      this.auditService.log({
        action: "auth.sign_in_method_added",
        actorId: userId,
        resource: "auth",
        metadata: { method: "passkey" },
      });
      // #2878: the person hears about every change to their ways in. Never
      // fails the change itself, which the chain has already made.
      await this.notices?.notifySignInMethodChange(userId, { method: "passkey", change: "added" }).catch(() => undefined);
    }
    return { id: row.id, addedAt: row.createdAt.toISOString() };
  }

  private async provenByPasskey(account: Address, chainId: number, input: AddPasskeyInput): Promise<boolean> {
    const issuedAt = String(input.issuedAt ?? "");
    const signature = String(input.signature ?? "");
    const at = Date.parse(issuedAt);
    if (!Number.isFinite(at) || Math.abs(Date.now() - at) > ADDED_PASSKEY_PROOF_MAX_AGE_MS) return false;
    if (!/^0x[0-9a-fA-F]+$/.test(signature)) return false;
    if (!signature.toLowerCase().startsWith(validatorId(ADDED_PASSKEY_VALIDATOR))) return false;
    const options: Parameters<PublicClient["verifyMessage"]>[0] & { universalSignatureValidatorAddress?: Address } = {
      address: account,
      message: addedPasskeyProofMessage(account, issuedAt),
      signature: signature as Hex,
    };
    if (chainId === LOCAL_CHAIN_ID) options.universalSignatureValidatorAddress = LOCAL_UNIVERSAL_SIG_VALIDATOR;
    try {
      return await this.publicClient.verifyMessage(options);
    } catch {
      return false;
    }
  }

  /**
   * Forgets the added passkey once the chain shows the account no longer
   * accepts it. The removal itself is the account's own transaction.
   */
  async remove(rawUserId: string) {
    const userId = rawUserId.toLowerCase();
    const rows = await prisma.passkeySignInSigner.findMany({ where: { userId } });
    if (rows.length === 0) return { removed: false };
    // Fail closed: when the chain cannot be read, the directory stays.
    const installed = await this.installedKey(rows[0].accountAddress);
    if (installed && rows.some((row) => row.pubX === installed.x && row.pubY === installed.y)) {
      refuse(ConflictException, "still_installed", "The passkey is still on the account.");
    }
    const stale = installed ? rows.filter((row) => row.pubX !== installed.x || row.pubY !== installed.y) : rows;
    await prisma.passkeySignInSigner.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
    this.auditService.log({
      action: "auth.sign_in_method_removed",
      actorId: userId,
      resource: "auth",
      metadata: { method: "passkey" },
    });
    await this.notices?.notifySignInMethodChange(userId, { method: "passkey", change: "removed" }).catch(() => undefined);
    return { removed: true };
  }

  /** The account a passkey was added to, for the sign-in window. Null when none. */
  async lookup(rawX: unknown, rawY: unknown): Promise<AddedPasskeyAccount | null> {
    const pubX = typeof rawX === "string" ? rawX.trim().toLowerCase() : "";
    const pubY = typeof rawY === "string" ? rawY.trim().toLowerCase() : "";
    if (!COORDINATE.test(pubX) || !COORDINATE.test(pubY)) return null;
    const publicKeyHash = createHash("sha256").update(`${pubX}:${pubY}`).digest("hex");
    const row = await prisma.passkeySignInSigner.findUnique({ where: { publicKeyHash } });
    if (!row) return null;
    return { accountAddress: row.accountAddress, chainId: row.chainId, ownerAddress: row.ownerAddress };
  }
}
