import {
  decodeAbiParameters,
  decodeFunctionData,
  getAddress,
  isAddress,
  isHex,
  parseAbi,
  size,
  slice,
  toFunctionSelector,
  type Address,
  type Hex,
} from "viem";

/**
 * Which account operations Resonate pays the network fee for.
 *
 * The list is short on purpose: a person buying, pledging, taking a refund,
 * anchoring a release or changing how they sign in never needs fee money.
 * Everything else an account can do pays its own fee.
 *
 * This file only reads an operation's call data. It holds no key, signs
 * nothing and moves no money: the paymaster provider decides and pays, and it
 * asks this list first. A refusal here costs a person nothing but the
 * sponsorship; their action still goes through with their own fee money.
 */
export type SponsoredAction = "anchor_release" | "buy" | "pledge" | "claim_refund" | "sign_in_method";

export const SPONSORED_ACTIONS: readonly SponsoredAction[] = [
  "anchor_release",
  "buy",
  "pledge",
  "claim_refund",
  "sign_in_method",
];

export interface AccountCall {
  to: Address;
  value: bigint;
  data: Hex;
}

/** The contracts a sponsored call may reach on one chain. Null means not deployed there. */
export interface SponsoredCallTargets {
  contentProtection: Address | null;
  marketplace: Address | null;
  showEscrow: Address | null;
  /** Tokens whose `approve` toward one of the contracts above may ride along. */
  paymentTokens: readonly Address[];
  /** Where a purchase paid by direct transfer (x402) sends its payment token. */
  purchasePayTo: Address | null;
}

export type SponsorshipRefusal =
  | "unreadable_call_data"
  | "too_many_calls"
  | "call_not_on_list"
  | "no_named_action";

export type SponsoredCallsVerdict =
  | { sponsored: true; action: SponsoredAction; calls: number }
  | { sponsored: false; reason: SponsorshipRefusal };

/** An approval plus a crate of purchases fits well under this. */
export const MAX_SPONSORED_CALLS = 32;
/** Call data past this size is refused unread. */
export const MAX_CALL_DATA_BYTES = 48 * 1024;

const EXECUTE_ABI = parseAbi(["function execute(bytes32 mode, bytes executionCalldata)"]);
const EXECUTE_SELECTOR = toFunctionSelector(EXECUTE_ABI[0]);

// ERC-7579 execution mode: call type (1 byte), exec type (1 byte), then 30
// bytes this app never sets. Only "one call" and "a batch of calls", both
// reverting as a whole on failure, are read. A delegatecall, a "try" batch or
// a mode carrying a selector or payload is refused.
const MODE_SINGLE = `0x${"00".repeat(32)}`;
const MODE_BATCH = `0x01${"00".repeat(31)}`;

const BATCH_PARAMETERS = [
  {
    type: "tuple[]",
    components: [
      { name: "target", type: "address" },
      { name: "value", type: "uint256" },
      { name: "callData", type: "bytes" },
    ],
  },
] as const;

const selector = (signature: string) => toFunctionSelector(`function ${signature}`);

const ATTEST_RELEASE = selector("attestRelease(uint256,bytes32,bytes32,string,uint256,bytes)");
const STAKE_FOR_RELEASE = selector("stakeForRelease(uint256)");
const STAKE_FOR_RELEASE_WITH_ASSET = selector("stakeForReleaseWithAsset(uint256,address,uint256)");
const BUY = selector("buy(uint256,uint256)");
const PLEDGE = selector("pledge(uint256,uint256)");
const CLAIM_REFUND = selector("claimRefund(uint256)");
const APPROVE = selector("approve(address,uint256)");
const TRANSFER = selector("transfer(address,uint256)");

/**
 * The two calls an account makes on itself to add or remove a way to sign in:
 * install a validator, or remove one. `execute` is not among them, so a call
 * cannot hide another batch inside.
 */
const INSTALL_MODULE = selector("installModule(uint256,address,bytes)");
const UNINSTALL_VALIDATION = selector("uninstallValidation(bytes21,bytes,bytes)");
const SIGN_IN_SELECTORS: ReadonlySet<string> = new Set([INSTALL_MODULE, UNINSTALL_VALIDATION]);

/** ERC-7579 module type of a validator, and the matching first byte of a validation id. */
const MODULE_TYPE_VALIDATOR = 1n;
const VALIDATION_TYPE_VALIDATOR = "0x01";

/**
 * The sign-in validators the app installs: the provider's audited ECDSA
 * validator (the email key) and its passkey validator. They are the same
 * contracts on every chain. Installing anything else runs code Resonate does
 * not know, so it is not sponsored.
 */
export const SIGN_IN_VALIDATORS: readonly Address[] = [
  "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57",
  "0x7ab16Ff354AcB328452F1D445b3Ddee9a91e9e69",
];

