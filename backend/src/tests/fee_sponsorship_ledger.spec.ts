import {
  MemorySponsoredFeeLedger,
  RedisSponsoredFeeLedger,
  type LedgerRedisClient,
} from "../modules/fee_sponsorship/fee_sponsorship_ledger";

const entry = (operation: string, overrides: Partial<{ account: string; day: string; limit: number }> = {}) => ({
  account: "84532:0xa1",
  day: "2026-12-26",
  limit: 2,
  ...overrides,
  operation,
});

describe("sponsored fee ledger", () => {
  describe("in this process", () => {
    it("counts each operation once, however often it is asked about", async () => {
      const ledger = new MemorySponsoredFeeLedger();
      expect(await ledger.record(entry("0x1"))).toEqual({ allowed: true, count: 1 });
      expect(await ledger.record(entry("0x1"))).toEqual({ allowed: true, count: 1 });
      expect(await ledger.record(entry("0x2"))).toEqual({ allowed: true, count: 2 });
    });

    it("refuses a new operation at the cap, and still answers yes for one already counted", async () => {
      const ledger = new MemorySponsoredFeeLedger();
      await ledger.record(entry("0x1"));
      await ledger.record(entry("0x2"));
      expect(await ledger.record(entry("0x3"))).toEqual({ allowed: false, count: 2 });
      expect(await ledger.record(entry("0x2"))).toEqual({ allowed: true, count: 2 });
    });

    it("counts each account and each day apart", async () => {
      const ledger = new MemorySponsoredFeeLedger();
      await ledger.record(entry("0x1"));
      await ledger.record(entry("0x2"));
      expect(await ledger.record(entry("0x1", { account: "84532:0xb2" }))).toEqual({ allowed: true, count: 1 });
      expect(await ledger.record(entry("0x3", { day: "2026-12-27" }))).toEqual({ allowed: true, count: 1 });
    });
  });

  describe("in Redis", () => {
    it("sends the account's day, the operation, the cap and how long to keep the count", async () => {
      const calls: Array<Array<string | number>> = [];
      const client: LedgerRedisClient = {
        eval: async (_script, numKeys, ...args) => {
          calls.push([numKeys, ...args]);
          return [1, 1];
        },
      };
      const ledger = new RedisSponsoredFeeLedger(client);
      expect(await ledger.record(entry("0x1"))).toEqual({ allowed: true, count: 1 });
      expect(calls).toEqual([[1, "feesponsorship:2026-12-26:84532:0xa1", "0x1", 2, 172_800]]);
    });

    it("reports a refusal at the cap", async () => {
      const ledger = new RedisSponsoredFeeLedger({ eval: async () => [2, 0] });
      expect(await ledger.record(entry("0x3"))).toEqual({ allowed: false, count: 2 });
    });

    it("keeps counting in this process while Redis cannot be reached, then returns to it", async () => {
      let down = true;
      const ledger = new RedisSponsoredFeeLedger({
        eval: async () => {
          if (down) throw new Error("connection refused");
          return [1, 1];
        },
      });
      expect(await ledger.record(entry("0x1"))).toEqual({ allowed: true, count: 1 });
      expect(await ledger.record(entry("0x2"))).toEqual({ allowed: true, count: 2 });
      expect(await ledger.record(entry("0x3"))).toEqual({ allowed: false, count: 2 });
      down = false;
      expect(await ledger.record(entry("0x3"))).toEqual({ allowed: true, count: 1 });
    });
  });
});
