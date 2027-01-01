import type { Hex } from "viem";
import { loadWalletTools } from "./walletOnDemand";

/** The parts of a smart account this needs; a Kernel account has all of them. */
export type SigningAccount = {
  signMessage: (input: { message: string }) => Promise<Hex>;
  isDeployed?: () => Promise<boolean>;
  getFactoryArgs?: () => Promise<{ factory?: Hex; factoryData?: Hex }>;
};

/**
 * Sign `message` so the server can verify it whether or not the smart account
 * exists on chain yet.
 *
 * A deployed account answers ERC-1271 itself. One that has never transacted
 * has no code, so its signature is wrapped in ERC-6492 with the factory call
 * that would create it; the verifier simulates that deployment, then asks the
 * account. The Kernel SDK already wraps a not-yet-deployed account's
 * signature; this only adds the wrapper when an account did not. A plain
 * signature is returned when the account cannot say how it would be deployed.
 */
export async function signVerifiableMessage(account: SigningAccount, message: string): Promise<Hex> {
  const { isErc6492Signature, serializeErc6492Signature } = await loadWalletTools();
  const signature = await account.signMessage({ message });
  if (isErc6492Signature(signature)) return signature;
  if (!account.isDeployed || !account.getFactoryArgs) return signature;
  if (await account.isDeployed()) return signature;
  const { factory, factoryData } = await account.getFactoryArgs();
  if (!factory || !factoryData) return signature;
  return serializeErc6492Signature({ address: factory, data: factoryData, signature });
}
