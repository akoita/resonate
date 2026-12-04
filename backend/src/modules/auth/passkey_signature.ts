import { createHash, createPublicKey, verify } from "node:crypto";
import { decodeAbiParameters, hexToBytes, type Hex } from "viem";

/**
 * WebAuthn (P-256) assertion helpers for ZeroDev Kernel passkey signatures.
 * Which key controls an account is decided only by
 * `kernel_passkey_signature.ts`, from the chain; these helpers never decide it.
 */

export type Assertion = { authenticatorData: Hex; clientDataJSON: string; r: bigint; s: bigint };

export function decodeAssertion(encoded: Hex): Assertion | null {
  try {
    const [authenticatorData, clientDataJSON, , r, s] = decodeAbiParameters(
      [
        { name: "authenticatorData", type: "bytes" },
        { name: "clientDataJSON", type: "string" },
        { name: "responseTypeLocation", type: "uint256" },
        { name: "r", type: "uint256" },
        { name: "s", type: "uint256" },
        { name: "usePrecompiled", type: "bool" },
      ],
      encoded,
    );
    return { authenticatorData, clientDataJSON, r, s };
  } catch {
    return null;
  }
}

export function assertionVerifies(assertion: Assertion, publicKey: ReturnType<typeof createPublicKey>): boolean {
  const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
  if (assertion.r <= 0n || assertion.r >= P256_ORDER || assertion.s <= 0n || assertion.s >= P256_ORDER) return false;
  const clientDataHash = createHash("sha256").update(assertion.clientDataJSON, "utf8").digest();
  const signedData = Buffer.concat([Buffer.from(hexToBytes(assertion.authenticatorData)), clientDataHash]);
  const rawSignature = Buffer.concat([toWord(assertion.r), toWord(assertion.s)]);
  try {
    return verify("sha256", signedData, { key: publicKey, dsaEncoding: "ieee-p1363" }, rawSignature);
  } catch {
    return false;
  }
}

export function toPublicKey(pubKeyX?: string | null, pubKeyY?: string | null) {
  const x = pubKeyX?.trim().toLowerCase();
  const y = pubKeyY?.trim().toLowerCase();
  if (!x || !y || !/^[0-9a-f]{64}$/.test(x) || !/^[0-9a-f]{64}$/.test(y)) return null;
  try {
    return createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: Buffer.from(x, "hex").toString("base64url"),
        y: Buffer.from(y, "hex").toString("base64url"),
      },
      format: "jwk",
    });
  } catch {
    // Not a point on the curve.
    return null;
  }
}

function toWord(value: bigint): Buffer {
  return Buffer.from(value.toString(16).padStart(64, "0"), "hex");
}
