import { decodeAbiParameters, decodeFunctionData, parseAbi, zeroAddress, type PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";
import {
  EXECUTE_SELECTOR,
  addEmailProblem,
  emailSignerInstallData,
  emailSignerRemoveData,
  installedEmailSigner,
  passkeyRecordFields,
  waitForEmailSigner,
} from "./addEmailSignIn";
import { MAIN_KEY_VALIDATOR } from "./addedPasskey";

const VALIDATOR = MAIN_KEY_VALIDATOR;
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const SIGNER = "0x2222222222222222222222222222222222222222";

function clientReturning(...owners: string[]) {
  const readContract = vi.fn();
  for (const owner of owners) readContract.mockResolvedValueOnce(owner);
  return { client: { readContract } as unknown as PublicClient, readContract };
}

describe("emailSignerInstallData", () => {
  it("installs the validator as a second key that may run execute, with no hook", async () => {
    const getEnableData = vi.fn(async () => SIGNER as `0x${string}`);
    const data = await emailSignerInstallData({ address: VALIDATOR, getEnableData }, ACCOUNT);
    const decoded = decodeFunctionData({
      abi: parseAbi(["function installModule(uint256 moduleType, address module, bytes initData)"]),
      data,
    });
    expect(decoded.args[0]).toBe(BigInt(1));
    expect(decoded.args[1]).toBe(VALIDATOR);
    const initData = decoded.args[2];
    expect(initData.slice(0, 42)).toBe(zeroAddress);
    const [validatorData, hookData, selector] = decodeAbiParameters(
      [{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }],
      `0x${initData.slice(42)}`,
    );
    expect(validatorData).toBe(SIGNER);
    expect(hookData).toBe("0x");
    expect(selector).toBe(EXECUTE_SELECTOR);
    expect(getEnableData).toHaveBeenCalledWith(ACCOUNT);
  });
});

describe("emailSignerRemoveData", () => {
  it("asks the account to stop accepting the email validator", () => {
    const decoded = decodeFunctionData({
      abi: parseAbi(["function uninstallValidation(bytes21 vId, bytes deinitData, bytes hookDeinitData)"]),
      data: emailSignerRemoveData(),
    });
    expect(decoded.args[0].toLowerCase()).toBe(`0x01${VALIDATOR.slice(2).toLowerCase()}`);
    expect(decoded.args[1]).toBe("0x");
    expect(decoded.args[2]).toBe("0x");
  });
});

describe("installedEmailSigner / waitForEmailSigner", () => {
  it("reads the signer, and null when none is installed", async () => {
    expect(await installedEmailSigner(clientReturning(zeroAddress).client, VALIDATOR, ACCOUNT)).toBeNull();
    expect(await installedEmailSigner(clientReturning(SIGNER).client, VALIDATOR, ACCOUNT)).toBe(SIGNER);
  });

  it("waits until the chain shows the signer, and gives up after its tries", async () => {
    const sleep = vi.fn(async () => {});
    const { client, readContract } = clientReturning(zeroAddress, zeroAddress, SIGNER.toUpperCase().replace("0X", "0x"));
    expect(await waitForEmailSigner(client, VALIDATOR, ACCOUNT, SIGNER, { tries: 5, sleep })).toBe(true);
    expect(readContract).toHaveBeenCalledTimes(3);

    const never = clientReturning(zeroAddress, zeroAddress).client;
    expect(await waitForEmailSigner(never, VALIDATOR, ACCOUNT, SIGNER, { tries: 2, sleep })).toBe(false);
  });

  it("waits until no signer is left when asked for none", async () => {
    const sleep = vi.fn(async () => {});
    const { client, readContract } = clientReturning(SIGNER, zeroAddress);
    expect(await waitForEmailSigner(client, VALIDATOR, ACCOUNT, null, { tries: 5, sleep })).toBe(true);
    expect(readContract).toHaveBeenCalledTimes(2);
    expect(await waitForEmailSigner(clientReturning(SIGNER, SIGNER).client, VALIDATOR, ACCOUNT, null, { tries: 2, sleep })).toBe(false);
  });
});

describe("passkeyRecordFields / addEmailProblem", () => {
  it("pads the public key to the stored form", () => {
    expect(passkeyRecordFields({ pubX: BigInt(255), pubY: BigInt(1), authenticatorIdHash: `0x${"AB".repeat(32)}` })).toEqual({
      passkeyPubX: "ff".padStart(64, "0"),
      passkeyPubY: "1".padStart(64, "0"),
      passkeyIdHash: `0x${"ab".repeat(32)}`,
    });
  });

  it("explains each refusal in plain words", () => {
    expect(addEmailProblem({ code: "email_has_account" })).toContain("another Resonate account");
    expect(addEmailProblem(new Error("Network down"))).toBe("Network down");
    expect(addEmailProblem(null)).toContain("could not be added");
  });
});
