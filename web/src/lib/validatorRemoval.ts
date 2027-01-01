import { concatHex, encodeFunctionData, type Address, type Hex } from "viem";
import { ADDED_PASSKEY_VALIDATOR } from "./addedPasskey";

/** Kernel's identifier of a validator: type byte 0x01, then its address. */
const validatorId = (validator: Address) => concatHex(["0x01", validator]);

const UNINSTALL_VALIDATION_ABI = [
  {
    type: "function",
    name: "uninstallValidation",
    stateMutability: "payable",
    inputs: [
      { name: "vId", type: "bytes21" },
      { name: "deinitData", type: "bytes" },
      { name: "hookDeinitData", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

/** The call the account makes on itself so `validator` stops signing for it. */
export function validatorRemoveData(validator: Address): Hex {
  return encodeFunctionData({
    abi: UNINSTALL_VALIDATION_ABI,
    functionName: "uninstallValidation",
    args: [validatorId(validator), "0x", "0x"],
  });
}

/** The call that removes the added passkey from the account. */
export function passkeyRemoveData(validator: Address = ADDED_PASSKEY_VALIDATOR): Hex {
  return validatorRemoveData(validator);
}
