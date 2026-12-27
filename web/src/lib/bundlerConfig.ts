const LOCAL_BUNDLER_PROXY_PATH = "/api/bundler";
const LOCAL_BUNDLER_FALLBACK = "http://localhost:4337";
const PAYMASTER_PROXY_PATH = "/api/paymaster";

/** The requests the paymaster proxy forwards: asking the provider to sponsor one operation. */
export const SPONSORSHIP_RPC_METHODS: readonly string[] = ["zd_sponsorUserOperation"];

function isLocalUrl(url: string) {
  return url.includes("localhost") || url.includes("127.0.0.1");
}

export function isLocalDevEnvironment(chainId?: number, rpcOverride = process.env.NEXT_PUBLIC_RPC_URL || ""): boolean {
  if (chainId === 31337) return true;
  return isLocalUrl(rpcOverride);
}

export function getPimlicoBundlerUrl(chainId: number, apiKey?: string | null): string | null {
  const trimmedApiKey = apiKey?.trim();
  if (!trimmedApiKey) return null;
  return `https://api.pimlico.io/v2/${chainId}/rpc?apikey=${trimmedApiKey}`;
}

export function getBundlerUrl(chainId: number): string {
  const publicOverride = process.env.NEXT_PUBLIC_AA_BUNDLER?.trim();
  if (publicOverride) return publicOverride;

  if (isLocalDevEnvironment(chainId)) {
    return LOCAL_BUNDLER_PROXY_PATH;
  }

  return getPimlicoBundlerUrl(chainId, process.env.NEXT_PUBLIC_PIMLICO_API_KEY) || LOCAL_BUNDLER_PROXY_PATH;
}

export function isPaymasterEnabled(chainId: number): boolean {
  if (isLocalDevEnvironment(chainId)) return false;

  const configured = process.env.NEXT_PUBLIC_AA_PAYMASTER_ENABLED?.trim().toLowerCase();
  return configured === "1" || configured === "true" || configured === "yes";
}

/**
 * Where the browser sends a sponsoring request. It is always this app's own
 * proxy: the paymaster provider's address is a server setting, so it can
 * change without a new build.
 */
export function getPaymasterUrl(): string {
  return PAYMASTER_PROXY_PATH;
}

/** The paymaster provider's address for the proxy, or null when sponsoring is not set up. */
export function getServerPaymasterTarget(): string | null {
  const configured = process.env.AA_PAYMASTER?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return url.protocol === "https:" || (url.protocol === "http:" && local) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function getServerBundlerChainId(): number {
  return Number(
    process.env.AA_CHAIN_ID ||
      process.env.CHAIN_ID ||
      process.env.NEXT_PUBLIC_CHAIN_ID ||
      "11155111",
  );
}

export function getServerBundlerTarget(chainId: number): string | null {
  const serverOverride =
    process.env.ALTO_BUNDLER_URL?.trim() ||
    process.env.AA_BUNDLER?.trim() ||
    process.env.NEXT_PUBLIC_AA_BUNDLER?.trim();

  if (serverOverride) return serverOverride;

  if (isLocalDevEnvironment(chainId)) {
    return LOCAL_BUNDLER_FALLBACK;
  }

  const pimlicoBundlerUrl =
    getPimlicoBundlerUrl(chainId, process.env.PIMLICO_API_KEY) ||
    getPimlicoBundlerUrl(chainId, process.env.NEXT_PUBLIC_PIMLICO_API_KEY);

  if (pimlicoBundlerUrl) return pimlicoBundlerUrl;

  return null;
}
