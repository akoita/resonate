import { describe, expect, it, vi } from "vitest";
import { isErc6492Signature, parseErc6492Signature } from "viem";
import { signVerifiableMessage } from "./verifiableSignature";

const plain = "0x01aabbcc" as const;
const factory = "0xd703aaE79538628d27099B8c4f621bE4CCd142d5" as const;

describe("signVerifiableMessage", () => {
  it("wraps a not-yet-deployed account's signature in ERC-6492", async () => {
    const signature = await signVerifiableMessage(
      {
        signMessage: vi.fn().mockResolvedValue(plain),
        isDeployed: vi.fn().mockResolvedValue(false),
        getFactoryArgs: vi.fn().mockResolvedValue({ factory, factoryData: "0xdeadbeef" }),
      },
      "hello",
    );
    expect(isErc6492Signature(signature)).toBe(true);
    expect(parseErc6492Signature(signature)).toMatchObject({ signature: plain, data: "0xdeadbeef" });
  });

  it("leaves a deployed account's signature as it is", async () => {
    const getFactoryArgs = vi.fn();
    const signature = await signVerifiableMessage(
      { signMessage: vi.fn().mockResolvedValue(plain), isDeployed: vi.fn().mockResolvedValue(true), getFactoryArgs },
      "hello",
    );
    expect(signature).toBe(plain);
    expect(getFactoryArgs).not.toHaveBeenCalled();
  });

  it("does not wrap a signature the SDK already wrapped", async () => {
    const isDeployed = vi.fn();
    const wrapped = await signVerifiableMessage(
      {
        signMessage: vi.fn().mockResolvedValue(plain),
        isDeployed: vi.fn().mockResolvedValue(false),
        getFactoryArgs: vi.fn().mockResolvedValue({ factory, factoryData: "0xdeadbeef" }),
      },
      "hello",
    );
    const again = await signVerifiableMessage(
      { signMessage: vi.fn().mockResolvedValue(wrapped), isDeployed, getFactoryArgs: vi.fn() },
      "hello",
    );
    expect(again).toBe(wrapped);
    expect(isDeployed).not.toHaveBeenCalled();
  });

  it("returns a plain signature for an account that cannot describe its deployment", async () => {
    await expect(signVerifiableMessage({ signMessage: vi.fn().mockResolvedValue(plain) }, "hello")).resolves.toBe(plain);
  });
});
