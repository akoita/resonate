import { Injectable } from "@nestjs/common";
import { createPublicClient, http, type Address } from "viem";
import { entryPoint07Abi, entryPoint07Address } from "viem/account-abstraction";
import { CHAIN_CONFIGS } from "../shows/shows-escrow-indexer.service";

/** The one read this service makes, so the client's full type stays out of the way. */
type NonceClient = {
  readContract(args: {
    address: Address;
    abi: typeof entryPoint07Abi;
    functionName: "getNonce";
    args: readonly [Address, bigint];
  }): Promise<bigint>;
};

/**
 * Reads the nonce the entry point expects next from an account, for one key.
 * A read-only call to the chain: nothing is signed or sent.
 */
@Injectable()
export class AccountNonceReader {
  private readonly clients = new Map<number, NonceClient>();

  async nextNonce(chainId: number, account: Address, key: bigint): Promise<bigint> {
    let client = this.clients.get(chainId);
    if (!client) {
      const config = CHAIN_CONFIGS[chainId];
      if (!config) throw new Error(`No RPC configuration for chain ${chainId}`);
      client = createPublicClient({
        chain: config.chain,
        transport: http(config.rpcUrl, { timeout: 4_000 }),
      }) as unknown as NonceClient;
      this.clients.set(chainId, client);
    }
    return client.readContract({
      address: entryPoint07Address,
      abi: entryPoint07Abi,
      functionName: "getNonce",
      args: [account, key],
    });
  }
}
