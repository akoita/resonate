/**
 * Throwaway check for #2877: can a passkey be added as a second sign-in method
 * to an account whose main key is an email signer, then sign in and pay alone,
 * and be removed again by the main key?
 *
 * The email signer is a plain secp256k1 key standing in for the provider-held
 * key; the passkey is a software P-256 authenticator. Base Sepolia only. Never
 * use this code for real keys.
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
import { generatePrivateKey, privateKeyToAccount, toAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createKernelAccount, createKernelAccountClient, KernelV3_1AccountAbi } from "@zerodev/sdk";
import { signerToEcdsaValidator } from "@zerodev/ecdsa-validator";
import { PasskeyValidatorContractVersion, toPasskeyValidator } from "@zerodev/passkey-validator";
import { findQuoteIndices, isRIP7212SupportedNetwork } from "@zerodev/webauthn-key";
import { provenSignInAddress } from "./vendor/auth/wallet_signature_check";
import { provenKernelPasskey } from "./vendor/auth/kernel_passkey_signature";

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

/** `execute(bytes32,bytes)`, the selector the SDK's user operations call. */
const EXECUTE_SELECTOR = "0xe9ae5c53";
const MODULE_TYPE_VALIDATOR = 1n;

/**
 * The self-call that installs `validator` as a secondary validator allowed to
 * run `execute`: Kernel 3.1 `installModule(1, validator, hook ++ abi(validatorData, hookData, selector))`.
 * Kernel picks the validation nonce itself.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function installCalls(account: Address, validator: any): Promise<{ to: Address; data: Hex }[]> {
  const initData = concatHex([
    zeroAddress,
    encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }], [(await validator.getEnableData(account)) as Hex, "0x", EXECUTE_SELECTOR]),
  ]);
  return [
    {
      to: account,
      data: encodeFunctionData({ abi: KernelV3_1AccountAbi, functionName: "installModule", args: [MODULE_TYPE_VALIDATOR, validator.address as Address, initData] }),
    },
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


async function main() {
  const chainId = await publicClient.getChainId();
  if (chainId !== 84532) throw new Error(`refusing to run on chain ${chainId}`);
  const funder = createWalletClient({ account: privateKeyToAccount(FUNDER_KEY), chain: baseSepolia, transport: http(RPC_URL) });

  // 0. An email account: the (stand-in) email signer is the main key. Not deployed yet.
  const emailSigner = privateKeyToAccount(generatePrivateKey());
  const emailValidator = await signerToEcdsaValidator(publicClient, { signer: emailSigner, entryPoint: ENTRY_POINT, kernelVersion: "0.3.1" });
  const emailAccount = await createKernelAccount(publicClient, { plugins: { sudo: emailValidator }, ...KERNEL });
  const address = emailAccount.address;
  record("0 account", true, `email account ${address}, not deployed`);
  const fundTx = await funder.sendTransaction({ to: address, value: parseEther("0.002") });
  await publicClient.waitForTransactionReceipt({ hash: fundTx });

  for (const version of [PasskeyValidatorContractVersion.V0_0_3_PATCHED, PasskeyValidatorContractVersion.V0_0_1_UNPATCHED]) {
    const tag = `validator ${version}`;
    const passkey = newSoftPasskey();
    const passkeyValidator = await toPasskeyValidator(publicClient, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      webAuthnKey: webAuthnKeyFor(passkey) as any,
      entryPoint: ENTRY_POINT,
      kernelVersion: "0.3.1",
      validatorContractVersion: version,
    });

    // 1. The email signer approves the install with one user operation (the first one also deploys the account).
    try {
      const r = await send("install", emailAccount, await installCalls(address, passkeyValidator));
      record(`1 install passkey (${tag})`, true, `passkey validator ${passkeyValidator.address} installed by the main key, tx ${r.tx}, gas ${r.gasCostEth} ETH`);
    } catch (error) {
      record(`1 install passkey (${tag})`, false, short(error));
      continue;
    }

    // 2. A browser that holds only the passkey: the main key is known by its address alone and can never sign.
    const absent = toAccount({
      address: emailSigner.address,
      signMessage: async () => { throw new Error("main key is not here"); },
      signTransaction: async () => { throw new Error("main key is not here"); },
      signTypedData: async () => { throw new Error("main key is not here"); },
    });
    let withPasskey;
    try {
      const sudoStub = await signerToEcdsaValidator(publicClient, { signer: absent, entryPoint: ENTRY_POINT, kernelVersion: "0.3.1" });
      withPasskey = await createKernelAccount(publicClient, { plugins: { sudo: sudoStub, regular: passkeyValidator }, ...KERNEL, address });
      record(`2 build account from passkey + main key address (${tag})`, withPasskey.address === address, `address ${withPasskey.address}`);
    } catch (error) {
      record(`2 build account from passkey + main key address (${tag})`, false, short(error));
      continue;
    }
    try {
      const { message, nonce } = await signInMessage(address);
      const signature = await withPasskey.signMessage({ message });
      const erc1271 = await publicClient.verifyMessage({ address, message, signature }).catch((e: unknown) => `threw: ${short(e)}`);
      const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
      record(`2 sign in with passkey (${tag})`, proven?.toLowerCase() === address.toLowerCase(), `sig prefix ${signature.slice(0, 44)}; ERC-1271 on chain: ${String(erc1271)}; backend provenSignInAddress: ${proven ?? "null"}; staging: ${await stagingVerify(address, message, signature, nonce)}`);
    } catch (error) {
      record(`2 sign in with passkey (${tag})`, false, short(error));
    }

    // 3. Pay with the passkey alone.
    try {
      const r = await send("pay", withPasskey, [{ to: funder.account.address, value: 1n }]);
      record(`3 pay with passkey alone (${tag})`, true, `tx ${r.tx}, gas ${r.gasCostEth} ETH`);
    } catch (error) {
      record(`3 pay with passkey alone (${tag})`, false, short(error));
    }

    // 4. The main key removes the passkey; the passkey is refused afterwards.
    const passkeyId = concatHex(["0x01", pad(passkeyValidator.address, { size: 20, dir: "right" })]);
    try {
      const r = await send("remove", emailAccount, [
        { to: address, data: encodeFunctionData({ abi: KernelV3_1AccountAbi, functionName: "uninstallValidation", args: [passkeyId, "0x", "0x"] }) },
      ]);
      const [x] = await publicClient.readContract({
        address: passkeyValidator.address,
        abi: [{ type: "function", name: "webAuthnValidatorStorage", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] }],
        functionName: "webAuthnValidatorStorage",
        args: [address],
      });
      const { message } = await signInMessage(address);
      const signature = await withPasskey.signMessage({ message });
      const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
      let paid = "refused";
      try {
        await send("old passkey op", withPasskey, [{ to: funder.account.address, value: 1n }]);
        paid = "STILL WORKS";
      } catch {
        // expected
      }
      record(`4 remove passkey (${tag})`, x === 0n && proven?.toLowerCase() !== address.toLowerCase() && paid === "refused", `tx ${r.tx}; key cleared: ${x === 0n}; sign-in after removal: ${proven ?? "null"}; payment after removal: ${paid}`);
    } catch (error) {
      record(`4 remove passkey (${tag})`, false, short(error));
    }
  }

  // The main key still signs in and gets the rest back to the funder.
  try {
    const { message } = await signInMessage(address);
    const signature = await emailAccount.signMessage({ message });
    const proven = await provenSignInAddress(publicClient as never, { address, message, signature });
    record("5 main key still signs in", proven?.toLowerCase() === address.toLowerCase(), `backend provenSignInAddress: ${proven ?? "null"}`);
    const left = await publicClient.getBalance({ address });
    if (left > parseEther("0.0003")) await send("refund", emailAccount, [{ to: funder.account.address, value: left - parseEther("0.0003") }]);
  } catch (error) {
    record("5 main key still signs in", false, short(error));
  }

  console.log(JSON.stringify(results, null, 2));
  const tail = results.slice(8).map((r) => `[${r.ok ? "ok" : "FAIL"}] ${r.step}: ${r.detail}`);
  if (tail.length) console.log(`::warning title=later steps::${tail.join(" || ").replace(/\n/g, " ")}`);
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

main().catch((error) => {
  record("check aborted", false, short(error));
  console.log(JSON.stringify(results, null, 2));
  process.exit(1);
});