const INSTALL_MODULE_PARAMETERS = [{ type: "uint256" }, { type: "address" }, { type: "bytes" }] as const;
const UNINSTALL_VALIDATION_PARAMETERS = [{ type: "bytes21" }, { type: "bytes" }, { type: "bytes" }] as const;
// A validator's install data: a hook address (20 bytes), then the validator's
// own data, the hook's data and the selector the validator may call.
const VALIDATOR_INSTALL_PARAMETERS = [{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }] as const;
/** "No hook", as the account reads it: the zero address or address one. */
const NO_HOOK: ReadonlySet<string> = new Set([`0x${"00".repeat(20)}`, `0x${"00".repeat(19)}01`]);

/**
 * Whether a validator install names no hook. A hook is a contract the account
 * calls during the install, so an install that names one runs code Resonate
 * does not know.
 */
function installsNoHook(initData: Hex): boolean {
  if (size(initData) < 20 || !NO_HOOK.has(slice(initData, 0, 20).toLowerCase())) return false;
  if (size(initData) === 20) return true;
  const [, hookData, selectorData] = decodeAbiParameters(VALIDATOR_INSTALL_PARAMETERS, slice(initData, 20));
  return size(hookData) === 0 && (size(selectorData) === 0 || selectorData.toLowerCase() === EXECUTE_SELECTOR);
}

function isSignInValidator(address: string): boolean {
  return SIGN_IN_VALIDATORS.some((validator) => same(validator, address));
}

/** Whether a call an account makes on itself installs or removes one of the known sign-in validators. */
function changesSignInMethod(data: Hex): boolean {
  try {
    const fn = selectorOf(data);
    if (fn === INSTALL_MODULE) {
      const [moduleType, module, initData] = decodeAbiParameters(INSTALL_MODULE_PARAMETERS, slice(data, 4));
      return moduleType === MODULE_TYPE_VALIDATOR && isSignInValidator(module) && installsNoHook(initData);
    }
    if (fn === UNINSTALL_VALIDATION) {
      const [validationId, , hookDeinitData] = decodeAbiParameters(UNINSTALL_VALIDATION_PARAMETERS, slice(data, 4));
      // One type byte, then the validator's address. Data for a hook would have the account call one.
      return (
        slice(validationId, 0, 1).toLowerCase() === VALIDATION_TYPE_VALIDATOR &&
        isSignInValidator(slice(validationId, 1)) &&
        size(hookDeinitData) === 0
      );
    }
    return false;
  } catch {
    return false;
  }
}

const TOKEN_CALL_PARAMETERS = [{ type: "address" }, { type: "uint256" }] as const;
const TWO_NUMBERS = [{ type: "uint256" }, { type: "uint256" }] as const;
const ONE_NUMBER = [{ type: "uint256" }] as const;

