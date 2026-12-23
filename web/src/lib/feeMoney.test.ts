import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureFeeMoney, getFeeMoney } from "./feeMoney";
import { FeeMoneyMissingError, saysFeeMoneyMissing } from "./feeMoneyError";

const address = "0x00000000000000000000000000000000000000aa" as const;
const welcome = {} as never;
const wait = async () => {};

/** A chain that answers these balances in turn, then keeps the last one. */
function chain(...balances: bigint[]) {
  return { getBalance: vi.fn(async () => (balances.length > 1 ? balances.shift()! : balances[0])) };
}
const claimed = (result: object) => vi.fn(async () => ({ result, welcome }) as never);
const sent = () => claimed({ status: "sent", amountEth: "0.005", amountUsdc: null });

afterEach(() => vi.unstubAllEnvs());

describe("ensureFeeMoney", () => {
  it("leaves an account that has money alone", async () => {
    const claim = sent();
    await ensureFeeMoney({ client: chain(1n), chainId: 84532, address, token: "t" }, { claim, wait });
    expect(claim).not.toHaveBeenCalled();
  });

  it("gets the free test money for an empty account, waits for it, and goes on", async () => {
    const claim = sent();
    const onGetting = vi.fn();
    const client = chain(0n, 0n, 5n);
    await ensureFeeMoney({ client, chainId: 84532, address, token: "t", onGetting }, { claim, wait });
    expect(claim).toHaveBeenCalledExactlyOnceWith("t");
    expect(onGetting).toHaveBeenCalledOnce();
    expect(client.getBalance).toHaveBeenCalledTimes(3);
  });

  it("never asks for test money on a real network", async () => {
    const claim = sent();
    await expect(ensureFeeMoney({ client: chain(0n), chainId: 8453, address, token: "t" }, { claim, wait }))
      .rejects.toBeInstanceOf(FeeMoneyMissingError);
    expect(claim).not.toHaveBeenCalled();
  });

  it("does nothing when the deployment pays the fees", async () => {
    vi.stubEnv("NEXT_PUBLIC_AA_PAYMASTER_ENABLED", "true");
    const client = chain(0n);
    await ensureFeeMoney({ client, chainId: 84532, address, token: "t" }, { claim: sent(), wait });
    expect(client.getBalance).not.toHaveBeenCalled();
  });

  it("lets the action decide when the balance cannot be read", async () => {
    const claim = sent();
    const client = { getBalance: vi.fn(async () => { throw new Error("offline"); }) };
    await ensureFeeMoney({ client, chainId: 84532, address, token: "t" }, { claim, wait });
    expect(claim).not.toHaveBeenCalled();
  });

  it("says why there is still nothing", async () => {
    const claim = claimed({ status: "skipped", reason: "daily_limit" });
    await expect(ensureFeeMoney({ client: chain(0n), chainId: 84532, address, token: "t" }, { claim, wait }))
      .rejects.toMatchObject({ name: "FeeMoneyMissingError", gap: "dailyLimit" });
  });
});

describe("getFeeMoney", () => {
  const ask = (claim: never, ...balances: bigint[]) => getFeeMoney({ client: chain(...balances), address, token: "t" }, { claim, wait });

  it.each([
    [{ status: "failed", reason: "send_failed" }, "notSent"],
    [{ status: "skipped", reason: "already_attempted" }, "used"],
    [{ status: "skipped", reason: "disabled" }, "missing"],
    [{ status: "sent", amountEth: "0.005" }, "late"],
  ])("%o with no money arriving is %s", async (result, gap) => {
    expect(await ask(claimed(result) as never, 0n)).toBe(gap);
  });

  it("does not wait for fee money when only test dollars were sent", async () => {
    const claim = vi.fn(async () => ({ result: { status: "sent", amountEth: null, amountUsdc: "20" }, welcome: { eth: "failed" } }));
    expect(await ask(claim as never, 0n)).toBe("notSent");
  });

  it("waits for a transfer that was already on its way", async () => {
    expect(await ask(claimed({ status: "skipped", reason: "already_attempted" }) as never, 0n, 5n)).toBeNull();
  });

  it("treats a request that failed as not sent", async () => {
    expect(await ask(vi.fn(async () => { throw new Error("API 503"); }) as never, 0n)).toBe("notSent");
  });
});

describe("saysFeeMoneyMissing", () => {
  it.each([
    "Smart Account does not have sufficient funds to execute the User Operation.",
    "UserOperation reverted: AA21 didn't pay prefund",
    "insufficient funds for gas * price + value",
  ])("recognises: %s", (message) => expect(saysFeeMoneyMissing(message)).toBe(true));

  it("leaves other refusals alone", () => {
    expect(saysFeeMoneyMissing("ERC20: transfer amount exceeds balance")).toBe(false);
  });
});
