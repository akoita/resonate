/**
 * Pure utility functions for normalizing and formatting contract/bundler errors.
 *
 * Extracted from `useContracts.ts` and `BatchMintListModal.tsx` so they can be
 * tested without React, viem clients, or smart-account dependencies.
 */

import { FeeMoneyMissingError, saysFeeMoneyMissing } from "./feeMoneyError";
import { decodeAbiParameters, decodeErrorResult, type Hex } from "viem";
import { activeLocale } from "../i18n/format";

// ─── ABI fragments used only for error decoding ──────────────────────

export const knownContractErrorAbi = [
  {
    type: "error",
    name: "NotAttested",
    inputs: [{ name: "tokenId", type: "uint256" }],
  },
  {
    type: "error",
    name: "AccessControlUnauthorizedAccount",
    inputs: [
      { name: "account", type: "address" },
      { name: "neededRole", type: "bytes32" },
    ],
  },
  {
    type: "error",
    name: "MarketplaceNotApproved",
    inputs: [],
  },
  {
    type: "error",
    name: "NoRecentMint",
    inputs: [],
  },
  {
    type: "error",
    name: "PriceExceedsStakeCap",
    inputs: [],
  },
  {
    type: "error",
    name: "AlreadyAttested",
    inputs: [],
  },
  {
    type: "error",
    name: "AlreadyStaked",
    inputs: [],
  },
  {
    type: "error",
    name: "InsufficientStake",
    inputs: [],
  },
  {
    type: "error",
    name: "UnsupportedStakeAsset",
    inputs: [],
  },
  {
    type: "error",
    name: "UnexpectedETH",
    inputs: [],
  },
  {
    type: "error",
    name: "InvalidStakeAmount",
    inputs: [],
  },
  {
    type: "error",
    name: "TransferFailed",
    inputs: [],
  },
  {
    type: "error",
    name: "NotOwner",
    inputs: [],
  },
  {
    type: "error",
    name: "IsBlacklisted",
    inputs: [],
  },
  {
    type: "error",
    name: "SelfReport",
    inputs: [],
  },
  {
    type: "error",
    name: "InsufficientCounterStake",
    inputs: [],
  },
  {
    type: "error",
    name: "ActiveDisputeExists",
    inputs: [],
  },
  {
    type: "error",
    name: "AlreadyReported",
    inputs: [],
  },
  {
    type: "error",
    name: "NotStaked",
    inputs: [],
  },
  {
    type: "error",
    name: "NotStakeAttester",
    inputs: [
      { name: "tokenId", type: "uint256" },
      { name: "caller", type: "address" },
    ],
  },
  {
    type: "error",
    name: "StakeEscrowNotRecorded",
    inputs: [{ name: "tokenId", type: "uint256" }],
  },
  {
    type: "error",
    name: "StakeEscrowActive",
    inputs: [
      { name: "tokenId", type: "uint256" },
      { name: "claimableAt", type: "uint256" },
    ],
  },
  {
    type: "error",
    name: "StakeLockActive",
    inputs: [
      { name: "tokenId", type: "uint256" },
      { name: "failSafeAt", type: "uint256" },
    ],
  },
] as const;

function formatEpochDate(seconds: unknown): string {
  try {
    const ms = Number(BigInt(String(seconds))) * 1000;
    return Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleDateString(activeLocale()) : "a later date";
  } catch {
    return "a later date";
  }
}

// ─── Pure helpers ────────────────────────────────────────────────────

/** Coerce anything into an Error. */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Extract the first hex-encoded revert data from a bundler/RPC error message.
 * Returns `null` if no match is found.
 */
export function extractRevertData(message: string): Hex | null {
  const patterns = [
    /simulation with reason:\s*(0x[a-fA-F0-9]+)/i,
    /reverted with reason:\s*(0x[a-fA-F0-9]+)/i,
    /execution reverted with reason:\s*(0x[a-fA-F0-9]+)/i,
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[1]) {
      return match[1] as Hex;
    }
  }

  return null;
}

function decodeErrorString(data: Hex): string | null {
  if (!data.toLowerCase().startsWith("0x08c379a0")) {
    return null;
  }

  try {
    const [reason] = decodeAbiParameters(
      [{ type: "string" }],
      `0x${data.slice(10)}` as Hex,
    );
    return typeof reason === "string" && reason.trim() ? reason : null;
  } catch {
    return null;
  }
}

/**
 * Turn a raw contract-write / bundler error into a user-friendly Error.
 *
 * 1. Strip the verbose " Request Arguments: …" suffix.
 * 2. Try to decode known custom errors (NotAttested, AccessControl, etc.).
 * 3. Fall back to the trimmed message.
 */
