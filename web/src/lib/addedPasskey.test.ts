import { decodeFunctionData, parseAbi, type PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";
import {
  ADDED_PASSKEY_VALIDATOR,
  addPasskeyProblem,
  addedPasskeyProofMessage,
  addedPasskeyRecord,
  installedPasskey,
  parseAddedPasskeyTarget,
  rememberAddedPasskeyTarget,
  rememberedAddedPasskeyTarget,
  signedInWithAddedPasskey,
  waitForPasskey,
} from "./addedPasskey";
import { passkeyRemoveData } from "./validatorRemoval";

const ACCOUNT = "0x1111111111111111111111111111111111111111";
const OWNER = "0x2222222222222222222222222222222222222222";
const KEY = { pubX: BigInt(7), pubY: BigInt(9) };

function clientReturning(...keys: Array<[bigint, bigint] | Error>) {
  const readContract = vi.fn();
  for (const key of keys) {
    if (key instanceof Error) readContract.mockRejectedValueOnce(key);
    else readContract.mockResolvedValueOnce(key);
  }
  return { client: { readContract } as unknown as PublicClient, readContract };
}

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("passkeyRemoveData", () => {
  it("asks the account to stop accepting the passkey validator", () => {
    const decoded = decodeFunctionData({
      abi: parseAbi(["function uninstallValidation(bytes21 vId, bytes deinitData, bytes hookDeinitData)"]),
      data: passkeyRemoveData(),
    });
    expect(decoded.args[0].toLowerCase()).toBe(`0x01${ADDED_PASSKEY_VALIDATOR.slice(2).toLowerCase()}`);
    expect(decoded.args[1]).toBe("0x");
    expect(decoded.args[2]).toBe("0x");
  });
});

describe("installedPasskey", () => {
  it("reads the account's passkey from the validator, null when there is none", async () => {
    const { client, readContract } = clientReturning([BigInt(7), BigInt(9)], [BigInt(0), BigInt(0)]);
    expect(await installedPasskey(client, ADDED_PASSKEY_VALIDATOR, ACCOUNT)).toEqual(KEY);
    expect(await installedPasskey(client, ADDED_PASSKEY_VALIDATOR, ACCOUNT)).toBeNull();
    expect(readContract.mock.calls[0][0]).toMatchObject({ address: ADDED_PASSKEY_VALIDATOR, functionName: "webAuthnValidatorStorage", args: [ACCOUNT] });
  });
});

describe("waitForPasskey", () => {
  const fast = { tries: 3, delayMs: 0, sleep: async () => {} };

  it("waits for that very passkey, through a failed read", async () => {
    const { client } = clientReturning([BigInt(0), BigInt(0)], new Error("rpc"), [BigInt(7), BigInt(9)]);
    expect(await waitForPasskey(client, ADDED_PASSKEY_VALIDATOR, ACCOUNT, KEY, fast)).toBe(true);
  });

  it("does not take another passkey for the expected one", async () => {
    const { client } = clientReturning([BigInt(1), BigInt(9)], [BigInt(1), BigInt(9)], [BigInt(1), BigInt(9)]);
    expect(await waitForPasskey(client, ADDED_PASSKEY_VALIDATOR, ACCOUNT, KEY, fast)).toBe(false);
  });

  it("waits for removal, and never takes a failed read for it", async () => {
    const gone = clientReturning([BigInt(7), BigInt(9)], [BigInt(0), BigInt(0)]);
    expect(await waitForPasskey(gone.client, ADDED_PASSKEY_VALIDATOR, ACCOUNT, null, fast)).toBe(true);
    const down = clientReturning(new Error("rpc"), new Error("rpc"), new Error("rpc"));
    expect(await waitForPasskey(down.client, ADDED_PASSKEY_VALIDATOR, ACCOUNT, null, fast)).toBe(false);
  });
});

describe("addedPasskeyRecord", () => {
  it("writes the public key as the server stores it", () => {
    expect(addedPasskeyRecord({ ...KEY, authenticatorIdHash: `0x${"AB".repeat(32)}` })).toEqual({
      pubX: "7".padStart(64, "0"),
      pubY: "9".padStart(64, "0"),
      idHash: `0x${"ab".repeat(32)}`,
    });
  });
});

describe("remembered account of an added passkey", () => {
  it("accepts only two addresses", () => {
    expect(parseAddedPasskeyTarget({ accountAddress: ACCOUNT.toUpperCase().replace("0X", "0x"), ownerAddress: OWNER })).toEqual({ accountAddress: ACCOUNT, ownerAddress: OWNER });
    expect(parseAddedPasskeyTarget({ accountAddress: ACCOUNT })).toBeNull();
    expect(parseAddedPasskeyTarget({ accountAddress: "nope", ownerAddress: OWNER })).toBeNull();
    expect(parseAddedPasskeyTarget(null)).toBeNull();
  });

  it("is kept for that passkey only, and dropped when the passkey opens its own account", () => {
    const store = memory();
    const target = { accountAddress: ACCOUNT, ownerAddress: OWNER };
    rememberAddedPasskeyTarget(KEY, target, store);
    expect(rememberedAddedPasskeyTarget(KEY, store)).toEqual(target);
    expect(signedInWithAddedPasskey(store)).toBe(true);
    expect(rememberedAddedPasskeyTarget({ pubX: BigInt(8), pubY: BigInt(9) }, store)).toBeNull();
    expect(rememberedAddedPasskeyTarget(null, store)).toBeNull();
    rememberAddedPasskeyTarget(KEY, null, store);
    expect(rememberedAddedPasskeyTarget(KEY, store)).toBeNull();
    expect(signedInWithAddedPasskey(store)).toBe(false);
  });

  it("survives unreadable storage", () => {
    const store = memory();
    store.setItem("resonate.passkeyAccount", "{not json");
    expect(rememberedAddedPasskeyTarget(KEY, store)).toBeNull();
  });
});

describe("addedPasskeyProofMessage", () => {
  it("names the account in lower case and when it was signed, as the server rebuilds it", () => {
    expect(addedPasskeyProofMessage("0xABCDEF1111111111111111111111111111111111", "2026-12-11T22:00:00.000Z")).toBe(
      "Resonate: add this passkey to my account\nAccount: 0xabcdef1111111111111111111111111111111111\nIssued At: 2026-12-11T22:00:00.000Z",
    );
  });
});

describe("addPasskeyProblem", () => {
  it("explains a known refusal in plain words", () => {
    expect(addPasskeyProblem({ code: "passkey_has_account" })).toContain("already opens another");
    expect(addPasskeyProblem({ code: "no_funds" })).toContain("Wallet page");
  });

  it("falls back to the error's own message, then to a general one", () => {
    expect(addPasskeyProblem(new Error("The prompt was closed."))).toBe("The prompt was closed.");
    expect(addPasskeyProblem(null)).toContain("could not be added");
  });
});
