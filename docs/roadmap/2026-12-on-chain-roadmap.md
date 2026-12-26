---
title: "On-Chain Roadmap: what the blockchain is for (2026-12)"
status: proposed
owner: "@akoita"
created: "2026-12-17"
updated: "2026-12-26"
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
what it will never be used for. In short: the chain is how Resonate proves
ownership, pays artists directly, and lets the community govern rights in the
open.

It is a proposal. It changes no fee, price or split: those stay in
[`docs/rfc/business-model.md`](../rfc/business-model.md). It is
vision-neutral infrastructure under ADR-BM-6 and it respects ADR-BM-4.

## The principle

**The chain is the public record and the rulebook. Nobody needs to know it is
there to use Resonate.**

Resonate uses a blockchain for one reason: some facts about music should not
depend on trusting Resonate. Who holds a licence. Which song a remix came from.
How a sale was divided. Whether pledged money can still be refunded.
Who was found to have uploaded stolen music, and what it cost them. A public
record lets an artist, a buyer or a third party check those facts without
asking us, and keeps them checkable if Resonate changes or disappears.

Everything else works like an ordinary app. People sign in with a passkey,
email or Google. Prices are shown in ordinary money. Network fees are paid by
the platform. No one is asked to buy, hold or understand a cryptocurrency.

**The chain adds a guarantee, never a step.** A person can listen, publish,
buy, pledge and report with an email address and a card. Whatever is written
on-chain for them is written alongside or afterwards, and if that fails, what
they were doing still succeeds. A use that cannot meet this test is changed
until it does, or removed.

## Nine uses, each with a reason

### Proof and ownership

| # | Use | What the chain adds | Who benefits |
| --- | --- | --- | --- |
| 1 | **Licence receipts** | Every licence (personal, remix, commercial) is recorded as a receipt anyone can verify: what was licensed, to whom, with which rights. | A producer proves they may use a stem. A venue, label or platform checks a licence without emailing anyone. |
| 2 | **Remix lineage** | Each published remix points to its source. The link is permanent, so the original artist's share follows every later sale, including remixes of remixes (ADR-LD-1). | Original artists, remixers, and anyone who needs to know where a track came from. |
| 3 | **Ownership of collectibles** | A drop or collectible belongs to the buyer, not to an account on our servers. It carries access and holder benefits, never a share of income. | Fans and collectors. |

### Money that pays the artist directly

| # | Use | What the chain adds | Who benefits |
| --- | --- | --- | --- |
| 4 | **Visible splits on every sale** | A sale settled on-chain is divided in one step: the artist's share, any source share, the platform fee. The artist can check the at-least-85% rule (ADR-BM-4) sale by sale. | Artists and their representatives. |
| 5 | **Pay per play and per use** | A listener's pre-funded budget pays the artists they actually play, play by play, in a stablecoin over the x402 payment protocol. There is no shared pool, so a fake listener can only spend money someone loaded, which makes streaming fraud pointless. The same rail lets an AI assistant buy a licence per use, inside a budget a person approved. | Artists (paid for real plays), listeners (they see where their money went), businesses and developers. |
| 6 | **Refundable pledges for Shows** | Pledges sit in a contract that can only do two things: pay the show when the goal is met, or refund the fans. Resonate cannot spend them. | Fans who pledge, artists and promoters who plan on the result. |

### Community governance of rights

| # | Use | What the chain adds | Who benefits |
| --- | --- | --- | --- |
| 7 | **Content protection deposit** | An uploader can put a deposit on a release, in a stablecoin. If the release turns out to be stolen, the deposit is slashed and most of it goes to the person who reported it. Uploading someone else's music becomes costly instead of free. | Rightful artists, and honest uploaders who want to show they stand behind their work. |
| 8 | **Reports with a counter-stake** | Anyone can report a release by putting up a smaller counter-stake. A correct report earns a reward and builds an on-chain reputation; a false one loses the counter-stake. Reporting is open, and spam reporting costs money. | Artists whose work is copied, and the community that polices the catalog. |
| 9 | **Jury for disputes** | A contested report goes to a jury of staked jurors who vote on-chain. Every ruling, vote and payout is public and auditable. | Everyone: rights decisions keep a history no one can rewrite. |

