import { createPublicClient, http, type PublicClient } from "viem";
import { baseSepolia, sepolia, foundry } from "viem/chains";
import { getBrowserSafeRpcUrl, getRpcUrl } from "./rpc";

/**
 * The app's one reader of the chain. This module brings the whole wallet
 * library with it, so nothing that every page loads may import it: pages that
 * need it on screen use `useWalletClient`, and the sign-in code, which every
 * page carries, asks for it with `loadPublicClient` when someone signs.
 */

/**
 * Get the chain configuration based on environment
 * - Local development: NEXT_PUBLIC_CHAIN_ID=31337 (Foundry/Anvil)
 * - Forked Sepolia: NEXT_PUBLIC_CHAIN_ID=11155111 + NEXT_PUBLIC_RPC_URL=http://localhost:8545
 * - Testnet: NEXT_PUBLIC_CHAIN_ID=11155111 or unset (Sepolia)
 * - x402 staging: NEXT_PUBLIC_CHAIN_ID=84532 (Base Sepolia)
 */
export function getChainConfig() {
    const chainId = process.env.NEXT_PUBLIC_CHAIN_ID;
    const rpcUrlOverride = process.env.NEXT_PUBLIC_RPC_URL;
    const rpcUrl = getRpcUrl();

    if (chainId === "31337") {
        return {
            chain: {
                ...foundry,
                rpcUrls: {
                    default: { http: [rpcUrl] },
                    public: { http: [rpcUrl] },
                },
            },
            bundlerUrl: "http://localhost:4337",
        };
    }

    if (chainId === "84532") {
        return {
            chain: {
                ...baseSepolia,
                rpcUrls: {
                    default: { http: [rpcUrl] },
                    public: { http: [rpcUrl] },
                },
            },
            bundlerUrl: undefined,
        };
    }

    // Forked Sepolia: Sepolia chain ID but local RPC
    if (rpcUrlOverride?.includes("localhost") || rpcUrlOverride?.includes("127.0.0.1")) {
        return {
            chain: {
                ...sepolia,
                rpcUrls: {
                    default: { http: [rpcUrlOverride] },
                    public: { http: [rpcUrlOverride] },
                },
            },
            bundlerUrl: undefined, // Use ZeroDev's hosted bundler
        };
    }

    // Default to Sepolia
    return {
        chain: sepolia,
        bundlerUrl: undefined, // Use ZeroDev's hosted bundler
    };
}

let client: PublicClient | null = null;

export function getPublicClient(): PublicClient {
    if (!client) {
        const { chain } = getChainConfig();
        const rpcUrl = getBrowserSafeRpcUrl();
        if (process.env.NODE_ENV === "development") {
            console.log(`[ZeroDev] Initializing public client for chain ${chain.id} at ${rpcUrl}`);
        }
        client = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;
    }
    return client;
}
