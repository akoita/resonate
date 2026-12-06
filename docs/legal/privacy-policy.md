---
title: "Privacy Policy"
status: draft
owner: "@akoita"
issue: 1769
---

# Privacy Policy

**Template — not any deployment's published terms.** Resonate is software
anyone can deploy; whoever runs an instance is its operator and owns the
documents their users read. Operator-specific values are placeholders resolved
from that deployment's configuration. Sections marked **⚖ jurisdiction-specific**
are shaped by European obligations and do not transfer elsewhere unaltered.
Requires review by someone qualified in the operator's jurisdiction. Not legal
advice. See [README](README.md).

Effective from {{EFFECTIVE_DATE}}.

## Who is responsible

{{OPERATOR_LEGAL_NAME}}, {{OPERATOR_REGISTERED_OFFICE}}, registered under
{{OPERATOR_REGISTRY_ID}}, is the controller of the personal data described
here. Contact: {{OPERATOR_CONTACT_EMAIL}}.

## What we collect

**Account.** Your email address, the date you joined, and the public part of
the passkey credential your device creates. We never receive your biometric
data — your device keeps it and only tells us that it verified you.

**Account activity.** The time you last signed in and the time you were last
active, which we record at most about once an hour while you use the service.
We keep these only to administer accounts: for example, to tell a dormant
account from an abandoned sign-up, or to investigate abuse. Operators see your
last activity to the day only. When an operator opens your account record, or
suspends or closes your account, we log who did it, when, and (for a restriction)
the reason category. That log never contains the operator's free-text notes.

**Getting paid.** If you want to earn money on Resonate, our payment provider
checks your identity before you can sell: your legal name, an identity
document, your tax details and, where needed, your bank details. You give these
to the provider in its own form, not to us. We keep only whether you are
verified, the country you chose, the provider's reference for your account and
the dates. Listening never requires this.

**Optional email address for notices.** You can add an email address in
Settings so that we also send you the platform notices that are shown in the
app (for example a change to the terms, or a statement of reasons when an
operator acts on your account). Your account does not need an email address;
this one is optional, is used only for those notices and never for marketing,
and receives nothing until you confirm it from a link we send to it. It is
never used to sign in or to recover your account. Because your account is
linked to your wallet, adding an address connects it, in our records only, to
your account and so to your wallet's on-chain activity. We never publish it or
put it on-chain, operators do not see it in the account directory, and removing
it deletes it. You can turn off the
optional categories (policy, incident, moderation and refund notices), change
the address or remove it at any time. Terms and account notices are always
sent to a confirmed address, and you can remove the address if you do not want
them by email. We keep a log of the notice emails sent to you (category,
status and dates, not the text) for 180 days to run delivery and fix
problems. If your mail provider reports the address as bounced or as a
complaint, we stop sending to it and tell you in the app.

**Wallet.** Your smart account address and the on-chain activity associated
with it. See "What we cannot delete" below, because this is the part that is
permanent.

**What you do on Resonate.** Playback, skips, saves, artist follows, playlists, searches,
recommendations shown and chosen, purchases, pledges, collects, uploads,
generations and remix sessions. Every such event records a **privacy tier**,
and events in the personal and sensitive tiers must also record the **legal
basis** they were collected under — the system rejects them otherwise. Events
in the pseudonymous tier may not carry one, and lineage references are recorded
where the emitting system supplies them rather than always.

**Marks in remix audio.** A remix you render in the studio, the files you
export from it and the track you publish can carry an inaudible mark. The mark
is a random value. It contains no name, wallet address or email, and it is not
derived from them. We keep a record that links each mark to the remix project,
the render, the source tracks and stems, and the licence each was used under,
so that audio found elsewhere can be traced to the licence it was made under.
Only operators can read that record. Legal basis: our legitimate interest, and
that of the artists whose work is remixed, in enforcing the licence.

Behaviour events are keyed to a **pseudonymous actor identifier**, derived with
a secret salt, rather than to your email. Artists see aggregate audience
figures; they never see your identifier or your raw activity.

**Optional pledge city demand.** If you choose to share a city when pledging
and agree to the current usage-measurement wording, we keep that city and
country for aggregate artist demand insights. We do not infer your location
from your IP address, wallet or the campaign’s city. The declaration is kept
separately from payment history, expires after 28 days, is included in your
personal-data export, and is deleted when you refuse usage measurement or erase
your account. Artists receive only totals above the audience threshold.

**Content you create.** Uploads, community posts and messages, disputes you
raise, and the metadata attached to them.

**Payments and settlement.** Amounts, assets, counterparties, settlement status
and the transaction references needed to prove that money moved correctly.

**Support.** Whatever you send us when you contact us.

