/**
 * Throwaway spike for #2867: can a second signer be added next to the passkey
 * on an existing Resonate Kernel 3.1 account, sign in, pay, and recover the
 * account after the passkey is lost?
 *
 * The "email/social" signer is a plain secp256k1 key standing in for the key an
 * embedded-wallet provider would hold behind an email or social login. The
 * passkey is a software P-256 authenticator that produces real WebAuthn
 * assertions, built exactly like the web app's account (validator 0.0.1).
 *
 * Runs on Base Sepolia only. Never use this code for real keys.
 */
import { createHash, generateKeyPairSync, randomBytes, sign as nodeSign, type KeyObject } from "node:crypto";
import {
  concatHex,
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  http,
  keccak256,
  pad,
  parseEther,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createKernelAccount, createKernelAccountClient, KernelV3_1AccountAbi } from "@zerodev/sdk";
import { signerToEcdsaValidator } from "@zerodev/ecdsa-validator";
import { PasskeyValidatorContractVersion, toPasskeyValidator } from "@zerodev/passkey-validator";
import { findQuoteIndices, isRIP7212SupportedNetwork } from "@zerodev/webauthn-key";
import { provenSignInAddress } from "./vendor/auth/wallet_signature_check";
import { provenKernelPasskey } from "./vendor/auth/kernel_passkey_signature";
import { assertionVerifies, decodeAssertion, toPublicKey } from "./vendor/auth/passkey_signature";

const RPC_URL = process.env.RPC_URL || "https://sepolia.base.org";
const BUNDLER_URL = required("BUNDLER_URL");
const FUNDER_KEY = required("FUNDER_PRIVATE_KEY") as Hex;
const API_BASE = process.env.API_BASE?.replace(/\/$/, "");
const PAYMENT_TOKEN = process.env.PAYMENT_TOKEN as Address | undefined;
const ORIGIN = process.env.PASSKEY_ORIGIN || "https://staging.resonate.pydes.xyz";
const RP_ID = new URL(ORIGIN).hostname;

const ENTRY_POINT = { address: "0x0000000071727De22E5E9d8BAf0edAc6f37da032" as Address, version: "0.7" as const };
const KERNEL = {
  entryPoint: ENTRY_POINT,
  kernelVersion: "0.3.1" as const,
  accountImplementationAddress: "0xBAC849bB641841b44E965fB01A4Bf5F074f84b4D" as Address,
  factoryAddress: "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419" as Address,
  useMetaFactory: true,
};

const results: { step: string; ok: boolean; detail: string }[] = [];
function record(step: string, ok: boolean, detail: string) {
  results.push({ step, ok, detail });
  // GitHub annotations are the only output a cloud session can read back.
  console.log(`::${ok ? "notice" : "error"} title=${step}::${detail.replace(/\n/g, " ")}`);
}
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}
function short(error: unknown): string {
  const text = error instanceof Error ? (error as { shortMessage?: string }).shortMessage || error.message : String(error);
  return text.slice(0, 600);
}

// ---------------------------------------------------------------- software passkey

type SoftPasskey = { privateKey: KeyObject; pubX: bigint; pubY: bigint; authenticatorId: string; lost: boolean };

function newSoftPasskey(): SoftPasskey {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  return {
    privateKey,
    pubX: BigInt(`0x${Buffer.from(jwk.x!, "base64url").toString("hex")}`),
    pubY: BigInt(`0x${Buffer.from(jwk.y!, "base64url").toString("hex")}`),
    authenticatorId: randomBytes(16).toString("base64url"),
    lost: false,
  };
}

const P256_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");

