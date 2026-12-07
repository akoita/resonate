"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { BaseError, decodeEventLog, type Address, encodeFunctionData, ExecutionRevertedError, formatEther, formatUnits, type Hex, http, parseAbi, type PublicClient, RawContractError } from "viem";
import { useZeroDev } from "../components/auth/ZeroDevProviderClient";
import { useAuth } from "../components/auth/AuthProvider";
import {
  getStemData,
  getTokenURI,
  getBalance,
  getRoyaltyInfo,
  getParentIds,
  isRemix,
  getTotalStems,
  getListing,
  quoteBuy,
  getProtocolFeeBps,
  getContractAddresses,
  type StemData,
  type Listing,
  type BuyQuote,
  type MintParams,
  type ListParams,
  StemNFTABI,
  StemMarketplaceABI,
} from "../lib/contracts";
import {
  createAttestationVoucher,
  createBatchStemMintAuthorizations,
  createStemMintAuthorization,
  type StemMintAuthorization,
} from "../lib/api";
import { CurationRewardsABI, DisputeResolutionABI } from "../contracts_abi/index";
import { normalizeContractWriteError } from "../lib/contractErrors";
import { getKernelAccountConfig } from "../lib/accountAbstraction";
import { persistStemMarketplaceStatus } from "../lib/stemMarketplaceStatus";
import { getBundlerUrl, isLocalDevEnvironment, isPaymasterEnabled } from "../lib/bundlerConfig";
import { getPasskeyRpId, getPasskeyServerUrl, getZeroDevProjectId } from "../lib/passkeyConfig";
import { passkeyHintHeaders, rememberedPasskeyKey } from "../lib/passkeyDevice";
import {
  EMAIL_SESSION_EXPIRED_MESSAGE,
  restoreHostedKernelAccount,
  signedInWithEmail,
} from "../lib/hostedKernelAccount";
import { buildDirectMarketplaceBuyPlan } from "../lib/onchainCheckout";
import { postNotifyListing } from "../lib/listingTiers";
import {
  buildListLastMintTierCalls,
  buildListTiersCalls,
  buildTierNotifyPayload,
  listingIdsFromReceipt,
  type ListTiersPlan,
  type PlannedTierListing,
} from "../lib/multiTierListing";
import {
  planRelistChunks,
  type RelistChunk,
  type RelistChunkListing,
  type RelistItem,
  type RelistTerms,
} from "../lib/batchRelist";
import { planListingEdit, type ListingEditPlan } from "../lib/listingEdit";

// Custom transport that maps ZeroDev-proprietary methods to Pimlico/Alto equivalents
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMappedTransport(bundlerUrl: string): (opts: any) => any {
  const baseTransport = http(bundlerUrl);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (opts: any) => {
    const transport = baseTransport(opts);
    const originalRequest = transport.request;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    transport.request = async (args: any) => {
      const mappedArgs = { ...args };
      if (args.method === "zd_getUserOperationGasPrice") {
        mappedArgs.method = "pimlico_getUserOperationGasPrice";
      }
      return originalRequest(mappedArgs);
    };
    return transport;
  };
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;
const ERC20_STAKE_ABI = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

type StemMintedTransactionEvent = {
  tokenId: bigint;
  tokenURI: string;
};

async function getStemMintedEventsForTransaction(
  publicClient: PublicClient,
  transactionHash: string
): Promise<StemMintedTransactionEvent[]> {
  const receipt = await publicClient.getTransactionReceipt({
    hash: transactionHash as Hex,
  });

  const mintedEvents: StemMintedTransactionEvent[] = [];

  for (const log of receipt.logs) {
    try {
      const decoded = decodeEventLog({
        abi: StemNFTABI,
        data: log.data,
        topics: log.topics,
      });

      if (decoded.eventName === "StemMinted") {
        mintedEvents.push({
          tokenId: decoded.args.tokenId as bigint,
          tokenURI: decoded.args.tokenURI as string,
        });
      }
    } catch {
      // Ignore logs from other contracts/events in the same receipt.
    }
  }

  return mintedEvents;
}

/**
 * Marketplace listing ids created for `tokenId` in a transaction, in log
 * order (#2041). Best-effort: an unreadable receipt yields no ids.
 */
async function getListingIdsForTransaction(
  publicClient: PublicClient,
  transactionHash: string,
  tokenId: bigint,
  marketplaceAddress: Address
): Promise<bigint[]> {
  try {
    const receipt = await publicClient.getTransactionReceipt({
      hash: transactionHash as Hex,
    });
    return listingIdsFromReceipt(receipt.logs, tokenId, marketplaceAddress);
  } catch {
    return [];
  }
}

async function getReportedDisputeForTransaction(
  publicClient: PublicClient,
  transactionHash: string
): Promise<{
  disputeId?: bigint;
  tokenId?: bigint;
  counterStake?: bigint;
}> {
  const receipt = await publicClient.getTransactionReceipt({
    hash: transactionHash as Hex,
  });

  for (const log of receipt.logs) {
    try {
      const decoded = decodeEventLog({
        abi: CurationRewardsABI,
        data: log.data,
        topics: log.topics,
      });

      if (decoded.eventName === "ContentReported") {
        return {
          disputeId: decoded.args.disputeId as bigint,
          tokenId: decoded.args.tokenId as bigint,
          counterStake: decoded.args.counterStake as bigint,
        };
      }
    } catch {
      // Ignore logs from other contracts/events in the same receipt.
    }

    try {
      const decoded = decodeEventLog({
        abi: DisputeResolutionABI,
        data: log.data,
        topics: log.topics,
      });

      if (decoded.eventName === "DisputeFiled") {
        return {
          disputeId: decoded.args.disputeId as bigint,
          tokenId: decoded.args.tokenId as bigint,
          counterStake: decoded.args.counterStake as bigint,
        };
      }
    } catch {
      // Ignore logs from other contracts/events in the same receipt.
    }
  }

  return {};
}

function toAuthorizedMintParams(
  authorization: StemMintAuthorization
): NonNullable<MintParams["authorization"]> {
  return {
    tokenURI: authorization.tokenURI,
    to: authorization.authorization.to as Address,
    amount: BigInt(authorization.authorization.amount),
    protectionId: BigInt(authorization.authorization.protectionId),
    royaltyReceiver: authorization.authorization.royaltyReceiver as Address,
    royaltyBps: authorization.authorization.royaltyBps,
    remixable: authorization.authorization.remixable,
    parentIds: authorization.authorization.parentIds.map((id) => BigInt(id)),
    deadline: BigInt(authorization.authorization.deadline),
    nonce: authorization.authorization.nonce,
    signature: authorization.signature,
  };
}

async function assertMintAuthorizationSupported(
  publicClient: PublicClient,
  stemNftAddress: Address,
  callerAddress: Address
): Promise<void> {
  try {
    await publicClient.readContract({
      address: stemNftAddress,
      abi: StemNFTABI,
      functionName: "usedMintAuthorizationNonces",
      args: [
        callerAddress,
        "0x0000000000000000000000000000000000000000000000000000000000000000",
      ],
    });
  } catch {
    throw new Error(
      "The current StemNFT deployment does not support mintAuthorized(). Redeploy protocol contracts and run ./contracts/scripts/update-protocol-config.sh, then restart the frontend."
    );
  }
}

async function resolveMintAuthorization(
  token: string | null,
  chainId: number,
  callerAddress: Address,
  params: MintParams
): Promise<NonNullable<MintParams["authorization"]> | undefined> {
  if (params.authorization) {
    return params.authorization;
  }
  if (!params.stemId) {
    return undefined;
  }
  if (!token) {
    throw new Error("Not authenticated");
  }

  const authorization = await createStemMintAuthorization(token, {
    stemId: params.stemId,
    chainId,
    minterAddress: callerAddress,
    to: (params.to || callerAddress) as string,
    amount: params.amount.toString(),
    royaltyReceiver: (params.royaltyReceiver || callerAddress) as string,
    royaltyBps: params.royaltyBps,
    remixable: params.remixable,
    parentIds: params.parentIds.map((id) => id.toString()),
    protectionId: params.protectionId?.toString(),
  });

  return toAuthorizedMintParams(authorization);
}

/**
 * Auto-fund a smart account from Anvil when running locally.
 */
async function ensureLocalFunding(
  publicClient: PublicClient,
  smartAccountAddress: Address,
  value: bigint
): Promise<void> {
  if (!isLocalDevEnvironment(publicClient.chain?.id)) return;
  const balance = await publicClient.getBalance({ address: smartAccountAddress });
  const needed = value + BigInt("500000000000000000");
  if (balance >= needed) return;
  console.log(`[AA] Funding smart account ${smartAccountAddress} from Anvil...`);
  const { fundSmartAccount } = await import("../lib/localFunding");
  await fundSmartAccount(publicClient, smartAccountAddress, needed - balance + BigInt("1000000000000000000"));
}

/**
 * Send a transaction via the authenticated Kernel smart account.
 * Uses the same code path for both local dev and production:
 * - Local: passkey-signed UserOp → local Alto bundler (no paymaster)
 * - Testnet/production: passkey-signed UserOp → configured bundler,
 *   optionally with paymaster sponsorship when enabled by environment config.
 */
/**
 * #2876: a person who signed in with email has no passkey to prompt for. After
 * a reload their account comes back from the email session, or they are asked
 * to sign in again.
 */
async function emailAccountAfterReload(publicClient: PublicClient, chainId: number) {
  if (!signedInWithEmail()) return null;
  const account = await restoreHostedKernelAccount(publicClient, chainId);
  if (!account) throw new Error(EMAIL_SESSION_EXPIRED_MESSAGE);
  return account;
}

export async function sendContractTransaction(
  publicClient: PublicClient,
  chainId: number,
  to: Address,
  data: Hex | ((addr: Address) => Hex),
  value: bigint = BigInt(0),
  userAddress?: Address,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kernelAccount?: any
): Promise<string> {
  const sdk = await import("@zerodev/sdk");
  const { createKernelAccountClient } = sdk;

  let account = kernelAccount ?? (await emailAccountAfterReload(publicClient, chainId));

  if (!account) {
    // Fallback: create a new passkey validator (requires user interaction)
    const projectId = getZeroDevProjectId();
    const passkey = await import("@zerodev/passkey-validator");
    const { toPasskeyValidator, toWebAuthnKey, PasskeyValidatorContractVersion } = passkey;

    const accountConfig = getKernelAccountConfig(chainId);
    const { entryPoint, kernelVersion } = accountConfig;

    const passkeyServerUrl = getPasskeyServerUrl(projectId);

    // #2875: with the remembered public key the only unlock is the signature.
    const knownKey = rememberedPasskeyKey(userAddress);
    const webAuthnKey = knownKey ?? await toWebAuthnKey({
      passkeyName: "Resonate",
      passkeyServerUrl,
      mode: passkey.WebAuthnMode.Login,
      rpID: getPasskeyRpId(),
      // #2875: ask for the passkey this browser signed in with, not the whole list.
      passkeyServerHeaders: passkeyHintHeaders(),
    });

    const passkeyValidator = await toPasskeyValidator(publicClient, {
      webAuthnKey,
      entryPoint,
      kernelVersion,
      validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
    });

    account = await sdk.createKernelAccount(publicClient, {
      plugins: { sudo: passkeyValidator },
      ...accountConfig,
    });
  }

  // Auto-fund on local dev (Anvil has pre-funded accounts)
  await ensureLocalFunding(publicClient, account.address as Address, value);

  const bundlerUrl = getBundlerUrl(chainId);
  const mappedTransport = createMappedTransport(bundlerUrl);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clientOpts: any = {
    account,
    chain: publicClient.chain,
    bundlerTransport: mappedTransport,
  };

  if (isPaymasterEnabled(chainId)) {
    const { createZeroDevPaymasterClient } = await import("@zerodev/sdk");
    clientOpts.paymaster = createZeroDevPaymasterClient({
      chain: publicClient.chain,
      transport: http(bundlerUrl),
    });
  }

  const kernelClient = await createKernelAccountClient(clientOpts);
  const finalData = typeof data === 'function' ? data(account.address as Address) : data;

  let hash: string;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    hash = await (kernelClient as any).sendTransaction({
      to,
      data: finalData,
      value,
      chain: publicClient.chain,
    });
  } catch (error) {
    throw normalizeContractWriteError(error);
  }

  console.log("[AA] Transaction submitted! Hash:", hash);
  return hash;
}

