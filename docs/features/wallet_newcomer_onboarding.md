---
title: "Wallet for newcomers: welcome test money, plain wallet page, account menu"
status: implemented
owner: "@akoita"
issue: 2720
---

# Wallet for newcomers

Issue [#2720](https://github.com/akoita/resonate/issues/2720). Vision-neutral
infrastructure/quality (ADR-BM-6): test money only, no real-money flow.

## What a newcomer sees

- **Welcome test money.** On sign-up the backend sends each new account, once,
  a small amount of test USDC (to back a show) and optionally a little ETH for
  network fees. A welcome toast says what the money is for, in plain words.
  A new account is recognised by the server, so email and Google sign-ups get it
  too, not only accounts created with a passkey.
- **Fee money at the moment it is needed.** Wallet actions check the fee
  balance first (`web/src/lib/feeMoney.ts`). On a test network an account with
  nothing gets its welcome money there and then, and the action goes on; Publish
  says so in its first step. When that cannot work, Publish shows
  `FeeMoneyHelp` in place: why, a Get my test money button when it can still be
  claimed, and the steps to use a free public faucet. Nothing filled in is lost.
  Other actions show one plain sentence that points to the Wallet page, which
  shows the same steps while the fee balance is empty. Checkout payments show
  the sentence but never claim by themselves. No fee is sponsored.
- **Wallet page in plain words.** One balance in dollars (stablecoin balances
  added up), a "Test money" badge on test networks, a line about fees, and a
  "Start here" card: find a show, back it, get it back if it doesn't happen.
  Address, passkey and account details sit under a folded "Technical details".
- **Get my test money.** When a welcome leg did not arrive (failed send,
  daily limit, or an account made before welcome money existed), the card
  offers a button that claims it once.
- **Get more test dollars, free.** On Base Sepolia (and Sepolia) a second card
  walks the newcomer through Circle's public test-USDC faucet: copy the
  address, open faucet.circle.com, pick USDC and the network, paste the address
  under "Send to", press Send, refresh. This is the main way to get more test
  dollars. On staging our own welcome top-up sends only a little test ETH for
  fees (the USDC leg is off), and the Start here card points to this card.
  The card only links out and copies the address; it signs and moves nothing.
- **Account menu.** The sidebar account card opens a menu: Profile (artist
  page for artists, Settings > Community for listeners), Wallet (only while the
  wallet switch is on), Settings, Sign out.

## Rules the faucet keeps

| Rule | Where |
| --- | --- |
| Each leg (ETH, test USDC) at most once per account and wallet; a failed leg may be retried | `SignupFaucetAttempt` unique key + `purpose` |
| At most `SIGNUP_FAUCET_DAILY_LIMIT` accounts per UTC day (default 25, `0` pauses) | `SignupFaucetService.fund` |
| Only test networks pay (Base Sepolia, Sepolia, Anvil), whatever the config says | `FAUCET_TEST_CHAIN_IDS` |
| Claims only go to the address sign-in verified for the caller | `findVerifiedWallet` |
| Claim route behind the `wallet` switch, signed-in only, 3 per minute | `WelcomeFundsController` |
| A failed send's raw error is never returned to the browser | `WelcomeFundsController.claim` |

The faucet signs plain transfers with a funding key read from the secret
manager; it adds no signing or key-handling code to user wallets, which stay on
the existing passkey smart-account stack.

## Configuration

`SIGNUP_FAUCET_ENABLED`, `SIGNUP_FAUCET_AMOUNT_ETH`, `SIGNUP_FAUCET_USDC_AMOUNT`,
`SIGNUP_FAUCET_USDC_TOKEN_ADDRESS`, `SIGNUP_FAUCET_DAILY_LIMIT`,
`SIGNUP_FAUCET_FUNDER_PRIVATE_KEY`: see `docs/deployment/environment.md`.
Deployment values live in `resonate-iac`.

## Tests

- `backend/src/tests/signup_faucet.service.spec.ts` (USDC leg, daily limit,
  test-network guard, claim and status)
- `backend/src/tests/welcome_funds.controller.spec.ts`
- `backend/src/tests/product_surface_routes.spec.ts` (wallet switch gate)
- `web/src/lib/feeMoney.test.ts`, `web/src/components/wallet/FeeMoneyHelp.test.tsx`
- `web/src/lib/walletPlainWords.test.ts`
- `web/tests/wallet.authenticated.spec.ts` (WALLET-01..06)
