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

**Account.** The date you joined and how you sign in. A new account normally
starts with an email address; an account made with a passkey has none unless you
add one. If you use a passkey, we keep its public part. We never receive your
biometric data: your device keeps it and only tells us that it verified you.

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

**Your email address.** What we do with it depends on how you gave it.

- **To sign in.** You type your address and we have a 6-digit code sent to it.
  Our wallet provider sends and checks the code and holds the address with the
  key of your account's wallet. Your browser also remembers the last address
  used, so that it can offer it next time; *Forget this account on this browser*
  in the sign-in window clears it.
- **For notices.** When you sign in with a code, we save that address as your
  address for notices, already confirmed. If your account has no address, for
  example because you sign in with a passkey, you can add one in Settings. It
  then receives nothing until you open the link we send to confirm it.
- **What we send.** Notices about the terms, your account, your purchases and
  your own music always go to a confirmed address. Policy, incident, moderation
  and refund notices can be switched on or off in Settings. They start off when
  the address came from signing in. We never use the address for marketing.
- **What else it is used for.** Keeping one account per address, your receipts
  if you buy a plan or credits by card, and answering you when you contact
  support.
- **Who sees it.** We never publish it or put it on-chain, and artists do not
  see it. Administrators can see it in your account record, and the people who
  answer support requests see it on yours. Because your account is linked to
  your wallet, our own records connect the address to your wallet's on-chain
  activity.
- **Changing or removing it.** You can do both in Settings under Email notices,
  at any time. This changes where notices go, not how you sign in. If you sign
  in with a code again after removing the address, it is saved again.
- **Delivery.** We keep a log of the notice emails sent to you (category,
  status and dates, not the text) for 180 days. If an address bounces or reports
  our mail as unwanted, we stop sending to it and tell you in the app.

**Wallet.** Your smart account address and the on-chain activity associated
with it. See "What we cannot delete" below, because this is the part that is
permanent.

**Plays that count for artists.** When you play a published track while signed
in, we record your account, the track, its release and artist, the times, and
whether the play counts. We use this to report plays to artists and rights
holders. It is part of the service and does not depend on your choice about
usage measurement.

**Your own music.** If you put your own music files online to play them on your
devices, we store the files, their details and a fingerprint of their sound. The
fingerprint is used only to tell you when an artist has released the same
recording on Resonate. Nobody else can play the files, artists are not told who
has their songs, and operators see amounts, not titles.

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
raise, and the metadata attached to them. We analyse music you publish, for
example to separate its parts, measure its sound and compare its fingerprint
with other recordings. Text you type to generate music, and the prompt of a
remix, is kept with the result. If you ask an artist for a licence,
the artist sees your request and any contact details you add to it.

**What you choose to show.** Your public profile, a public playlist and a public
link to your year in review are visible to others only when you turn them on.

**Assistants you connect.** If you allow an outside AI assistant to use your
account, we keep which assistant it is, the permissions you gave, and a log of
their use. The assistant receives what those permissions cover, such as your
playlists or a short summary of your taste, and its provider handles that under
its own terms. If you sign in with Claude, we keep an identifier it gives us,
not your name or email. You can disconnect an assistant in Settings at any time.

**Payments and settlement.** Amounts, assets, counterparties, settlement status
and the transaction references needed to prove that money moved correctly.

**Support and feedback.** Whatever you send us when you contact us. Feedback
sent with *Tell us* also carries the kind of page you were on, the app version,
and a picture if you add one.

**Waiting list and reports.** If you ask for an invitation, your email address
and whether you are a listener or an artist. If you report content, your name,
your email address and your explanation, which the person who uploaded it never
sees.

**Errors.** When a page fails, your browser sends us a short technical report
with the error and the page, without your account. Where detailed error
monitoring is switched on, the report can include a reconstruction of the page
just before the error, with all text hidden and pictures blocked.

**On your device.** Your browser keeps what the app needs to work: your
sign-in, your language and your display choices. We set no advertising cookies.

We do not store prompts, notification bodies, payment proofs, private wallet
material, exact IP addresses, or user-agent strings in analytics.

## Why, and on what basis

> ⚖ **Jurisdiction-specific.** The lawful-basis framing below is European. The
> standard for valid consent, and whether any of this processing needs consent
> at all, is set by the operator's own law.

