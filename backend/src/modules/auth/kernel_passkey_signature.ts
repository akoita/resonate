import {
  concatHex,
  decodeAbiParameters,
  decodeFunctionData,
  hashMessage,
  hashTypedData,
  hexToBytes,
  isAddressEqual,
  isErc6492Signature,
  parseErc6492Signature,
  size,
  slice,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { KernelFactoryStakerAbi, KernelV3FactoryAbi, KernelV3_1AccountAbi } from "@zerodev/sdk";
import { assertionVerifies, decodeAssertion, toPublicKey } from "./passkey_signature";

/**
 * ZeroDev WebAuthn (passkey) validators for Kernel 3.1 on EntryPoint 0.7, as
 * `@zerodev/passkey-validator` resolves them (contract versions 0.0.1–0.0.3).
 * Only a validator on this list is trusted to say which key controls an
 * account, so a signature cannot name a validator of its own making.
 */
export const KERNEL_PASSKEY_VALIDATORS: readonly Address[] = [
  "0xD990393C670dCcE8b4d8F858FB98c9912dBFAa06",
  "0xbA45a2BFb8De3D24cA9D7F1B551E14dFF5d690Fd",
  "0x7ab16Ff354AcB328452F1D445b3Ddee9a91e9e69",
];

/** Kernel's EIP-712 domain, as the account and the Kernel SDK both build it. */
const KERNEL_DOMAIN = { name: "Kernel", version: "0.3.1" } as const;

/** Kernel's identifier byte for a secondary (non-root-only) validator. */
const VALIDATOR_TYPE_SECONDARY = "0x01";

/** `mapping(address => WebAuthnValidatorData) public webAuthnValidatorStorage` on the validator. */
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

type Reader = Pick<PublicClient, "getChainId" | "getCode" | "call" | "readContract">;

/**
 * Whether `signature` is a passkey signature over `message` by the key that
 * controls the Kernel smart account at `address`.
 *
 * ERC-1271 cannot answer this for every account: the passkey validator version
 * Resonate accounts are built with does not implement it correctly, so the
 * account refuses even its own owner's signature. This checks the same facts
 * off chain instead, each bound to the chain:
 *
 * - the key is the one the account was created with (from the factory call
 *   in the ERC-6492 wrapper, which must create exactly `address`) or the one
 *   the validator holds for the deployed account, which must be its root
 *   validator;
 * - the WebAuthn assertion was made by that key (P-256, Node's own ECDSA);
 * - the assertion's challenge is this message, wrapped in this account's
 *   EIP-712 domain on this chain, and the authenticator verified the user.
 *
 * Returns false for anything it cannot prove. Never throws.
 */
export async function verifyKernelPasskeySignature(
  client: Reader,
  input: { address: Address; message: string; signature: Hex },
): Promise<boolean> {
  return (await provenKernelPasskey(client, input)) !== null;
}

/**
 * The passkey public key (lowercase hex x, y) that {@link verifyKernelPasskeySignature}
 * proved signed `message` for `address`, or `null` when nothing is proven.
 *
 * This is the only source sign-in trusts for which passkey controls an
 * account: the key comes from the chain (factory data that creates `address`,
 * or the validator's storage for it), never from the request.
 */
export async function provenKernelPasskey(
  client: Reader,
  input: { address: Address; message: string; signature: Hex },
): Promise<{ x: string; y: string } | null> {
  try {
    let inner = input.signature;
    let deployment: { factory: Address; factoryData: Hex } | null = null;
    if (isErc6492Signature(inner)) {
      const parsed = parseErc6492Signature(inner);
      inner = parsed.signature;
      if (parsed.address && parsed.data) deployment = { factory: parsed.address, factoryData: parsed.data };
    }

    if (size(inner) <= 21 || slice(inner, 0, 1) !== VALIDATOR_TYPE_SECONDARY) return null;
    const validator = slice(inner, 1, 21) as Address;
    if (!KERNEL_PASSKEY_VALIDATORS.some((known) => isAddressEqual(known, validator))) return null;
    const rootValidatorId = concatHex([VALIDATOR_TYPE_SECONDARY, validator]).toLowerCase();

    const assertion = decodeAssertion(slice(inner, 21));
    if (!assertion) return null;

    const key = await accountPasskey(client, input.address, validator, rootValidatorId, deployment);
    if (!key) return null;
    const publicKey = toPublicKey(key.x, key.y);
    if (!publicKey) return null;

    const chainId = await client.getChainId();
    const challenge = hashTypedData({
      domain: { ...KERNEL_DOMAIN, chainId, verifyingContract: input.address },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash: hashMessage(input.message) },
    });
    if (!clientDataMatches(assertion.clientDataJSON, challenge)) return null;
    if (!userPresentAndVerified(assertion.authenticatorData)) return null;

    return assertionVerifies(assertion, publicKey) ? { x: key.x.toLowerCase(), y: key.y.toLowerCase() } : null;
  } catch {
    return null;
  }
}

