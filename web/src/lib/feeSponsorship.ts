import { http, type Chain } from "viem";
import { getPaymasterUrl, isPaymasterEnabled } from "./bundlerConfig";

/**
 * The actions Resonate pays the network fee for, when the deployment sponsors
 * fees at all. The server holds the same list and has the last word: this one
 * only decides when to ask, so an action that is not on it never waits on a
 * refusal.
 */
export type SponsoredAction = "anchor_release" | "buy" | "pledge" | "claim_refund" | "sign_in_method";

export const SPONSORED_ACTIONS: readonly SponsoredAction[] = [
  "anchor_release",
  "buy",
  "pledge",
  "claim_refund",
  "sign_in_method",
];

/** Whether to ask for this action's fee to be sponsored. */
export function sponsorsFee(chainId: number, action?: SponsoredAction | null): boolean {
  return !!action && SPONSORED_ACTIONS.includes(action) && isPaymasterEnabled(chainId);
}

/** Sponsoring was asked for and not given: refused, over the daily cap, or unreachable. */
export class SponsorshipUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("Fee sponsorship is not available for this action.", { cause });
    this.name = "SponsorshipUnavailableError";
  }
}

export function isSponsorshipUnavailable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    if (current instanceof SponsorshipUnavailableError) return true;
    if ((current as { name?: unknown }).name === "SponsorshipUnavailableError") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

type PaymasterCalls = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getPaymasterStubData: (parameters: any) => Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getPaymasterData: (parameters: any) => Promise<any>;
};

/** Marks any failure of a paymaster call, so the sender can tell it from a failure of the action. */
export function markSponsorshipFailures(paymaster: PaymasterCalls): PaymasterCalls {
  const marked =
    (call: PaymasterCalls["getPaymasterData"]): PaymasterCalls["getPaymasterData"] =>
    async (parameters) => {
      try {
        return await call(parameters);
      } catch (error) {
        throw new SponsorshipUnavailableError(error);
      }
    };
  return {
    getPaymasterStubData: marked((parameters) => paymaster.getPaymasterStubData(parameters)),
    getPaymasterData: marked((parameters) => paymaster.getPaymasterData(parameters)),
  };
}

/** The paymaster to hand an account client for a sponsored action. */
export async function sponsoringPaymaster(chain: Chain | undefined): Promise<PaymasterCalls> {
  const { createZeroDevPaymasterClient } = await import("@zerodev/sdk");
  // The paymaster provider is not the bundler: the question goes to its own address.
  const client = createZeroDevPaymasterClient({ chain, transport: http(getPaymasterUrl()) });
  return markSponsorshipFailures(client as unknown as PaymasterCalls);
}

/**
 * Sends an action with its fee sponsored when it is on the list, and with the
 * account's own fee money otherwise. When sponsoring is asked for and not
 * given, the action is sent again self-paid: the paymaster answers before the
 * person is asked to confirm anything, so they confirm once.
 */
export async function withFeeSponsorship<T>(input: {
  chainId: number;
  action?: SponsoredAction | null;
  send: (sponsored: boolean) => Promise<T>;
}): Promise<T> {
  if (!sponsorsFee(input.chainId, input.action)) return input.send(false);
  try {
    return await input.send(true);
  } catch (error) {
    if (!isSponsorshipUnavailable(error)) throw error;
    // A paymaster that tries the operation out reports the action's own
    // failure (a sold-out listing, a closed campaign). Sending it again would
    // fail the same way, or hide the reason behind a request for fee money.
    const actionFailure = actionFailureBehind(error);
    if (actionFailure) throw actionFailure;
    return input.send(false);
  }
}

/** The paymaster's own error when it says the operation reverted, or null. */
export function actionFailureBehind(error: unknown): unknown | null {
  let current: unknown = error;
  let behindMarker = false;
  let paymasterError: unknown = null;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    const isMarker =
      current instanceof SponsorshipUnavailableError ||
      (current as { name?: unknown }).name === "SponsorshipUnavailableError";
    if (isMarker) {
      behindMarker = true;
    } else if (behindMarker) {
      paymasterError ??= current;
      const text = [
        (current as { message?: unknown }).message,
        (current as { details?: unknown }).details,
        (current as { shortMessage?: unknown }).shortMessage,
      ]
        .filter((part): part is string => typeof part === "string")
        .join(" ");
      if (/revert/i.test(text)) return paymasterError;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}
