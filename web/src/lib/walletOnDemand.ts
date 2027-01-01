import type { PublicClient } from "viem";

/**
 * The wallet library for code that every page carries. It is large and most
 * visits never sign anything, so it is downloaded the first time it is needed.
 */
export const loadPublicClient = (): Promise<PublicClient> =>
  import("./publicClient").then((module) => module.getPublicClient());

export const loadWalletTools = () => import("./walletTools");
