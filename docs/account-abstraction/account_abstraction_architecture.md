# Phase 4: Account Abstraction Architecture (Deep Research Summary)

## Goals

- Best-in-class UX: gasless onboarding, session keys, social recovery.
- Best-in-class DevX: predictable SDKs, audited contracts, reliable infra.
- Future-proof: support emerging proposals beyond ERC-4337.

## Standards Landscape (2024/2025)

- **ERC-4337**: Production standard for smart accounts (bundlers + paymasters).
- **ERC-6492**: Counterfactual signature validation for undeployed accounts.
- **EIP-7702**: EOA upgrade path (in-flight in ecosystem; plan for adoption).
- **EIP-3074**: Historical proposal for account abstraction; not the main path.

## Ecosystem Options (Smart Accounts)

- **Safe{Core} 4337**: Most audited, strong security posture, ecosystem maturity.
- **Kernel/Modular AA**: Highly composable validators and session keys.
- **Biconomy**: Strong paymaster + SDK story, good UX for gasless flows.
- **ZeroDev**: Good developer experience for 4337 stacks.
- **Alchemy AA**: Good infra/bundler and SDK, strong DX.

## Recommended Approach

1. **Primary standard:** ERC-4337 smart accounts.
2. **Signature strategy:** Support ERC-6492 for counterfactual onboarding.
3. **Account stack:** Start with Safe 4337 or Kernel; choose by target UX:
   - Safe: most robust, audited, safest for mainnet launch.
   - Kernel: superior session keys + modular validation UX.
4. **Infra:** Pimlico/Alchemy/Biconomy bundler + paymaster.
5. **UX features:**
   - Social recovery (optional in v1)
   - Session keys for AI agent playback
   - Gas sponsorship for small payments
   - Deterministic account addresses (Create2)

## Implementation Plan (v1)

- Add wallet provider abstraction with `local` and `erc4337` adapters.
- Store AA metadata in DB: `accountType`, `provider`, `entryPoint`, `factory`,
  `paymaster`, `bundler`, `salt`, `ownerAddress`.
- Generate deterministic addresses for smart accounts (Create2-style) until
  on-chain deployment is wired.
- Add admin endpoints to rotate paymaster/bundler configs.
- Add admin endpoints to switch provider and refresh account metadata.

## Implementation Status

> This research doc informed the decision to adopt **ZeroDev Kernel v3** for smart accounts with **passkey** authentication, **session keys** for agent delegation, and **ERC-6492** for counterfactual signature validation.

See [Account Abstraction Integration](../account-abstraction.md) for the implemented architecture and [ZeroDev Integration](../phase5/zerodev_integration.md) for the original design document.

## Sign-in signature verification

Every signature that opens a session or confirms a sensitive step proves the
claimed address before anything is issued, and anything unproven is refused
(`backend/src/modules/auth/wallet_signature_check.ts`):

| Account | How it is proven |
| --- | --- |
| Plain wallet (EOA) | Offline recovery of the signer. A signature that recovers to another key proves only that key. |
| Smart account, deployed or not | ERC-1271, through ERC-6492 when the account is not deployed (the Kernel SDK wraps those signatures with the factory call). |
| Kernel passkey account on validator 0.0.1 | That validator does not answer ERC-1271 for its own key, so the server checks the WebAuthn assertion with P-256 against the key bound to the account on chain: the key in the factory call (which must create the claimed address) or the key the validator holds for a deployed account whose root validator it is. The challenge must be this message in the account's EIP-712 domain, and the authenticator must report user verification. Only known ZeroDev passkey validators are trusted (`kernel_passkey_signature.ts`). |

A passkey public key sent with a sign-in links it to an existing account only
when the passkey check above names that key as the one bound to the claimed
address on chain and proves it signed this sign-in message. A key that only
appears in the request is ignored, whatever the account's ERC-1271 answer.

`web/scripts/check-passkey-sign-in.mjs` signs in with a new software passkey
account and runs these checks against Base Sepolia; the manual "Passkey
sign-in chain check" workflow runs it.
