---
title: "Terms of Service"
status: draft
owner: "@akoita"
issue: 1769
---

# Terms of Service

**Template — not any deployment's published terms.** Resonate is software
anyone can deploy; whoever runs an instance is its operator and owns the
documents their users read. Operator-specific values are placeholders resolved
from that deployment's configuration. Sections marked **⚖ jurisdiction-specific**
are shaped by European obligations and do not transfer elsewhere unaltered.
Requires review by someone qualified in the operator's jurisdiction. Not legal
advice. See [README](README.md).

Effective from {{EFFECTIVE_DATE}}. These terms govern your use of this Resonate
service.

## 1. Who you are contracting with

> ⚖ **Jurisdiction-specific.** What an operator must publish about itself —
> registration number, share capital, registered office, publication director,
> hosting provider — is set by local law. The fields below reflect European
> identification duties and are not a universal list.

Resonate is operated by {{OPERATOR_LEGAL_NAME}}, {{OPERATOR_LEGAL_FORM}} with
share capital of {{OPERATOR_SHARE_CAPITAL}}, registered office
{{OPERATOR_REGISTERED_OFFICE}}, registered under {{OPERATOR_REGISTRY_ID}}
("we", "us", "the operator"). You can reach us at {{OPERATOR_CONTACT_EMAIL}}.

## 2. What Resonate is

Resonate is a music platform where you can listen to music, discover it through
recommendations, support live shows with money held in escrow, collect moments
from tracks, license stems from artists, and create with AI-assisted tools.

**Resonate is early software.** Parts of it are labelled beta or restricted to
invited users, and we may change, gate or withdraw features. We do not promise
that any feature will remain available.

## 3. Eligibility and your account

You must be at least {{MINIMUM_AGE}} years old to hold an account. If you use
paid features you confirm you have the legal capacity to enter into contracts.

Accounts are created and secured with a **passkey** — a credential stored on
your device and protected by your device's own unlock method. No email address
is needed. We never receive or store your biometric data; we store only the
public credential your device gives us. You can optionally add an email address
in Settings to also receive platform notices by email (see the Privacy Policy);
it is never used to sign in or to recover your account.

Your account is linked to a **smart account wallet** used for on-chain actions.
You are responsible for keeping access to your device and passkey. Losing them
may mean losing access to funds or assets held in that wallet. We cannot
recover them for you.

You are responsible for activity under your account.

## 4. Money

On-chain payments — pledges, marketplace purchases and settlements — are made
in the payment assets Resonate accepts for that transaction, shown to you
before you commit. In production these are {{ACCEPTED_PAYMENT_ASSETS}} on the
{{CHAIN_NAME}} network. Generation credits are a separate, off-chain balance
denominated in {{CREDIT_CURRENCY}}.

Where you pay with a crypto-asset, risks apply that we do not control:
network failures, a stablecoin losing its peg, and the irreversibility of
confirmed transactions. **A transaction confirmed on-chain cannot be undone by
us.**

The fees below are the complete set. They are shown to you before you commit to
any transaction.

| What you do | What we take | What the artist receives |
| --- | --- | --- |
| Pledge to a show campaign | 6%, **only if the campaign funds successfully**, deducted when funds are released | at least 85% |
| Buy a stem licence, download, or collectible on the marketplace | 10% | at least 85% |
| Make a personal micro-purchase | 15% | at least 85% |
| Generate with AI | prepaid generation credits, priced at cost plus a margin | not applicable |

**Artists receive at least 85% of every transaction.** There is no recoupment
against that share, and no minimum threshold before an artist can be paid.

**What we do not offer.** Resonate does not offer royalty-yield products,
income-share products, or any instrument whose return depends on someone else's
performance. Collectibles and moments are utility items — access, recognition,
a record that you were there — and are not investments. Nothing on Resonate is
a security, a fund, or a deposit, and nothing on Resonate should be bought in
the expectation of financial return.

**Listening does not generate payouts by itself.** Any listener payout is
pre-funded from money that has actually been paid in. We do not subsidise
payouts for free listening.

## 5. Show campaigns and escrow

When you pledge to a show campaign, your funds are held in a smart contract
while the campaign runs.

Reaching the goal does not pay everything out at once. A funded campaign moves
through booking confirmation, a deposit released to the artist, fulfilment of
the show, and a dispute window before the remaining funds are released. **Our
fee is taken only when money actually moves to the artist**, proportionally at
each release — never when you pledge.

