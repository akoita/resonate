"use client";

import { useZeroDev } from "../components/auth/ZeroDevProviderClient";
import { getPublicClient } from "../lib/publicClient";

/**
 * `useZeroDev` plus the chain reader, for screens that read or write the chain.
 * It brings the wallet library into the page: use `useZeroDev` for the chain id alone.
 */
export function useWalletClient() {
  return { ...useZeroDev(), publicClient: getPublicClient() };
}