// ============ StemNFT Hooks ============

/**
 * Hook to read stem data from the StemNFT contract
 */
export function useStemData(tokenId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [data, setData] = useState<StemData | null>(null);
  const [loading, setLoading] = useState(tokenId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) return;

    const fetchData = async () => {
      try {
        const result = await getStemData(publicClient, chainId, tokenId);
        if (mountedRef.current) {
          setData(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchData();
  }, [publicClient, chainId, tokenId]);

  // Return null data when tokenId is undefined
  const currentData = tokenId === undefined ? null : data;
  return { data: currentData, loading, error };
}

/**
 * Hook to get token URI
 */
export function useTokenURI(tokenId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(tokenId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) return;

    const fetchUri = async () => {
      try {
        const result = await getTokenURI(publicClient, chainId, tokenId);
        if (mountedRef.current) {
          setUri(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchUri();
  }, [publicClient, chainId, tokenId]);

  const currentUri = tokenId === undefined ? null : uri;
  return { uri: currentUri, loading, error };
}

/**
 * Hook to get user's balance of a token
 */
export function useStemBalance(tokenId: bigint | undefined, account?: Address) {
  const { publicClient, chainId } = useZeroDev();
  const { address: authAddress, smartAccountAddress } = useAuth();
  // Use the smart account address (on-chain identity) for balance queries
  const targetAccount = account || (smartAccountAddress as Address | undefined) || (authAddress as Address | undefined);

  const [balance, setBalance] = useState<bigint>(0n);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (tokenId === undefined || !targetAccount) return;

    let cancelled = false;
    setLoading(true);

    const fetchBalance = async () => {
      try {
        const result = await getBalance(publicClient, chainId, targetAccount, tokenId);
        if (!cancelled) setBalance(result);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchBalance();

    return () => {
      cancelled = true;
    };
  }, [publicClient, chainId, tokenId, targetAccount, account]);

  return { balance, loading, error };
}

/**
 * Hook to get royalty info for a token
 */
export function useRoyaltyInfo(tokenId: bigint | undefined, salePrice: bigint) {
  const { publicClient, chainId } = useZeroDev();
  const [royalty, setRoyalty] = useState<{ receiver: Address; amount: bigint } | null>(null);
  const [loading, setLoading] = useState(tokenId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) return;

    const fetchRoyalty = async () => {
      try {
        const result = await getRoyaltyInfo(publicClient, chainId, tokenId, salePrice);
        if (mountedRef.current) {
          setRoyalty(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchRoyalty();
  }, [publicClient, chainId, tokenId, salePrice]);

  const currentRoyalty = tokenId === undefined ? null : royalty;
  return { royalty: currentRoyalty, loading, error };
}

/**
 * Hook to get parent stem IDs (for remixes)
 */
export function useParentStems(tokenId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [parentIds, setParentIds] = useState<readonly bigint[]>([]);
  const [isRemixResult, setIsRemix] = useState(false);
  const [loading, setLoading] = useState(tokenId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) return;

    const fetchData = async () => {
      try {
        const [parents, remix] = await Promise.all([
          getParentIds(publicClient, chainId, tokenId),
          isRemix(publicClient, chainId, tokenId),
        ]);
        if (mountedRef.current) {
          setParentIds(parents);
          setIsRemix(remix);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchData();
  }, [publicClient, chainId, tokenId]);

  const currentParentIds = tokenId === undefined ? [] : parentIds;
  const currentIsRemix = tokenId === undefined ? false : isRemixResult;
  return { parentIds: currentParentIds, isRemix: currentIsRemix, loading, error };
}

/**
 * Hook to get total number of stems minted
 */
export function useTotalStems() {
  const { publicClient, chainId } = useZeroDev();
  const [total, setTotal] = useState<bigint>(0n);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await getTotalStems(publicClient, chainId);
      if (mountedRef.current) {
        setTotal(result);
        setLoading(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      }
    }
  }, [publicClient, chainId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { total, loading, error, refresh };
}

// ============ Marketplace Hooks ============

/**
 * Hook to read a listing
 */
export function useListing(listingId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(listingId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (listingId === undefined) {
      return;
    }

    const fetchListing = async () => {
      try {
        setLoading(true);
        setError(null);
        const result = await getListing(publicClient, chainId, listingId);
        if (mountedRef.current) {
          setListing(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchListing();
  }, [publicClient, chainId, listingId]);

  const currentListing = listingId === undefined ? null : listing;
  return { listing: currentListing, loading, error };
}

/**
 * Hook to quote a buy order
 */
export function useBuyQuote(listingId: bigint | undefined, amount: bigint) {
  const { publicClient, chainId } = useZeroDev();
  const [quote, setQuote] = useState<BuyQuote | null>(null);
  const [loading, setLoading] = useState(listingId !== undefined && amount !== 0n);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (listingId === undefined || amount === 0n) {
      return;
    }

    const fetchQuote = async () => {
      try {
        setLoading(true);
        setError(null);
        const result = await quoteBuy(publicClient, chainId, listingId, amount);
        if (mountedRef.current) {
          setQuote(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchQuote();
  }, [publicClient, chainId, listingId, amount]);

  const currentQuote = (listingId === undefined || amount === 0n) ? null : quote;
  return { quote: currentQuote, loading, error };
}

/**
 * Hook to get protocol fee
 */
export function useProtocolFee() {
  const { publicClient, chainId } = useZeroDev();
  const [feeBps, setFeeBps] = useState<bigint>(0n);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const fetchFee = async () => {
      try {
        const result = await getProtocolFeeBps(publicClient, chainId);
        if (mountedRef.current) {
          setFeeBps(result);
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchFee();
  }, [publicClient, chainId]);

  return { feeBps, loading, error };
}

// ============ Contract Addresses Hook ============

/**
 * Hook to get contract addresses for current chain
 */
export function useContractAddresses() {
  const { chainId } = useZeroDev();

  const addresses = useMemo(() => {
    try {
      return getContractAddresses(chainId);
    } catch {
      return null;
    }
  }, [chainId]);

  return { addresses, chainId };
}

// ============ Write Hooks (using smart account) ============

/**
 * Hook to mint a new stem
 */
export function useMintStem() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, token, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const mint = useCallback(
    async (params: MintParams) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);
        const callerAddress =
          (kernelAccount?.address as Address | undefined) ||
          (smartAccountAddress as Address | undefined) ||
          (address as Address);
        const authorization = await resolveMintAuthorization(
          token,
          chainId,
          callerAddress,
          params
        );
        if (authorization) {
          await assertMintAuthorizationSupported(
            publicClient,
            addresses.stemNFT as Address,
            callerAddress
          );
        }

        const tokenURI = authorization?.tokenURI || params.tokenURI;
        const to = authorization?.to || params.to || callerAddress;
        const amount = authorization?.amount || params.amount;
        const royaltyReceiver =
          authorization?.royaltyReceiver ||
          params.royaltyReceiver ||
          callerAddress;
        const royaltyBps = authorization?.royaltyBps ?? params.royaltyBps;
        const remixable = authorization?.remixable ?? params.remixable;
        const parentIds = authorization?.parentIds || params.parentIds;

        if (!tokenURI) {
          throw new Error("tokenURI is required when no mint authorization is provided");
        }

        // Send transaction via ZeroDev kernel client
        const hash = await sendContractTransaction(
          publicClient,
          chainId,
          addresses.stemNFT,
          (resolvedAddress: Address) => encodeFunctionData({
            abi: StemNFTABI,
            functionName: authorization ? "mintAuthorized" : "mint",
            args: authorization
              ? [
                to,
                amount,
                tokenURI,
                authorization.protectionId,
                royaltyReceiver,
                BigInt(royaltyBps),
                remixable,
                parentIds,
                authorization.deadline,
                authorization.nonce,
                authorization.signature,
              ]
              : [
                to || resolvedAddress,
                amount,
                tokenURI,
                royaltyReceiver || resolvedAddress,
                BigInt(royaltyBps),
                remixable,
                parentIds,
              ],
          }),
          BigInt(0),
          address as Address,
          kernelAccount
        );

        setTxHash(hash);
        return hash;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, token, chainId, kernelAccount, smartAccountAddress]
  );

  return { mint, pending, error, txHash };
}

/**
 * Hook to attest and stake a release root for content protection in a single atomic batch UserOp.
 *
 * Flow: attestRelease(releaseId, contentHash, fingerprintHash, metadataURI)
 *    + stakeForRelease(releaseId)
 * Both calls are sent as one batch UserOp — if either fails, nothing happens.
 */
export function useAttestAndStake() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, token, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const attestAndStake = useCallback(
    async (params: {
      contentHash: Hex;         // keccak256 of the audio file(s)
      fingerprintHash: Hex;     // keccak256 of a client-side fingerprint (or placeholder)
      metadataURI: string;      // Release metadata URI (e.g., IPFS or API endpoint)
      stakeAmountWei?: bigint;  // Amount to stake (from trust tier)
      stakeAsset?: {
        tokenAddress: Address;
        amountUnits: bigint;
        symbol: string;
        decimals: number;
      };
      includeStake?: boolean;   // Set false for attestation-only flows
      // Optional freshly recovered account from the click handler. This avoids
      // relying on React state after a page reload, where kernelAccount can be
      // null even though the stored JWT is still authenticated.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      accountOverride?: any;
    }) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const { getAddresses, ContentProtectionABI } = await import("../contracts_abi/index");
        const addresses = getAddresses(chainId);

        if (addresses.contentProtection === "0x0000000000000000000000000000000000000000") {
          throw new Error("ContentProtection contract not deployed on this chain");
        }

        const cpAddress = addresses.contentProtection as Address;
        const signingAccount = params.accountOverride ?? kernelAccount;
        const callerAddress =
          (signingAccount?.address as Address | undefined) ||
          (smartAccountAddress as Address | undefined) ||
          (address as Address);

        // Generate a deterministic release protection id from wallet + audio + release metadata.
        // Including metadataURI prevents two releases with the same audio hash from sharing a
        // protection root that only indexes under the first release's metadata.
        const { keccak256: viemKeccak256, encodePacked, stringToHex } = await import("viem");
        const releaseMetadataHash = viemKeccak256(stringToHex(params.metadataURI));
        const releaseId = BigInt(
          viemKeccak256(
            encodePacked(
              ["address", "bytes32", "bytes32"],
              [callerAddress, params.contentHash, releaseMetadataHash],
            ),
          )
        );

        const [attestation, stakeInfo, contractStakeAmount] = await Promise.all([
          publicClient.readContract({
            address: cpAddress,
            abi: ContentProtectionABI,
            functionName: "attestations",
            args: [releaseId],
          }),
          publicClient.readContract({
            address: cpAddress,
            abi: ContentProtectionABI,
            functionName: "stakes",
            args: [releaseId],
          }),
          publicClient.readContract({
            address: cpAddress,
            abi: ContentProtectionABI,
            functionName: "stakeAmount",
          }),
        ]);

        const existingAttester = attestation[3] as Address;
        const attestationValid = Boolean(attestation[5]);
        const stakeActive = Boolean(stakeInfo[2]);
        const shouldStake = params.includeStake ?? true;
        const requestedStakeAsset = params.stakeAsset;
        const hasAssetStake = Boolean(
          requestedStakeAsset &&
            requestedStakeAsset.tokenAddress.toLowerCase() !== ZERO_ADDRESS &&
            requestedStakeAsset.amountUnits > 0n
        );
        const effectiveNativeStakeAmount = shouldStake && !stakeActive && !hasAssetStake
          ? ((params.stakeAmountWei ?? 0n) > (contractStakeAmount as bigint)
              ? (params.stakeAmountWei ?? 0n)
              : (contractStakeAmount as bigint))
          : 0n;
        const effectiveAssetStakeAmount = shouldStake && !stakeActive && hasAssetStake && requestedStakeAsset
          ? requestedStakeAsset.amountUnits
          : 0n;

        if (
          attestationValid &&
          existingAttester !== "0x0000000000000000000000000000000000000000" &&
          existingAttester.toLowerCase() !== callerAddress.toLowerCase()
        ) {
          throw new Error(
            `This release is already attested by ${existingAttester} on-chain.`
          );
        }

        if (effectiveNativeStakeAmount > 0n) {
          const smartAccountBalance = await publicClient.getBalance({
            address: callerAddress,
          });

          if (smartAccountBalance < effectiveNativeStakeAmount) {
            const missingStake = effectiveNativeStakeAmount - smartAccountBalance;
            throw new Error(
              `Your smart account needs ${formatEther(effectiveNativeStakeAmount)} ETH on Base Sepolia to deposit the Content Protection stake. Current balance: ${formatEther(smartAccountBalance)} ETH. Add at least ${formatEther(missingStake)} ETH to ${callerAddress} and try publishing again.`
            );
          }
        }

        let currentAssetAllowance = 0n;
        if (effectiveAssetStakeAmount > 0n && requestedStakeAsset) {
          const [assetBalance, assetAllowance] = await Promise.all([
            publicClient.readContract({
              address: requestedStakeAsset.tokenAddress,
              abi: ERC20_STAKE_ABI,
              functionName: "balanceOf",
              args: [callerAddress],
            }) as Promise<bigint>,
            publicClient.readContract({
              address: requestedStakeAsset.tokenAddress,
              abi: ERC20_STAKE_ABI,
              functionName: "allowance",
              args: [callerAddress, cpAddress],
            }) as Promise<bigint>,
          ]);
          currentAssetAllowance = assetAllowance;

          if (assetBalance < effectiveAssetStakeAmount) {
            const required = formatUnits(effectiveAssetStakeAmount, requestedStakeAsset.decimals);
            const current = formatUnits(assetBalance, requestedStakeAsset.decimals);
            const missing = formatUnits(effectiveAssetStakeAmount - assetBalance, requestedStakeAsset.decimals);
            throw new Error(
              `Your smart account needs ${required} ${requestedStakeAsset.symbol} on Base Sepolia to deposit the Content Protection stake. Current balance: ${current} ${requestedStakeAsset.symbol}. Add at least ${missing} ${requestedStakeAsset.symbol} to ${callerAddress} and try publishing again.`
            );
          }
        }

        const calls: { to: Address; data: Hex; value?: bigint }[] = [];

        if (!attestationValid) {
          // attestRelease is gated by an EIP-712 voucher the backend signs
          // (CP-1, #1271). The contract checks the signature against the
          // calling smart account (msg.sender === callerAddress), so the
          // voucher must be fetched for this exact attester before batching.
          if (!token) {
            throw new Error("Not authenticated");
          }
          let voucher;
          try {
            voucher = await createAttestationVoucher(token, {
              releaseId: releaseId.toString(),
              attester: callerAddress,
              contentHash: params.contentHash,
              metadataURI: params.metadataURI,
              chainId,
            });
          } catch (voucherErr) {
            const detail =
              voucherErr instanceof Error ? voucherErr.message : String(voucherErr);
            throw new Error(
              `Could not obtain the attestation authorization required to publish. ${detail}`
            );
          }

          calls.push({
            to: cpAddress,
            data: encodeFunctionData({
              abi: ContentProtectionABI,
              functionName: "attestRelease",
              args: [
                releaseId,
                params.contentHash,
                params.fingerprintHash,
                params.metadataURI,
                BigInt(voucher.deadline),
                voucher.signature as Hex,
              ],
            }),
          });
        }

        if (shouldStake && !stakeActive) {
          if (effectiveAssetStakeAmount > 0n && requestedStakeAsset) {
            if (currentAssetAllowance < effectiveAssetStakeAmount) {
              if (currentAssetAllowance > 0n) {
                calls.push({
                  to: requestedStakeAsset.tokenAddress,
                  data: encodeFunctionData({
                    abi: ERC20_STAKE_ABI,
                    functionName: "approve",
                    args: [cpAddress, 0n],
                  }),
                });
              }
              calls.push({
                to: requestedStakeAsset.tokenAddress,
                data: encodeFunctionData({
                  abi: ERC20_STAKE_ABI,
                  functionName: "approve",
                  args: [cpAddress, effectiveAssetStakeAmount],
                }),
              });
            }
            calls.push({
              to: cpAddress,
              data: encodeFunctionData({
                abi: ContentProtectionABI,
                functionName: "stakeForReleaseWithAsset",
                args: [releaseId, requestedStakeAsset.tokenAddress, effectiveAssetStakeAmount],
              }),
            });
          } else {
            calls.push({
              to: cpAddress,
              data: encodeFunctionData({
                abi: ContentProtectionABI,
                functionName: "stakeForRelease",
                args: [releaseId],
              }),
              value: effectiveNativeStakeAmount,
            });
          }
        }

        if (calls.length === 0) {
          return {
            hash: "",
            tokenId: releaseId,
            stakeAmountWei: 0n,
            stakeAmountUnits: 0n,
            stakeAssetSymbol: "ETH",
            stakeAssetDecimals: 18,
            stakeToken: ZERO_ADDRESS,
          };
        }

        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          calls,
          address as Address,
          signingAccount
        );

        setTxHash(hash);
        return {
          hash,
          tokenId: releaseId,
          stakeAmountWei: effectiveNativeStakeAmount,
          stakeAmountUnits: effectiveAssetStakeAmount || effectiveNativeStakeAmount,
          stakeAssetSymbol: effectiveAssetStakeAmount > 0n && requestedStakeAsset
            ? requestedStakeAsset.symbol
            : "ETH",
          stakeAssetDecimals: effectiveAssetStakeAmount > 0n && requestedStakeAsset
            ? requestedStakeAsset.decimals
            : 18,
          stakeToken: effectiveAssetStakeAmount > 0n && requestedStakeAsset
            ? requestedStakeAsset.tokenAddress
            : ZERO_ADDRESS,
        };
      } catch (err) {
        const error = normalizeContractWriteError(err);
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, token, chainId, kernelAccount, smartAccountAddress]
  );

  return { attestAndStake, pending, error, txHash };
}

// ============ Content Protection Read Hooks ============

export interface StakeInfoData {
  /** Base units of the stake asset (`assetDecimals`). */
  amount: bigint;
  depositedAt: bigint;
  active: boolean;
  /** Stake currency: native ETH or an ERC-20 such as USDC. */
  assetToken: Address;
  assetSymbol: string;
  assetDecimals: number;
}

/**
 * Hook to read stake info for a token from ContentProtection.stakes(tokenId).
 * Returns raw on-chain data plus derived status and escrow info.
 */
export function useStakeInfo(tokenId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [data, setData] = useState<StakeInfoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) {
      setLoading(false);
      return;
    }

    const fetchStake = async () => {
      try {
        const { getAddresses, ContentProtectionABI } = await import("../contracts_abi/index");
        const addresses = getAddresses(chainId);

        if (addresses.contentProtection === "0x0000000000000000000000000000000000000000") {
          if (mountedRef.current) { setLoading(false); }
          return;
        }

        const result = await publicClient.readContract({
          address: addresses.contentProtection as Address,
          abi: ContentProtectionABI,
          functionName: "stakes",
          args: [tokenId],
        }) as [bigint, bigint, boolean];

        // Resolve the stake currency so the amount is shown in its own units.
        let assetToken = ZERO_ADDRESS;
        let assetSymbol = "ETH";
        let assetDecimals = 18;
        try {
          assetToken = (await publicClient.readContract({
            address: addresses.contentProtection as Address,
            abi: ContentProtectionABI,
            functionName: "stakeTokens",
            args: [tokenId],
          })) as Address;
        } catch {
          // Older deployments without per-stake tokens are native-only.
        }
        if (assetToken.toLowerCase() !== ZERO_ADDRESS) {
          try {
            const [dec, sym] = await Promise.all([
              publicClient.readContract({
                address: assetToken,
                abi: ERC20_STAKE_ABI,
                functionName: "decimals",
              }) as Promise<number>,
              publicClient.readContract({
                address: assetToken,
                abi: ERC20_STAKE_ABI,
                functionName: "symbol",
              }) as Promise<string>,
            ]);
            assetDecimals = Number(dec);
            assetSymbol = sym;
          } catch {
            // Without token metadata the amount cannot be scaled safely.
            assetSymbol = "base units";
            assetDecimals = 0;
          }
        }

        if (mountedRef.current) {
          setData({
            amount: result[0],
            depositedAt: result[1],
            active: result[2],
            assetToken,
            assetSymbol,
            assetDecimals,
          });
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchStake();
  }, [publicClient, chainId, tokenId]);

  return { data, loading, error };
}

export interface AttestationInfoData {
  contentHash: string;
  fingerprintHash: string;
  metadataURI: string;
  attester: string;
  timestamp: bigint;
  valid: boolean;
}

/**
 * Hook to read attestation info for a token from ContentProtection.attestations(tokenId).
 */
export function useAttestationInfo(tokenId: bigint | undefined) {
  const { publicClient, chainId } = useZeroDev();
  const [data, setData] = useState<AttestationInfoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (tokenId === undefined) {
      setLoading(false);
      return;
    }

    const fetchAttestation = async () => {
      try {
        const { getAddresses, ContentProtectionABI } = await import("../contracts_abi/index");
        const addresses = getAddresses(chainId);

        if (addresses.contentProtection === "0x0000000000000000000000000000000000000000") {
          if (mountedRef.current) { setLoading(false); }
          return;
        }

        const result = await publicClient.readContract({
          address: addresses.contentProtection as Address,
          abi: ContentProtectionABI,
          functionName: "attestations",
          args: [tokenId],
        }) as [string, string, string, string, bigint, boolean];

        if (mountedRef.current) {
          setData({
            contentHash: result[0],
            fingerprintHash: result[1],
            metadataURI: result[2],
            attester: result[3],
            timestamp: result[4],
            valid: result[5],
          });
          setLoading(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      }
    };

    fetchAttestation();
  }, [publicClient, chainId, tokenId]);

  return { data, loading, error };
}

/**
 * Hook for a creator to claim their own stake back once it is claimable (#1759).
 * Calls ContentProtection.claimStakeRefund(tokenId), which only the stake's
 * attester can call: after the escrow deadline, and while no dispute holds the
 * stake (or after the 180-day fail-safe). The owner-only `refundStake` is
 * deliberately not exposed to the wallet.
 */
export function useStakeClaim() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const claim = useCallback(
    async (tokenId: bigint) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const { getAddresses, ContentProtectionABI } = await import("../contracts_abi/index");
        const addresses = getAddresses(chainId);

        if (addresses.contentProtection === "0x0000000000000000000000000000000000000000") {
          throw new Error("ContentProtection contract not deployed on this chain");
        }

        const data = encodeFunctionData({
          abi: ContentProtectionABI,
          functionName: "claimStakeRefund",
          args: [tokenId],
        });

        const hash = await sendContractTransaction(
          publicClient,
          chainId,
          addresses.contentProtection as Address,
          data,
          BigInt(0),
          address as Address,
          kernelAccount
        );

        setTxHash(hash);
        return hash;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount]
  );

  return { claim, pending, error, txHash };
}

export interface ReportContentResult {
  hash: string;
  disputeId?: bigint;
  tokenId?: bigint;
  counterStake: bigint;
  /** Counter-stake currency; ZERO_ADDRESS means native ETH, otherwise an ERC-20 (e.g. USDC). */
  counterStakeToken?: Address;
}

/**
 * Hook to file a real on-chain dispute via CurationRewards.reportContent().
 *
 * The report is submitted from the authenticated smart account and requires the
 * current counter-stake returned by the contract.
 */
export function useReportContent() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const readRequiredCounterStake = useCallback(async () => {
    const addresses = getContractAddresses(chainId);
    if (addresses.curationRewards === ZERO_ADDRESS) {
      throw new Error("CurationRewards is not deployed on this chain.");
    }

    if (!address) {
      return publicClient.readContract({
        address: addresses.curationRewards as Address,
        abi: CurationRewardsABI,
        functionName: "getRequiredCounterStake",
      }) as Promise<bigint>;
    }

    try {
      return await (publicClient.readContract({
        address: addresses.curationRewards as Address,
        abi: CurationRewardsABI,
        functionName: "getRequiredCounterStakeFor",
        args: [address as Address],
      }) as Promise<bigint>);
    } catch {
      return publicClient.readContract({
        address: addresses.curationRewards as Address,
        abi: CurationRewardsABI,
        functionName: "getRequiredCounterStake",
      }) as Promise<bigint>;
    }
  }, [address, chainId, publicClient]);

  /**
   * Resolve the counter-stake currency and required amount for a specific content
   * token. The counter-stake must match the creator's stake currency, so this
   * returns the ERC-20 token (e.g. USDC) when the creator staked an asset, or
   * ZERO_ADDRESS for native ETH. Falls back to the native amount on older
   * deployments that lack the per-token getter.
   */
  const resolveCounterStake = useCallback(
    async (
      tokenId: bigint
    ): Promise<{ token: Address; amount: bigint; decimals: number; symbol: string }> => {
      const addresses = getContractAddresses(chainId);
      if (addresses.curationRewards === ZERO_ADDRESS) {
        throw new Error("CurationRewards is not deployed on this chain.");
      }
      const curator = (address as Address | undefined) ?? (ZERO_ADDRESS as Address);

      let token = ZERO_ADDRESS as Address;
      let amount: bigint;
      try {
        [token, amount] = (await publicClient.readContract({
          address: addresses.curationRewards as Address,
          abi: CurationRewardsABI,
          functionName: "getRequiredCounterStakeForToken",
          args: [tokenId, curator],
        })) as [Address, bigint];
      } catch {
        // Older deployments without the per-token getter are native-only.
        amount = await readRequiredCounterStake();
        return { token: ZERO_ADDRESS as Address, amount, decimals: 18, symbol: "ETH" };
      }

      if (token.toLowerCase() === ZERO_ADDRESS) {
        return { token: ZERO_ADDRESS as Address, amount, decimals: 18, symbol: "ETH" };
      }

      // ERC-20 stake currency (e.g. USDC): read metadata for display.
      let decimals = 18;
      let symbol = "tokens";
      try {
        const [dec, sym] = await Promise.all([
          publicClient.readContract({
            address: token,
            abi: ERC20_STAKE_ABI,
            functionName: "decimals",
          }) as Promise<number>,
          publicClient.readContract({
            address: token,
            abi: ERC20_STAKE_ABI,
            functionName: "symbol",
          }) as Promise<string>,
        ]);
        decimals = Number(dec);
        symbol = sym;
      } catch {
        // keep safe fallbacks
      }
      return { token, amount, decimals, symbol };
    },
    [address, chainId, publicClient, readRequiredCounterStake]
  );

  const report = useCallback(
    async (params: { tokenId: bigint; evidenceURI: string }) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);

        if (addresses.curationRewards === ZERO_ADDRESS) {
          throw new Error(
            "CurationRewards is not deployed on this chain. Redeploy protocol contracts and update env config."
          );
        }

        if (addresses.disputeResolution === ZERO_ADDRESS) {
          throw new Error(
            "DisputeResolution is not deployed on this chain. Redeploy protocol contracts and update env config."
          );
        }

        const [{ token: stakeToken, amount: counterStake, decimals: stakeDecimals, symbol: stakeSymbol }, activeDispute] =
          await Promise.all([
            resolveCounterStake(params.tokenId),
            publicClient.readContract({
              address: addresses.disputeResolution as Address,
              abi: DisputeResolutionABI,
              functionName: "getActiveDispute",
              args: [params.tokenId],
            }) as Promise<bigint>,
          ]);

        if (activeDispute !== 0n) {
          throw new Error("An active dispute already exists for this content record.");
        }

        const signingAccount =
          (kernelAccount?.address as Address | undefined) ||
          (smartAccountAddress as Address | undefined) ||
          (address as Address);

        const curationRewardsAddress = addresses.curationRewards as Address;

        // The counter-stake currency must match the creator's stake currency: when
        // they staked an ERC-20 (e.g. USDC) the native reportContent path reverts,
        // so approve + reportContentWithAsset is batched into one UserOperation.
        const isNativeStake = stakeToken.toLowerCase() === ZERO_ADDRESS;

        let hash: string;
        if (isNativeStake) {
          hash = await sendContractTransaction(
            publicClient,
            chainId,
            curationRewardsAddress,
            encodeFunctionData({
              abi: CurationRewardsABI,
              functionName: "reportContent",
              args: [params.tokenId, params.evidenceURI],
            }),
            counterStake,
            signingAccount,
            kernelAccount
          );
        } else {
          // Pre-check balance + allowance so an under-funded reporter gets a clear
          // message instead of an opaque on-chain revert (mirrors the staking flow).
          const [assetBalance, assetAllowance] = await Promise.all([
            publicClient.readContract({
              address: stakeToken,
              abi: ERC20_STAKE_ABI,
              functionName: "balanceOf",
              args: [signingAccount],
            }) as Promise<bigint>,
            publicClient.readContract({
              address: stakeToken,
              abi: ERC20_STAKE_ABI,
              functionName: "allowance",
              args: [signingAccount, curationRewardsAddress],
            }) as Promise<bigint>,
          ]);

          if (assetBalance < counterStake) {
            const required = formatUnits(counterStake, stakeDecimals);
            const current = formatUnits(assetBalance, stakeDecimals);
            const missing = formatUnits(counterStake - assetBalance, stakeDecimals);
            throw new Error(
              `Your smart account needs ${required} ${stakeSymbol} to stake this report. Current balance: ${current} ${stakeSymbol}. Add at least ${missing} ${stakeSymbol} to ${signingAccount} and try again.`
            );
          }

          const calls: { to: Address; data: Hex }[] = [];
          if (assetAllowance < counterStake) {
            // Reset a stale non-zero allowance first (guards non-standard ERC-20s
            // that reject non-zero -> non-zero approvals).
            if (assetAllowance > 0n) {
              calls.push({
                to: stakeToken,
                data: encodeFunctionData({
                  abi: ERC20_STAKE_ABI,
                  functionName: "approve",
                  args: [curationRewardsAddress, 0n],
                }),
              });
            }
            calls.push({
              to: stakeToken,
              data: encodeFunctionData({
                abi: ERC20_STAKE_ABI,
                functionName: "approve",
                args: [curationRewardsAddress, counterStake],
              }),
            });
          }
          calls.push({
            to: curationRewardsAddress,
            data: encodeFunctionData({
              abi: CurationRewardsABI,
              functionName: "reportContentWithAsset",
              args: [params.tokenId, params.evidenceURI, counterStake],
            }),
          });

          hash = await sendBatchContractTransactions(publicClient, chainId, calls, signingAccount, kernelAccount);
        }

        setTxHash(hash);
        const receiptInfo = await getReportedDisputeForTransaction(publicClient, hash);

        return {
          hash,
          disputeId: receiptInfo.disputeId,
          tokenId: receiptInfo.tokenId ?? params.tokenId,
          counterStake: receiptInfo.counterStake ?? counterStake,
          counterStakeToken: stakeToken,
        } satisfies ReportContentResult;
      } catch (err) {
        const normalized = normalizeContractWriteError(err);
        setError(normalized);
        throw normalized;
      } finally {
        setPending(false);
      }
    },
    [publicClient, chainId, address, status, kernelAccount, smartAccountAddress, resolveCounterStake]
  );

  const getRequiredCounterStake = useCallback(async () => {
    return readRequiredCounterStake();
  }, [readRequiredCounterStake]);

  return { report, getRequiredCounterStake, resolveCounterStake, pending, error, txHash };
}

/**
 * Hook to atomically mint and list a stem in a single UserOperation
 */
export function useMintAndListStem() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, token, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const mintAndList = useCallback(
    async (
      params: Omit<MintParams, 'to' | 'royaltyReceiver'> & Omit<ListParams, 'tokenId'> & {
        /**
         * Several license tiers (#2041): mints the summed editions and lists
         * each tier with its own price and amount in the same batch.
         */
        tiers?: PlannedTierListing[];
      }
    ) => {

      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);
        const callerAddress =
          (kernelAccount?.address as Address | undefined) ||
          (smartAccountAddress as Address | undefined) ||
          (address as Address);
        const tiers = params.tiers && params.tiers.length > 0 ? params.tiers : null;
        const mintParams = tiers
          ? { ...params, amount: tiers.reduce((sum, tier) => sum + tier.amount, BigInt(0)) }
          : params;
        const authorization = await resolveMintAuthorization(
          token,
          chainId,
          callerAddress,
          mintParams
        );
        if (authorization) {
          await assertMintAuthorizationSupported(
            publicClient,
            addresses.stemNFT as Address,
            callerAddress
          );
        }

        const tokenURI = authorization?.tokenURI || params.tokenURI;
        const royaltyReceiver =
          authorization?.royaltyReceiver || callerAddress;
        const mintAmount = authorization?.amount || mintParams.amount;
        const remixable = authorization?.remixable ?? params.remixable;
        const parentIds = authorization?.parentIds || params.parentIds;

        if (!tokenURI) {
          throw new Error("tokenURI is required when no mint authorization is provided");
        }

        // 1. Prepare Mint Call
        const mintCall = {
          to: addresses.stemNFT as Address,
          data: (resolvedAddress: Address) => encodeFunctionData({
            abi: StemNFTABI,
            functionName: authorization ? "mintAuthorized" : "mint",
            args: authorization
              ? [
                authorization.to,
                mintAmount,
                tokenURI,
                authorization.protectionId,
                royaltyReceiver,
                BigInt(authorization.royaltyBps),
                remixable,
                parentIds,
                authorization.deadline,
                authorization.nonce,
                authorization.signature,
              ]
              : [
                resolvedAddress,
                mintAmount,
                tokenURI,
                resolvedAddress,
                BigInt(params.royaltyBps),
                remixable,
                parentIds,
              ],
          }),
        };

        // 2. Prepare Approve Call
        const approveCall = {
          to: addresses.stemNFT as Address,
          data: encodeFunctionData({
            abi: StemNFTABI,
            functionName: "setApprovalForAll",
            args: [addresses.marketplace as Address, true],
          }),
        };

        // 3. Prepare List Call(s): one per license tier when tiers are given
        const listCalls = tiers
          ? buildListLastMintTierCalls(tiers, {
            paymentToken: params.paymentToken,
            durationSeconds: params.durationSeconds,
            releaseProtectionId: authorization?.protectionId ?? BigInt(0),
            marketplace: addresses.marketplace as Address,
          })
          : [{
            to: addresses.marketplace as Address,
            data: encodeFunctionData({
              abi: StemMarketplaceABI,
              functionName: "listLastMint",
              args: [
                mintAmount,
                params.pricePerUnit,
                params.paymentToken,
                params.durationSeconds,
                authorization?.protectionId ?? BigInt(0),
              ],
            }),
          }];

        // 4. Send as a single batch UserOperation
        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          [mintCall, approveCall, ...listCalls],
          address as Address,
          kernelAccount
        );

        const mintedEvents = await getStemMintedEventsForTransaction(publicClient, hash);
        const tokenId = mintedEvents[0]?.tokenId;
        const listingIds = tokenId != null
          ? await getListingIdsForTransaction(publicClient, hash, tokenId, addresses.marketplace as Address)
          : [];

        setTxHash(hash);
        return { hash, tokenId, listingIds };
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, token, chainId, kernelAccount, smartAccountAddress]
  );

  return { mintAndList, pending, error, txHash };
}

