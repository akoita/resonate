# TimelockPolicy trial (#2878)

A throwaway trial of ZeroDev's `TimelockPolicy`
([kernel-7579-plugins](https://github.com/zerodevapp/kernel-7579-plugins/blob/4622836feb84f941ec359daf32bb1a51e1be3bff/src/policies/TimelockPolicy.sol))
against the waiting period #2878 asks for: a change to the ways into an
account takes effect after 48 hours, comes with a notice, and can be
cancelled. The rule from earlier work is not to hand-roll that delay, so the
question is what this ZeroDev module gives us as it is.

## How it was run

On a local chain in Foundry (`forge test`), with ZeroDev's own contracts and
no mocks of the account or the EntryPoint: Kernel v4 (`zerodevapp/kernel`
`c960b42`), EntryPoint v0.9, and the plugins repository at `4622836`. This
session cannot reach Base Sepolia, and the module has no published deployment
there to try against.

- The account's root key is an ECDSA validator, standing in for today's passkey.
- The second key is a Kernel **permission**: an `ECDSASigner` (standing in for
  the email key, or a new passkey after a lost device) with `TimelockPolicy`
  set to a 48-hour delay and a 7-day window to run the change.
- The change the second key asks for installs a new validator on the account,
  as replacing a passkey would.

```bash
./setup.sh          # clones the two ZeroDev repositories at the commits above
forge test -vv      # 7 tests
```

## Result (24 Dec 2026)

All 7 tests pass.

| Test | What it shows |
|---|---|
| `test_recoveryKeyCannotActImmediately` | The second key can do nothing at once: any call that is not a queued proposal is refused. |
| `test_proposeWaitExecute` | Propose, then the change is refused one minute before 48 hours and goes through just after. |
| `test_rootCancels` | The root key cancels the pending change at any time, and it never runs. |
| `test_expires` | A change not run within its window expires. |
| `test_creationNeedsPaymaster` | Proposing needs a sponsored user operation (a paymaster). |
| `test_executionNonceMustStillBeFree` | A proposal is bound to its exact calldata and nonce. Two can wait on one nonce, and once one runs the other never can. |
| `test_rootChangesAreImmediate` | The root key is never delayed: it installs a new key with no wait. |

## What it can do for #2878

- **Delay the second key.** A key installed as a permission with this policy
  can only queue changes and run them after the delay. That covers "a new key
  takes over after 48 hours".
- **Cancel.** The account itself (that is, the root key) can cancel. So can one
  optional guardian address, fixed at install, which can only cancel.
- **Notice.** Each proposal emits `ProposalCreated(wallet, id, hash, validAfter,
  validUntil)`. The backend would watch for it and send the in-app and email
  notice that already exists for sign-in changes, with the date it takes effect.

## What it cannot do, or not yet

1. **It does not run on Resonate's accounts.** They are Kernel 3.1 on
   EntryPoint v0.7. Proposing calls `EntryPoint.getCurrentUserOpHash()`, which
   only v0.9 has, and the policy computes the v0.9 user operation hash. Using
   it means moving accounts to Kernel v4 and EntryPoint v0.9.
2. **No SDK support.** `@zerodev/sdk` 5.5.12 (latest on npm) knows Kernel
   versions up to 3.3 and no EntryPoint v0.9. `@zerodev/permissions` has no
   timelock helper. Building user operations for it would be our own code.
3. **No published deployment or audit report** for the module in the
   repository (it has Certora and Halmos specs, and test files named after
   audit findings).
4. **Root changes are instant.** Kernel treats root as the unconditional path.
   Whoever holds the root key (today, the passkey) changes keys at once. #2878
   says any change waits; this only delays the non-root key. Making the root
   key a timelocked permission too would delay every payment as well.
5. **"Cancel from any other current method" is only partly there.** Only the
   root key or the single guardian address can cancel. A second key cannot
   cancel a root change, which is immediate anyway.
6. **Proposing needs a paymaster** and an account that is already deployed.
   Resonate sponsors on test networks, so that only matters for production.
7. **Payout address changes** are app records, not account keys. Their
   waiting period stays a backend rule either way.

## Questions for ZeroDev

1. Is there a supported path from Kernel 3.1 (EntryPoint v0.7) to Kernel v4
   (EntryPoint v0.9) that keeps the account address and its installed keys?
2. When will the SDK support Kernel v4, EntryPoint v0.9 and `TimelockPolicy`,
   and will ZeroDev's bundler and paymaster serve EntryPoint v0.9 on Base and
   Base Sepolia?
3. Is `TimelockPolicy` audited, and where are its canonical deployments?
4. Is there a supported way to delay changes made by the root key as well,
   without delaying ordinary payments (for example a timelocked permission for
   key changes and a separate one for payments)?
5. For a Kernel 3.1 account, is there a ZeroDev module that gives a delay on a
   second key without migrating?

Not production code. The keys are test keys in memory.
