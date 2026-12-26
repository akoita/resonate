import type { Address, PublicClient } from "viem";
import { claimWelcomeFunds } from "./api";
import { TOKEN_KEY } from "./authSession";
import { isLocalDevEnvironment, isPaymasterEnabled } from "./bundlerConfig";
import { FeeMoneyMissingError, type FeeMoneyGap } from "./feeMoneyError";
import { sponsorsFee, type SponsoredAction } from "./feeSponsorship";
import { isTestMoneyChain } from "./walletPlainWords";

/**
 * The small network fee an action costs. A person never has to think about it:
 * on a test network an account with nothing gets its free welcome money here,
 * just before the action, and the action goes on.
 */

type BalanceReader = Pick<PublicClient, "getBalance">;

const POLL_MS = 2_000;
const ARRIVAL_MS = 45_000;
/** Money recorded as sent earlier: only a transfer still on its way is worth waiting for. */
const EARLIER_ARRIVAL_MS = 10_000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Whether the Wallet page offers fee money to an account that has none.
 *
 * A local chain funds accounts by itself. Where Resonate pays the fee of
 * everyday actions (buying, pledging, refunds), minting and listing still pay
 * their own, so a test network keeps offering its free fee money; a real
 * network does not push fee money on people who may never need it, and the
 * action that needs it says so in place.
 */
export function offersFeeMoneyHelp(chainId: number): boolean {
  if (isLocalDevEnvironment(chainId)) return false;
  return !isPaymasterEnabled(chainId) || isTestMoneyChain(chainId);
}

async function arrived(client: BalanceReader, address: Address, withinMs: number, wait: typeof pause): Promise<boolean> {
  for (let waited = 0; waited < withinMs; waited += POLL_MS) {
    await wait(POLL_MS);
    const balance = await client.getBalance({ address }).catch(() => 0n);
    if (balance > 0n) {
      // The service that sends the action may read the chain a moment later than we do.
      await wait(POLL_MS);
      return true;
    }
  }
  return false;
}

/** Asks for the free welcome money and waits until it is there. Returns what went wrong, or null. */
export async function getFeeMoney(
  input: { client: BalanceReader; address: Address; token: string },
  { claim = claimWelcomeFunds, wait = pause }: { claim?: typeof claimWelcomeFunds; wait?: typeof pause } = {},
): Promise<FeeMoneyGap | null> {
  let answer: Awaited<ReturnType<typeof claimWelcomeFunds>>;
  try {
    answer = await claim(input.token);
  } catch {
    return "notSent";
  }
  const { result, welcome } = answer;
  if (result.status === "failed") return "notSent";
  if (result.status === "sent") {
    // Only test dollars went out: they cannot pay the fee.
    if (!result.amountEth) return welcome.eth === "failed" ? "notSent" : welcome.eth === "sent" ? "used" : "missing";
    return (await arrived(input.client, input.address, ARRIVAL_MS, wait)) ? null : "late";
  }
  if (result.reason === "daily_limit") return "dailyLimit";
  if (result.reason === "already_attempted") {
    return (await arrived(input.client, input.address, EARLIER_ARRIVAL_MS, wait)) ? null : "used";
  }
  return "missing";
}

/**
 * Makes sure an account can pay the network fee, getting its free test money
 * when it has none. Throws {@link FeeMoneyMissingError} when it still has none.
 * Nothing is needed for an action whose fee Resonate pays: name it in
 * `sponsoredAction`.
 */
export async function ensureFeeMoney(
  input: {
    client: BalanceReader;
    chainId: number;
    address: Address;
    token?: string | null;
    onGetting?: () => void;
    sponsoredAction?: SponsoredAction;
  },
  deps?: Parameters<typeof getFeeMoney>[1],
): Promise<void> {
  const { client, chainId, address } = input;
  if (isLocalDevEnvironment(chainId) || sponsorsFee(chainId, input.sponsoredAction)) return;
  let balance: bigint;
  try {
    balance = await client.getBalance({ address });
  } catch {
    // An unreadable balance proves nothing: let the action itself decide.
    return;
  }
  if (balance > 0n) return;
  const token = input.token ?? (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY));
  if (!token || !isTestMoneyChain(chainId)) throw new FeeMoneyMissingError();
  input.onGetting?.();
  const gap = await getFeeMoney({ client, address, token }, deps);
  if (gap) throw new FeeMoneyMissingError(gap);
}