We do not store prompts, notification bodies, payment proofs, private wallet
material, exact IP addresses, or user-agent strings in analytics.

## Why, and on what basis

> ⚖ **Jurisdiction-specific.** The lawful-basis framing below is European. The
> standard for valid consent, and whether any of this processing needs consent
> at all, is set by the operator's own law.

| Purpose | Basis |
| --- | --- |
| Providing the service: accounts, playback, library, uploads | Performance of the contract |
| Executing pledges, purchases, licences and payouts | Performance of the contract |
| Keeping financial, rights and tax records | Legal obligation |
| Security, fraud prevention, abuse and rights enforcement | Legitimate interests |
| Account administration: last sign-in and last activity, and the log of operator access to your account record | Legitimate interests |
| Optional product analytics and personalised recommendations | Your consent |
| Personalised yearly summaries | Your consent, separately given |
| Sending platform notices to the optional email address you added and confirmed | Your consent (given by adding and confirming the address); the notices themselves are sent for the reasons they already exist |

Where we rely on consent you can withdraw it at any time, and doing so is as
easy as giving it. Withdrawing consent does not affect processing that already
happened, and it does not switch off the operational, security, payment and
rights events we must keep.

Optional product analytics are collected only after an explicit choice. No
answer is treated as refusal. The browser suppresses optional events before
sending them and the authenticated ingest routes independently refuse them
unless the current consent version is granted. You can change the choice at
any time in Settings under Privacy; turning it off stops future optional
collection and applies the withdrawal policy to previously consented events.

## Your controls

**Your rights do not depend on a button existing.** Whatever the product offers
at any moment, you can exercise every right below by writing to
{{OPERATOR_CONTACT_EMAIL}}.

As of {{EFFECTIVE_DATE}}:

| Control | Status |
| --- | --- |
| Turning optional product analytics off | Available in Settings under Privacy; the browser and server both enforce the choice. |
| Personalised yearly summaries | Not yet offered. |
| Resetting or adjusting taste memory | Partially available; social taste matching is off unless you turn it on. |
| Exporting your data | Available in Settings under Privacy as a self-service download. |
| Deleting your data | Available in Settings under Privacy, with signature confirmation and a 30-day cancellation period. |

Each row must be re-checked against the product on the day this ships and
whenever a control becomes available. A privacy policy that claims a control
the product does not have is a false statement, not an aspiration.

## How long we keep things

> ⚖ **Jurisdiction-specific.** The retention of financial, rights and tax
> records is set by the operator's accounting and tax obligations. The software
> makes these configurable; the numbers below are the reference deployment's
> defaults, not a legal floor that transfers.

| Data | Retention |
| --- | --- |
| Sensitive raw events | 90 days |
| Personal raw events | 395 days |
| Pseudonymous raw events | 730 days |
| Warehouse raw and clean rows | The retention of the event they came from |
| Behaviour facts linked to you | 24 months |
| Financial, payout, royalty, dispute, settlement, rights and tax facts | 7–10 years, with personal fields minimised |
| Your recorded delivery choice at checkout (immediate delivery and waiver, or wait) | As long as the purchase record it relates to, because it is the proof used to answer a withdrawal or refund claim |
| Record linking a remix audio mark to its project and licence | Kept as rights evidence, also after your account is erased; your identifier in it is replaced by a pseudonymous one |
| Aggregate views that cannot re-identify you | Kept while useful |
| Quarantined records | 30 days (personal or sensitive), 90 days (pseudonymous) |
| Last sign-in and last activity | While your account exists; cleared when it is erased |
| Log of operator access to your account record | Kept as audit history; it names you only by an identifier that is replaced when your account is erased |
| Optional email address for notices, and your email preferences | Until you remove the address or your account is erased |
| Log of notice emails sent to you | 180 days |
| Deletion and consent records | Kept indefinitely, so we can prove a deletion happened |

Account data is kept while your account exists, then deleted as described
below.

## When you delete

A deletion request writes a record that the deletion was asked for, and then
removes or redacts the analytics rows linked to the identifier it is given.
Financial and audit records are redacted rather than deleted, as described
below.

When you ask us to delete your account, we resolve you to every identifier your
data is held under — not just your account id, but the wallet addresses, the
artist profile and the pseudonymous identifier your activity is recorded against
— and record the request. Nothing happens for 30 days, and signing in during
that time cancels it.

After that we remove or redact your data across the primary store, the analytics
warehouse and the facts derived from it, keep aggregates only where they remain
anonymous, and read the deletion record on every later rebuild so deleted rows
do not come back. Your account id is replaced, because for a wallet account that
id is your wallet address. If you released music, it stops streaming; people who
bought something from you keep it.

