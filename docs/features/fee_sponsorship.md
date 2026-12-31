---
title: "Sponsored Network Fees"
status: in-progress
owner: "@akoita"
---

# Sponsored Network Fees

Resonate can pay the network fee of a short, named list of account actions, so
a person buying, pledging or taking a refund never needs fee money. Every other
action pays its own fee, as before.

It follows the rule the project holds every on-chain feature to: the chain adds
a guarantee, never a step.

## Who It Is For

- Listeners and artists, who should not meet a network fee on an everyday
  action.
- Operators, who decide whether a deployment sponsors fees and how much.
- Backend and frontend developers adding an action that sends an account
  operation.

## The Named Actions

| Action | Calls that count |
| --- | --- |
| `buy` | Marketplace `buy`; a payment-token `transfer` to the address x402 purchases are paid to |
| `pledge` | Show escrow `pledge` |
| `claim_refund` | Show escrow `claimRefund` |
| `anchor_release` | Content protection `attestRelease`, with `stakeForRelease` or `stakeForReleaseWithAsset` when a deposit is due |
| `sign_in_method` | The two calls an account makes on itself to add or remove a sign-in method: `installModule` of a validator and `uninstallValidation`, for the two sign-in validators the app uses (email key, passkey) and no other contract, and naming no hook |

A stablecoin `approve` toward the marketplace, the show escrow or content
protection may ride along with one of these. A named call must carry exactly
its arguments, and a purchase, pledge or payment of nothing is not one.
Minting, listing, cancelling,
reporting, staking outside a release and every transfer other than the one
above are not on the list.

## Current Capability

- The paymaster provider asks the backend before it sponsors an operation
  (`POST /fee-sponsorship/policy/:token`). The answer is `{ "proceed": true }`
  or `{ "proceed": false }` and nothing else.
- Yes needs all of:
  - every call in the operation is on the list above. One call off the list
    refuses the whole operation, and approvals alone are not an action;
  - the operation is one call or one batch that reverts as a whole. A
    delegatecall, a "try" batch, a nested batch and call data past 48 KB or 32
    calls are refused;
  - the sender is a Resonate account in good standing: not closed, erased,
    suspended or closed by an operator;
  - the chain is one Resonate has contracts on;
  - the nonce is the one the chain's entry point expects next from the account,
    for a key a Resonate account signs with. The provider asks before anything
    is signed, so anyone can ask about anyone's account; only the owner's next
    operation is ever counted, and a stranger's question takes nothing from it;
  - the account is under its daily cap (`FEE_SPONSORSHIP_DAILY_LIMIT`, 20
    operations a day by default, counted per chain). An operation is counted
    once by its nonce, however often the provider asks about it.
- Any doubt is a no, and so is a failure while deciding. The reason for a no is
  written to the server log, never returned.
- The webhook's secret never reaches the request log: its path is logged as
  `/fee-sponsorship/policy/:token`. The route has its own rate limit per
  address, well above an ordinary route's.
- The provider's own limits still apply on top: the answer leaves the
  provider's default, which sponsors only when both agree.
- The web app asks for sponsoring only for a named action
  (`web/src/lib/feeSponsorship.ts`). The question goes through the app's own
  `/api/paymaster` proxy to the paymaster provider (`AA_PAYMASTER`), which is
  not the bundler; the proxy forwards a sponsoring request and nothing else,
  and answers 503 when no paymaster is set. When sponsoring is asked for and not
  given, the app sends the same action again with the account's own fee money.
  The paymaster answers before the person is asked to confirm, so they confirm
  once. When the paymaster reports that the action itself would fail (a
  sold-out listing), the app shows that reason and does not send again.
- The Wallet page says which fees are paid. Where everyday fees are sponsored,
  a test network still offers its free fee money, because minting and listing
  pay their own fee; a real network does not.
- A deployment that sponsors nothing behaves exactly as before.
- The backend holds no key for this and signs nothing: it reads the operation's
  call data and answers. The provider decides and pays.

## Limits

- The list in the web app decides only when to ask. The backend list is the
  control.
- The webhook's secret is part of its address, because the provider sends no
  credential of its own. A deployment with no secret set answers 404.
- The daily count lives in Redis when the deployment has one, so it holds
  across backend instances. While Redis cannot be reached the count continues
  per instance.
- Purchases paid by direct transfer are recognised by their destination
  address. When x402 pays a split address per sale, that rule has to follow.
- Contract addresses are read per chain from the same settings the indexer
  uses. A chain with none of them is refused.
- Each decision reads the account's next nonce from the chain. When that read
  fails, the answer is no.
- The cap counts operations, not their cost, and the account's own code is not
  inspected. The provider's limit on gas per operation and its project budget
  are what bound the cost of one operation, so a deployment sets both before
  it turns sponsoring on.
- Adding a passkey where the fee is sponsored does not ask for a balance first.
  If sponsoring is then not given to an account with no fee money, the install
  fails after the device has saved the passkey, like any other failed send.
- A hosting platform's own request log may still record the webhook's full
  address. Treat the secret as replaceable: changing it means changing the
  setting and the address given to the provider.

## Not Done Yet

- The sponsored path has not been run against the live provider. The first
  deployment that turns it on has to confirm the request the provider sends,
  that an operation sponsored by one provider is accepted by another
  provider's bundler, and that a refusal falls back cleanly in a browser.
- The deployment half (the provider's webhook address and limits, the secret,
  the flag) is tracked in the private infrastructure repository.
- The backend `PaymasterService` in the identity module is an older in-memory
  stub that nothing here uses.

## Entry Points

- Backend: `backend/src/modules/fee_sponsorship/` (`sponsored_calls.ts` is the
  list and the nonce shape, `fee_sponsorship.service.ts` the decision,
  `account_nonce_reader.ts` the chain read, `fee_sponsorship_ledger.ts` the
  daily count).
- Web: `web/src/lib/feeSponsorship.ts`, the `sponsoredAction` option of
  `sendContractTransaction` / `sendBatchContractTransactions`, and the
  `web/src/app/api/paymaster/` proxy.
- Settings: `FEE_SPONSORSHIP_WEBHOOK_TOKEN`, `FEE_SPONSORSHIP_DAILY_LIMIT`,
  `ZERODEV_PROJECT_ID`, `AA_PAYMASTER`, `NEXT_PUBLIC_AA_PAYMASTER_ENABLED`
  (build-time) in
  [`docs/deployment/environment.md`](../deployment/environment.md).

## Adding An Action

1. Add the call to `sponsored_calls.ts` with a test for the call and for its
   near misses.
2. Add the name to `web/src/lib/feeSponsorship.ts` and pass it as
   `sponsoredAction` where the action is sent.
3. Update the table above and the User Guide line on fees.

## Test Steps

```bash
cd backend && npx jest src/tests/fee_sponsorship
cd backend && npm run test:integration -- sponsored_account_directory
cd web && npx vitest run src/lib/feeSponsorship.test.ts src/lib/feeMoney.test.ts src/lib/x402SmartAccountPay.test.ts
```

## Business Model

Vision-neutral infrastructure (ADR-BM-6). Sponsored fees are a platform cost on
transactions people already make; no fee, split or price changes, and no
payout is involved (ADR-BM-4).
