/**
 * Passkey key proof for sign-in — Unit Test
 *
 * Builds real P-256 WebAuthn assertions in the layouts the ZeroDev Kernel
 * passkey validator produces, and checks that only the key that made one is
 * accepted.
 */

import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { concatHex, decodeAbiParameters, encodeAbiParameters, serializeErc6492Signature, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { passkeySignedWith } from "../modules/auth/passkey_signature";
import { provenSignInAddress } from "../modules/auth/wallet_signature_check";

function makePasskey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  return {
    privateKey,
    pubKeyX: Buffer.from(jwk.x, "base64url").toString("hex"),
    pubKeyY: Buffer.from(jwk.y, "base64url").toString("hex"),
  };
}

function assertion(passkey: ReturnType<typeof makePasskey>, challenge = "c2lnbi1pbg") {
  const authenticatorData = Buffer.concat([createHash("sha256").update("resonate.test").digest(), Buffer.from([0x05, 0, 0, 0, 1])]);
  const clientDataJSON = JSON.stringify({ type: "webauthn.get", challenge, origin: "https://resonate.test" });
  const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
  const raw = sign("sha256", signed, { key: passkey.privateKey, dsaEncoding: "ieee-p1363" });
  return encodeAbiParameters(
    [
      { name: "authenticatorData", type: "bytes" },
      { name: "clientDataJSON", type: "string" },
      { name: "responseTypeLocation", type: "uint256" },
      { name: "r", type: "uint256" },
      { name: "s", type: "uint256" },
      { name: "usePrecompiled", type: "bool" },
    ],
    [toHex(authenticatorData), clientDataJSON, 1n, BigInt(toHex(raw.subarray(0, 32))), BigInt(toHex(raw.subarray(32))), false],
  );
}

const VALIDATOR_ID: Hex = "0x01bA45a2BFb8De3D24cA9D7F1B551E14dFF5d690Fd";

describe("passkeySignedWith", () => {
  const passkey = makePasskey();
  const other = makePasskey();

  it("accepts an assertion made by the claimed key, with the validator prefix", () => {
    const signature = concatHex([VALIDATOR_ID, assertion(passkey)]);
    expect(passkeySignedWith(signature, passkey.pubKeyX, passkey.pubKeyY)).toBe(true);
  });

  it("accepts a bare assertion and one wrapped in ERC-6492", () => {
    const bare = assertion(passkey);
    expect(passkeySignedWith(bare, passkey.pubKeyX, passkey.pubKeyY)).toBe(true);
    const wrapped = serializeErc6492Signature({
      address: "0xd703aaE79538628d27099B8c4f621bE4CCd142d5",
      data: "0xdeadbeef",
      signature: concatHex([VALIDATOR_ID, bare]),
    });
    expect(passkeySignedWith(wrapped, passkey.pubKeyX, passkey.pubKeyY)).toBe(true);
  });

  it("refuses an assertion made by another key", () => {
    const signature = concatHex([VALIDATOR_ID, assertion(other)]);
    expect(passkeySignedWith(signature, passkey.pubKeyX, passkey.pubKeyY)).toBe(false);
  });

  it("refuses a tampered assertion", () => {
    const params = [
      { name: "authenticatorData", type: "bytes" },
      { name: "clientDataJSON", type: "string" },
      { name: "responseTypeLocation", type: "uint256" },
      { name: "r", type: "uint256" },
      { name: "s", type: "uint256" },
      { name: "usePrecompiled", type: "bool" },
    ] as const;
    const decoded = decodeAbiParameters(params, assertion(passkey));
    const tampered = encodeAbiParameters(params, [
      decoded[0],
      decoded[1].replace("c2lnbi1pbg", "b3RoZXI"),
      decoded[2],
      decoded[3],
      decoded[4],
      decoded[5],
    ]);
    expect(passkeySignedWith(tampered, passkey.pubKeyX, passkey.pubKeyY)).toBe(false);
  });

  it("refuses missing or malformed keys and non-passkey signatures", () => {
    const signature = assertion(passkey);
    expect(passkeySignedWith(signature, undefined, undefined)).toBe(false);
    expect(passkeySignedWith(signature, "zz", passkey.pubKeyY)).toBe(false);
    expect(passkeySignedWith(signature, "1".repeat(64), "2".repeat(64))).toBe(false);
    expect(passkeySignedWith("0x1234", passkey.pubKeyX, passkey.pubKeyY)).toBe(false);
    expect(passkeySignedWith("not hex", passkey.pubKeyX, passkey.pubKeyY)).toBe(false);
  });
});

describe("provenSignInAddress", () => {
  const wallet = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
  const message = "Resonate Sign-In\nAddress: 0xabc\nNonce: n-1";
  const client = (verifies: boolean | Error) =>
    ({
      getChainId: jest.fn().mockResolvedValue(84532),
      verifyMessage: verifies instanceof Error ? jest.fn().mockRejectedValue(verifies) : jest.fn().mockResolvedValue(verifies),
    }) as any;

  it("proves a plain wallet from its own signature, without an on-chain call", async () => {
    const signature = await wallet.signMessage({ message });
    const publicClient = client(false);
    await expect(provenSignInAddress(publicClient, { address: wallet.address, message, signature })).resolves.toBe(
      wallet.address.toLowerCase(),
    );
    expect(publicClient.verifyMessage).not.toHaveBeenCalled();
  });

  it("proves a smart account only when the account check says yes", async () => {
    const address = "0x1111111111111111111111111111111111111111";
    await expect(provenSignInAddress(client(true), { address, message, signature: "0xabcd" })).resolves.toBe(address);
    await expect(provenSignInAddress(client(false), { address, message, signature: "0xabcd" })).resolves.toBeNull();
    await expect(
      provenSignInAddress(client(new Error("execution reverted")), { address, message, signature: "0xabcd" }),
    ).resolves.toBeNull();
  });

  it("a wallet signature for another address proves the signer, never the claimed address", async () => {
    const signature = await wallet.signMessage({ message });
    await expect(
      provenSignInAddress(client(false), { address: "0x2222222222222222222222222222222222222222", message, signature }),
    ).resolves.toBe(wallet.address.toLowerCase());
  });
});