/** A WebAuthn assertion over `message`, encoded as the ZeroDev passkey validator expects. */
function webAuthnSign(passkey: SoftPasskey, message: unknown, chainId: number): Hex {
  if (passkey.lost) throw new Error("passkey lost: this signer is gone");
  const raw =
    typeof message === "string"
      ? message
      : (message as { raw: Hex | Uint8Array }).raw instanceof Uint8Array
        ? `0x${Buffer.from((message as { raw: Uint8Array }).raw).toString("hex")}`
        : ((message as { raw: Hex }).raw as string);
  const challenge = Buffer.from(raw.replace(/^0x/, ""), "hex").toString("base64url");
  const clientDataJSON = JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN, crossOrigin: false });
  const rpIdHash = createHash("sha256").update(RP_ID).digest();
  const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.alloc(4)]);
  const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
  const sig = nodeSign("sha256", signed, { key: passkey.privateKey, dsaEncoding: "ieee-p1363" });
  const r = BigInt(`0x${sig.subarray(0, 32).toString("hex")}`);
  let s = BigInt(`0x${sig.subarray(32).toString("hex")}`);
  if (s > P256_N / 2n) s = P256_N - s;
  return encodeAbiParameters(
    [
      { name: "authenticatorData", type: "bytes" },
      { name: "clientDataJSON", type: "string" },
      { name: "responseTypeLocation", type: "uint256" },
      { name: "r", type: "uint256" },
      { name: "s", type: "uint256" },
      { name: "usePrecompiled", type: "bool" },
    ],
    [
      `0x${authenticatorData.toString("hex")}`,
      clientDataJSON,
      BigInt(findQuoteIndices(clientDataJSON).beforeType),
      r,
      s,
      isRIP7212SupportedNetwork(chainId),
    ],
  );
}

function webAuthnKeyFor(passkey: SoftPasskey) {
  const callback = Object.assign(
    async (message: unknown, _rpId: string, chainId: number) => webAuthnSign(passkey, message, chainId),
    { usePrecompiled: (chainId: number) => isRIP7212SupportedNetwork(chainId) },
  );
  return {
    pubX: passkey.pubX,
    pubY: passkey.pubY,
    authenticatorId: passkey.authenticatorId,
    authenticatorIdHash: keccak256(`0x${Buffer.from(passkey.authenticatorId, "base64url").toString("hex")}`),
    rpID: RP_ID,
    signMessageCallback: callback,
  };
}

// ---------------------------------------------------------------- clients

const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });

