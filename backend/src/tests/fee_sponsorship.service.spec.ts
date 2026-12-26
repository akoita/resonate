/**
 * FeeSponsorshipService: the answer given to the paymaster provider.
 *
 * The account lookup is the service's own collaborator, passed in here as a
 * plain object; its database query is covered against real Postgres in
 * sponsored_account_directory.integration.spec.ts.
 */
import { ConfigService } from "@nestjs/config";
import { concatHex, encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, toHex, type Address, type Hex } from "viem";
import { type AccountNonceReader } from "../modules/fee_sponsorship/account_nonce_reader";
import { MemorySponsoredFeeLedger } from "../modules/fee_sponsorship/fee_sponsorship_ledger";
import { FeeSponsorshipService } from "../modules/fee_sponsorship/fee_sponsorship.service";
import { type SponsoredAccountDirectory } from "../modules/fee_sponsorship/sponsored_account_directory";
import { PaymentsService } from "../modules/payments/payments.service";

const CHAIN = 84532;
const ACCOUNT = getAddress("0x00000000000000000000000000000000000000a1");
const STRANGER = getAddress("0x00000000000000000000000000000000000000b2");
const MARKETPLACE = getAddress("0x00000000000000000000000000000000000000c2");
const CONTENT_PROTECTION = getAddress("0x00000000000000000000000000000000000000c1");
const USDC = getAddress("0x00000000000000000000000000000000000000d1");
const WETH = getAddress("0x00000000000000000000000000000000000000d2");
const TOKEN = "t".repeat(40);
const PROJECT = "7c1d9a44-aaaa-4bbb-8ccc-ddddeeeeffff";

const abi = parseAbi([
  "function execute(bytes32 mode, bytes executionCalldata)",
  "function buy(uint256 listingId, uint256 amount)",
  "function approve(address spender, uint256 amount)",
]);

type Call = { to: Address; data: Hex };
const buy: Call = { to: MARKETPLACE, data: encodeFunctionData({ abi, functionName: "buy", args: [7n, 1n] }) };
const approve = (token: Address): Call => ({
  to: token,
  data: encodeFunctionData({ abi, functionName: "approve", args: [MARKETPLACE, 5_000_000n] }),
});

function single(call: Call): Hex {
  return encodeFunctionData({
    abi,
    functionName: "execute",
    args: [`0x${"00".repeat(32)}`, concatHex([call.to, toHex(0n, { size: 32 }), call.data])],
  });
}

function batch(calls: Call[]): Hex {
  const encoded = encodeAbiParameters(
    [{ type: "tuple[]", components: [{ type: "address" }, { type: "uint256" }, { type: "bytes" }] }],
    [calls.map((call) => [call.to, 0n, call.data] as const)],
  );
  return encodeFunctionData({ abi, functionName: "execute", args: [`0x01${"00".repeat(31)}`, encoded] });
}

const ASSETS = [
  { assetId: "t:usdc", chainId: CHAIN, symbol: "USDC", kind: "stablecoin", tokenAddress: USDC, decimals: 6, enabled: true, settlement: ["marketplace"], pricingStrategy: "usd_pegged" },
  { assetId: "t:weth", chainId: CHAIN, symbol: "WETH", kind: "wrapped_native", tokenAddress: WETH, decimals: 18, enabled: true, settlement: ["marketplace"], pricingStrategy: "oracle" },
];

const ENV_KEYS = [
  "FEE_SPONSORSHIP_WEBHOOK_TOKEN",
  "FEE_SPONSORSHIP_DAILY_LIMIT",
  "ZERODEV_PROJECT_ID",
  "BASE_SEPOLIA_MARKETPLACE_ADDRESS",
  "MARKETPLACE_ADDRESS",
  "BASE_SEPOLIA_CONTENT_PROTECTION_ADDRESS",
  "CONTENT_PROTECTION_ADDRESS",
  "BASE_SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS",
  "SHOW_CAMPAIGN_ESCROW_ADDRESS",
  "BASE_SEPOLIA_X402_PAYOUT_ADDRESS",
  "X402_PAYOUT_ADDRESS",
  "PASSKEY_SERVER_URL",
];