If a campaign does not reach its goal, you are refunded in full. If a campaign
is cancelled, what you get back depends on whether any money had already been
released to the artist: before any release, your full pledge; after a deposit
release, your proportional share of what remains in escrow, which is less than
your pledge.

**The [refund policy](refund-policy.md) governs refund amounts and timing in
every case.** It forms part of these terms, and where this summary and that
policy differ, the policy is what applies.

A pledge is support for a show, not a ticket, a share in the show's revenue, or
a claim on the artist. What a campaign promises you is written on the campaign
page, and the artist — not us — is responsible for delivering it.

## 6. Your content

**You keep your rights.** Uploading music to Resonate does not transfer
ownership of it.

You grant us a non-exclusive, worldwide licence to host, store, reproduce,
stream and display your content for the purpose of operating the service, and
to make the parts you have published available to other users in the ways the
product offers — playback, discovery surfaces, previews, and the licence tiers
you enable.

**You warrant that you have the rights.** When you upload, you confirm you own
or control the necessary rights, including those of any featured performers and
rights-holders. Uploads pass through rights verification before they can be
distributed, and content may be staked and challenged under the platform's
content-protection process. That process is a private mechanism between users
of the platform; it does not determine legal ownership and does not replace a
court.

You must declare AI involvement in what you upload where the product asks you
to. Misrepresenting AI-generated material as human-performed is a breach of
these terms. Music declared or recorded as fully AI-generated may be published and
shared with its label, but it cannot be sold, licensed for a fee or earn any
payout on the platform; AI-assisted work is not affected.

## 7. Licensing stems

Stems are licensed on published tiers — personal, remix, commercial, sample,
sync, broadcast — each with its own terms shown at the point of purchase. The
licence you receive is the one displayed for that tier. Buying a stem does not
transfer ownership of the underlying work, and does not grant rights beyond the
tier you bought.

**Delivery and your right to withdraw.** If you are a consumer you may
withdraw from a distance purchase of digital content within 14 days, unless you
asked us at checkout to deliver it straight away and acknowledged that this ends
the right. Checkout asks you to choose before you pay: *Deliver now*, which
ends your right to withdraw from that purchase once you tick the box, or *Wait
14 days*, which keeps it and holds the delivery until 14 days after your
purchase. Where delivery cannot be undone, such as a mint recorded on a
blockchain, only *Deliver now* is offered. We confirm your choice to you in your
notices (and by email if you have confirmed an address). The
[refund policy](refund-policy.md) sets out the details. This checkout step does
not apply to payments software agents make on their own account.
*(Wording for legal review before production.)*

Remixes carry attribution to the source work. Where a remix is itself licensed,
the originating artists retain their share under the same 85% floor.

## 8. AI features

Resonate offers AI-assisted generation and AI-assisted discovery.

- Generated output is produced by third-party models. We do not guarantee it is
  original, and we do not guarantee it is free of resemblance to existing
  works. You are responsible for what you publish.
- Generation is metered with prepaid credits. Credits are consumed when a
  generation succeeds; a failed generation should not cost you credits. See the
  refund policy for the limits of that promise.
- Provenance and declared-AI markers travel with generated material. Removing
  or falsifying them is a breach of these terms.
- Recommendations are automated. They shape what you are shown; they do not
  produce legal or similarly significant effects for you. Taste memory controls
  are partly available today; see the privacy policy for what is live.

## 9. Acceptable use

Do not upload material you have no right to, impersonate others, attempt to
manipulate discovery or campaign funding, interfere with the escrow or the
contracts, scrape beyond what the published interfaces allow, or use Resonate
to launder value or evade sanctions.

We may remove content and restrict features where these terms are breached.

## 10. Disputes about content

**Reporting content.** Anyone, with or without an account, can tell us about
content that uses their work without permission, impersonates someone, or is
unlawful, using the report form at [/report](/report) (linked from every page
footer and from release and stem pages). This form is the notice channel for
takedown requests. A notice states who is reporting and in what capacity, a
contact email, the work concerned, where the content is, the reason, and a
statement that it is made in good faith. We review every notice before
removing anything. The person who uploaded the content is told that a notice
was received and, once it is decided, the decision and our reasons; they never
see the reporter's identity, contact details or explanation. They may answer
with a counter-notice from their notices page.

Other content disputes — ownership challenges, protection challenges — run
through the platform's dispute process, described in the product. Decisions made there bind what happens on Resonate. They do not decide
who owns anything as a matter of law, and nothing in that process prevents you
from going to court.

## 11. Availability and changes