// ============ Batch Mint & List ============

export interface BatchStemItem {
  stemId: string;
  stemType: string;
  trackTitle: string;
  metadataUri?: string;
}

export type BatchStemStatus = "pending" | "processing" | "done" | "failed";

export interface BatchStemResult {
  stemId: string;
  status: BatchStemStatus;
  tokenId?: bigint;
  error?: string;
}

/**
 * Hook to batch mint & list multiple stems in a single UserOperation.
 *
 * Builds one approval plus N×2 calls (mint + list-last-mint per stem) and sends them
 * as one batch UserOp via sendBatchContractTransactions — one passkey
 * prompt total.
 */
export function useBatchMintAndList() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, token, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [results, setResults] = useState<BatchStemResult[]>([]);

  const executeBatch = useCallback(
    async (
      stems: BatchStemItem[],
      options?: {
        pricePerUnit?: bigint;
        paymentToken?: Address;
        durationSeconds?: bigint;
        releaseProtectionId?: bigint;
        licenseType?: "personal" | "remix" | "commercial";
        /**
         * Several license tiers per stem (#2041). Each stem mints the summed
         * editions and lists every tier; overrides pricePerUnit/licenseType.
         */
        tiers?: PlannedTierListing[];
        onProgress?: (results: BatchStemResult[]) => void;
        /** Called when recording a stem's listing intent fails (e.g. 401). */
        onNotifyFailed?: (stemId: string) => void;
      }
    ) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }
      if (stems.length === 0) return [];

      setPending(true);
      setError(null);

      const pricePerUnit = options?.pricePerUnit ?? BigInt("10000000000000000"); // 0.01 in 18-decimal fallback units
      const paymentToken = options?.paymentToken ?? ZERO_ADDRESS;
      const durationSeconds = options?.durationSeconds ?? BigInt(7 * 24 * 60 * 60); // 7 days
      const tiers: PlannedTierListing[] =
        options?.tiers && options.tiers.length > 0
          ? options.tiers
          : [{
            licenseType: options?.licenseType ?? "personal",
            pricePerUnit,
            amount: BigInt(1),
            ordinal: 0,
          }];
      const editionsPerStem = tiers.reduce((sum, tier) => sum + tier.amount, BigInt(0));

      // Initialize all stems as pending
      const initialResults: BatchStemResult[] = stems.map(s => ({
        stemId: s.stemId,
        status: "pending" as BatchStemStatus,
      }));
      setResults(initialResults);
      options?.onProgress?.(initialResults);

      try {
        const addresses = getContractAddresses(chainId);
        const callerAddress =
          (kernelAccount?.address as Address | undefined) ||
          (smartAccountAddress as Address | undefined) ||
          (address as Address);
        if (!token) {
          throw new Error("Not authenticated");
        }

        // 1. Build approval + N×2 calls array
        const calls: { to: Address; data: Hex | ((addr: Address) => Hex); value?: bigint }[] = [];
        const { authorizations } = await createBatchStemMintAuthorizations(token, {
          authorizations: stems.map((stem) => ({
            stemId: stem.stemId,
            chainId,
            minterAddress: callerAddress,
            to: callerAddress,
            amount: editionsPerStem.toString(),
            royaltyReceiver: callerAddress,
            royaltyBps: 500,
            remixable: true,
            parentIds: [],
            protectionId: options?.releaseProtectionId?.toString(),
          })),
        });
        await assertMintAuthorizationSupported(
          publicClient,
          addresses.stemNFT as Address,
          callerAddress
        );

        calls.push({
          to: addresses.stemNFT as Address,
          data: encodeFunctionData({
            abi: StemNFTABI,
            functionName: "setApprovalForAll",
            args: [addresses.marketplace as Address, true],
          }),
        });

        for (let i = 0; i < stems.length; i++) {
          const authorization = toAuthorizedMintParams(authorizations[i]);

          // Mint call
          calls.push({
            to: addresses.stemNFT as Address,
            data: () => encodeFunctionData({
              abi: StemNFTABI,
              functionName: "mintAuthorized",
              args: [
                authorization.to,
                authorization.amount,
                authorization.tokenURI,
                authorization.protectionId,
                authorization.royaltyReceiver,
                BigInt(authorization.royaltyBps),
                authorization.remixable,
                authorization.parentIds,
                authorization.deadline,
                authorization.nonce,
                authorization.signature,
              ],
            }),
          });

          // List call(s): one listLastMint per license tier
          calls.push(
            ...buildListLastMintTierCalls(tiers, {
              paymentToken,
              durationSeconds,
              releaseProtectionId: authorization.protectionId,
              marketplace: addresses.marketplace as Address,
            })
          );
        }

        // Mark all as processing
        const processingResults: BatchStemResult[] = stems.map(s => ({
          stemId: s.stemId,
          status: "processing" as BatchStemStatus,
        }));
        setResults(processingResults);
        options?.onProgress?.(processingResults);

        // 2. Send as a single batch UserOperation
        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          calls,
          address as Address,
          kernelAccount
        );

        const mintedEvents = await getStemMintedEventsForTransaction(publicClient, hash);
        const tokenIdByTokenUri = new Map(
          mintedEvents.map((event) => [event.tokenURI, event.tokenId] as const)
        );
        const fallbackTokenIds = mintedEvents.map((event) => event.tokenId);

        // 3. All succeeded — mark as done with actual token IDs when available
        const doneResults: BatchStemResult[] = stems.map((s, i) => ({
          stemId: s.stemId,
          status: "done" as BatchStemStatus,
          tokenId: tokenIdByTokenUri.get(authorizations[i].tokenURI) ?? fallbackTokenIds[i],
        }));
        setResults(doneResults);
        options?.onProgress?.(doneResults);

        // 4. Persist locally and notify mounted buttons in the same tab.
        // The wallet transaction succeeded, but the public marketplace listing
        // is not authoritative until the backend indexer exposes it.
        for (let i = 0; i < stems.length; i++) {
          const stemId = stems[i].stemId;
          const tokenId =
            tokenIdByTokenUri.get(authorizations[i].tokenURI) ?? fallbackTokenIds[i];
          if (tokenId == null) continue;
          persistStemMarketplaceStatus(stemId, "listing_pending", tokenId);
        }

        // 5. Notify backend for each stem (best-effort, non-blocking).
        // Several tiers carry their ordinal and, when readable from the
        // receipt, their on-chain listing id (#2041).
        let receiptLogs: Parameters<typeof listingIdsFromReceipt>[0] = [];
        if (tiers.length > 1) {
          try {
            const receipt = await publicClient.getTransactionReceipt({ hash: hash as Hex });
            receiptLogs = receipt.logs;
          } catch {
            receiptLogs = [];
          }
        }
        for (let i = 0; i < stems.length; i++) {
          const tokenId =
            tokenIdByTokenUri.get(authorizations[i].tokenURI) ?? fallbackTokenIds[i];
          if (tokenId == null) continue;
          void postNotifyListing(
            buildTierNotifyPayload({
              tokenId,
              chainId,
              seller: callerAddress,
              paymentToken,
              durationSeconds,
              transactionHash: hash,
              stemId: stems[i].stemId,
              tiers,
              listingIds: listingIdsFromReceipt(
                receiptLogs,
                tokenId,
                addresses.marketplace as Address
              ),
            }),
            token
          ).then((result) => {
            // The indexer still records the listing; the caller only shows
            // a non-blocking notice that the tier label may lag.
            if (!result.ok) options?.onNotifyFailed?.(stems[i].stemId);
          });
        }

        return doneResults;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);

        // Mark all as failed
        const failedResults: BatchStemResult[] = stems.map(s => ({
          stemId: s.stemId,
          status: "failed" as BatchStemStatus,
          error: error.message,
        }));
        setResults(failedResults);
        options?.onProgress?.(failedResults);

        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, token, chainId, kernelAccount, smartAccountAddress]
  );

  return { executeBatch, pending, error, results };
}