/** A nonce signed by the email key, in the layout the account uses: mode, type, validator, parallel key, sequence. */
const EMAIL_VALIDATOR = "845adb2c711129d4f3966735ed98a9f09fc4ce57";
const nonce = (sequence: number, { type = "00", validator = EMAIL_VALIDATOR, parallel = "0000", mode = "00" } = {}) =>
  `0x${mode}${type}${validator}${parallel}${sequence.toString(16).padStart(16, "0")}`;

function createService(known: string[] = [ACCOUNT], chain: { sequence: number; fails?: boolean } = { sequence: 1 }) {
  const lookups: string[] = [];
  const nonceReads: Array<{ chainId: number; account: string; key: bigint }> = [];
  // The chain's answer: the key it was asked about, at the sequence the test set.
  const nonces = {
    nextNonce: async (chainId: number, account: string, key: bigint) => {
      nonceReads.push({ chainId, account, key });
      if (chain.fails) throw new Error("rpc unreachable");
      return (key << 64n) | BigInt(chain.sequence);
    },
  } as unknown as AccountNonceReader;
  const directory = {
    isResonateAccount: async (address: string) => {
      lookups.push(address);
      return known.some((entry) => entry.toLowerCase() === address.toLowerCase());
    },
  } as SponsoredAccountDirectory;
  const payments = new PaymentsService(new ConfigService({ PAYMENT_ASSETS_JSON: JSON.stringify(ASSETS) }));
  const service = new FeeSponsorshipService(payments, directory, nonces, new MemorySponsoredFeeLedger());
  return { service, lookups, nonceReads, chain };
}

const request = (overrides: Record<string, unknown> = {}, userOp: Record<string, unknown> = {}) => ({
  projectId: PROJECT,
  chainId: CHAIN,
  userOp: { sender: ACCOUNT, nonce: nonce(1), callData: batch([approve(USDC), buy]), ...userOp },
  ...overrides,
});

