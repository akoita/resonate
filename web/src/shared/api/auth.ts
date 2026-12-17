import type { ApiContext } from "./context";
import type { AuthInviteStatus } from "./types";

export type AuthVerifyInput = {
  address: string;
  message: string;
  signature: `0x${string}`;
  role?: string;
  authMode?: "login" | "register";
  chainId?: number;
  /** For local dev (chainId 31337): EOA that signed; backend verifies this and issues token for address */
  signerAddress?: string;
  /** P-256 public key X coordinate (hex) for off-chain verification */
  pubKeyX?: string;
  /** P-256 public key Y coordinate (hex) for off-chain verification */
  pubKeyY?: string;
  /** #2662: the invitation code a new account signs up with, in invitation mode. */
  inviteCode?: string;
  /**
   * #2876: for an email or Google sign-in, one provider read the server can
   * replay to learn the address, so it can refuse a second account for it.
   */
  signInEmailProof?: { authorization: string; stamp: string; timestamp: string };
};

export type AuthVerifyResponse =
  | {
      accessToken: string;
      address?: string;
      signupFaucet?: {
        status: "sent";
        chainId: number;
        /** ETH for fees; absent when only test dollars were sent. */
        txHash?: `0x${string}`;
        amountEth?: string;
        /** Welcome test dollars (test USDC). */
        usdcTxHash?: `0x${string}`;
        amountUsdc?: string;
      };
    }
  | {
      /** `email_has_account` (#2876): the provider's address already has another account. */
      status: "invalid_signature" | "invalid_nonce" | "error" | "email_has_account" | AuthInviteStatus;
      message?: string;
    };

/** Wallet sign-in: ask for a nonce, sign it, trade the signature for an access token. */
export function createAuthApi({ request }: ApiContext) {
  return {
    fetchNonce(address: string) {
      return request<{ nonce: string }>("/auth/nonce", { method: "POST", body: JSON.stringify({ address }) });
    },
    verifySignature(input: AuthVerifyInput) {
      return request<AuthVerifyResponse>("/auth/verify", { method: "POST", body: JSON.stringify(input) });
    },
  };
}
