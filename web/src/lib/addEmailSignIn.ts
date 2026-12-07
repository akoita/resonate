/**
 * Adding an email sign-in to a passkey account (#2877).
 *
 * The person's passkey approves one transaction on their own smart account
 * that installs the email signer as a second key. From then on either the
 * passkey or the email can sign in and pay; the account address is unchanged.
 */
import { concatHex, encodeAbiParameters, encodeFunctionData, zeroAddress, type Address, type Hex, type PublicClient } from "viem";

/** `execute(bytes32,bytes)`: what the second key is allowed to call, like every payment. */
export const EXECUTE_SELECTOR = "0xe9ae5c53" as const;
const MODULE_TYPE_VALIDATOR = BigInt(1);

/** The one Kernel 3.1 function this needs. */
const INSTALL_MODULE_ABI = [
  {
    type: "function",
    name: "installModule",
    stateMutability: "payable",
    inputs: [
      { name: "moduleType", type: "uint256" },
      { name: "module", type: "address" },
      { name: "initData", type: "bytes" },
    ],
    outputs: [],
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

export type SecondKeyValidator = {
  address: Address;
  getEnableData: (account?: Address) => Promise<Hex>;
};

/**
 * The call the account makes on itself to install `validator`:
 * `installModule(1, validator, noHook ++ abi(validatorData, hookData, selector))`.
 */
export async function emailSignerInstallData(validator: SecondKeyValidator, account: Address): Promise<Hex> {
  const initData = concatHex([
    zeroAddress,
    encodeAbiParameters(
      [{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }],
      [await validator.getEnableData(account), "0x", EXECUTE_SELECTOR],
    ),
  ]);
  return encodeFunctionData({
    abi: INSTALL_MODULE_ABI,
    functionName: "installModule",
    args: [MODULE_TYPE_VALIDATOR, validator.address, initData],
  });
}

/** The email signer installed on `account` today, or null. */
export async function installedEmailSigner(publicClient: PublicClient, validator: Address, account: Address): Promise<Address | null> {
  const owner = await publicClient.readContract({
    address: validator,
    abi: ECDSA_VALIDATOR_ABI,
    functionName: "ecdsaValidatorStorage",
    args: [account],
  });
  return owner.toLowerCase() === zeroAddress ? null : owner;
}

/** Waits until the chain shows `signer` on `account`; false when it never does. */
export async function waitForEmailSigner(
  publicClient: PublicClient,
  validator: Address,
  account: Address,
  signer: Address,
  { tries = 30, delayMs = 2000, sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) } = {},
): Promise<boolean> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const installed = await installedEmailSigner(publicClient, validator, account).catch(() => null);
    if (installed?.toLowerCase() === signer.toLowerCase()) return true;
    await sleep(delayMs);
  }
  return false;
}

/** The passkey public key in the form the server stores. */
export function passkeyRecordFields(key: { pubX: bigint; pubY: bigint; authenticatorIdHash: string }) {
  return {
    passkeyPubX: key.pubX.toString(16).padStart(64, "0"),
    passkeyPubY: key.pubY.toString(16).padStart(64, "0"),
    passkeyIdHash: key.authenticatorIdHash.toLowerCase(),
  };
}

const ADD_EMAIL_MESSAGES: Record<string, string> = {
  email_has_account: "This email address already signs in to another Resonate account, so it cannot be added here.",
  email_in_use: "This email address is already a sign-in method of another account.",
  passkey_mismatch: "Sign out, sign in again with your passkey on this browser, then add the email.",
  not_installed: "Your passkey's approval has not reached the account yet. Wait a minute and try again.",
};

export function addEmailProblem(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code && ADD_EMAIL_MESSAGES[code]) return ADD_EMAIL_MESSAGES[code];
  const message = error instanceof Error ? error.message : "";
  return message || "The email sign-in could not be added. Please try again.";
}