// Helper to send batch transactions via Kernel client (unified path)
export async function sendBatchContractTransactions(
  publicClient: PublicClient,
  chainId: number,
  calls: { to: Address; data: Hex | ((addr: Address) => Hex); value?: bigint }[],
  userAddress?: Address,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kernelAccount?: any
): Promise<string> {
  const sdk = await import("@zerodev/sdk");
  const { createKernelAccountClient } = sdk;

  let account = kernelAccount ?? (await emailAccountAfterReload(publicClient, chainId));

  if (!account) {
    const projectId = getZeroDevProjectId();
    const passkey = await import("@zerodev/passkey-validator");
    const { toPasskeyValidator, toWebAuthnKey, PasskeyValidatorContractVersion } = passkey;

    const accountConfig = getKernelAccountConfig(chainId);
    const { entryPoint, kernelVersion } = accountConfig;

    const passkeyServerUrl = getPasskeyServerUrl(projectId);

    // #2875: with the remembered public key the only unlock is the signature.
    const knownKey = rememberedPasskeyKey(userAddress);
    const webAuthnKey = knownKey ?? await toWebAuthnKey({
      passkeyName: "Resonate",
      passkeyServerUrl,
      mode: passkey.WebAuthnMode.Login,
      rpID: getPasskeyRpId(),
      // #2875: ask for the passkey this browser signed in with, not the whole list.
      passkeyServerHeaders: passkeyHintHeaders(),
    });

    const passkeyValidator = await toPasskeyValidator(publicClient, {
      webAuthnKey,
      entryPoint,
      kernelVersion,
      validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
    });

    account = await sdk.createKernelAccount(publicClient, {
      plugins: { sudo: passkeyValidator },
      ...accountConfig,
    });
  }

  // Auto-fund on local dev
  const totalValue = calls.reduce((sum, c) => sum + (c.value || BigInt(0)), BigInt(0));
  await ensureLocalFunding(publicClient, account.address as Address, totalValue);

  const bundlerUrl = getBundlerUrl(chainId);
  const mappedTransport = createMappedTransport(bundlerUrl);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clientOpts: any = {
    account,
    chain: publicClient.chain,
    bundlerTransport: mappedTransport,
  };

  if (isPaymasterEnabled(chainId)) {
    const { createZeroDevPaymasterClient } = await import("@zerodev/sdk");
    clientOpts.paymaster = createZeroDevPaymasterClient({
      chain: publicClient.chain,
      transport: http(bundlerUrl),
    });
  }

  const kernelClient = await createKernelAccountClient(clientOpts);

  // Send batch as a single UserOperation
  let userOpHash: string;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    userOpHash = await (kernelClient as any).sendUserOperation({
      calls: calls.map(c => ({
        to: c.to,
        data: typeof c.data === 'function' ? c.data(account.address as Address) : c.data,
        value: c.value || BigInt(0),
      })),
    });
  } catch (error) {
    throw normalizeContractWriteError(error);
  }

  let receipt: { success?: boolean; receipt: { status?: string; transactionHash: string } };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    receipt = await (kernelClient as unknown as any).waitForUserOperationReceipt({
      hash: userOpHash,
    });
  } catch (error) {
    throw normalizeContractWriteError(error);
  }

  const hash = receipt.receipt.transactionHash;
  if (receipt.success === false || receipt.receipt.status === "reverted") {
    throw normalizeContractWriteError(
      new Error(
        `Smart account transaction reverted on-chain. UserOp ${userOpHash} produced transaction ${hash}, but no contract changes were applied.`
      )
    );
  }

  console.log("[AA] Batch Transaction submitted! Hash:", hash);
  return hash;
}