/** The call's arguments when they are exactly `parameters`, or null: a bare selector is not a call the app sends. */
function argumentsOf<const T extends readonly { type: string }[]>(data: Hex, parameters: T) {
  try {
    if (size(data) !== 4 + 32 * parameters.length) return null;
    return decodeAbiParameters(parameters as never, slice(data, 4)) as unknown as readonly (bigint | string)[];
  } catch {
    return null;
  }
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

function selectorOf(data: Hex): string | null {
  return size(data) >= 4 ? slice(data, 0, 4).toLowerCase() : null;
}

/**
 * The calls inside an account operation, or null when the call data is not
 * one of the shapes this app sends.
 */
export function decodeAccountCalls(sender: Address, callData: string): AccountCall[] | null {
  if (!isHex(callData, { strict: true }) || size(callData) > MAX_CALL_DATA_BYTES) return null;
  const outer = selectorOf(callData);
  if (!outer) return null;

  // A single call an account makes on itself is sent as the call data itself.
  if (SIGN_IN_SELECTORS.has(outer)) {
    return [{ to: sender, value: 0n, data: callData }];
  }
  if (outer !== EXECUTE_SELECTOR) return null;

  try {
    const { args } = decodeFunctionData({ abi: EXECUTE_ABI, data: callData });
    const [mode, execution] = args;
    if (mode.toLowerCase() === MODE_SINGLE) {
      // target (20 bytes) + value (32 bytes) + the call's own data.
      if (size(execution) < 52) return null;
      return [
        {
          to: getAddress(slice(execution, 0, 20)),
          value: BigInt(slice(execution, 20, 52)),
          data: size(execution) > 52 ? slice(execution, 52) : "0x",
        },
      ];
    }
    if (mode.toLowerCase() === MODE_BATCH) {
      const [batch] = decodeAbiParameters(BATCH_PARAMETERS, execution);
      return batch.map((call) => ({ to: getAddress(call.target), value: call.value, data: call.callData }));
    }
    return null;
  } catch {
    return null;
  }
}

type CallKind = SponsoredAction | "approval" | null;

function classifyCall(call: AccountCall, sender: Address, targets: SponsoredCallTargets): CallKind {
  const fn = selectorOf(call.data);
  if (!fn) return null;

  if (same(call.to, sender)) {
    return call.value === 0n && changesSignInMethod(call.data) ? "sign_in_method" : null;
  }

  if (same(call.to, targets.contentProtection)) {
    // A deposit in the network's own coin travels as the call's value.
    if (fn === STAKE_FOR_RELEASE) return "anchor_release";
    if (call.value !== 0n) return null;
    return fn === ATTEST_RELEASE || fn === STAKE_FOR_RELEASE_WITH_ASSET ? "anchor_release" : null;
  }

  if (call.value !== 0n) return null;

  if (same(call.to, targets.marketplace)) {
    // buy(listingId, amount): at least one edition.
    const args = fn === BUY ? argumentsOf(call.data, TWO_NUMBERS) : null;
    return args && (args[1] as bigint) > 0n ? "buy" : null;
  }

  if (same(call.to, targets.showEscrow)) {
    if (fn === PLEDGE) {
      // pledge(campaignId, amount): a pledge of nothing is not a pledge.
      const args = argumentsOf(call.data, TWO_NUMBERS);
      return args && (args[1] as bigint) > 0n ? "pledge" : null;
    }
    return fn === CLAIM_REFUND && argumentsOf(call.data, ONE_NUMBER) ? "claim_refund" : null;
  }

  if (targets.paymentTokens.some((token) => same(token, call.to)) && (fn === APPROVE || fn === TRANSFER)) {
    try {
      if (size(call.data) !== 4 + 64) return null;
      const [counterparty, amount] = decodeAbiParameters(TOKEN_CALL_PARAMETERS, slice(call.data, 4));
      if (fn === TRANSFER) {
        // A purchase paid by direct transfer: only toward the address purchases are paid to, and never of nothing.
        return same(targets.purchasePayTo, counterparty) && amount > 0n ? "buy" : null;
      }
      const allowed = [targets.contentProtection, targets.marketplace, targets.showEscrow];
      return allowed.some((address) => same(address, counterparty)) ? "approval" : null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Whether every call in an operation is on the list. One call off the list
 * refuses the whole operation, and an approval alone is not an action.
 */
export function judgeSponsoredCalls(
  sender: string,
  callData: string,
  targets: SponsoredCallTargets,
): SponsoredCallsVerdict {
  if (!isAddress(sender, { strict: false })) return { sponsored: false, reason: "unreadable_call_data" };
  const account = getAddress(sender);
  const calls = decodeAccountCalls(account, callData);
  if (!calls || calls.length === 0) return { sponsored: false, reason: "unreadable_call_data" };
  if (calls.length > MAX_SPONSORED_CALLS) return { sponsored: false, reason: "too_many_calls" };

  let action: SponsoredAction | null = null;
  for (const call of calls) {
    const kind = classifyCall(call, account, targets);
    if (!kind) return { sponsored: false, reason: "call_not_on_list" };
    if (kind !== "approval" && !action) action = kind;
  }
  if (!action) return { sponsored: false, reason: "no_named_action" };
  return { sponsored: true, action, calls: calls.length };
}

/**
 * The validators a Resonate account signs with: the provider's ECDSA validator
 * (email and Google sign-in) and its passkey validators (the one new accounts
 * are created with, and the one an added passkey uses).
 */
export const ACCOUNT_VALIDATORS: readonly Address[] = [
  ...SIGN_IN_VALIDATORS,
  "0xD990393C670dCcE8b4d8F858FB98c9912dBFAa06",
];

export interface SponsoredNonce {
  /** The 192-bit key the entry point keeps a sequence for. */
  key: bigint;
  /** The nonce in one spelling, so an operation is counted once however it was written. */
  canonical: string;
}

const MAX_UINT256 = (1n << 256n) - 1n;

/**
 * Reads an account operation's nonce, or null when it is not one a Resonate
 * account uses.
 *
 * The account packs who signs into the nonce: a mode byte, a type byte, the
 * validator's address (20 bytes) and a two-byte parallel key, then an
 * eight-byte sequence. The app always signs in the default mode, as the
 * account's main key or a second key, with one of the known validators and
 * parallel key zero. Holding nonces to that shape leaves a handful of valid
 * nonces per account at any moment, each the one its owner's next operation
 * uses: a stranger asking about someone else's account cannot use up its day.
 */
export function readSponsoredNonce(nonce: bigint): SponsoredNonce | null {
  if (nonce < 0n || nonce > MAX_UINT256) return null;
  const bytes = nonce.toString(16).padStart(64, "0");
  const mode = bytes.slice(0, 2);
  const type = bytes.slice(2, 4);
  const identifier = `0x${bytes.slice(4, 44)}`;
  const parallelKey = bytes.slice(44, 48);
  if (mode !== "00" || parallelKey !== "0000") return null;
  if (type !== "00" && type !== "01") return null;
  const knownValidator = ACCOUNT_VALIDATORS.some((validator) => same(validator, identifier));
  // The main key may also be named by no address at all.
  const unnamedMainKey = type === "00" && /^0x0{40}$/.test(identifier);
  if (!knownValidator && !unnamedMainKey) return null;
  return { key: nonce >> 64n, canonical: `0x${bytes}` };
}