We do not promise uninterrupted availability. We may suspend the service for
maintenance, security, or because a third party we depend on has failed.

We may change these terms. Changes are posted here with a new effective date
and never apply retroactively to a transaction already completed. An operator
must not make a change that legally requires direct notice until it has a
channel capable of delivering that notice.

## 12. Liability

We provide the service with reasonable care and skill. To the extent the law
allows, we are not liable for indirect or consequential loss, for loss caused
by blockchain networks, stablecoin issuers, or wallet providers we do not
control, or for what other users do.

**Nothing here limits liability that cannot lawfully be limited** — including
liability for death or personal injury, for fraud, or for your mandatory rights
as a consumer.

## 13. Ending the relationship

You can ask us to close your account at any time by writing to
{{OPERATOR_CONTACT_EMAIL}}. Closure is followed by deletion as described in the
[privacy policy](privacy-policy.md), subject to the records we must keep and to
what cannot technically be erased — your on-chain activity stays where it is.

We may stop providing the service to you for material breach, or if we stop
operating the service, with notice where we can give it. The notice limitation
in section 11 still applies: there is no general contractual- or policy-change
notice workflow today.

**Suspension and closure of an account.** An operator can suspend an account,
for a set period or until lifted, or close it, for a stated reason category:
terms violation, fraud, abuse, rights infringement, or another reason covered by
these terms. The person is told in an in-app notice that names the category and
any end date. While an account is suspended or closed the platform refuses
changes made through it, such as uploads, listings, purchases, pledges and
posts; signing in, reading your own data and notices, claiming a refund you are
owed, exporting your data and asking for deletion keep working. Transactions you
sign directly with your own wallet happen on the network and are not controlled
by the platform. There is no in-app appeal yet: to contest a decision, write to
{{OPERATOR_CONTACT_EMAIL}}.

Obligations that make sense beyond termination survive it: completed
transactions, licences already granted, and the limits in section 12.

## 14. Law and disputes

> ⚖ **Jurisdiction-specific.** Governing law, competent courts, consumer
> mediation and online dispute resolution all depend on where the operator is
> established and where its users live. An operator may be obliged to name a
> consumer mediator, at its own cost.

These terms are governed by the law of {{GOVERNING_LAW}}, and disputes go to
the courts of {{JURISDICTION}}.

If you are a consumer, you keep the protections of the law where you live, and
you may use the mediation and online dispute-resolution routes available to
you. Details are published alongside these terms.

## 15. Contact

{{OPERATOR_CONTACT_EMAIL}}.

---

## Questions for legal review

These are the points the draft deliberately leaves for a qualified answer
rather than guessing:

1. **Escrow classification.** Does holding and releasing user funds through the
   escrow make the operator a regulated crypto-asset service provider? Tracked
   in [#1774](https://github.com/akoita/resonate/issues/1774). Section 5 is
   written to describe the mechanism honestly, not to assert a classification.
2. **Minimum age.** `{{MINIMUM_AGE}}` is unset. Money features argue for 18;
   data-protection consent rules may set a different floor for the listening
   side. A single age is simpler to enforce.
3. **Consumer mediation.** In the operator's jurisdiction, B2C sellers may be
   required to name a consumer mediator. That is an obligation with a cost, and
   section 14 currently gestures at it rather than naming one.
4. **Language.** Whether a translation is mandatory for consumers in the
   operator's jurisdiction, or whether English suffices for the first cohort.

4b. **Operator identity is not in this repository.** Section 1's fields resolve
   from the deployment's own configuration; for the reference deployment they
   live in `resonate-iac`. A reviewer needs the resolved document, not this
   template, to check that the identification duties are actually met.
5. **Digital content and the withdrawal right.** Checkout now collects prior
   express consent and the acknowledgement before payment and confirms them by
   notice and email ([#1776](https://github.com/akoita/resonate/issues/1776));
   the sentences in section 7 and the refund policy are a draft. The scope
   (human checkouts only; machine-to-machine agent purchases and Shows pledges
   excluded) and the 14-day hold applied to purchases with no recorded choice
   are decisions that need confirming, particularly for on-chain purchases that
   cannot be reversed once made. See the refund policy's questions for review.
6. **Artist relationship.** These terms treat artists as users. If the operator
   is acting as an intermediary for the artist's sale rather than a marketplace
   host, the disclosure obligations and the tax treatment both change.
7. **Sanctions and restricted jurisdictions.** Section 9 forbids sanctions
   evasion but the service does not currently restrict any jurisdiction. Whether
   it must is unanswered.
