import { describe, it, expect } from "vitest";
import {
  toError,
  extractRevertData,
  normalizeContractWriteError,
  formatBatchErrorMessage,
} from "../contractErrors";
import { FeeMoneyMissingError } from "../feeMoneyError";
import { encodeAbiParameters, encodeErrorResult } from "viem";
import { knownContractErrorAbi } from "../contractErrors";

// ============ toError ============

describe("toError", () => {
  it("returns the same Error when given an Error", () => {
    const original = new Error("test");
    expect(toError(original)).toBe(original);
  });

  it("wraps a string into an Error", () => {
    const result = toError("plain string");
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe("plain string");
  });

  it("wraps a number into an Error", () => {
    const result = toError(42);
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe("42");
  });

  it("wraps null into an Error", () => {
    const result = toError(null);
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe("null");
  });

  it("wraps undefined into an Error", () => {
    const result = toError(undefined);
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe("undefined");
  });
});

// ============ extractRevertData ============

describe("extractRevertData", () => {
  it("extracts hex from 'simulation with reason: 0x…'", () => {
    const msg = "UserOperation failed simulation with reason: 0xabcdef01";
    expect(extractRevertData(msg)).toBe("0xabcdef01");
  });

  it("extracts hex from 'reverted with reason: 0x…'", () => {
    const msg = "Transaction reverted with reason: 0x1234ABCD";
    expect(extractRevertData(msg)).toBe("0x1234ABCD");
  });

  it("extracts hex from 'execution reverted with reason: 0x…'", () => {
    const msg = "The contract execution reverted with reason: 0xdeadbeef";
    expect(extractRevertData(msg)).toBe("0xdeadbeef");
  });

  it("returns null when there is no hex data", () => {
    expect(extractRevertData("some random error without hex")).toBeNull();
  });

  it("returns null for an empty string", () => {
    expect(extractRevertData("")).toBeNull();
  });

  it("picks the first match when multiple patterns appear", () => {
    const msg =
      "simulation with reason: 0xAAAA | also reverted with reason: 0xBBBB";
    expect(extractRevertData(msg)).toBe("0xAAAA");
  });

  it("is case-insensitive on hex digits", () => {
    const msg = "Simulation With Reason: 0xAbCdEf99";
    expect(extractRevertData(msg)).toBe("0xAbCdEf99");
  });
});

// ============ normalizeContractWriteError ============

