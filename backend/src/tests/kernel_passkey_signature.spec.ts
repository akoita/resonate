/**
 * Kernel passkey signature check — Unit Test
 *
 * The fixture is a real sign-in signature made by `@zerodev/sdk` with the
 * passkey validator Resonate accounts use, from a software P-256 key, for an
 * account that is not deployed (so it carries an ERC-6492 wrapper). The chain
 * is a stub; `web/scripts/check-passkey-sign-in.mjs` runs the same check
 * against Base Sepolia.
 */

import { encodeAbiParameters, type Hex } from "viem";
import { provenKernelPasskey, verifyKernelPasskeySignature } from "../modules/auth/kernel_passkey_signature";
import { provenSignInAddress } from "../modules/auth/wallet_signature_check";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "kernel-passkey-sign-in.json"), "utf8")) as {
  chainId: number;
  address: string;
  message: string;
  signature: string;
  pubKeyX: string;
  pubKeyY: string;
};

const address = fixture.address as `0x${string}`;
const signature = fixture.signature as Hex;

function chain(overrides: Partial<Record<"code" | "created", Hex>> = {}) {
  return {
    getChainId: jest.fn().mockResolvedValue(fixture.chainId),
    getCode: jest.fn().mockResolvedValue(overrides.code ?? "0x"),
    // The factory call in the wrapper, simulated: it returns the address it creates.
    call: jest.fn().mockResolvedValue({
      data: overrides.created ?? encodeAbiParameters([{ type: "address" }], [address]),
    }),
    readContract: jest.fn(),
    // ERC-1271 through the validator this account uses refuses its own key.
    verifyMessage: jest.fn().mockResolvedValue(false),
  } as any;
}

describe("verifyKernelPasskeySignature", () => {
  it("accepts the account's own passkey signature over this message", async () => {
    await expect(
      verifyKernelPasskeySignature(chain(), { address, message: fixture.message, signature }),
    ).resolves.toBe(true);
  });

  it("names the key the chain says controls the account, never one from the request", async () => {
    await expect(provenKernelPasskey(chain(), { address, message: fixture.message, signature })).resolves.toEqual({
      x: fixture.pubKeyX.toLowerCase(),
      y: fixture.pubKeyY.toLowerCase(),
    });
    await expect(
      provenKernelPasskey(chain(), { address, message: `${fixture.message} `, signature }),
    ).resolves.toBeNull();
  });

  it("refuses the same signature for another message", async () => {
    await expect(
      verifyKernelPasskeySignature(chain(), { address, message: `${fixture.message} `, signature }),
    ).resolves.toBe(false);
  });

  it("refuses it for another address, even when the factory is made to answer that address", async () => {
    const other = "0x2FfF84697f14374B8Ba902044c76425083A1bF83";
    await expect(
      verifyKernelPasskeySignature(chain({ created: encodeAbiParameters([{ type: "address" }], [other]) }), {
        address: other,
        message: fixture.message.replace(address, other),
        signature,
      }),
    ).resolves.toBe(false);
  });

  it("refuses it when the factory call does not create the claimed address", async () => {
    const created = encodeAbiParameters([{ type: "address" }], ["0x2FfF84697f14374B8Ba902044c76425083A1bF83"]);
    await expect(
      verifyKernelPasskeySignature(chain({ created }), { address, message: fixture.message, signature }),
    ).resolves.toBe(false);
  });

  it("refuses it on another chain", async () => {
    const client = chain();
    client.getChainId.mockResolvedValue(8453);
    await expect(verifyKernelPasskeySignature(client, { address, message: fixture.message, signature })).resolves.toBe(false);
  });

  it("for a deployed account, trusts only the key its root passkey validator holds", async () => {
    const { parseErc6492Signature } = jest.requireActual("viem");
    const inner = parseErc6492Signature(signature).signature as Hex;
    const validatorId = inner.slice(0, 44).toLowerCase();

    const deployed = chain({ code: "0x6080" });
    deployed.readContract.mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === "rootValidator" ? validatorId : [BigInt(`0x${fixture.pubKeyX}`), BigInt(`0x${fixture.pubKeyY}`)],
    );
    await expect(verifyKernelPasskeySignature(deployed, { address, message: fixture.message, signature: inner })).resolves.toBe(true);

    const otherKey = chain({ code: "0x6080" });
    otherKey.readContract.mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === "rootValidator" ? validatorId : [1n, 2n],
    );
    await expect(verifyKernelPasskeySignature(otherKey, { address, message: fixture.message, signature: inner })).resolves.toBe(false);

    const otherRoot = chain({ code: "0x6080" });
    otherRoot.readContract.mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === "rootValidator"
        ? "0x01aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        : [BigInt(`0x${fixture.pubKeyX}`), BigInt(`0x${fixture.pubKeyY}`)],
    );
    await expect(verifyKernelPasskeySignature(otherRoot, { address, message: fixture.message, signature: inner })).resolves.toBe(false);
  });

  it("refuses a signature naming a validator that is not a known passkey validator", async () => {
    const { parseErc6492Signature } = jest.requireActual("viem");
    const inner = parseErc6492Signature(signature).signature as string;
    const forged = (`0x01${"ab".repeat(20)}` + inner.slice(44)) as Hex;
    const deployed = chain({ code: "0x6080" });
    deployed.readContract.mockResolvedValue("0x01" + "ab".repeat(20));
    await expect(verifyKernelPasskeySignature(deployed, { address, message: fixture.message, signature: forged })).resolves.toBe(false);
    expect(deployed.readContract).not.toHaveBeenCalled();
  });

  it("never throws on garbage", async () => {
    await expect(verifyKernelPasskeySignature(chain(), { address, message: "x", signature: "0x1234" })).resolves.toBe(false);
  });
});

describe("provenSignInAddress with a passkey account", () => {
  it("signs the account in when ERC-1271 refuses but the passkey check proves it", async () => {
    await expect(provenSignInAddress(chain(), { address, message: fixture.message, signature })).resolves.toBe(
      address.toLowerCase(),
    );
  });
});
