/**
 * The account of the person who is already signed in, ready to sign.
 *
 * `login()` is not that: it opens the sign-in window and returns nothing, so an
 * action that called it to "get the account" could never go on.
 */

/** The account that answered is not the one signed in to this browser. */
export class OtherAccountError extends Error {
  constructor() {
    super("That passkey belongs to another account. Try again with the passkey of the account you’re signed in to.");
    this.name = "OtherAccountError";
  }
}

export type SignedInAccount = { account: { address: string }; webAuthnKey: unknown };

/**
 * Reads what connecting gave (the account alone, or with its passkey's public
 * key) and refuses an account other than the signed-in one.
 */
export function signedInAccount(connected: unknown, signedInAddress: string | null, knownKey?: unknown): SignedInAccount {
  const parts = connected as { account?: unknown; webAuthnKey?: unknown } | null | undefined;
  const account = (parts?.account ?? connected) as { address?: unknown } | null | undefined;
  if (typeof account?.address !== "string") throw new Error("Your account couldn’t be opened. Please sign in again.");
  if (signedInAddress && account.address.toLowerCase() !== signedInAddress.toLowerCase()) throw new OtherAccountError();
  return { account: account as { address: string }, webAuthnKey: parts?.webAuthnKey ?? knownKey ?? null };
}

/** The person closed the "Confirm it's you" window. */
export class ConfirmationClosedError extends Error {
  constructor() {
    super("The confirmation was closed, so nothing was done.");
    this.name = "ConfirmationClosedError";
  }
}

/** The person closed the passkey prompt, or it timed out. */
export function passkeyPromptClosed(error: unknown): boolean {
  const { name = "", message = "" } = (error ?? {}) as { name?: string; message?: string };
  return name === "NotAllowedError" || name === "RememberedPasskeyError"
    || /NotAllowedError|timed out or was not allowed/i.test(message);
}