export function normalizeContractWriteError(error: unknown): Error {
  const baseError = toError(error);
  if (baseError instanceof FeeMoneyMissingError) return baseError;
  const trimmedMessage = baseError.message
    .replace(/\s+Request Arguments:[\s\S]*$/i, "")
    .trim();
  if (saysFeeMoneyMissing(trimmedMessage)) return new FeeMoneyMissingError();
  const revertData = extractRevertData(trimmedMessage);

  if (revertData) {
    const decodedReason = decodeErrorString(revertData);
    if (decodedReason) {
      if (saysFeeMoneyMissing(decodedReason)) return new FeeMoneyMissingError();
      return new Error(decodedReason);
    }

    try {
      const decoded = decodeErrorResult({
        abi: knownContractErrorAbi,
        data: revertData,
      });

      if (decoded.errorName === "NotAttested") {
        const tokenId = decoded.args?.[0];
        return new Error(
          `Content Protection blocked this action because release protection record #${tokenId?.toString() || "?"} has not been attested on-chain yet.`
        );
      }

      if (decoded.errorName === "AccessControlUnauthorizedAccount") {
        return new Error("This wallet is missing the StemNFT minter role on the current chain.");
      }

      if (decoded.errorName === "MarketplaceNotApproved") {
        return new Error("Marketplace approval is missing for this Stem NFT.");
      }

      if (decoded.errorName === "NoRecentMint") {
        return new Error("The marketplace could not find a stem minted in this transaction. Please retry the mint and list flow.");
      }

      if (decoded.errorName === "PriceExceedsStakeCap") {
        return new Error("Listing price exceeds the maximum allowed by the current Content Protection stake for this release.");
      }

      if (decoded.errorName === "AlreadyAttested") {
        return new Error("This release has already been attested on-chain.");
      }

      if (decoded.errorName === "AlreadyStaked") {
        return new Error("Stake has already been deposited for this release.");
      }

      if (decoded.errorName === "InsufficientStake") {
        return new Error("The stake amount sent is below the current Content Protection requirement.");
      }

      if (decoded.errorName === "UnsupportedStakeAsset") {
        return new Error("The selected stake asset is not enabled for Content Protection on the current chain.");
      }

      if (decoded.errorName === "UnexpectedETH") {
        return new Error("This Content Protection stake uses a token asset, but the transaction also included ETH.");
      }

      if (decoded.errorName === "InvalidStakeAmount") {
        return new Error("The selected stake asset does not have an on-chain Content Protection stake amount configured.");
      }

      if (decoded.errorName === "TransferFailed") {
        return new Error("The Content Protection stake transfer failed. Check the smart account balance and token allowance, then try again.");
      }

      if (decoded.errorName === "NotOwner") {
        // ContentProtection raises this selector from two places: the
        // `onlyOwner` modifier (refundStake, slash, policy changes) and
        // depositStake's attester check. Only the owner-restricted calls are
        // reachable from this app, so the message describes that case rather
        // than implying the viewer's record ownership is wrong (#1758). Creators
        // withdraw their own stake with claimStakeRefund (#1759).
        return new Error("This action is restricted to the Content Protection contract owner. To get your own stake back, use Claim in My Stakes once it is claimable.");
      }

      if (decoded.errorName === "NotStaked") {
        return new Error("There is no active Content Protection stake for this release. It may already have been returned.");
      }

      if (decoded.errorName === "NotStakeAttester") {
        return new Error("Only the creator who deposited this stake can claim it. Switch to the wallet that published the release.");
      }

      if (decoded.errorName === "StakeEscrowNotRecorded") {
        return new Error("The claim date for this stake has not been set up yet. It becomes claimable once Resonate records it; nothing is lost in the meantime.");
      }

      if (decoded.errorName === "StakeEscrowActive") {
        const [, claimableAt] = decoded.args as readonly [bigint, bigint];
        return new Error(`This stake is still in its escrow period. You can claim it from ${formatEpochDate(claimableAt)}.`);
      }

      if (decoded.errorName === "StakeLockActive") {
        const [, failSafeAt] = decoded.args as readonly [bigint, bigint];
        return new Error(`This stake is on hold while a dispute about the release is open. It becomes claimable when the dispute is resolved in your favour, and at the latest on ${formatEpochDate(failSafeAt)}.`);
      }

      if (decoded.errorName === "IsBlacklisted") {
        return new Error("This wallet is blacklisted from Content Protection actions on the current chain.");
      }

      if (decoded.errorName === "SelfReport") {
        return new Error("You cannot report content that was published by your own smart account.");
      }

      if (decoded.errorName === "InsufficientCounterStake") {
        return new Error("The report counter-stake sent is below the current requirement.");
      }

      if (decoded.errorName === "ActiveDisputeExists") {
        return new Error("An active dispute already exists for this content record.");
      }

      if (decoded.errorName === "AlreadyReported") {
        return new Error("This wallet has already reported this content record. Use the existing dispute or appeal flow instead.");
      }
    } catch {
      // Fall back to the trimmed bundler error below.
    }
  }

  if (/UserOperation reverted during simulation with reason:\s*0x\.?$/i.test(trimmedMessage)) {
    return new Error("The smart account simulation reverted without a contract reason. Refresh balances and try publishing again.");
  }

  return new Error(trimmedMessage || "Transaction failed");
}

/**
 * Format a batch-mint error message for the modal UI.
 * Strips bundler request args and caps at 280 characters.
 */
export function formatBatchErrorMessage(message: string): string {
  const trimmed = message.split(" Request Arguments:")[0].trim();
  return trimmed.length > 280 ? `${trimmed.slice(0, 277)}...` : trimmed;
}
