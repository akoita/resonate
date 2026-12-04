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

Results are printed as GitHub annotations. It ran through a temporary workflow
because cloud sessions cannot reach the test network. Not production code: it
holds keys in memory and must never touch real funds.
