/**
 * Which account operations get their network fee sponsored.
 *
 * The call data below is built the way the account SDK builds it (ERC-7579
 * `execute`): one call packed as target + value + data, a batch as an encoded
 * list, and a call an account makes on itself sent as the call data itself.
 */
import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  parseAbi,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  MAX_SPONSORED_CALLS,
  SIGN_IN_VALIDATORS,
  decodeAccountCalls,
  judgeSponsoredCalls,
  type SponsoredCallTargets,
} from "../modules/fee_sponsorship/sponsored_calls";

const ACCOUNT = getAddress("0x00000000000000000000000000000000000000a1");
const CONTENT_PROTECTION = getAddress("0x00000000000000000000000000000000000000c1");
const MARKETPLACE = getAddress("0x00000000000000000000000000000000000000c2");
const SHOW_ESCROW = getAddress("0x00000000000000000000000000000000000000c3");
const USDC = getAddress("0x00000000000000000000000000000000000000d1");
const OTHER = getAddress("0x00000000000000000000000000000000000000e1");
const PAY_TO = getAddress("0x00000000000000000000000000000000000000f1");

const TARGETS: SponsoredCallTargets = {
  contentProtection: CONTENT_PROTECTION,
  marketplace: MARKETPLACE,
  showEscrow: SHOW_ESCROW,
  paymentTokens: [USDC],
  purchasePayTo: PAY_TO,
};

const abi = parseAbi([
  "function execute(bytes32 mode, bytes executionCalldata)",
  "function attestRelease(uint256 releaseId, bytes32 contentHash, bytes32 fingerprintHash, string metadataURI, uint256 deadline, bytes signature)",
  "function stakeForRelease(uint256 releaseId)",
  "function stakeForReleaseWithAsset(uint256 releaseId, address token, uint256 amount)",
  "function buy(uint256 listingId, uint256 amount)",
  "function buyFor(uint256 listingId, uint256 amount, address recipient)",
  "function cancel(uint256 listingId)",
  "function pledge(uint256 campaignId, uint256 amount)",
  "function claimRefund(uint256 campaignId)",
  "function approve(address spender, uint256 amount)",
  "function transfer(address to, uint256 amount)",
  "function installModule(uint256 moduleType, address module, bytes initData)",
  "function uninstallModule(uint256 moduleType, address module, bytes deInitData)",
  "function uninstallValidation(bytes21 vId, bytes deinitData, bytes hookDeinitData)",
]);

type Call = { to: Address; data: Hex; value?: bigint };

const mode = (callType: string, execType = "00", rest = "00".repeat(30)) => `0x${callType}${execType}${rest}` as Hex;

function single(call: Call, executionMode: Hex = mode("00")): Hex {
  return encodeFunctionData({
    abi,
    functionName: "execute",
    args: [executionMode, concatHex([call.to, toHex(call.value ?? 0n, { size: 32 }), call.data])],
  });
}

function batch(calls: Call[], executionMode: Hex = mode("01")): Hex {
  const encoded = encodeAbiParameters(
    [
      {
        type: "tuple[]",
        components: [
          { name: "target", type: "address" },
          { name: "value", type: "uint256" },
          { name: "callData", type: "bytes" },
        ],
      },
    ],
    [calls.map((call) => ({ target: call.to, value: call.value ?? 0n, callData: call.data }))],
  );
  return encodeFunctionData({ abi, functionName: "execute", args: [executionMode, encoded] });
}

