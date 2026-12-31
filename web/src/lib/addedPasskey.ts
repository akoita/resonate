/**
 * A passkey added to an account that signs in with email (#2877).
 *
 * The email key, the account's main key, approves one transaction on the
 * person's own smart account that installs the passkey as a second key. From
 * then on either one can sign in and pay; the account address is unchanged.
 * The main key can remove the passkey again the same way.
 */
import { concatHex, encodeFunctionData, type Address, type Hex, type PublicClient } from "viem";
import { getKernelAccountConfig } from "./accountAbstraction";
import type { PasskeyPublicKey } from "./passkeyDevice";

/**
 * The provider's current passkey validator (contract version 0.0.3), the same
 * address on every chain. An added passkey is installed with it; the server
 * allowlists the same address.
 */
export const ADDED_PASSKEY_VALIDATOR: Address = "0x7ab16Ff354AcB328452F1D445b3Ddee9a91e9e69";

/** The validator that holds an email account's main key (the same address on every chain). */
export const MAIN_KEY_VALIDATOR: Address = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57";

/**
 * What the new passkey signs, through the account, to show the server that
 * the person adding it holds it. Must match the server's wording exactly.
 */
export function addedPasskeyProofMessage(accountAddress: string, issuedAt: string): string {
  return `Resonate: add this passkey to my account\nAccount: ${accountAddress.toLowerCase()}\nIssued At: ${issuedAt}`;
}

/** Kernel's identifier of a validator: type byte 0x01, then its address. */
const validatorId = (validator: Address) => concatHex(["0x01", validator]);