// ... existing code ...

/**
 * Hook to list a stem on the marketplace
 */
export function useListStem() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const list = useCallback(
    async (params: ListParams) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);

        // First, approve marketplace to transfer NFTs
        const approveData = encodeFunctionData({
          abi: StemNFTABI,
          functionName: "setApprovalForAll",
          args: [addresses.marketplace, true],
        });

        // Then create listing
        const listData = encodeFunctionData({
          abi: StemMarketplaceABI,
          functionName: "list",
          args: [
            params.tokenId,
            params.amount,
            params.pricePerUnit,
            params.paymentToken,
            params.durationSeconds,
          ],
        });

        // Batch both approval and listing into a single UserOperation
        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          [
            { to: addresses.stemNFT, data: approveData },
            { to: addresses.marketplace, data: listData }
          ],
          address as Address,
          kernelAccount
        );

        setTxHash(hash);
        return hash;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount]
  );

  return { list, pending, error, txHash };
}

/**
 * Hook to list one stem under several license tiers in a single batched
 * UserOperation (#2041): marketplace approval, minting any missing editions,
 * then one list() per tier, following a plan from planTierListings().
 */
export function useListStemTiers() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const listTiers = useCallback(
    async (
      plan: ListTiersPlan,
      params: { tokenId: bigint; paymentToken: Address; durationSeconds: bigint }
    ) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);
        const calls = buildListTiersCalls(plan, {
          tokenId: params.tokenId,
          paymentToken: params.paymentToken,
          durationSeconds: params.durationSeconds,
          stemNFT: addresses.stemNFT as Address,
          marketplace: addresses.marketplace as Address,
        });

        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          calls,
          address as Address,
          kernelAccount
        );
        const listingIds = await getListingIdsForTransaction(
          publicClient,
          hash,
          params.tokenId,
          addresses.marketplace as Address
        );

        setTxHash(hash);
        return { hash, listingIds };
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount]
  );

  return { listTiers, pending, error, txHash };
}