const buy = (): Call => ({
  to: MARKETPLACE,
  data: encodeFunctionData({ abi, functionName: "buy", args: [7n, 1n] }),
});
const approve = (spender: Address, token: Address = USDC): Call => ({
  to: token,
  data: encodeFunctionData({ abi, functionName: "approve", args: [spender, 5_000_000n] }),
});
const pledge = (): Call => ({
  to: SHOW_ESCROW,
  data: encodeFunctionData({ abi, functionName: "pledge", args: [3n, 5_000_000n] }),
});
const claimRefund = (): Call => ({
  to: SHOW_ESCROW,
  data: encodeFunctionData({ abi, functionName: "claimRefund", args: [3n] }),
});
const attest = (): Call => ({
  to: CONTENT_PROTECTION,
  data: encodeFunctionData({
    abi,
    functionName: "attestRelease",
    args: [1n, `0x${"11".repeat(32)}`, `0x${"22".repeat(32)}`, "ipfs://meta", 1_900_000_000n, "0x1234"],
  }),
});
const [EMAIL_VALIDATOR, PASSKEY_VALIDATOR] = SIGN_IN_VALIDATORS;
const EXECUTE = "0xe9ae5c53" as Hex;
/** A validator's install data as the app builds it: hook address, then validator data, hook data and selector. */
const installData = ({ hook = `0x${"00".repeat(20)}` as Hex, hookData = "0x" as Hex, selectorData = EXECUTE } = {}): Hex =>
  concatHex([
    hook,
    encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }], ["0x1234", hookData, selectorData]),
  ]);
const installModule = (module: Address = PASSKEY_VALIDATOR, moduleType = 1n, initData: Hex = installData()): Hex =>
  encodeFunctionData({ abi, functionName: "installModule", args: [moduleType, module, initData] });
const uninstallValidation = (validator: Address = PASSKEY_VALIDATOR, type = "01", hookDeinitData: Hex = "0x"): Hex =>
  encodeFunctionData({
    abi,
    functionName: "uninstallValidation",
    args: [`0x${type}${validator.slice(2)}`, "0x", hookDeinitData],
  });

const judge = (callData: Hex, targets: SponsoredCallTargets = TARGETS) => judgeSponsoredCalls(ACCOUNT, callData, targets);

