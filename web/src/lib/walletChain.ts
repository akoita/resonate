/**
 * The chain wallets live on, from NEXT_PUBLIC_CHAIN_ID: local (31337), Base
 * Sepolia (84532), and Sepolia for anything else. Same choice as
 * `getChainConfig` in publicClient.ts, without the wallet library.
 */
export function walletChainId(configured: string | undefined): number {
  if (configured === "31337") return 31337;
  if (configured === "84532") return 84532;
  return 11155111;
}

export const WALLET_CHAIN_ID = walletChainId(process.env.NEXT_PUBLIC_CHAIN_ID);