const IS_APPROVED_FOR_ALL_ABI = parseAbi([
  "function isApprovedForAll(address account, address operator) view returns (bool)",
]);

/** A relist chunk that would revert, found before asking for a signature (#2030). */
export class RelistPreflightError extends Error {
  readonly listing: RelistChunkListing;

  constructor(message: string, listing: RelistChunkListing) {
    super(message);
    this.name = "RelistPreflightError";
    this.listing = listing;
  }
}

function isRevertError(err: unknown): boolean {
  return err instanceof BaseError
    && Boolean(err.walk((cause) => cause instanceof ExecutionRevertedError || cause instanceof RawContractError));
}

/**
 * Simulate each list() of a chunk from the seller's account so a failing
 * stem can be named before the user signs. Only meaningful once the
 * marketplace is approved; RPC trouble other than a revert is ignored and the
 * chunk is sent as usual.
 */
async function preflightRelistChunk(
  publicClient: PublicClient,
  owner: Address,
  chunk: RelistChunk
): Promise<void> {
  const offset = chunk.includeApproval ? 1 : 0;
  const results = await Promise.all(
    chunk.listings.map(async (listing, index) => {
      const call = chunk.calls[index + offset];
      if (!call || typeof call.data !== "string") return null;
      try {
        await publicClient.call({ account: owner, to: call.to, data: call.data });
        return null;
      } catch (err) {
        return isRevertError(err) ? { listing, err } : null;
      }
    })
  );
  const failure = results.find((result) => result !== null);
  if (failure) {
    throw new RelistPreflightError(normalizeContractWriteError(failure.err).message, failure.listing);
  }
}