/** Staging's bundler (Pimlico behind the app's proxy) does not speak ZeroDev's gas-price method. */
function mappedBundlerTransport() {
  const base = http(BUNDLER_URL);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (opts: any) => {
    const transport = base(opts);
    const original = transport.request;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    transport.request = async (args: any) =>
      original(args.method === "zd_getUserOperationGasPrice" ? { ...args, method: "pimlico_getUserOperationGasPrice" } : args);
    return transport;
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clientFor(account: any) {
  return createKernelAccountClient({ account, chain: baseSepolia, bundlerTransport: mappedBundlerTransport(), client: publicClient });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function send(step: string, account: any, calls: { to: Address; data?: Hex; value?: bigint }[]) {
  const client = clientFor(account);
  const hash = await client.sendUserOperation({ calls: calls.map((c) => ({ data: "0x" as Hex, value: 0n, ...c })) });
  const receipt = await client.waitForUserOperationReceipt({ hash, timeout: 120_000 });
  if (!receipt.success) throw new Error(`${step}: user operation reverted (${receipt.receipt.transactionHash})`);
  return { userOpHash: hash, tx: receipt.receipt.transactionHash, gasCostEth: formatEther(receipt.actualGasCost) };
}

const KERNEL_EXTRA_ABI = [
  {
    type: "function",
    name: "grantAccess",
    stateMutability: "payable",
    inputs: [
      { name: "vId", type: "bytes21" },
      { name: "selector", type: "bytes4" },
      { name: "allow", type: "bool" },
    ],
    outputs: [],
  },
] as const;
/** `execute(bytes32,bytes)`, the selector the SDK's user operations call. */
const EXECUTE_SELECTOR = "0xe9ae5c53";

/** Self-calls that install `validator` as a secondary validator allowed to run `execute`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function installCalls(account: Address, validator: any): Promise<{ to: Address; data: Hex }[]> {
  const vId = concatHex(["0x01", pad(validator.address as Address, { size: 20, dir: "right" })]);
  const current = Number(await publicClient.readContract({ address: account, abi: KernelV3_1AccountAbi, functionName: "currentNonce" }));
  const config = (await publicClient.readContract({ address: account, abi: KernelV3_1AccountAbi, functionName: "validationConfig", args: [vId] })) as unknown as { nonce: number } | [number, Address];
  const stored = Number(Array.isArray(config) ? config[0] : config.nonce);
  // Kernel bumps currentNonce when it reinstalls a validator id that used the current nonce.
  const nonce = stored === current ? current + 1 : current;
  return [
    {
      to: account,
      data: encodeFunctionData({
        abi: KernelV3_1AccountAbi,
        functionName: "installValidations",
        args: [[vId], [{ nonce, hook: zeroAddress }], [(await validator.getEnableData(account)) as Hex], ["0x"]],
      }),
    },
    { to: account, data: encodeFunctionData({ abi: KERNEL_EXTRA_ABI, functionName: "grantAccess", args: [vId, EXECUTE_SELECTOR, true] }) },
  ];
}

async function signInMessage(address: Address): Promise<{ message: string; nonce?: string }> {
  if (API_BASE) {
    try {
      const res = await fetch(`${API_BASE}/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address }),
      });
      const { nonce } = (await res.json()) as { nonce: string };
      if (nonce) return { nonce, message: `Resonate Sign-In\nAddress: ${address}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}` };
    } catch {
      // Fall back to a local message: the backend proof below still runs.
    }
  }
  const nonce = randomBytes(8).toString("hex");
  return { message: `Resonate Sign-In\nAddress: ${address}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}` };
}

async function stagingVerify(address: Address, message: string, signature: Hex, nonce?: string) {
  if (!API_BASE || !nonce) return "not run (no staging nonce)";
  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, message, signature, chainId: baseSepolia.id }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // Never print a token: only the status and whether one came back.
  return `HTTP ${res.status} status=${String(body.status ?? "-")} token=${"accessToken" in body || "token" in body ? "issued" : "none"} address=${String(body.address ?? "-")}`;
}

// ---------------------------------------------------------------- the spike

async function main() {
  const chainId = await publicClient.getChainId();
  if (chainId !== 84532) throw new Error(`refusing to run on chain ${chainId}`);
  const funder = createWalletClient({ account: privateKeyToAccount(FUNDER_KEY), chain: baseSepolia, transport: http(RPC_URL) });

  const passkey = newSoftPasskey();
  const passkeyValidator = await toPasskeyValidator(publicClient, {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    webAuthnKey: webAuthnKeyFor(passkey) as any,
    entryPoint: ENTRY_POINT,
    kernelVersion: "0.3.1",
    validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
  });
  const passkeyAccount = await createKernelAccount(publicClient, { plugins: { sudo: passkeyValidator }, ...KERNEL });
  const address = passkeyAccount.address;
  record("0 account", true, `passkey account ${address} (validator ${passkeyValidator.address})`);

  // Gas: staging has no paymaster, so the account pays its own gas like a newcomer with welcome test ETH.
  const fundTx = await funder.sendTransaction({ to: address, value: parseEther("0.002") });
  await publicClient.waitForTransactionReceipt({ hash: fundTx });

  // 0. A real existing account: deploy it with the passkey alone (like any Resonate account after its first payment).
  try {
    const r = await send("deploy", passkeyAccount, [{ to: address, value: 0n }]);
    record("0 deploy with passkey", true, `tx ${r.tx}, gas ${r.gasCostEth} ETH`);
  } catch (error) {
    record("0 deploy with passkey", false, short(error));
    throw error;
  }

  // 1. Install the email/social stand-in signer as a secondary validator, approved by the passkey.
  const emailKey = generatePrivateKey();
  const emailSigner = privateKeyToAccount(emailKey);
  const emailValidator = await signerToEcdsaValidator(publicClient, {
    signer: emailSigner,
    entryPoint: ENTRY_POINT,
    kernelVersion: "0.3.1",
  });
  const withSecond = await createKernelAccount(publicClient, {
    plugins: { sudo: passkeyValidator, regular: emailValidator },
    ...KERNEL,
    address,
  });
  if (withSecond.address !== address) record("1 address unchanged", false, `${withSecond.address} != ${address}`);
  // Kernel's "enable mode" (the SDK default: the root signs an EIP-712 approval
  // checked through ERC-1271) cannot work with passkey validator 0.0.1, whose
  // ERC-1271 answer is wrong. So the passkey approves the install the other
  // way: a normal user operation it signs as root, calling the account itself.
  try {
    const r = await send("install", passkeyAccount, await installCalls(address, emailValidator));
    record("1 install second signer", true, `email signer ${emailSigner.address} installed by a passkey-signed root user operation (installValidations + grantAccess(execute)), tx ${r.tx}, gas ${r.gasCostEth} ETH, address unchanged`);
  } catch (error) {
    record("1 install second signer", false, short(error));
    throw error;
  }

  // From here the passkey is not needed: prove it by losing it.
  passkey.lost = true;

  // 2. Sign in to Resonate with the second signer.
  {
    const { message, nonce } = await signInMessage(address);
    const signature = await withSecond.signMessage({ message });
    const prefix = signature.slice(0, 44);
    const erc1271 = await publicClient
      .verifyMessage({ address, message, signature })
      .catch((e: unknown) => `threw: ${short(e)}`);
    const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
    const passkeyKey = await provenKernelPasskey(publicClient as never, { address, message, signature });
    record(
      "2 sign in with second signer",
      proven?.toLowerCase() === address.toLowerCase(),
      `sig prefix ${prefix} (0x01 + validator); ERC-1271 on chain: ${String(erc1271)}; backend provenSignInAddress: ${proven ?? "null"}; passkey identity proven: ${passkeyKey ? "yes" : "no"}`,
    );
    record("2 staging /auth/verify", true, await stagingVerify(address, message, signature, nonce));
  }

  // 3. Pay with the second signer alone (passkey already lost).
  {
    const beneficiary = funder.account.address;
    try {
      let payDetail = "";
      let calls: { to: Address; data?: Hex; value?: bigint }[] = [{ to: beneficiary, value: parseEther("0.0001") }];
      if (PAYMENT_TOKEN) {
        const balance = await publicClient.readContract({ address: PAYMENT_TOKEN, abi: erc20Abi, functionName: "balanceOf", args: [funder.account.address] });
        if (balance >= 10_000n) {
          const tx = await funder.writeContract({ address: PAYMENT_TOKEN, abi: erc20Abi, functionName: "transfer", args: [address, 10_000n] });
          await publicClient.waitForTransactionReceipt({ hash: tx });
          calls = [{ to: PAYMENT_TOKEN, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [beneficiary, 10_000n] }) }];
          payDetail = "0.01 test USDC";
        }
      }
      const r = await send("pay", withSecond, calls);
      record("3 pay with second signer", true, `${payDetail || "0.0001 test ETH"} sent, passkey not used, tx ${r.tx}, gas ${r.gasCostEth} ETH`);
    } catch (error) {
      record("3 pay with second signer", false, short(error));
    }
  }

  // 4. Recover: make the second signer the root and remove the lost passkey, signed by the second signer only.
  const emailRootId = concatHex(["0x01", pad(emailValidator.address, { size: 20, dir: "right" })]);
  const passkeyId = concatHex(["0x01", pad(passkeyValidator.address, { size: 20, dir: "right" })]);
  try {
    const r = await send("recover", withSecond, [
      {
        to: address,
        data: encodeFunctionData({
          abi: KernelV3_1AccountAbi,
          functionName: "changeRootValidator",
          args: [emailRootId, zeroAddress, (await emailValidator.getEnableData(address)) as Hex, "0x"],
        }),
      },
      {
        to: address,
        data: encodeFunctionData({ abi: KernelV3_1AccountAbi, functionName: "uninstallValidation", args: [passkeyId, "0x", "0x"] }),
      },
    ]);
    const root = await publicClient.readContract({ address, abi: KernelV3_1AccountAbi, functionName: "rootValidator" });
    record("4 recover (second signer becomes root, passkey removed)", root.toLowerCase() === emailRootId.toLowerCase(), `tx ${r.tx}, gas ${r.gasCostEth} ETH, rootValidator now ${root}`);
  } catch (error) {
    record("4 recover (second signer becomes root, passkey removed)", false, short(error));
  }

  // 4b. The old passkey is refused: as root signer for a user operation, and for sign-in.
  {
    passkey.lost = false; // pretend an attacker found the old passkey
    const oldPasskeyAccount = await createKernelAccount(publicClient, { plugins: { sudo: passkeyValidator }, ...KERNEL, address });
    try {
      await send("old passkey op", oldPasskeyAccount, [{ to: funder.account.address, value: 1n }]);
      record("4b old passkey refused for payments", false, "old passkey could still send a user operation");
    } catch (error) {
      record("4b old passkey refused for payments", true, short(error));
    }
    const { message } = await signInMessage(address);
    const signature = await oldPasskeyAccount.signMessage({ message });
    const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
    record("4b old passkey refused for sign-in", proven?.toLowerCase() !== address.toLowerCase(), `backend provenSignInAddress: ${proven ?? "null"}`);
    const [x] = await publicClient.readContract({
      address: passkeyValidator.address,
      abi: [{ type: "function", name: "webAuthnValidatorStorage", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] }],
      functionName: "webAuthnValidatorStorage",
      args: [address],
    });
    record("4b passkey storage cleared", x === 0n, `validator key x for account = ${x === 0n ? "0 (cleared)" : "still set"}`);
  }

  // 4c. After recovery the root signer works alone (root mode), and sign-in still works.
  {
    const emailRootAccount = await createKernelAccount(publicClient, { plugins: { sudo: emailValidator }, ...KERNEL, address });
    try {
      const r = await send("root op", emailRootAccount, [{ to: funder.account.address, value: 1n }]);
      record("4c new root works", true, `tx ${r.tx}, gas ${r.gasCostEth} ETH`);
    } catch (error) {
      record("4c new root works", false, short(error));
    }
    const { message, nonce } = await signInMessage(address);
    const signature = await emailRootAccount.signMessage({ message });
    const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
    record("4c sign-in after recovery", proven?.toLowerCase() === address.toLowerCase(), `backend provenSignInAddress: ${proven ?? "null"}; staging: ${await stagingVerify(address, message, signature, nonce)}`);

    // 5. A new passkey can be added again by the recovered root (the "back to passkey" path).
    const newPasskey = newSoftPasskey();
    const newPasskeyValidator = await toPasskeyValidator(publicClient, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      webAuthnKey: webAuthnKeyFor(newPasskey) as any,
      entryPoint: ENTRY_POINT,
      kernelVersion: "0.3.1",
      validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
    });
    const withNewPasskey = await createKernelAccount(publicClient, { plugins: { sudo: emailValidator, regular: newPasskeyValidator }, ...KERNEL, address });
    try {
      const installed = await send("install new passkey", emailRootAccount, await installCalls(address, newPasskeyValidator));
      const r = await send("new passkey pays", withNewPasskey, [{ to: funder.account.address, value: 1n }]);
      record("5 new passkey added after recovery", true, `installed by the new root, tx ${installed.tx}; new passkey then signed alone, tx ${r.tx}, gas ${r.gasCostEth} ETH`);
    } catch (error) {
      record("5 new passkey added after recovery", false, short(error));
    }

    // Return what is left to the funder.
    try {
      const left = await publicClient.getBalance({ address });
      if (left > parseEther("0.0003")) {
        await send("refund", emailRootAccount, [{ to: funder.account.address, value: left - parseEther("0.0003") }]);
      }
    } catch {
      // Best effort only.
    }
  }

  console.log(JSON.stringify(results, null, 2));
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

/** Offline: the software passkey's assertions pass the backend's own WebAuthn check. */
function selfTest() {
  const passkey = newSoftPasskey();
  const hash = keccak256(randomBytes(32));
  const assertion = decodeAssertion(webAuthnSign(passkey, hash, 84532));
  const key = toPublicKey(passkey.pubX.toString(16).padStart(64, "0"), passkey.pubY.toString(16).padStart(64, "0"));
  const ok = !!assertion && !!key && assertionVerifies(assertion, key);
  record("self-test soft passkey", ok, ok ? "assertion verifies with the backend's P-256 check" : "assertion does NOT verify");
  if (!ok) process.exit(1);
}

selfTest();
if (process.env.SPIKE_SELFTEST) process.exit(0);
main().catch((error) => {
  record("spike aborted", false, short(error));
  console.log(JSON.stringify(results, null, 2));
  process.exit(1);
});
