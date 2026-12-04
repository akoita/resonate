# Second signer spike (#2867)

Throwaway script: can a second signer (standing in for an email or social
sign-in key) be added next to the passkey on an existing Kernel 3.1 account,
sign in, pay, and take over after the passkey is lost?

`spike.ts` builds a passkey account exactly like the web app (WebAuthn
validator 0.0.1) with a software P-256 authenticator, then on Base Sepolia:

1. deploys it with the passkey;
2. installs a secp256k1 signer as a secondary validator (the passkey signs the
   enable data);
3. signs a Resonate sign-in message with that signer and runs the backend's own
   sign-in proof (`provenSignInAddress`) on it;
4. pays with that signer alone;
5. makes that signer the root, removes the passkey, and checks the old passkey
   is refused; then adds a new passkey.

## Result (4 Dec 2026, Base Sepolia)

Every step passed:

| Step | Result |
|---|---|
| Install the second signer, approved by the passkey | passed, account address unchanged |
| Sign in with it (`provenSignInAddress`) | accepted through ERC-1271, no backend change |
| Pay with it alone (test USDC) | passed |
| Make it the root and remove the passkey | passed, one user operation |
| Old passkey afterwards | refused for user operations and sign-in; its key is cleared |
| Add a new passkey from the recovered account | passed |

Notes for a real build:

- Install the second signer with a root user operation that calls the
  account's `installModule` (validator type, `execute` selector allowed). The
  SDK's "enable mode" route did not work with the passkey validator version in
  use.
- The SDK's `changeSudoValidator` refuses an already installed validator; call
  `changeRootValidator` on the account directly (Kernel 3.1 keeps the installed
  validator's data).
- Sign-in through the second signer does not prove a passkey key, so lookups
  that rely on the passkey key must fall back to the account address.

The run used a temporary push-triggered workflow, because cloud sessions cannot
reach the test network; it was removed before merge. Not production code: it
holds keys in memory and must never touch real funds.