/**
 * True unless the marketplace is known to be approved to move the owner's
 * stems. An unknown approval state includes the (idempotent) approval call.
 */
async function marketplaceNeedsApproval(
  publicClient: PublicClient,
  chainId: number,
  owner: Address | null
): Promise<boolean> {
  if (!owner) return true;
  const addresses = getContractAddresses(chainId);
  try {
    const approved = await publicClient.readContract({
      address: addresses.stemNFT as Address,
      abi: IS_APPROVED_FOR_ALL_ABI,
      functionName: "isApprovedForAll",
      args: [owner, addresses.marketplace as Address],
    });
    return !approved;
  } catch {
    return true;
  }
}

/**
 * Relist several stems with one confirmation per chunk (#2030). planRelist
 * checks the marketplace approval once and splits the selection into chunks;
 * sendRelistChunk sends one chunk as a single batched UserOperation and reads
 * the new listing ids per token from its receipt.
 */
export function useRelistMany() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const owner = (smartAccountAddress || address || null) as Address | null;

  const planRelist = useCallback(
    async (items: RelistItem[], terms: RelistTerms): Promise<RelistChunk[]> => {
      const addresses = getContractAddresses(chainId);
      const needsApproval = await marketplaceNeedsApproval(publicClient, chainId, owner);
      return planRelistChunks(items, {
        terms,
        needsApproval,
        stemNFT: addresses.stemNFT as Address,
        marketplace: addresses.marketplace as Address,
      });
    },
    [publicClient, chainId, owner]
  );

  const sendRelistChunk = useCallback(
    async (chunk: RelistChunk): Promise<{ hash: string; listingIdsByToken: Map<string, bigint[]> }> => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }
      setPending(true);
      try {
        const addresses = getContractAddresses(chainId);
        if (!chunk.includeApproval && owner) {
          await preflightRelistChunk(publicClient, owner, chunk);
        }
        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          chunk.calls,
          address as Address,
          kernelAccount
        );
        let logs: Parameters<typeof listingIdsFromReceipt>[0] = [];
        try {
          const receipt = await publicClient.getTransactionReceipt({ hash: hash as Hex });
          logs = receipt.logs;
        } catch {
          // Best-effort: notifies fall back to ordinals without listing ids.
        }
        const listingIdsByToken = new Map(
          chunk.groups.map((group) => [
            group.tokenId.toString(),
            listingIdsFromReceipt(logs, group.tokenId, addresses.marketplace as Address),
          ])
        );
        return { hash, listingIdsByToken };
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount, owner]
  );

  return { planRelist, sendRelistChunk, pending };
}