const UNINSTALL_VALIDATION_ABI = [
  {
    type: "function",
    name: "uninstallValidation",
    stateMutability: "payable",
    inputs: [
      { name: "vId", type: "bytes21" },
      { name: "deinitData", type: "bytes" },
      { name: "hookDeinitData", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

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

/** The call the account makes on itself so `validator` stops signing for it. */
export function validatorRemoveData(validator: Address): Hex {
  return encodeFunctionData({
    abi: UNINSTALL_VALIDATION_ABI,
    functionName: "uninstallValidation",
    args: [validatorId(validator), "0x", "0x"],
  });
}

/** The call that removes the added passkey from the account. */
export function passkeyRemoveData(validator: Address = ADDED_PASSKEY_VALIDATOR): Hex {
  return validatorRemoveData(validator);
}

/** The passkey public key the validator holds for `account` today, or null. */
export async function installedPasskey(
  publicClient: PublicClient,
  validator: Address,
  account: Address,
): Promise<{ pubX: bigint; pubY: bigint } | null> {
  const [pubX, pubY] = await publicClient.readContract({
    address: validator,
    abi: WEBAUTHN_VALIDATOR_ABI,
    functionName: "webAuthnValidatorStorage",
    args: [account],
  });
  return pubX === BigInt(0) && pubY === BigInt(0) ? null : { pubX, pubY };
}

/**
 * Waits until the chain shows `expected` on `account` (null: no passkey at
 * all); false when it never does.
 */
export async function waitForPasskey(
  publicClient: PublicClient,
  validator: Address,
  account: Address,
  expected: { pubX: bigint; pubY: bigint } | null,
  { tries = 30, delayMs = 2000, sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) } = {},
): Promise<boolean> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const installed = await installedPasskey(publicClient, validator, account).catch(() => undefined);
    if (installed !== undefined) {
      if (expected === null ? installed === null : installed?.pubX === expected.pubX && installed?.pubY === expected.pubY) return true;
    }
    await sleep(delayMs);
  }
  return false;
}

/** The passkey public key in the form the server stores. */
export function addedPasskeyRecord(key: Pick<PasskeyPublicKey, "pubX" | "pubY" | "authenticatorIdHash">) {
  return {
    pubX: key.pubX.toString(16).padStart(64, "0"),
    pubY: key.pubY.toString(16).padStart(64, "0"),
    idHash: key.authenticatorIdHash.toLowerCase(),
  };
}

/**
 * The account an added passkey signs for: its address, and the address of its
 * main key. Both are public and only describe the account.
 */
export type AddedPasskeyTarget = { accountAddress: string; ownerAddress: string };

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TARGET_KEY = "resonate.passkeyAccount";

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storage(): KeyValue | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseAddedPasskeyTarget(value: unknown): AddedPasskeyTarget | null {
  const target = value as Partial<AddedPasskeyTarget> | null;
  if (!target || typeof target.accountAddress !== "string" || typeof target.ownerAddress !== "string") return null;
  if (!ADDRESS.test(target.accountAddress) || !ADDRESS.test(target.ownerAddress)) return null;
  return { accountAddress: target.accountAddress.toLowerCase(), ownerAddress: target.ownerAddress.toLowerCase() };
}

const keyTag = (key: Pick<PasskeyPublicKey, "pubX" | "pubY">) => `${key.pubX.toString(16)}:${key.pubY.toString(16)}`;

/**
 * Remembers which account `key` opens on this browser, or with a null target
 * that it opens its own. Wallet actions after a reload rebuild the account from
 * this without asking the server.
 */
export function rememberAddedPasskeyTarget(
  key: Pick<PasskeyPublicKey, "pubX" | "pubY"> | null,
  target: AddedPasskeyTarget | null,
  s: KeyValue | null = storage(),
): void {
  if (!s) return;
  if (key && target) s.setItem(TARGET_KEY, JSON.stringify({ ...target, key: keyTag(key) }));
  else s.removeItem(TARGET_KEY);
}

export function rememberedAddedPasskeyTarget(
  key: Pick<PasskeyPublicKey, "pubX" | "pubY"> | null | undefined,
  s: KeyValue | null = storage(),
): AddedPasskeyTarget | null {
  if (!key) return null;
  try {
    const parsed = JSON.parse(s?.getItem(TARGET_KEY) ?? "null") as { key?: unknown } | null;
    return parsed?.key === keyTag(key) ? parseAddedPasskeyTarget(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * Whether this browser's passkey session opens an email account. Quick
 * checkout builds the passkey's own account, so it is not offered here yet.
 */
export function signedInWithAddedPasskey(s: KeyValue | null = storage()): boolean {
  try {
    return parseAddedPasskeyTarget(JSON.parse(s?.getItem(TARGET_KEY) ?? "null")) !== null;
  } catch {
    return false;
  }
}

/** The validator an added passkey is installed with: the provider's current passkey validator. */
export async function addedPasskeyValidator(publicClient: PublicClient, chainId: number, webAuthnKey: unknown) {
  const { toPasskeyValidator, PasskeyValidatorContractVersion } = await import("@zerodev/passkey-validator");
  const accountConfig = getKernelAccountConfig(chainId);
  return toPasskeyValidator(publicClient, {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    webAuthnKey: webAuthnKey as any,
    entryPoint: accountConfig.entryPoint,
    kernelVersion: accountConfig.kernelVersion,
    validatorContractVersion: PasskeyValidatorContractVersion.V0_0_3_PATCHED,
  });
}

const MAIN_KEY_ABSENT = "This device holds the passkey only; the account's email key is not here.";

/**
 * Builds the Kernel account a passkey signs for: with `target`, the email
 * account it was added to (the passkey is its second key; the main key is
 * known by its address alone and can never sign here); without, the passkey's
 * own account, where it is the main key.
 */
export async function buildPasskeyKernelAccount(
  publicClient: PublicClient,
  chainId: number,
  webAuthnKey: unknown,
  target?: AddedPasskeyTarget | null,
) {
  const { createKernelAccount } = await import("@zerodev/sdk");
  const accountConfig = getKernelAccountConfig(chainId);
  if (!target) {
    const { toPasskeyValidator, PasskeyValidatorContractVersion } = await import("@zerodev/passkey-validator");
    const passkeyValidator = await toPasskeyValidator(publicClient, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      webAuthnKey: webAuthnKey as any,
      entryPoint: accountConfig.entryPoint,
      kernelVersion: accountConfig.kernelVersion,
      validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
    });
    return createKernelAccount(publicClient, { plugins: { sudo: passkeyValidator }, ...accountConfig });
  }

  const [{ signerToEcdsaValidator }, { toAccount }] = await Promise.all([
    import("@zerodev/ecdsa-validator"),
    import("viem/accounts"),
  ]);
  const refuse = async (): Promise<never> => {
    throw new Error(MAIN_KEY_ABSENT);
  };
  const mainKey = await signerToEcdsaValidator(publicClient, {
    signer: toAccount({
      address: target.ownerAddress as Address,
      signMessage: refuse,
      signTransaction: refuse,
      signTypedData: refuse,
    }),
    entryPoint: accountConfig.entryPoint,
    kernelVersion: accountConfig.kernelVersion,
  });
  const passkeyValidator = await addedPasskeyValidator(publicClient, chainId, webAuthnKey);
  return createKernelAccount(publicClient, {
    plugins: { sudo: mainKey, regular: passkeyValidator },
    ...accountConfig,
    address: target.accountAddress as Address,
  });
}

/** The server could not say which account a passkey opens; the sign-in stops rather than guess. */
export class PasskeyAccountLookupError extends Error {
  constructor() {
    super("We couldn't check which account this passkey opens. Check your connection and try again.");
    this.name = "PasskeyAccountLookupError";
  }
}

const ADD_PASSKEY_MESSAGES: Record<string, string> = {
  passkey_account: "This account already signs in with a passkey.",
  passkey_has_account: "That passkey already opens another Resonate account, so it cannot be added here.",
  passkey_in_use: "That passkey is already a sign-in method of another account.",
  passkey_not_proven: "Your new passkey did not confirm the change. Remove it below, then add it again.",
  not_installed: "The approval has not reached the account yet. Wait a minute and try again.",
  still_installed: "The passkey is still on the account. Wait a minute and try again.",
  no_funds:
    "Adding a passkey is one transaction on your account, and it has no test ETH to pay the network fee. Add a little from the Wallet page, then try again.",
};

export function addPasskeyProblem(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code && ADD_PASSKEY_MESSAGES[code]) return ADD_PASSKEY_MESSAGES[code];
  const message = error instanceof Error ? error.message : "";
  return message || "The passkey could not be added. Please try again.";
}