describe("normalizeContractWriteError", () => {
  // NotAttested(uint256 tokenId) — selector 0x4a0bfec1
  const notAttestedData = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "NotAttested",
    args: [BigInt(1)],
  });

  // MarketplaceNotApproved() — no args
  const marketplaceNotApprovedData = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "MarketplaceNotApproved",
  });

  const alreadyReportedData = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "AlreadyReported",
  });

  const unsupportedStakeAssetData = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "UnsupportedStakeAsset",
  });

  const invalidStakeAmountData = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "InvalidStakeAmount",
  });

  it("decodes NotAttested and produces a human-readable message", () => {
    const raw = new Error(
      `UserOp failed simulation with reason: ${notAttestedData} Request Arguments: { to: 0x… }`
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toContain("release protection record #1");
    expect(result.message).toContain("attested on-chain");
  });

  it("decodes MarketplaceNotApproved", () => {
    const raw = new Error(
      `Transaction reverted with reason: ${marketplaceNotApprovedData}`
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe("Marketplace approval is missing for this Stem NFT.");
  });

  it("strips ' Request Arguments:' suffix even without revert data", () => {
    const raw = new Error("Something went wrong Request Arguments: { gas: 1000 }");
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe("Something went wrong");
  });

  it("strips multiline bundler Request Arguments details", () => {
    const raw = new Error(
      "Execution reverted with reason:\nUserOperation reverted during simulation with reason: 0x. Request Arguments:\ncallData: 0xabc\nsender: 0xdef"
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe(
      "The smart account simulation reverted without a contract reason. Refresh balances and try publishing again."
    );
  });

  it("decodes UnsupportedStakeAsset", () => {
    const raw = new Error(
      `Execution reverted with reason:\nUserOperation reverted during simulation with reason: ${unsupportedStakeAssetData}`
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe("The selected stake asset is not enabled for Content Protection on the current chain.");
  });

  it("decodes InvalidStakeAmount", () => {
    const raw = new Error(
      `Execution reverted with reason:\nUserOperation reverted during simulation with reason: ${invalidStakeAmountData}`
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe("The selected stake asset does not have an on-chain Content Protection stake amount configured.");
  });

  it("decodes AlreadyReported", () => {
    const raw = new Error(
      `Transaction reverted with reason: ${alreadyReportedData}`
    );
    const result = normalizeContractWriteError(raw);
    expect(result.message).toBe("This wallet has already reported this content record. Use the existing dispute or appeal flow instead.");
  });

  it("decodes standard Error(string) revert data", () => {
    const errorStringData = `0x08c379a0${encodeAbiParameters(
      [{ type: "string" }],
      ["AA21 didn't pay prefund"],
    ).slice(2)}`;
    const raw = new Error(
      `UserOperation reverted during simulation with reason: ${errorStringData} Request Arguments: { sender: 0xabc }`,
    );
    const result = normalizeContractWriteError(raw);
    expect(result).toBeInstanceOf(FeeMoneyMissingError);
  });

  it("says in plain words that the account cannot pay the network fee", () => {
    const raw = new Error(
      "Smart Account does not have sufficient funds to execute the User Operation. This could arise when: - the Smart Account does not have sufficient funds to cover the required prefund, or - a Paymaster was not provided Request Arguments: { sender: 0xabc }",
    );
    const result = normalizeContractWriteError(raw);
    expect(result).toBeInstanceOf(FeeMoneyMissingError);
    expect(result.message).not.toMatch(/Smart Account|Paymaster|prefund/i);
  });

  it("keeps why the fee money is missing", () => {
    const missing = new FeeMoneyMissingError("dailyLimit");
    expect(normalizeContractWriteError(missing)).toBe(missing);
  });

  it("falls back to 'Transaction failed' for an empty message", () => {
    const result = normalizeContractWriteError(new Error(""));
    expect(result.message).toBe("Transaction failed");
  });

  it("handles non-Error inputs", () => {
    const result = normalizeContractWriteError("kaboom");
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe("kaboom");
  });

  it("handles unknown hex that doesn't match known ABI", () => {
    const raw = new Error("simulation with reason: 0xff112233");
    const result = normalizeContractWriteError(raw);
    // Should fall back to trimmed message since the hex doesn't decode
    expect(result.message).toContain("simulation with reason");
  });
});

// ============ formatBatchErrorMessage ============

describe("formatBatchErrorMessage", () => {
  it("strips ' Request Arguments:' and everything after", () => {
    const msg = "Something broke Request Arguments: { to: 0x }";
    expect(formatBatchErrorMessage(msg)).toBe("Something broke");
  });

  it("returns the full message when under 280 chars", () => {
    const msg = "Short error message";
    expect(formatBatchErrorMessage(msg)).toBe("Short error message");
  });

  it("truncates messages over 280 characters with ellipsis", () => {
    const longMsg = "A".repeat(300);
    const result = formatBatchErrorMessage(longMsg);
    expect(result.length).toBe(280);
    expect(result.endsWith("...")).toBe(true);
    expect(result).toBe("A".repeat(277) + "...");
  });

  it("exactly 280 chars is NOT truncated", () => {
    const msg = "X".repeat(280);
    expect(formatBatchErrorMessage(msg)).toBe(msg);
  });

  it("281 chars IS truncated", () => {
    const msg = "Y".repeat(281);
    const result = formatBatchErrorMessage(msg);
    expect(result.length).toBe(280);
  });

  it("strips Request Arguments first, then truncates", () => {
    const longPrefix = "Z".repeat(300);
    const msg = `${longPrefix} Request Arguments: { big: true }`;
    const result = formatBatchErrorMessage(msg);
    expect(result.length).toBe(280);
    expect(result.endsWith("...")).toBe(true);
    // Verify the Request Arguments part is gone
    expect(result).not.toContain("Request Arguments");
  });
});

// ============ NotOwner decode (#1758) ============

describe("normalizeContractWriteError NotOwner", () => {
  const notOwner = encodeErrorResult({
    abi: knownContractErrorAbi,
    errorName: "NotOwner",
  });

  it("names the owner restriction instead of implying a record-ownership fault", () => {
    const message = normalizeContractWriteError(
      new Error(
        `Execution reverted with reason:\nUserOperation reverted during simulation with reason: ${notOwner}`,
      ),
    ).message;

    // The old text sent readers hunting for a wallet or indexing bug.
    expect(message).not.toContain("does not own this Content Protection record");
    expect(message).toContain("Content Protection contract owner");
    // Points creators at the self-claim instead of an operator (#1759).
    expect(message).toContain("Claim in My Stakes");
  });
});

// ============ Self-claim decode (#1759) ============

describe("normalizeContractWriteError self-claim errors", () => {
  const wrap = (data: string) =>
    normalizeContractWriteError(
      new Error(`Execution reverted with reason:\nUserOperation reverted during simulation with reason: ${data}`),
    ).message;
  const claimableAt = 1_800_000_000n;

  it("gives the claim date while the escrow runs", () => {
    const data = encodeErrorResult({
      abi: knownContractErrorAbi,
      errorName: "StakeEscrowActive",
      args: [1n, claimableAt],
    });
    expect(wrap(data)).toContain(new Date(Number(claimableAt) * 1000).toLocaleDateString());
  });

  it("explains a dispute hold and its latest end date", () => {
    const data = encodeErrorResult({
      abi: knownContractErrorAbi,
      errorName: "StakeLockActive",
      args: [1n, claimableAt],
    });
    const message = wrap(data);
    expect(message).toContain("dispute");
    expect(message).toContain(new Date(Number(claimableAt) * 1000).toLocaleDateString());
  });

  it("names the right wallet when someone else tries to claim", () => {
    const data = encodeErrorResult({
      abi: knownContractErrorAbi,
      errorName: "NotStakeAttester",
      args: [1n, "0x000000000000000000000000000000000000dEaD"],
    });
    expect(wrap(data)).toContain("Only the creator who deposited this stake");
  });

  it("reassures when the claim date is not recorded yet", () => {
    const data = encodeErrorResult({ abi: knownContractErrorAbi, errorName: "StakeEscrowNotRecorded", args: [1n] });
    expect(wrap(data)).toContain("nothing is lost");
  });
});
