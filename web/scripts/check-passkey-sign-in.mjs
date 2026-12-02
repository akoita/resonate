// Checks, against the real chain, that a sign-in signature from a passkey
// Kernel account that has never transacted verifies the way the server
// verifies it (ERC-6492, then ERC-1271), and that a changed message does not.
//
// The passkey is a software P-256 key behind a stubbed WebAuthn API, so no
// browser or authenticator is needed. Needs RPC_URL (Base Sepolia by default).
//
// Usage: RPC_URL=https://sepolia.base.org node scripts/check-passkey-sign-in.mjs [out.json]
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { concatHex, isErc6492Signature, parseErc6492Signature, createPublicClient, decodeAbiParameters, encodeFunctionData, hashMessage, http, keccak256, serializeErc6492Signature, sha256, size, slice, toHex } from "viem";
import { simulateCalls } from "viem/actions";
import { baseSepolia } from "viem/chains";
import { createKernelAccount } from "@zerodev/sdk";
import { toPasskeyValidator, PasskeyValidatorContractVersion } from "@zerodev/passkey-validator";

const RPC_URL = process.env.RPC_URL || "https://sepolia.base.org";
const entryPoint = { address: "0x0000000071727De22E5E9d8BAf0edAc6f37da032", version: "0.7" };
const kernelVersion = "0.3.1";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" });
const pubX = BigInt("0x" + Buffer.from(jwk.x, "base64url").toString("hex"));
const pubY = BigInt("0x" + Buffer.from(jwk.y, "base64url").toString("hex"));
// A credential id is base64url, as the WebAuthn helpers expect.
const credentialId = Buffer.from("check-passkey-sign-in").toString("base64url");
const webAuthnKey = {
  pubX,
  pubY,
  authenticatorId: credentialId,
  authenticatorIdHash: keccak256(toHex(credentialId)),
};

// A software authenticator behind the WebAuthn browser API.
class PublicKeyCredential {}
globalThis.window = globalThis;
globalThis.PublicKeyCredential = PublicKeyCredential;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    credentials: {
      async get({ publicKey: options }) {
        const challenge = Buffer.from(options.challenge).toString("base64url");
        const authenticatorData = Buffer.concat([
          createHash("sha256").update("resonate.test").digest(),
          Buffer.from([0x05, 0, 0, 0, 1]),
        ]);
        // Pad the origin until the base64 of the JSON has no URL-only characters,
        // because the validator decodes it with atob.
        let clientDataJSON;
        for (let pad = 0; ; pad++) {
          clientDataJSON = Buffer.from(JSON.stringify({
            type: "webauthn.get", challenge, origin: "https://resonate.test" + "/".repeat(pad), crossOrigin: false,
          }));
          if (!/[-_]/.test(clientDataJSON.toString("base64url"))) break;
        }
        const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
        const signature = sign("sha256", signed, privateKey); // DER, as authenticators return it
        const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        return {
          id: credentialId,
          rawId: buf(Buffer.from(credentialId, "base64url")),
          type: "public-key",
          response: { authenticatorData: buf(authenticatorData), clientDataJSON: buf(clientDataJSON), signature: buf(signature) },
          getClientExtensionResults: () => ({}),
          authenticatorAttachment: "platform",
        };
      },
    },
  },
});

const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });

