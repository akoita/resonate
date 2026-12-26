import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { getAddress, type Chain } from "viem";
import { sepolia, foundry } from "viem/chains";

export const RESONATE_KERNEL_VERSION = "0.3.1" as const;
const LOCAL_ENTRY_POINT = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const CANONICAL_ENTRY_POINT_V07 = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";

export function assertAaKernelVersion(configured?: string): typeof RESONATE_KERNEL_VERSION {
  const version = configured || RESONATE_KERNEL_VERSION;
  if (version !== RESONATE_KERNEL_VERSION) {
    throw new Error(
      `AA_KERNEL_VERSION must be ${RESONATE_KERNEL_VERSION}; received ${version}`,
    );
  }
  return RESONATE_KERNEL_VERSION;
}

export function resolveAaChain(chainId: number, rpcUrl: string): Chain {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error(`AA_CHAIN_ID must be a positive safe integer; received ${chainId}`);
  }
  if (chainId === 31337) {
    return {
      ...foundry,
      rpcUrls: { default: { http: [rpcUrl] } },
    };
  }
  if (chainId === 11155111) {
    return {
      ...sepolia,
      rpcUrls: { default: { http: [rpcUrl] } },
    };
  }
  return {
    id: chainId,
    name: `AA custom chain ${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  };
}

export function resolveAaEntryPoint(chainId: number, configured?: string) {
  const knownDefault = chainId === 31337
    ? LOCAL_ENTRY_POINT
    : [11155111, 8453, 84532].includes(chainId)
      ? CANONICAL_ENTRY_POINT_V07
      : undefined;
  const address = configured || knownDefault;
  if (!address) {
    throw new Error(`AA_ENTRY_POINT is required for custom chain ${chainId}`);
  }
  return {
    address: getAddress(address),
    version: "0.7" as const,
  };
}

/**
 * KernelAccountService — checks the account-abstraction settings at boot.
 *
 * Accounts are created and used in the browser, with the person's own passkey
 * or wallet. The server holds no key that can act for an account, so nothing
 * here signs or sends a transaction: a wrong chain, EntryPoint or Kernel
 * version fails at startup instead of at the first request.
 */
@Injectable()
export class KernelAccountService {
  constructor(private readonly config: ConfigService) {
    const rpcUrl = this.config.get<string>("RPC_URL") || "http://localhost:8545";
    const chainId = Number(this.config.get<string>("AA_CHAIN_ID") || "11155111");
    resolveAaChain(chainId, rpcUrl);
    resolveAaEntryPoint(chainId, this.config.get<string>("AA_ENTRY_POINT"));
    assertAaKernelVersion(this.config.get<string>("AA_KERNEL_VERSION"));
  }
}