/**
 * Edit a live listing in one confirmation (#2480): cancel(oldListingId) and the
 * new list() travel in one batched UserOperation, so a failure (including a
 * dismissed passkey prompt) leaves the old listing active. The new list() is
 * simulated first, like a relist chunk, so a failing new price is reported
 * before the seller signs; cancel() does not affect it (listings are not escrowed).
 */
export function useEditListing() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount, smartAccountAddress } = useAuth();
  const [pending, setPending] = useState(false);
  const owner = (smartAccountAddress || address || null) as Address | null;

  const editListing = useCallback(
    async (
      listingId: bigint,
      item: RelistItem,
      terms: RelistTerms
    ): Promise<{ plan: ListingEditPlan; hash: string; listingIdsByToken: Map<string, bigint[]> }> => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }
      setPending(true);
      try {
        const addresses = getContractAddresses(chainId);
        const needsApproval = await marketplaceNeedsApproval(publicClient, chainId, owner);
        const plan = planListingEdit({
          listingId,
          item,
          terms,
          needsApproval,
          stemNFT: addresses.stemNFT as Address,
          marketplace: addresses.marketplace as Address,
        });
        if (!plan.relist.includeApproval && owner) {
          await preflightRelistChunk(publicClient, owner, plan.relist);
        }
        const hash = await sendBatchContractTransactions(
          publicClient,
          chainId,
          plan.calls,
          address as Address,
          kernelAccount
        );
        let logs: Parameters<typeof listingIdsFromReceipt>[0] = [];
        try {
          const receipt = await publicClient.getTransactionReceipt({ hash: hash as Hex });
          logs = receipt.logs;
        } catch {
          // Best-effort: the notify falls back to the ordinal without a listing id.
        }
        const listingIdsByToken = new Map([
          [item.tokenId.toString(), listingIdsFromReceipt(logs, item.tokenId, addresses.marketplace as Address)],
        ]);
        return { plan, hash, listingIdsByToken };
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount, owner]
  );

  return { editListing, pending };
}

/**
 * Hook to buy a stem from the marketplace
 */
export function useBuyStem() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const buy = useCallback(
    async (listingId: bigint, amount: bigint) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);

        // Get quote to know how much to send and listing to resolve native vs ERC-20 payment.
        const quote = await quoteBuy(publicClient, chainId, listingId, amount);
        const listing = await getListing(publicClient, chainId, listingId);

        const plan = buildDirectMarketplaceBuyPlan({
          marketplaceAddress: addresses.marketplace,
          listingId,
          amount,
          paymentToken: listing.paymentToken,
          totalPrice: quote.totalPrice,
        });

        const hash = plan.rail === "native"
          ? await sendContractTransaction(
              publicClient,
              chainId,
              plan.calls[0].to,
              plan.calls[0].data,
              plan.value,
              address as Address,
              kernelAccount
            )
          : await sendBatchContractTransactions(
              publicClient,
              chainId,
              [
                ...plan.calls,
              ],
              address as Address,
              kernelAccount
            );

        setTxHash(hash);
        return hash;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount]
  );

  return { buy, pending, error, txHash };
}

/**
 * Hook to cancel a listing
 */
export function useCancelListing() {
  const { publicClient, chainId } = useZeroDev();
  const { address, status, kernelAccount } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const cancel = useCallback(
    async (listingId: bigint) => {
      if (status !== "authenticated" || !address) {
        throw new Error("Wallet not connected");
      }

      setPending(true);
      setError(null);
      setTxHash(null);

      try {
        const addresses = getContractAddresses(chainId);

        const data = encodeFunctionData({
          abi: StemMarketplaceABI,
          functionName: "cancel",
          args: [listingId],
        });

        const hash = await sendContractTransaction(
          publicClient,
          chainId,
          addresses.marketplace,
          data,
          BigInt(0),
          address as Address,
          kernelAccount
        );

        setTxHash(hash);
        return hash;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        setError(error);
        throw error;
      } finally {
        setPending(false);
      }
    },
    [publicClient, address, status, chainId, kernelAccount]
  );

  return { cancel, pending, error, txHash };
}
