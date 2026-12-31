import {
  defineChain,
  type Chain,
} from "viem";
import { base, baseSepolia } from "viem/chains";

const X402_RPC_URL = process.env.NEXT_PUBLIC_X402_RPC_URL;

export function getX402Chain(chainId: number): Chain {
  const rpcUrl = X402_RPC_URL;
  if (chainId === baseSepolia.id) {
    return rpcUrl
      ? { ...baseSepolia, rpcUrls: withRpcUrl(baseSepolia, rpcUrl) }
      : baseSepolia;
  }
  if (chainId === base.id) {
    return rpcUrl
      ? { ...base, rpcUrls: withRpcUrl(base, rpcUrl) }
      : base;
  }

  if (!rpcUrl) {
    throw new Error(
      `x402 is configured for chain ${chainId}. Set NEXT_PUBLIC_X402_RPC_URL so Resonate can add or switch to that network.`,
    );
  }

  return defineChain({
    id: chainId,
    name: `x402 chain ${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: {
      default: { http: [rpcUrl] },
      public: { http: [rpcUrl] },
    },
  });
}

export function getX402ChainName(chainId: number | null | undefined): string {
  if (!chainId) return "the configured x402 network";
  if (chainId === baseSepolia.id) return "Base Sepolia";
  if (chainId === base.id) return "Base";
  return `chain ${chainId}`;
}

function withRpcUrl(chain: Chain, rpcUrl: string): Chain["rpcUrls"] {
  return {
    ...chain.rpcUrls,
    default: { ...chain.rpcUrls.default, http: [rpcUrl] },
    public: { ...chain.rpcUrls.public, http: [rpcUrl] },
  };
}