| Purpose | Basis |
| --- | --- |
| Providing the service: accounts, sign-in, playback, library, uploads, your own music, support | Performance of the contract |
| Counting plays to report them to artists and rights holders | Performance of the contract |
| Executing pledges, purchases, licences and payouts | Performance of the contract |
| Keeping financial, rights and tax records | Legal obligation |
| Security, fraud prevention, abuse and rights enforcement | Legitimate interests |
| Account administration: last sign-in and last activity, and the log of operator access to your account record | Legitimate interests |
| Optional product analytics and personalised recommendations | Your consent |
| Your year in review | Your consent to usage measurement: it is built from the plays recorded under it, when you open it |
| Emailing required notices (terms, account, purchases, your own music) | Performance of the contract and legal obligation |
| Emailing the other notices | Your consent, given by switching them on or by adding and confirming an address |
| Writing to you about an invitation you asked for | Your consent |
| Giving an assistant access to your account | Your consent |
| Finding and fixing errors | Legitimate interests |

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
| Your year in review | Available. It is made when you open it, and shared only if you share it. Turning usage measurement off, or resetting your taste memory, limits what it can show. |
| Resetting or adjusting taste memory | Partially available; social taste matching is off unless you turn it on. |
| Choosing which notices are emailed, changing or removing the address | Available in Settings under Email notices. |
| Seeing and disconnecting assistants | Available in Settings under Connected assistants. |
| Exporting your data | Available in Settings under Privacy as a self-service download. |
| Deleting your data | Available in Settings under Privacy, with signature confirmation and a 30-day cancellation period. |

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
| Your address for notices, and your email choices | Until you remove the address or your account is erased |
| Your sign-in address, held by our wallet provider | As long as the provider keeps the sign-in; write to us to have it removed |
| Log of notice emails sent to you | 180 days |
| Counted plays | Kept as the usage record behind artist statements; your identifier in them is replaced when your account is erased |
| Your own music files and their fingerprints | Until you remove them or your account is erased |
| Support messages and feedback sent while signed in | Until your account is erased |
| Support messages sent without an account | Until you ask us to delete them |
| Waiting-list entry | Until you ask us to remove it, or the account it became is erased |
| Reports about content | Kept as the record of the report and our decision |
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

**The blockchain is permanent and public.** Transactions on {{CHAIN_NAME}}, such
as pledges, purchases, settlements, mints and the record of a release, are
outside anyone's control, including ours. Your wallet address and its history
stay visible, and no request to us can change that.

Music you withdraw stops being available on Resonate, but we cannot take back
copies that other people already have.

## Who else processes your data

We use service providers who process data on our instructions. They cover:

- cloud hosting, storage and the data warehouse;
- sign-in and wallets: the provider that sends sign-in codes and holds wallet
  keys, and the network services that submit transactions;
- email delivery;
- card payments, and the identity check of people who get paid;
- AI models that generate music, read requests and analyse tracks;
- audio processing;
- verification that an account belongs to a real person, where it is asked for;
- error monitoring.

Pages also load an icon font from Google, which receives your IP address when
your browser asks for it. Write to us for the current list of providers and
where each one processes data.

Some are established outside the European Economic Area. Where that is so,
transfers rely on the European Commission's standard contractual clauses or
another lawful mechanism.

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
it on. The same applies to what you type to describe a remix or to look for
stems. If you speak instead of typing, your browser's own speech recognition
turns your voice into text and may send it to the browser maker; we never
receive the audio.

Taste memory controls — resetting it, hiding individual signals — are partly
available today, and social taste matching stays off unless you turn it on.
Turning off product analytics stops future optional analytics collection; it
does not remove operational records or independently chosen taste settings.

## Children

Resonate is not for people under {{MINIMUM_AGE}}. We are obliged to delete data
we hold about someone below that age. Reports can be sent to
{{OPERATOR_CONTACT_EMAIL}}.

## Changes

Changes are posted here with a new effective date. When a change matters to you,
we also tell you in your notices in the app, and by email if you have a
confirmed address.

---

## Questions for legal review

1. **The processor list is a promise this document has to keep.** It is written
   by category, with the list on request, because several providers are
   staging-only or feature-gated. Publication should replace it with the real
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
8. **Sign-in address after erasure.** Erasing an account removes our records.
   The wallet provider's own record of the sign-in address is not removed
   automatically. Until it is, the policy asks the person to write in.
9. **Removed notice address.** Signing in with a code saves the address again
   after the person removed it. The policy says so; whether that is acceptable,
   or the removal should last, needs an answer.
10. **Content reports.** They hold the reporter's name and email with no end
   date. A period should be set.
