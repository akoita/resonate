import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SponsorshipUnavailableError,
  actionFailureBehind,
  isSponsorshipUnavailable,
  markSponsorshipFailures,
  sponsorsFee,
  withFeeSponsorship,
} from "./feeSponsorship";

const CHAIN = 84532;

function sponsoring(on: boolean) {
  vi.stubEnv("NEXT_PUBLIC_AA_PAYMASTER_ENABLED", on ? "true" : "false");
  vi.stubEnv("NEXT_PUBLIC_RPC_URL", "");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sponsorsFee", () => {
  it("asks only for a named action, and only when the deployment sponsors fees", () => {
    sponsoring(true);
    expect(sponsorsFee(CHAIN, "buy")).toBe(true);
    expect(sponsorsFee(CHAIN, "claim_refund")).toBe(true);
    expect(sponsorsFee(CHAIN)).toBe(false);
    expect(sponsorsFee(CHAIN, null)).toBe(false);
    expect(sponsorsFee(CHAIN, "mint" as never)).toBe(false);
    sponsoring(false);
    expect(sponsorsFee(CHAIN, "buy")).toBe(false);
  });

  it("never asks on a local chain", () => {
    sponsoring(true);
    expect(sponsorsFee(31337, "buy")).toBe(false);
  });
});

describe("isSponsorshipUnavailable", () => {
  it("finds the marker through wrapped errors", () => {
    const marked = new SponsorshipUnavailableError(new Error("policy refused"));
    expect(isSponsorshipUnavailable(marked)).toBe(true);
    expect(isSponsorshipUnavailable(new Error("send failed", { cause: new Error("inner", { cause: marked }) }))).toBe(true);
    expect(isSponsorshipUnavailable({ name: "SponsorshipUnavailableError" })).toBe(true);
  });

  it("is false for the action's own failures", () => {
    expect(isSponsorshipUnavailable(new Error("execution reverted: ListingSoldOut"))).toBe(false);
    expect(isSponsorshipUnavailable(null)).toBe(false);
    expect(isSponsorshipUnavailable("paymaster")).toBe(false);
  });
});

describe("markSponsorshipFailures", () => {
  it("passes answers through and marks failures of either call", async () => {
    const paymaster = markSponsorshipFailures({
      getPaymasterStubData: async (parameters: { ok: boolean }) => {
        if (!parameters.ok) throw new Error("not sponsored");
        return { paymaster: "0x1" };
      },
      getPaymasterData: async () => {
        throw new Error("unreachable");
      },
    });
    await expect(paymaster.getPaymasterStubData({ ok: true })).resolves.toEqual({ paymaster: "0x1" });
    await expect(paymaster.getPaymasterStubData({ ok: false })).rejects.toBeInstanceOf(SponsorshipUnavailableError);
    await expect(paymaster.getPaymasterData({})).rejects.toBeInstanceOf(SponsorshipUnavailableError);
  });
});

describe("withFeeSponsorship", () => {
  it("sends a named action sponsored", async () => {
    sponsoring(true);
    const send = vi.fn(async (sponsored: boolean) => (sponsored ? "sponsored" : "self-paid"));
    await expect(withFeeSponsorship({ chainId: CHAIN, action: "buy", send })).resolves.toBe("sponsored");
    expect(send.mock.calls).toEqual([[true]]);
  });

  it("sends self-paid when the action is not named or sponsoring is off", async () => {
    sponsoring(true);
    const send = vi.fn(async (sponsored: boolean) => (sponsored ? "sponsored" : "self-paid"));
    await expect(withFeeSponsorship({ chainId: CHAIN, send })).resolves.toBe("self-paid");
    sponsoring(false);
    await expect(withFeeSponsorship({ chainId: CHAIN, action: "buy", send })).resolves.toBe("self-paid");
    expect(send.mock.calls).toEqual([[false], [false]]);
  });

  it("sends again self-paid when sponsoring is not given", async () => {
    sponsoring(true);
    const send = vi.fn(async (sponsored: boolean) => {
      if (sponsored) throw new Error("prepare failed", { cause: new SponsorshipUnavailableError() });
      return "self-paid";
    });
    await expect(withFeeSponsorship({ chainId: CHAIN, action: "pledge", send })).resolves.toBe("self-paid");
    expect(send.mock.calls).toEqual([[true], [false]]);
  });

  it("does not send twice when the action itself fails", async () => {
    sponsoring(true);
    const send = vi.fn(async () => {
      throw new Error("execution reverted");
    });
    await expect(withFeeSponsorship({ chainId: CHAIN, action: "buy", send })).rejects.toThrow("execution reverted");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reports the action's own failure instead of sending again", async () => {
    sponsoring(true);
    const reverted = new Error("UserOperation reverted during simulation with reason: 0x08c379a0");
    const send = vi.fn(async () => {
      throw new Error("prepare failed", { cause: new SponsorshipUnavailableError(reverted) });
    });
    await expect(withFeeSponsorship({ chainId: CHAIN, action: "buy", send })).rejects.toBe(reverted);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("actionFailureBehind", () => {
  it("finds a revert reported by the paymaster, in the message or its details", () => {
    const reverted = new Error("execution reverted: ListingSoldOut");
    expect(actionFailureBehind(new SponsorshipUnavailableError(reverted))).toBe(reverted);
    const rpc = Object.assign(new Error("RPC request failed"), { details: "simulation reverted with 0x1234" });
    expect(actionFailureBehind(new SponsorshipUnavailableError(rpc))).toBe(rpc);
    const wrapped = new Error("request failed", { cause: reverted });
    expect(actionFailureBehind(new SponsorshipUnavailableError(wrapped))).toBe(wrapped);
  });

  it("is null for a refusal or an outage", () => {
    expect(actionFailureBehind(new SponsorshipUnavailableError(new Error("not sponsored by policy")))).toBeNull();
    expect(actionFailureBehind(new SponsorshipUnavailableError(new Error("fetch failed")))).toBeNull();
    expect(actionFailureBehind(new SponsorshipUnavailableError())).toBeNull();
  });
});