**Remix mark records are kept.** The record that links an audio mark to a
remix project and its licence stays after erasure, because a copy of the audio
may already be elsewhere and the artist whose work was remixed must still be
able to trace it. Your identifier in the record is replaced by a pseudonymous
one, the record holds no text you wrote, and the mark inside the audio never
contained anything about you.

**Financial and audit records are redacted rather than deleted.** We keep what
accounting, rights and tax law require us to keep — the fact, the date, the
amount, the status — with personal fields minimised.

## What we cannot delete

Two parts of Resonate are permanent and public, and no request to us can change
that:

- **The blockchain.** Transactions on Base — pledges, purchases, settlements,
  mints — are public, permanent, and outside anyone's control, including ours.
  Your wallet address and its history stay visible.
- **IPFS.** Content published to IPFS is addressed by its contents and may be
  stored by anyone. We can stop serving it; we cannot make other people forget
  it.

Consider this before publishing anything you may later want withdrawn.

## Who else processes your data

We use service providers who process data on our instructions. At publication
this list will name each provider, what it does, and where it processes:
cloud infrastructure and the data warehouse, AI generation and analysis, the
account-abstraction bundler and smart-account infrastructure, IPFS storage,
human-verification, the payment provider that verifies people who get paid,
audio processing, and observability tooling.

Some are established outside the European Economic Area. Where that is so,
transfers rely on the European Commission's standard contractual clauses or
another lawful mechanism, and the list will say which.

Artists receive aggregate statistics about their own catalogue and audience.
They do not receive your identity or your raw activity.

## Your rights

You have the right to ask us for access to your data, correction, erasure,
restriction and portability, and to object to processing based on legitimate
interests. You can withdraw consent at any time. Write to
{{OPERATOR_CONTACT_EMAIL}}. Where a self-service control exists you can also
use it — see the table above for which ones are live.

You can also complain to your data protection authority. In the operator's
jurisdiction that is {{SUPERVISORY_AUTHORITY}}.

## Automated decisions

Recommendations, discovery ranking and AI DJ selections are automated. They
decide what you are offered, not anything with a legal or similarly significant
effect on you.

When you describe an AI DJ session in your own words, the sentence is used only
for that session. It is not stored or logged. To find matching music it is turned
into a numeric search vector by the embedding provider the operator has
configured, if one is enabled. If the operator has also enabled the optional AI
reading of sentences, a sentence the simple reader could not fully understand is
sent, without your name or account identifier, to the configured AI model
provider to be read into filters. That option is off unless the operator turns
it on.

Taste memory controls — resetting it, hiding individual signals — are partly
available today, and social taste matching stays off unless you turn it on.
Turning off product analytics stops future optional analytics collection; it
does not remove operational records or independently chosen taste settings.

## Children

Resonate is not for people under {{MINIMUM_AGE}}. We are obliged to delete data
we hold about someone below that age. Reports can be sent to
{{OPERATOR_CONTACT_EMAIL}}.

## Changes

Changes are posted here with a new effective date. An operator must not make a
change that legally requires direct notice until it has a channel capable of
delivering that notice.

---

## Questions for legal review

1. **The processor list is a promise this document has to keep.** It is written
   as "will name each provider" because several providers are currently
   staging-only or feature-gated. Publication must replace it with the real
   list, verified against deployment configuration, with transfer mechanisms
   named. An inaccurate processor list is worse than none.
2. **Legitimate-interest balancing.** Security, fraud and rights enforcement
   are asserted as legitimate interests without a documented balancing test.
   One should exist before publication.
3. **Retention beyond deletion.** The 7–10 year window for financial and audit
   facts is taken from the internal policy. Whether that matches the operator's
   actual accounting and tax obligations needs confirming, since it is the main
   exception a user will notice.
4. **Blockchain and erasure.** Section "What we cannot delete" states the
   position plainly. Whether stating it is sufficient, or whether the design
   itself needs to change — for example by keeping identifiers off-chain —
   is a question this draft cannot settle.
5. **Consent mechanics.** Regulators in the operator's jurisdiction are
   specific about how consent is collected: refusing must be as easy as
   accepting, nothing pre-ticked, and the choice must be revisitable. Whether
   any of the current measurement qualifies for an audience-measurement
   exemption is worth checking, because it would simplify the consent surface
   considerably.
6. **Supervisory authority and DPO.** `{{SUPERVISORY_AUTHORITY}}` must be
   named. Whether the processing requires a formal data protection officer, or
   a record of processing activities in the statutory form, is unanswered.
7. **Age.** `{{MINIMUM_AGE}}` has to agree with the terms of service, and the
   age at which someone can consent to data processing may differ from the age
   at which they can spend money.
