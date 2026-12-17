---
title: "On-Chain Roadmap: what the blockchain is for (2026-12)"
status: proposed
owner: "@akoita"
created: "2026-12-17"
related:
  - docs/rfc/business-model.md
  - docs/strategy/business-model-phase0-decisions.md
  - docs/strategy/licensed-derivatives-decisions.md
  - docs/rfc/stablecoin-payment-architecture.md
  - docs/rfc/licensing-roadmap.md
---

# On-Chain Roadmap: what the blockchain is for (2026-12)

This page is for listeners, artists, partners and anyone evaluating Resonate.
It says what the blockchain does in the product, in what order it arrives, and
what it will never be used for.

It is a proposal. It changes no fee, price or split: those stay in
[`docs/rfc/business-model.md`](../rfc/business-model.md). It is
vision-neutral infrastructure under ADR-BM-6 and it respects ADR-BM-4.

## The principle

**The chain is the public record. It is not the product, and nobody needs to
know it is there.**

Resonate uses a blockchain for one reason: some facts about music should not
depend on trusting Resonate. Who holds a licence. Which song a remix came from.
How a sale was divided. Whether pledged money can still be refunded. A public
record lets an artist, a buyer or a third party check those facts without
asking us, and keeps them checkable if Resonate changes or disappears.

Everything else works like an ordinary app. People sign in with a passkey,
email or Google. Prices are shown in ordinary money. Network fees are paid by
the platform. No one is asked to buy, hold or understand a cryptocurrency.

## Six uses, each with a reason

| # | Use | What the chain adds | Who benefits |
| --- | --- | --- | --- |
| 1 | **Licence receipts** | Every licence (personal, remix, commercial) is recorded as a receipt anyone can verify: what was licensed, to whom, with which rights. | A producer proves they may use a stem. A venue, label or platform checks a licence without emailing anyone. |
| 2 | **Remix lineage** | Each published remix points to its source. The link is permanent, so the original artist's share follows every later sale, including remixes of remixes (ADR-LD-1). | Original artists, remixers, and anyone who needs to know where a track came from. |
| 3 | **Visible splits** | A sale settled on-chain is divided in one step: the artist's share, any source share, the platform fee. The artist can check the at-least-85% rule (ADR-BM-4) sale by sale. | Artists and their representatives. |
| 4 | **Refundable pledges for Shows** | Pledges sit in a contract that can only do two things: pay the show when the goal is met, or refund the fans. Resonate cannot spend them. | Fans who pledge, artists and promoters who plan on the result. |
| 5 | **Ownership of collectibles** | A drop or collectible belongs to the buyer, not to an account on our servers. It carries access and holder benefits, never a share of income. | Fans and collectors. |
| 6 | **Payments by software agents** | An AI assistant acting for a producer or a business can pay for a licence per use, inside a budget a person approved. Card networks do not serve this case well; stablecoin payments do. | Businesses and developers building on the catalog. |

Two supporting pieces make these usable:

- **Smart accounts.** Each person's account is a smart account opened with a
  passkey. There is no seed phrase to lose and recovery is built in.
- **Rights disputes.** Reports, stakes and rulings on contested uploads are
  recorded, so a rights decision has a history that can be audited.

## The order

The preview runs all of this on a test network. Production opening is planned
and not scheduled; the phases below are in order, not dated.

| Phase | Theme | What people see |
| --- | --- | --- |
| **A. Record** | The chain as proof | People pay by card. Once a payment clears, the licence receipt or the collectible is recorded on-chain in their name. A public "verify this licence" page works for anyone. |
| **B. Lineage** | Remixes that remember | Published remixes carry their source on-chain. The original artist's share is computed from that lineage and shown on every checkout and receipt. |
| **C. Pay on-chain, by choice** | A second way to pay | People who already hold a wallet, and software agents, can pay in a stablecoin. Sales paid this way are split in one visible step. This phase opens only after an independent security audit of the contracts that hold or move value. |
| **D. Pledges in escrow** | Shows without trust | Show campaigns can hold pledges in the refundable contract, next to the card option where a saved card is charged only if the show is confirmed. |
| **E. Open verification** | Useful outside Resonate | Other services (a distributor, a sync library, another platform) can check a Resonate licence or a remix lineage directly, and artists can take that proof with them. |

Phases A and B need no cryptocurrency from anyone. Phase C is optional for
every user, for good.

## What the chain will never be used for

1. **No token.** Resonate has no coin and plans none.
2. **No investment products.** Nothing sold here gives a fan a share of an
   artist's income. Collectibles carry access and benefits only (ADR-BM-4).
3. **No pool to drain.** Payouts are never subsidised from platform funds, on
   or off the chain.
4. **No crypto requirement.** Listening, publishing, selling and buying never
   require holding a cryptocurrency.
5. **No paid generated music.** Fully AI-generated music is never minted,
   listed or paid (ADR-BM-5 amendment).

## Where things stand

| Piece | State |
| --- | --- |
| Marketplace sale with on-chain split and platform fee | Built, test network |
| Stem ownership tokens and royalties | Built, test network |
| Show pledge contract (refund-first, fuzzed and formally checked) | Built, test network |
| Smart accounts with passkeys, sponsored fees | Built, preview |
| Agent payments within an approved budget | Built, test network |
| Rights reports, stakes and disputes | Built, test network |
| Licence receipt recorded after a card payment (phase A) | Designed |
| Public licence verification page (phase A) | Planned |
| On-chain remix lineage and source share (phase B) | Designed (ADR-LD-1, licensing roadmap) |
| Independent security audit (gate for phase C) | Planned |

## How to read this page

If a feature on this page is ever described as an investment, a yield, or a
reason to buy a coin, that description is wrong. The test for every on-chain
feature is the same: does it let someone verify or own something without
having to trust Resonate? If not, it does not belong on the chain.