describe("sponsored calls", () => {
  describe("named actions", () => {
    it("sponsors a purchase with the approval that pays for it", () => {
      expect(judge(batch([approve(MARKETPLACE), buy()]))).toEqual({ sponsored: true, action: "buy", calls: 2 });
      expect(judge(single(buy()))).toEqual({ sponsored: true, action: "buy", calls: 1 });
    });

    it("sponsors a purchase paid by direct transfer to the purchase address, and no other transfer", () => {
      const transfer = (to: Address, token: Address = USDC): Call => ({
        to: token,
        data: encodeFunctionData({ abi, functionName: "transfer", args: [to, 2_000_000n] }),
      });
      expect(judge(single(transfer(PAY_TO)))).toEqual({ sponsored: true, action: "buy", calls: 1 });
      expect(judge(single(transfer(OTHER)))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single(transfer(PAY_TO, OTHER)))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single(transfer(PAY_TO)), { ...TARGETS, purchasePayTo: null })).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
    });

    it("sponsors a pledge and a refund claim", () => {
      expect(judge(batch([approve(SHOW_ESCROW), pledge()]))).toMatchObject({ sponsored: true, action: "pledge" });
      expect(judge(single(claimRefund()))).toMatchObject({ sponsored: true, action: "claim_refund" });
    });

    it("sponsors anchoring a release, with its deposit when one is due", () => {
      expect(judge(single(attest()))).toMatchObject({ sponsored: true, action: "anchor_release" });
      const stakeNative: Call = {
        to: CONTENT_PROTECTION,
        data: encodeFunctionData({ abi, functionName: "stakeForRelease", args: [1n] }),
        value: 10n ** 15n,
      };
      expect(judge(batch([attest(), stakeNative]))).toMatchObject({ sponsored: true, action: "anchor_release" });
      const stakeToken: Call = {
        to: CONTENT_PROTECTION,
        data: encodeFunctionData({ abi, functionName: "stakeForReleaseWithAsset", args: [1n, USDC, 5_000_000n] }),
      };
      expect(judge(batch([attest(), approve(CONTENT_PROTECTION), stakeToken]))).toMatchObject({
        sponsored: true,
        action: "anchor_release",
        calls: 3,
      });
    });

    it("sponsors a change of sign-in method, sent as the call data itself or inside a batch", () => {
      expect(judge(installModule())).toEqual({ sponsored: true, action: "sign_in_method", calls: 1 });
      expect(judge(installModule(EMAIL_VALIDATOR))).toMatchObject({ sponsored: true, action: "sign_in_method" });
      expect(judge(uninstallValidation())).toMatchObject({ sponsored: true, action: "sign_in_method" });
      expect(judge(uninstallValidation(EMAIL_VALIDATOR.toLowerCase() as Address))).toMatchObject({ sponsored: true });
      expect(judge(batch([buy(), { to: ACCOUNT, data: installModule() }]))).toMatchObject({
        sponsored: true,
        action: "buy",
        calls: 2,
      });
    });

    it("compares addresses whatever their letter case", () => {
      const lower: SponsoredCallTargets = {
        ...TARGETS,
        marketplace: MARKETPLACE.toLowerCase() as Address,
        paymentTokens: [USDC.toLowerCase() as Address],
      };
      expect(judgeSponsoredCalls(ACCOUNT.toLowerCase(), batch([approve(MARKETPLACE), buy()]), lower)).toMatchObject({
        sponsored: true,
      });
    });
  });

  describe("refusals", () => {
    it("refuses a call to a contract that is not on the list", () => {
      const transfer: Call = { to: USDC, data: encodeFunctionData({ abi, functionName: "transfer", args: [OTHER, 1n] }) };
      expect(judge(single(transfer))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single({ to: OTHER, data: buy().data }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
    });

    it("refuses a listed contract's other functions", () => {
      const cancel: Call = { to: MARKETPLACE, data: encodeFunctionData({ abi, functionName: "cancel", args: [7n] }) };
      const buyFor: Call = {
        to: MARKETPLACE,
        data: encodeFunctionData({ abi, functionName: "buyFor", args: [7n, 1n, OTHER] }),
      };
      expect(judge(single(cancel))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single(buyFor))).toEqual({ sponsored: false, reason: "call_not_on_list" });
    });

    it("refuses the whole operation when one call is off the list", () => {
      const transfer: Call = { to: USDC, data: encodeFunctionData({ abi, functionName: "transfer", args: [OTHER, 1n] }) };
      expect(judge(batch([approve(MARKETPLACE), buy(), transfer]))).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
    });

    it("refuses an approval toward anything but the listed contracts, and an unlisted token", () => {
      expect(judge(batch([approve(OTHER), buy()]))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(batch([approve(MARKETPLACE, OTHER), buy()]))).toEqual({ sponsored: false, reason: "call_not_on_list" });
    });

    it("refuses approvals with no named action", () => {
      expect(judge(single(approve(MARKETPLACE)))).toEqual({ sponsored: false, reason: "no_named_action" });
    });

    it("refuses a purchase or a pledge that carries the network's own coin", () => {
      expect(judge(single({ ...buy(), value: 1n }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single({ ...pledge(), value: 1n }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
    });

    it("refuses installing or removing anything but the known sign-in validators", () => {
      // A contract Resonate does not know, as a validator or as any other module type.
      expect(judge(installModule(OTHER))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(installModule(PASSKEY_VALIDATOR, 2n))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(uninstallValidation(OTHER))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(uninstallValidation(PASSKEY_VALIDATOR, "02"))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(batch([buy(), { to: ACCOUNT, data: installModule(OTHER) }]))).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
      // The account's other self-management calls are not sign-in changes.
      const uninstallModule = encodeFunctionData({ abi, functionName: "uninstallModule", args: [1n, PASSKEY_VALIDATOR, "0x"] });
      expect(judge(uninstallModule)).toEqual({ sponsored: false, reason: "unreadable_call_data" });
      // Arguments that do not decode.
      expect(judge(`${installModule().slice(0, 10)}1234` as Hex)).toEqual({ sponsored: false, reason: "call_not_on_list" });
    });

    it("refuses a sign-in change that names a hook, which the account would call", () => {
      const withHook = (data: Hex) => judge(installModule(PASSKEY_VALIDATOR, 1n, data));
      expect(withHook(installData({ hook: OTHER }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(withHook(installData({ hookData: "0xff" }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(withHook(installData({ selectorData: "0xdeadbeef" }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(withHook("0x")).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(withHook(`0x${"00".repeat(20)}ff`)).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(uninstallValidation(PASSKEY_VALIDATOR, "01", "0xff"))).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
      // No hook, written either way the account reads it, and no selector grant.
      expect(withHook(installData({ hook: `0x${"00".repeat(19)}01` }))).toMatchObject({ sponsored: true });
      expect(withHook(installData({ selectorData: "0x" }))).toMatchObject({ sponsored: true });
    });

    it("refuses a named call with no arguments, or one that buys, pledges or pays nothing", () => {
      const bare = (to: Address, call: Call): Call => ({ to, data: call.data.slice(0, 10) as Hex });
      for (const call of [bare(MARKETPLACE, buy()), bare(SHOW_ESCROW, pledge()), bare(SHOW_ESCROW, claimRefund())]) {
        expect(judge(single(call))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      }
      const nothing: Call[] = [
        { to: MARKETPLACE, data: encodeFunctionData({ abi, functionName: "buy", args: [7n, 0n] }) },
        { to: SHOW_ESCROW, data: encodeFunctionData({ abi, functionName: "pledge", args: [3n, 0n] }) },
        { to: USDC, data: encodeFunctionData({ abi, functionName: "transfer", args: [PAY_TO, 0n] }) },
        { to: MARKETPLACE, data: `${buy().data}00` as Hex },
      ];
      for (const call of nothing) {
        expect(judge(single(call))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      }
    });

    it("refuses a nested batch and any other call an account makes on itself", () => {
      const nested: Call = { to: ACCOUNT, data: single(buy()) };
      expect(judge(batch([buy(), nested]))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single({ to: ACCOUNT, data: "0x" }))).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(single({ to: ACCOUNT, data: installModule(PASSKEY_VALIDATOR), value: 1n }))).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
    });

    it("refuses a delegatecall, a try batch and a mode with anything else set", () => {
      const delegate = encodeFunctionData({
        abi,
        functionName: "execute",
        args: [mode("ff"), concatHex([MARKETPLACE, buy().data])],
      });
      expect(judge(delegate)).toEqual({ sponsored: false, reason: "unreadable_call_data" });
      expect(judge(batch([buy()], mode("01", "01")))).toEqual({ sponsored: false, reason: "unreadable_call_data" });
      expect(judge(single(buy(), mode("00", "00", `${"00".repeat(29)}01`)))).toEqual({
        sponsored: false,
        reason: "unreadable_call_data",
      });
    });

    it("refuses call data it cannot read", () => {
      for (const callData of ["", "0x", "0x1234", "not hex", "0xe9ae5c53", `0xe9ae5c53${"00".repeat(40)}`]) {
        expect(judgeSponsoredCalls(ACCOUNT, callData, TARGETS)).toEqual({
          sponsored: false,
          reason: "unreadable_call_data",
        });
      }
      expect(judgeSponsoredCalls("0x1234", single(buy()), TARGETS)).toEqual({
        sponsored: false,
        reason: "unreadable_call_data",
      });
      expect(judge(batch([]))).toEqual({ sponsored: false, reason: "unreadable_call_data" });
    });

    it("refuses more calls than a crate needs", () => {
      const calls = Array.from({ length: MAX_SPONSORED_CALLS + 1 }, () => buy());
      expect(judge(batch(calls))).toEqual({ sponsored: false, reason: "too_many_calls" });
      expect(judge(batch(calls.slice(1)))).toMatchObject({ sponsored: true, calls: MAX_SPONSORED_CALLS });
    });

    it("sponsors nothing on a contract that is not deployed on the chain", () => {
      const none: SponsoredCallTargets = { ...TARGETS, marketplace: null };
      expect(judge(single(buy()), none)).toEqual({ sponsored: false, reason: "call_not_on_list" });
      expect(judge(batch([approve(MARKETPLACE), pledge()]), none)).toEqual({
        sponsored: false,
        reason: "call_not_on_list",
      });
    });
  });

  it("reads a single call and a batch into the same shape", () => {
    expect(decodeAccountCalls(ACCOUNT, single({ ...buy(), value: 5n }))).toEqual([
      { to: MARKETPLACE, value: 5n, data: buy().data },
    ]);
    expect(decodeAccountCalls(ACCOUNT, batch([approve(MARKETPLACE), buy()]))).toEqual([
      { to: USDC, value: 0n, data: approve(MARKETPLACE).data },
      { to: MARKETPLACE, value: 0n, data: buy().data },
    ]);
  });
});