describe("FeeSponsorshipService", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.FEE_SPONSORSHIP_WEBHOOK_TOKEN = TOKEN;
    process.env.BASE_SEPOLIA_MARKETPLACE_ADDRESS = MARKETPLACE;
    process.env.CONTENT_PROTECTION_ADDRESS = CONTENT_PROTECTION;
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  describe("the provider's secret", () => {
    it("matches only the configured secret", () => {
      const { service } = createService();
      expect(service.tokenMatches(TOKEN)).toBe(true);
      expect(service.tokenMatches(`${TOKEN}x`)).toBe(false);
      expect(service.tokenMatches("")).toBe(false);
      expect(service.tokenMatches(undefined)).toBe(false);
    });

    it("matches nothing when no secret is set, or one too short to be a secret", () => {
      const { service } = createService();
      delete process.env.FEE_SPONSORSHIP_WEBHOOK_TOKEN;
      expect(service.tokenMatches("")).toBe(false);
      expect(service.tokenMatches("undefined")).toBe(false);
      process.env.FEE_SPONSORSHIP_WEBHOOK_TOKEN = "short";
      expect(service.tokenMatches("short")).toBe(false);
    });
  });

  it("sponsors a named action from a Resonate account", async () => {
    const { service } = createService();
    await expect(service.decide(request())).resolves.toEqual({
      proceed: true,
      action: "buy",
      account: ACCOUNT,
      usedToday: 1,
    });
  });

  it("reads the chain's contracts from its own settings first, then the shared ones", () => {
    const { service } = createService();
    expect(service.targets(CHAIN)).toEqual({
      contentProtection: CONTENT_PROTECTION,
      marketplace: MARKETPLACE,
      showEscrow: null,
      paymentTokens: [USDC],
      purchasePayTo: null,
    });
    expect(service.targets(1)).toBeNull();
  });

  it("lets only a stablecoin approval ride along", async () => {
    const { service } = createService();
    await expect(service.decide(request({}, { callData: batch([approve(WETH), buy]) }))).resolves.toEqual({
      proceed: false,
      reason: "call_not_on_list",
    });
  });

  it("refuses an address that is not a Resonate account, without counting it", async () => {
    const { service, lookups } = createService();
    await expect(service.decide(request({}, { sender: STRANGER }))).resolves.toEqual({
      proceed: false,
      reason: "unknown_account",
    });
    expect(lookups).toEqual([STRANGER]);
  });

  it("does not look the account up for an operation that is off the list", async () => {
    const { service, lookups } = createService();
    await service.decide(request({}, { callData: single(approve(USDC)) }));
    expect(lookups).toEqual([]);
  });

  it("stops at the daily cap and starts again the next day", async () => {
    process.env.FEE_SPONSORSHIP_DAILY_LIMIT = "2";
    const { service, chain } = createService();
    const day = new Date("2026-12-26T10:00:00Z");
    await expect(service.decide(request({}, { nonce: nonce(1) }), day)).resolves.toMatchObject({ proceed: true, usedToday: 1 });
    // The provider asks about the same operation again: still one.
    await expect(service.decide(request({}, { nonce: nonce(1) }), day)).resolves.toMatchObject({ proceed: true, usedToday: 1 });
    chain.sequence = 2;
    await expect(service.decide(request({}, { nonce: nonce(2) }), day)).resolves.toMatchObject({ proceed: true, usedToday: 2 });
    chain.sequence = 3;
    await expect(service.decide(request({}, { nonce: nonce(3) }), day)).resolves.toEqual({ proceed: false, reason: "daily_limit" });
    await expect(
      service.decide(request({}, { nonce: nonce(3) }), new Date("2026-12-27T00:00:01Z")),
    ).resolves.toMatchObject({ proceed: true, usedToday: 1 });
  });

  describe("the nonce", () => {
    it("counts only the nonce the chain expects next, so a stranger cannot use up an account's day", async () => {
      process.env.FEE_SPONSORSHIP_DAILY_LIMIT = "2";
      const { service, nonceReads } = createService([ACCOUNT], { sequence: 5 });
      // Twenty questions about the account, each with a nonce it is not at.
      for (let sequence = 6; sequence < 26; sequence += 1) {
        await expect(service.decide(request({}, { nonce: nonce(sequence) }))).resolves.toEqual({
          proceed: false,
          reason: "nonce_not_expected",
        });
      }
      // The owner's own next operation is still the first of the day.
      await expect(service.decide(request({}, { nonce: nonce(5) }))).resolves.toMatchObject({ proceed: true, usedToday: 1 });
      expect(nonceReads[0]).toEqual({ chainId: CHAIN, account: ACCOUNT, key: BigInt(nonce(6)) >> 64n });
    });

    it("counts one operation once, however its nonce is written", async () => {
      const { service } = createService();
      const value = BigInt(nonce(1));
      for (const written of [nonce(1), nonce(1).toUpperCase().replace("0X", "0x"), value.toString(10)]) {
        await expect(service.decide(request({}, { nonce: written }))).resolves.toMatchObject({ proceed: true, usedToday: 1 });
      }
    });

    it("accepts the main key and a second key of the known validators only", async () => {
      const { service, nonceReads } = createService();
      const accepted = [
        nonce(1),
        nonce(1, { type: "01", validator: "7ab16ff354acb328452f1d445b3ddee9a91e9e69" }),
        nonce(1, { validator: "d990393c670dcce8b4d8f858fb98c9912dbfaa06" }),
        nonce(1, { validator: "00".repeat(20) }),
      ];
      for (const value of accepted) {
        await expect(service.decide(request({}, { nonce: value }))).resolves.toMatchObject({ proceed: true });
      }
      const refused = [
        nonce(1, { validator: "ab".repeat(20) }),
        nonce(1, { type: "01", validator: "00".repeat(20) }),
        nonce(1, { type: "02" }),
        nonce(1, { mode: "01" }),
        nonce(1, { parallel: "0001" }),
      ];
      const readsBefore = nonceReads.length;
      for (const value of refused) {
        await expect(service.decide(request({}, { nonce: value }))).resolves.toEqual({
          proceed: false,
          reason: "nonce_not_expected",
        });
      }
      // A nonce of the wrong shape is refused without asking the chain.
      expect(nonceReads.length).toBe(readsBefore);
    });

    it("refuses when the chain cannot be read", async () => {
      const { service } = createService([ACCOUNT], { sequence: 1, fails: true });
      await expect(service.decide(request())).rejects.toThrow("rpc unreachable");
    });
  });

  it("uses 20 a day unless a sensible number is set", () => {
    const { service } = createService();
    expect(service.dailyLimit()).toBe(20);
    for (const value of ["0", "-3", "2.5", "many"]) {
      process.env.FEE_SPONSORSHIP_DAILY_LIMIT = value;
      expect(service.dailyLimit()).toBe(20);
    }
    process.env.FEE_SPONSORSHIP_DAILY_LIMIT = "5";
    expect(service.dailyLimit()).toBe(5);
    process.env.FEE_SPONSORSHIP_DAILY_LIMIT = "999999";
    expect(service.dailyLimit()).toBe(1000);
  });

  it("refuses another project's operations when this deployment names its project", async () => {
    process.env.ZERODEV_PROJECT_ID = PROJECT;
    const { service } = createService();
    await expect(service.decide(request())).resolves.toMatchObject({ proceed: true });
    await expect(service.decide(request({ projectId: "project-2" }))).resolves.toEqual({
      proceed: false,
      reason: "wrong_project",
    });
  });

  it("refuses a chain with none of the contracts", async () => {
    const { service } = createService();
    await expect(service.decide(request({ chainId: 1 }))).resolves.toEqual({ proceed: false, reason: "chain_not_supported" });
  });

  it("refuses a chain it does not know, even when a shared address would answer for it", async () => {
    process.env.SHOW_CAMPAIGN_ESCROW_ADDRESS = MARKETPLACE;
    process.env.MARKETPLACE_ADDRESS = MARKETPLACE;
    const { service } = createService();
    expect(service.targets(8453)).toBeNull();
    await expect(service.decide(request({ chainId: 8453 }))).resolves.toEqual({
      proceed: false,
      reason: "chain_not_supported",
    });
  });

  it("reads the project from the passkey service address when it is named only there", async () => {
    process.env.PASSKEY_SERVER_URL = "https://passkeys.example/api/v3/0f8a1c2e-1111-4222-8333-444455556666/";
    const { service } = createService();
    await expect(service.decide(request({ projectId: "0f8a1c2e-1111-4222-8333-444455556666" }))).resolves.toMatchObject({
      proceed: true,
    });
    await expect(service.decide(request({ projectId: "project-2" }))).resolves.toEqual({
      proceed: false,
      reason: "wrong_project",
    });
  });

  it("refuses a request it cannot read", async () => {
    const { service } = createService();
    const unreadable = [
      null,
      "text",
      [],
      {},
      { chainId: CHAIN },
      request({ chainId: "base" }),
      request({ chainId: -1 }),
      request({}, { sender: "0x1234" }),
      request({}, { sender: undefined }),
      request({}, { nonce: undefined }),
      request({}, { nonce: "0xzz" }),
      request({}, { nonce: {} }),
      request({}, { callData: 12 }),
    ];
    for (const body of unreadable) {
      await expect(service.decide(body)).resolves.toEqual({ proceed: false, reason: "unreadable_request" });
    }
  });

  it("accepts the chain as a number or as a string", async () => {
    const { service } = createService();
    await expect(service.decide(request({ chainId: String(CHAIN) }))).resolves.toMatchObject({ proceed: true });
  });
});
