/**
 * Sign-in address proof — Unit Test
 *
 * Which passkey key controls an account is proven from the chain; that check
 * has its own spec (kernel_passkey_signature.spec.ts).
 */

import { privateKeyToAccount } from "viem/accounts";
import { provenSignInAddress } from "../modules/auth/wallet_signature_check";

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