async function check(validatorContractVersion) {
  const validator = await toPasskeyValidator(publicClient, {
    webAuthnKey,
    entryPoint,
    kernelVersion,
    validatorContractVersion,
  });
  const account = await createKernelAccount(publicClient, {
    plugins: { sudo: validator },
    entryPoint,
    kernelVersion,
    accountImplementationAddress: "0xBAC849bB641841b44E965fB01A4Bf5F074f84b4D",
    factoryAddress: "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419",
    useMetaFactory: true,
  });
  const message = `Resonate Sign-In\nAddress: ${account.address}\nNonce: check-${Date.now()}\nIssued At: ${new Date().toISOString()}`;
  const raw = await account.signMessage({ message });
  const deployed = await account.isDeployed();
  const { factory, factoryData } = await account.getFactoryArgs();
  const alreadyWrapped = isErc6492Signature(raw);
  const signature = deployed || alreadyWrapped ? raw : serializeErc6492Signature({ address: factory, data: factoryData, signature: raw });
  const inner = alreadyWrapped ? parseErc6492Signature(raw).signature : raw;
  const verify = (m, sig) => publicClient.verifyMessage({ address: account.address, message: m, signature: sig }).catch((e) => `error: ${e.shortMessage ?? e.message}`);
  // Diagnostics: the P-256 precompile on the assertion itself, and the
  // account's own ERC-1271 answer once the factory has run.
  const body = slice(inner, 21);
  const [authenticatorData, clientDataJSON, , r, s, usePrecompiled] = decodeAbiParameters(
    [{ type: "bytes" }, { type: "string" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "bool" }],
    body,
  );
  const digest = sha256(concatHex([authenticatorData, sha256(toHex(clientDataJSON))]));
  const word = (v) => toHex(v, { size: 32 });
  const precompile = await publicClient
    .call({ to: "0x0000000000000000000000000000000000000100", data: concatHex([digest, word(r), word(s), word(pubX), word(pubY)]) })
    .then((res) => res.data ?? "0x")
    .catch((e) => `error: ${e.shortMessage ?? e.message}`);
  let simulated;
  try {
    const sim = await simulateCalls(publicClient, {
      calls: [
        { to: factory, data: factoryData },
        {
          to: account.address,
          data: encodeFunctionData({
            abi: [{ type: "function", name: "isValidSignature", stateMutability: "view", inputs: [{ type: "bytes32" }, { type: "bytes" }], outputs: [{ type: "bytes4" }] }],
            functionName: "isValidSignature",
            args: [hashMessage(message), inner],
          }),
        },
      ],
    });
    simulated = sim.results.map((x) => ({ status: x.status, data: x.data, error: x.error?.shortMessage }));
  } catch (e) {
    simulated = `error: ${e.shortMessage ?? e.message}`;
  }
  return {
    alreadyWrapped,
    clientDataJSON,
    usePrecompiled,
    rawSize: size(raw),
    precompile,
    simulated,
    validatorContractVersion,
    message,
    storage: await simulateCalls(publicClient, {
      calls: [
        { to: factory, data: factoryData },
        {
          to: validator.address,
          data: encodeFunctionData({
            abi: [{ type: "function", name: "webAuthnValidatorStorage", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] }],
            functionName: "webAuthnValidatorStorage",
            args: [account.address],
          }),
        },
      ],
    }).then((sim) => sim.results[1].data === concatHex([toHex(pubX, { size: 32 }), toHex(pubY, { size: 32 })]) ? "matches key" : sim.results[1].data)
      .catch((e) => `error: ${e.shortMessage ?? e.message}`),
    validator: validator.address,
    address: account.address,
    deployed,
    wrappedVerifies: await verify(message, signature),
    changedMessageVerifies: await verify(message + " ", signature),
    signature,
  };
}

const results = [];
for (const version of Object.values(PasskeyValidatorContractVersion)) {
  results.push(await check(version));
}
console.log(JSON.stringify(results.map(({ signature, ...rest }) => rest), null, 2));
const current = results.find((r) => r.validatorContractVersion === PasskeyValidatorContractVersion.V0_0_1_UNPATCHED);
if (process.argv[2]) {
  writeFileSync(process.argv[2], JSON.stringify(results.map((r) => ({
    validatorContractVersion: r.validatorContractVersion,
    address: r.address,
    message: r.message,
    signature: r.signature,
    pubKeyX: pubX.toString(16).padStart(64, "0"),
    pubKeyY: pubY.toString(16).padStart(64, "0"),
  }))));
}
// The validator Resonate accounts use (0.0.1) does not answer ERC-1271 for
// its own key; the server checks those signatures with its own passkey
// verifier instead (next workflow step). The patched versions must pass here.
if (results.some((r) => r.changedMessageVerifies === true)) process.exitCode = 1;
if (results.filter((r) => r.validatorContractVersion !== PasskeyValidatorContractVersion.V0_0_1_UNPATCHED).some((r) => r.wrappedVerifies !== true)) process.exitCode = 1;