async function accountPasskey(
  client: Reader,
  address: Address,
  validator: Address,
  rootValidatorId: string,
  deployment: { factory: Address; factoryData: Hex } | null,
): Promise<{ x: string; y: string } | null> {
  const code = await client.getCode({ address });
  if (code && code !== "0x") {
    const root = (await client.readContract({
      address,
      abi: KernelV3_1AccountAbi,
      functionName: "rootValidator",
    })) as Hex;
    if (root.toLowerCase() !== rootValidatorId) return null;
    const [x, y] = await client.readContract({
      address: validator,
      abi: WEBAUTHN_VALIDATOR_ABI,
      functionName: "webAuthnValidatorStorage",
      args: [address],
    });
    return { x: word(x), y: word(y) };
  }

  // Not deployed: the factory call in the wrapper must create this very
  // address, and the key comes from the data it creates the account with.
  if (!deployment) return null;
  const created = await client.call({ to: deployment.factory, data: deployment.factoryData });
  if (!created.data || size(created.data) < 32) return null;
  const [createdAddress] = decodeAbiParameters([{ type: "address" }], created.data);
  if (!isAddressEqual(createdAddress, address)) return null;

  const init = kernelInitialize(deployment.factoryData);
  if (!init || init.rootValidator.toLowerCase() !== rootValidatorId) return null;
  const [webAuthn] = decodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "x", type: "uint256" },
          { name: "y", type: "uint256" },
        ],
      },
      { type: "bytes32" },
    ],
    init.validatorData,
  );
  return { x: word(webAuthn.x), y: word(webAuthn.y) };
}

/** The `initialize` call inside a Kernel 3.1 factory call, through the meta factory or not. */
function kernelInitialize(factoryData: Hex): { rootValidator: Hex; validatorData: Hex } | null {
  let createData = factoryData;
  try {
    const meta = decodeFunctionData({ abi: KernelFactoryStakerAbi, data: factoryData });
    if (meta.functionName === "deployWithFactory") createData = meta.args[1] as Hex;
  } catch {
    // Not the meta factory: the data goes straight to the Kernel factory.
  }
  // The meta factory passes the account's `initialize` call straight on; the
  // Kernel factory takes it wrapped in `createAccount`.
  let initData = createData;
  try {
    const create = decodeFunctionData({ abi: KernelV3FactoryAbi, data: createData });
    if (create.functionName === "createAccount") initData = create.args[0] as Hex;
  } catch {
    // Already the `initialize` call.
  }
  try {
    const init = decodeFunctionData({ abi: KernelV3_1AccountAbi, data: initData });
    if (init.functionName !== "initialize") return null;
    return { rootValidator: init.args[0] as Hex, validatorData: init.args[2] as Hex };
  } catch {
    return null;
  }
}

function clientDataMatches(clientDataJSON: string, challenge: Hex): boolean {
  let clientData: { type?: unknown; challenge?: unknown };
  try {
    clientData = JSON.parse(clientDataJSON);
  } catch {
    return false;
  }
  return (
    clientData.type === "webauthn.get" &&
    clientData.challenge === Buffer.from(hexToBytes(challenge)).toString("base64url")
  );
}

/** Flags byte (offset 32): bit 0 user present, bit 2 user verified. */
function userPresentAndVerified(authenticatorData: Hex): boolean {
  const bytes = hexToBytes(authenticatorData);
  if (bytes.length < 37) return false;
  return (bytes[32] & 0x05) === 0x05;
}

function word(value: bigint): string {
  return value.toString(16).padStart(64, "0");
}