Supporting all of this, each person's account is a **smart account** opened
with a passkey: no seed phrase, built-in recovery, network fees paid by the
platform.

### Two honest limits on governance

- **The law still applies to Resonate.** A community jury settles disputes
  between users about who owns a recording. It does not replace Resonate's own
  duty to act on legal notices about illegal content. Both run side by side.
- **Today the operator still holds the keys.** In the preview, the operator
  registers jurors, can resolve a dispute directly and executes slashes. The
  roadmap below moves these powers to the community step by step, and each
  step is announced before it happens.

## The order

The preview runs all of this on a test network. Production opening is planned
and not scheduled; the phases below are in order, not dated.

| Phase | Theme | What people see |
| --- | --- | --- |
| **A. Record** | The chain as proof | People pay by card. Once a payment clears, the licence receipt or the collectible is recorded on-chain in their name. A public "verify this licence" page works for anyone. |
| **B. Lineage** | Remixes that remember | Published remixes carry their source on-chain. The original artist's share is computed from that lineage and shown on every checkout and receipt. |
| **C. Audit** | Gate for real value | An independent security audit of every contract that holds or moves value (marketplace, Shows escrow, content protection, disputes, payments). Nothing below opens with real money before it. |
| **D. Pay on-chain, by choice** | A second way to pay | Wallet holders and AI assistants can pay in a stablecoin: per play, per use or per item. Sales paid this way are split in one visible step. Card remains the default. |
| **E. Pledges in escrow** | Shows without trust | Show campaigns can hold pledges in the refundable contract, next to the card option where a saved card is charged only if the show is confirmed. |
| **F. Community rights** | Governance in the open | Deposits, counter-staked reports and the jury open with real value, in three steps: (1) the operator resolves and the jury advises; (2) the jury decides and the operator only executes; (3) jurors join an open pool with a stake and a reputation, are drawn by verifiable randomness, and rulings can be appealed. A deposit lets an uploader publish more, sooner; an identity check stays the way in for artists without a wallet. |
| **G. Open verification** | Useful outside Resonate | Other services (a distributor, a sync library, another platform) can check a Resonate licence, a remix lineage or a dispute ruling directly, and artists can take that proof with them. |

Phases A and B need no cryptocurrency from anyone. Phases D to F are optional
for every user, for good: no one has to hold a stablecoin to listen, publish,
sell or buy.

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
| Per-use stablecoin payments over x402, for listeners and AI assistants | Built, test network. A payment reaches one platform address and the artist's share is recorded off-chain; dividing it inside the payment (use 4) is designed |
| Show pledge contract (refund-first, fuzzed and formally checked) | Built, test network |
| Content protection deposit with slashing and refunds | Built, test network; switched off in the preview in favour of upload limits |
| Counter-staked reports, curator reputation and rewards | Built, test network |
| Jury voting on disputes | Built, test network; jurors registered by the operator |
| Smart accounts opened with a passkey, email or Google | Built, preview |
| Network fees paid by the platform | Built; switched off in the preview, where a new account receives free test money instead |
| On-chain record that an upload is the account's own | Built, test network; written while the files are sent, so it never holds a release back |
| Collectibles held as tokens by their buyer (use 3) | Designed; a collectible is a record on Resonate's servers today |
| Licence receipt recorded after a card payment (phase A) | Designed |
| Public licence verification page (phase A) | Planned |
| On-chain remix lineage and source share (phase B) | Designed (ADR-LD-1, licensing roadmap) |
| Pre-funded listener budget paid per play (phase D) | Designed (Listener Pro, ADR-BM-6 line 4) |
| Open juror pool, verifiable draw, appeals (phase F) | Planned |
| Independent security audit (phase C) | Planned |

## How to read this page

If a feature on this page is ever described as an investment, a yield, or a
reason to buy a coin, that description is wrong. The test for every on-chain
feature is the same: does it let someone verify or own something without
having to trust Resonate? Does it pay an artist without a middleman holding the money? Does it let the
community decide something in the open? If none of these, it does not belong
on the chain.
