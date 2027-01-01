/**
 * What an erasure does to every model in the schema, and why.
 *
 * This file is the reviewable artifact for #1771 slice 3, and the counterpart
 * to `personal_data_export_manifest.ts`. The two are deliberately *not*
 * inverses of each other: an on-chain mirror is exported (a person is entitled
 * to their own transaction history) and retained (it is a financial record
 * under a legal obligation). `EXPORTED_MODELS` says so itself and must never be
 * reused as a deletion list.
 *
 * Nothing here executes. It declares; the erasure engine reads.
 *
 * ## The three decisions this file encodes
 *
 * **1. Erasure anonymizes in place and closes the account. It does not delete
 * the `User` row.** Its foreign-key references connect the account to
 * financial, rights, management and audit history that has to survive under
 * the 7-10 year retention the privacy policy states.
 *
 * **2. The user id is itself personal data, so it is rotated.** For wallet and
 * passkey accounts `User.id` *is* the person's lowercased wallet address:
 * `auth.controller.ts` passes `userId: issuedAddress` and `auth.service.ts`
 * then writes `email: "${userId}@wallet.resonate"`. Scrubbing the email while
 * keeping the id would leave the wallet address as the account primary key and
 * as a foreign key throughout the schema. Erasure therefore replaces
 * `User.id` with a fresh UUID.
 *
 * That is mechanically possible because every foreign key in the schema uses
 * `ON UPDATE CASCADE`, so the rotation propagates to every relation-linked
 * model. This includes management-owner overrides: they must keep pointing to
 * the rotated, closed account so the legacy `Artist.userId` fallback cannot
 * reauthorize a former owner. Columns that hold a user id *without* a declared
 * relation do not cascade, and are listed in `DANGLING_PERSON_COLUMNS` below.
 * A dangling column nobody listed keeps the wallet address forever and nothing
 * fails loudly.
 *
 * **3. Financial and audit rows keep their wallet address; the link is
 * severed.** The `Wallet` row, the `PasskeyIdentity` rows and the
 * `SignupFaucetAttempt` rows are deleted, so after an erasure nothing in this
 * database resolves that address back to an account.
 *
 * ## Third-party data
 *
 * The export already refuses to hand over reports other people filed. Erasure
 * needs the mirror, and the two cases are not the same:
 *
 * - Text this person wrote **about somebody else** — `CommunityModerationReport.reason`
 *   — is retained. Erasing a reporter must not erase the safety record about the
 *   person they reported. The `reporterUserId` rotates with the cascade, so the
 *   report no longer names its author.
 * - Text somebody else wrote **about this person** — `ShowCampaignDispute.operatorNote`,
 *   `AgentReputationFeedback.notes` on feedback about their agent — is another
 *   person's statement and is not this person's to withdraw. Every `anonymize`
 *   rule therefore declares `matchOn`: the column that must equal this person
 *   for the scrub to apply, so an operator's note on a row this person merely
 *   touched is never scrubbed as if it were theirs.
 */

/** The neutral text a targeted notice keeps after its recipient is erased (#2167). */
export const ERASED_NOTICE_TITLE = "Notice";
export const ERASED_NOTICE_BODY = "Content removed when the account was deleted.";

/**
 * What erasure does to a model.
 *
 * Refined from the vocabulary in the slice plan by one addition: `untouched`.
 * Folding "catalogue rows that name nobody" into `retain` would have said "we
 * keep this despite it being the person's data", which would have made the
 * retain list look like a much bigger retention claim than it is.
 */
export type ErasureDisposition =
  /** The row has no value once the person is gone, and is deleted outright. */
  | "delete"
  /** The row survives for its non-personal content; named columns are scrubbed. */
  | "anonymize"
  /** Kept as it is, under a financial, rights, safety or audit retention obligation. */
  | "retain"
  /** Analytics: handled by `AnalyticsGovernanceService` (#1770). Not reimplemented here. */
  | "governance"
  /** Artist-scoped: the catalogue survives, detached from the person. */
  | "detach"
  /** No column of this model names the person; erasure does nothing to it. */
  | "untouched";

export interface ErasureRule {
  /** Prisma model name, as it appears in `PRISMA_DATAMODEL_MODELS` (`src/db/generated`). */
  model: string;
  disposition: ErasureDisposition;
  /** Why, in one sentence a reviewer can check against the schema. */
  reason: string;
  /**
   * Columns the engine overwrites with a null, their default, or a
   * non-identifying placeholder. Named one by one: a bio identifies somebody
   * perfectly well after the id is gone.
   */
  scrub?: readonly string[];
  /**
   * The column that must equal this person for `scrub` to apply. Required
   * wherever anything is scrubbed, because several models carry two person
   * columns (`ShowCampaignDispute` has an initiator *and* a resolver) and
   * scrubbing on the wrong one erases somebody else's words.
   */
  matchOn?: string;
  /** Anything the engine has to know that the disposition alone does not say. */
  note?: string;
}

/**
 * Every model in the schema, with what erasure does to it.
 *
 * Ordered to mirror `schema.prisma` so the two can be diffed by eye.
 */
export const ERASURE_RULES: readonly ErasureRule[] = [
  // ---------------------------------------------------------------------
  // The account itself
  // ---------------------------------------------------------------------
  {
    model: "User",
    disposition: "anonymize",
    reason:
      "The account row is kept so its foreign-key references and retained financial history stay valid; "
      + "`id` is rotated to a fresh UUID because for wallet accounts it is the person's wallet address.",
    scrub: ["email", "lastSignInAt", "lastActiveAt", "confirmationSendCount", "confirmationWindowStartedAt", "lastConfirmationSentAt", "contactEmailRemovedAt", "adultConfirmedAt", "personalUploadsBlockedAt"],
    matchOn: "id",
    note:
      "`email` is @unique, so the placeholder must be derived from the new UUID — see "
      + "`erasedEmailFor`. `lastSignInAt` and `lastActiveAt` (#2166, operational activity timestamps) are set to "
      + "null by the same update that rotates the id, as are the #2169 confirmation-email limiter columns "
      + "(`confirmationSendCount` back to 0, the two timestamps to null), the date the notice address was removed (`contactEmailRemovedAt`) and the #3000 18+ confirmation date (`adultConfirmedAt`) and the #3081 block on adding own music (`personalUploadsBlockedAt`). `closedAt` and `erasedAt` are set by the engine, not scrubbed. The operator account "
      + "state (#2147: `accountStatus`, `accountStatusReason` category, `accountStatusUntil`, `accountStatusChangedAt`) "
      + "is retained on the anonymized row as the record that the platform restricted or closed the account; it "
      + "holds no free text. `accountStatusChangedBy` names an operator and is in `DANGLING_PERSON_COLUMNS`.",
  },
  {
    model: "AccountClosureRequest",
    disposition: "anonymize",
    reason:
      "The request is the proof the erasure was asked for and happened, which the privacy policy "
      + "keeps indefinitely; the free text the person typed into it is not part of that proof.",
    scrub: ["reason", "failureMessage"],
    matchOn: "userId",
  },
  {
    model: "ArtistClaimRequest",
    disposition: "anonymize",
    reason:
      "The claim decision remains auditable, while private evidence and review text are scrubbed when the claimant is erased.",
    scrub: ["evidence", "reviewNote"],
    matchOn: "claimantUserId",
    note:
      "If the erased person was the reviewer instead, only their review note is scrubbed; if they were an approved claimant, the grant is revoked before the user id rotates.",
  },
  {
    model: "ArtistClaimDecisionEvent",
    disposition: "retain",
    reason:
      "The decision and timestamp remain as internal audit history while private free-text notes are scrubbed on claimant or actor erasure.",
    scrub: ["note"],
    matchOn: "actorUserId",
    note:
      "The actor relation cascades to the rotated pseudonymous user id. Claimant-owned event notes are scrubbed through the related ArtistClaimRequest erasure rule.",
  },
  {
    model: "ManagementGrant",
    disposition: "retain",
    reason:
      "The grant is kept as an audit row; pending and active grants involving this person as grantee or inviter are revoked before their user id rotates.",
    note:
      "Both user foreign keys cascade to the rotated id, so the record remains pseudonymous and no longer grants management access.",
  },
  {
    model: "ManagementTransfer",
    disposition: "retain",
    reason:
      "The transfer is kept as an audit row; pending transfers involving this person as proposer or recipient are cancelled before their user id rotates.",
    note:
      "Both user foreign keys cascade to the rotated id, while `resourceIds` remains the resource snapshot recorded for the transfer.",
  },
  {
    model: "ManagementTransferRecoveryRequest",
    disposition: "anonymize",
    reason:
      "The recovery decision stays auditable, while the requester's evidence and private review text are removed on erasure.",
    scrub: ["evidence", "reviewNote"],
    matchOn: "requesterUserId",
    note:
      "A pending request from an erased account is rejected before its user id rotates. A reviewer's note on somebody else's request is scrubbed when that reviewer is erased.",
  },

  // ---------------------------------------------------------------------
  // Credentials, sessions and account-control material
  // ---------------------------------------------------------------------
  {
    model: "Wallet",
    disposition: "delete",
    reason:
      "This row is the mapping from wallet address to account; deleting it is what severs the "
      + "address in the retained financial rows from any person, and it also holds the smart-account salt.",
  },
  {
    model: "PasskeyIdentity",
    disposition: "delete",
    reason:
      "The passkey-to-smart-account mapping; keeping it would let anyone holding the passkey hash "
      + "resolve the erased account, and an anonymized identity is a live credential with a fake owner.",
  },
  {
    model: "ClaudeIdentity",
    disposition: "delete",
    reason:
      "The link from a Claude account to this account (#3004); keeping it would let a later "
      + "\"Continue with Claude\" sign in to the erased account.",
  },
  {
    model: "EmailSignInSigner",
    disposition: "delete",
    reason:
      "The directory from an email signer to the smart account it was added to; keeping it would "
      + "let a later email sign-in resolve the erased account.",
    note:
      "The signer stays installed on the smart account on chain, which this database cannot change; "
      + "the person removes it with their own keys.",
  },
  {
    model: "PasskeySignInSigner",
    disposition: "delete",
    reason:
      "The directory from an added passkey to the smart account it was added to; keeping it would "
      + "let a later passkey sign-in resolve the erased account.",
    note:
      "The passkey stays installed on the smart account on chain, which this database cannot change; "
      + "the person removes it with their own keys.",
  },
  {
    model: "WebAuthnCredential",
    disposition: "delete",
    reason:
      "Authentication material with a dangling `userId`; a closed account whose credential row "
      + "survives is a working key to a person who asked to be gone.",
  },
  {
    model: "SignupFaucetAttempt",
    disposition: "delete",
    reason:
      "Maps a wallet address to a user id for faucet anti-abuse, which is precisely the resolution "
      + "erasure has to sever; the gas it records is trivial and already on-chain.",
    note:
      "Deleting it gives up the one-faucet-per-signup guard for that address. Accepted: the address "
      + "is no longer linked to any account, so a later signup from it is a new person to us anyway.",
  },
  {
    model: "Session",
    disposition: "retain",
    reason:
      "The agent session is the billing container that retained `License`, `Payment` and "
      + "`AgentTransaction` rows hang off, and it carries the budget actually spent.",
    note:
      "Not the browser session, and not a credential. Its "
      + "children are declared RESTRICT, so a delete here would fail against a person's own purchases.",
  },
  {
    model: "KeyAuditLog",
    disposition: "retain",
    reason:
      "Security audit trail of key issuance and revocation, retained so an incident stays "
      + "investigable; its dangling `userId` is rewritten to the new UUID.",
    note:
      "Accepted residue, stated rather than implied: `context` is untyped Json and may "
      + "carry an agent address. It is not scrubbed. The address belongs to the agent key, "
      + "not to the person — and the table that held those keys was dropped in December "
      + "2026, so what survives is a reference to a credential that no longer exists, "
      + "with the row's `userId` already rotated. Scrubbing it would gut the trail an "
      + "incident investigation needs. Revisit if `context` ever starts carrying the "
      + "person's own wallet address.",
  },

  // ---------------------------------------------------------------------
  // Money, rights, disputes and audit — retained under a legal obligation
  // ---------------------------------------------------------------------
  {
    model: "GenerationCreditAccount",
    disposition: "retain",
    reason:
      "The cached balance of the credit meter, retained with the ledger below so credit accounting "
      + "reconciles; it names nobody once the id is rotated.",
  },
  {
    model: "GenerationCreditTransaction",
    disposition: "retain",
    reason:
      "Append-only credit ledger and the audit source of truth for what a person was charged "
      + "(ADR-BM-3); `reason` is an operator-set movement code, not the person's words.",
  },
  {
    model: "GenerationAllowanceGrant",
    disposition: "retain",
    reason:
      "The Artist Pro allowance bucket (#2408): what each paid month credited and how much of it was spent, "
      + "retained with the credit ledger and the Subscription billing record it reconciles against; amounts, "
      + "dates and a Stripe invoice id only, naming nobody once the id is rotated.",
  },
  {
    model: "GenerationCreditRequest",
    disposition: "anonymize",
    reason:
      "The request and its outcome stay as the audit trail behind any grant it produced (#1885); "
      + "the note the person typed and the operator's resolution note about it are private text and are scrubbed.",
    scrub: ["note", "resolutionNote"],
    matchOn: "userId",
    note:
      "`resolutionNote` is scrubbed on the requester's erasure, as `ArtistClaimRequest.reviewNote` is: it "
      + "is a note about this person's request, while the money decision survives in `grantedCents` and the "
      + "ledger. A pending request from an erased account is dismissed by the system (`resolvedBy` null) "
      + "before its user id rotates, so the operator queue never offers it for a grant. `resolvedBy` holds "
      + "the operator's user id without a relation and is listed in `DANGLING_PERSON_COLUMNS`.",
  },
  {
    model: "EntitlementGrant",
    disposition: "anonymize",
    reason:
      "A grant of the Pro plan (#2406) stays as the record of who was given Pro, by which admin and for how long; "
      + "the admin's note about the person is private text and is scrubbed.",
    scrub: ["reason"],
    matchOn: "userId",
    note:
      "The erased account is closed, so a surviving grant gives nobody anything. `createdByUserId` and "
      + "`revokedByUserId` hold admins' user ids without a relation and are listed in `DANGLING_PERSON_COLUMNS`; "
      + "a note an erased admin wrote about somebody else is that person's record and is not scrubbed.",
  },
  {
    model: "Subscription",
    disposition: "retain",
    reason:
      "A billing record (#2407): which plan was paid for, when and through which Stripe customer and subscription, "
      + "kept as long as accounting and tax rules require the invoices it backs to be kept.",
    note:
      "Names the person only through `userId`, which rotates with the cascade; holds no card data and no free text. "
      + "The Stripe customer id is the link to the invoices held at Stripe. Before anything is erased, the engine "
      + "cancels a live Stripe subscription immediately and waits for Stripe to confirm it (#2430): the erasure stays "
      + "pending and is retried until then. The cancellation record (`endReason`, `endRequestedAt`, `endConfirmedAt`, "
      + "`endAttempts`, `endLastError` as a short code) is retained with the row.",
  },
  {
    model: "CreditTopUp",
    disposition: "retain",
    reason:
      "A billing record (#1422): which credit pack was paid for, when, through which Stripe Checkout Session and "
      + "payment intent, how it was delivered and what was refunded, kept as long as accounting and tax rules require.",
    note:
      "Names the person only through `userId`, which rotates with the cascade; holds no card data and no free text. "
      + "`consentId` points at the person's own PurchaseConsent, which is retained alongside.",
  },
  {
    model: "ContractWithdrawal",
    disposition: "anonymize",
    reason:
      "The record that the person exercised their right of withdrawal (#2594) and what was refunded, kept as a "
      + "billing record as long as accounting and consumer-law rules require; the name they typed is not part of it.",
    scrub: ["statementName"],
    matchOn: "userId",
    note:
      "`userId` rotates with the cascade. The contract label, amounts, Stripe refund id and times stay; the "
      + "acknowledgement itself is a Notice.",
  },
  {
    model: "ClosureRefund",
    disposition: "retain",
    reason:
      "A billing record (#2595): a refund owed after an operator closure (unused days of a paid period or unspent "
      + "bought credits), kept as long as accounting and consumer-law rules require.",
    note:
      "Names the person only through `userId`, which rotates with the cascade; holds amounts, the paid record's id, "
      + "the Stripe refund id, a short error code and times, and no free text.",
  },
  {
    model: "CreditTopUpRefund",
    disposition: "retain",
    reason:
      "A billing record (#2497): one dated refund applied to a credit pack, kept with the CreditTopUp it belongs to "
      + "for the monthly billing reconciliation and for as long as accounting and tax rules require.",
    note:
      "Has no person column and no free text: it is reached only through its CreditTopUp, which is retained "
      + "alongside. Amounts, a status code and the Stripe event time only.",
  },
  {
    model: "StripeDispute",
    disposition: "retain",
    reason:
      "A billing record (#2596): one card dispute reported by Stripe (dispute, charge and payment intent ids, amount, "
      + "reason code, state, credits paused and given back, fees), kept for the monthly billing reconciliation and for "
      + "as long as accounting and tax rules require.",
    note:
      "Has no person column and no free text: a dispute over a credit pack is reached only through its CreditTopUp, "
      + "and one over an Artist Pro invoice through its SubscriptionInvoice (#2596), both retained alongside; any other "
      + "dispute names no account at all.",
  },
  {
    model: "SubscriptionInvoice",
    disposition: "retain",
    reason:
      "A billing record (#2497): one paid Artist Pro invoice (amount, currency, service period, Stripe invoice id), "
      + "kept with the Subscription it belongs to for the monthly billing reconciliation and for as long as "
      + "accounting and tax rules require.",
    note:
      "Has no person column and no free text: it is reached only through its Subscription, which is retained "
      + "alongside. The Stripe invoice id is the link to the invoice held at Stripe.",
  },
  {
    model: "StripeEvent",
    disposition: "untouched",
    reason:
      "Stripe webhook idempotency log (#2407): event ids and types with no payload and no column naming a person. "
      + "Pruned by the retention job 90 days after processing (#2430).",
  },
  {
    model: "GenerationJobOutcome",
    disposition: "retain",
    reason:
      "Durable generation completion/failure evidence justifies credit charges and refunds; "
      + "the user id rotates by cascade and the bounded failure code contains no submitted content.",
  },
  {
    model: "GenerationCostRecord",
    disposition: "retain",
    reason:
      "Realized per-job cost telemetry that COGS and margin reconciliation is computed from; "
      + "removing rows would silently corrupt a financial series that no longer names anyone.",
  },
  {
    model: "AgentTransaction",
    disposition: "retain",
    reason:
      "An on-chain purchase the person's agent executed: a financial record under the 7-10 year "
      + "retention, with a dangling `userId` that is rewritten rather than left holding the address.",
  },
  {
    model: "License",
    disposition: "retain",
    reason: "A licence granted to a session — a rights record whose existence is what makes past playback lawful.",
  },
  {
    model: "Payment",
    disposition: "retain",
    reason: "Money moved; retained under the accounting and tax obligation stated in the privacy policy.",
  },
  {
    model: "StemNftMint",
    disposition: "retain",
    reason: "Mirror of a public, permanent mint on Base; deleting our copy does not erase the chain and would break the person's own history view.",
  },
  {
    model: "StemListing",
    disposition: "retain",
    reason: "Mirror of a public on-chain listing, retained as a sales record.",
  },
  {
    model: "StemListingIntent",
    disposition: "retain",
    reason: "Pending-listing record reconciled against the chain; deleting it would strand an in-flight settlement.",
  },
  {
    model: "StemPurchase",
    disposition: "retain",
    reason: "A completed purchase: the buyer, amount and settlement a tax authority may ask us to produce.",
  },
  {
    model: "RoyaltyPayment",
    disposition: "retain",
    reason: "A payout to a creator, retained for the same 7-10 years as every other payment record (ADR-BM-4: artists keep at least 85%, and the proof of it).",
  },
  {
    model: "X402Settlement",
    disposition: "retain",
    reason: "Payment settlement and refund record for a paid resource; the receipt is the evidence a charge was legitimate.",
  },
  {
    model: "ContentProtectionStake",
    disposition: "retain",
    reason: "A staked deposit on-chain; the row tracks money that may still be refundable or slashable.",
  },
  {
    model: "ContentAttestation",
    disposition: "retain",
    reason: "An on-chain attestation of content provenance, which other people's rights decisions depend on.",
  },
  {
    model: "Dispute",
    disposition: "retain",
    reason: "A rights dispute between two parties, with stakes and an outcome; one side erasing must not delete the other side's case.",
  },
  {
    model: "DisputeEvidence",
    disposition: "retain",
    reason:
      "The evidence a dispute was decided on. Scrubbing `description` would gut the record while "
      + "the `submitter` address stayed anyway — the worst of both, and it would let a losing party erase the proof.",
    note:
      "The slice plan suggested anonymizing `description`. Refined to retain: this is a rights "
      + "record under a legal obligation, and the other party's defence depends on it.",
  },
  {
    model: "DisputeJurorAssignment",
    disposition: "retain",
    reason: "Jury service and the vote cast, retained so a dispute outcome stays auditable.",
  },
  {
    model: "RightsRouteReassessment",
    disposition: "retain",
    reason: "The audit trail of why a release's rights route changed, which the release's current status rests on.",
  },
  {
    model: "RightsEvidenceBundle",
    disposition: "retain",
    reason: "A rights claim submitted about a work; erasing it could let a later challenger win against a decision this bundle justified.",
    note: "Same refinement as DisputeEvidence: the plan suggested anonymize, the rights-retention obligation wins.",
  },
  {
    model: "RightsEvidence",
    disposition: "retain",
    reason:
      "The individual pieces of a rights claim — `claimedRightsholder`, `artistName`, `description` "
      + "are the evidence itself, not incidental free text around it.",
    note: "Same refinement as DisputeEvidence.",
  },
  {
    model: "TrustedSource",
    disposition: "retain",
    reason: "Rights-infrastructure record of a catalogue source and who vouched for it; other artists' trust levels derive from it.",
  },
  {
    model: "StemQualityRating",
    disposition: "retain",
    reason:
      "A curation judgement with an on-chain attestation and reputation consequences for others; "
      + "a curator must not be able to erase their own bad ratings by closing an account.",
  },
  {
    model: "ShowPledge",
    disposition: "retain",
    reason: "Money pledged into an escrow campaign, possibly still refundable; a financial record with an on-chain counterpart.",
  },
  {
    model: "ShowPledgeDemandContext",
    disposition: "delete",
    reason: "A person's consented, user-linked pledge city has no use after erasure and expires after 28 days in ordinary retention.",
  },
  {
    model: "ShowCampaignEvent",
    disposition: "retain",
    reason: "The escrow state-transition log for a campaign holding other people's money.",
  },
  {
    model: "ShowEscrowReconciliationAcknowledgement",
    disposition: "retain",
    reason:
      "An operator's acknowledgement of an escrow discrepancy — a record of a decision about other "
      + "people's money, and a professional act rather than personal expression.",
    note: "Both `acknowledgedByUserId` and `revokedByUserId` are dangling and must be rewritten.",
  },
  {
    model: "ContractEvent",
    disposition: "retain",
    reason: "Raw indexed chain log; a person's address appears only inside the untyped `args` JSON, and the chain keeps its own copy regardless.",
  },
  {
    model: "ShowCampaignEscrowEvent",
    disposition: "retain",
    reason: "Raw indexed escrow log, keyed by contract address and block position, backing the escrow reconciliation above.",
  },
  {
    model: "PunchlineCollectible",
    disposition: "retain",
    reason: "A collectible edition the person paid for; the purchase and the edition number stay consistent with the retained payment record.",
  },
  {
    model: "PurchaseConsent",
    disposition: "retain",
    reason:
      "The evidence that a buyer asked for immediate delivery and acknowledged losing the withdrawal right (#1776): "
      + "the proof a refund claim against the retained purchase is answered with, kept as long as that purchase record.",
    note:
      "Follows `StemPurchase` / `PunchlineCollectible`. Names the person only through `userId`, which rotates with the "
      + "cascade; holds no wallet address, no free text from the person, and a server-resolved item label.",
  },
  {
    model: "PunchlineUnlockGrant",
    disposition: "retain",
    reason: "The entitlement earned by a retained collectible; deleting it would leave the collectible without the reward it bought.",
  },
  {
    model: "CommunityBenefitRedemption",
    disposition: "retain",
    reason: "A benefit that was redeemed and possibly settled; the artist's own accounting of what they gave out depends on it.",
  },
  {
    model: "CommunityModerationReport",
    disposition: "retain",
    reason:
      "A safety report this person filed about somebody else; erasing the reporter must not erase "
      + "the record about the person reported. Retained under the legitimate-interest basis for abuse prevention.",
    note: "The third-party mirror of the export refusing to hand over reports others filed. `reporterUserId` rotates with the cascade, so the row stops naming its author.",
  },
  {
    model: "AnalyticsConsentWithdrawal",
    disposition: "delete",
    reason:
      "A work item for deleting the person's consent-based analytics (#2119); erasure removes those events directly, "
      + "so the queue entry has nothing left to do and only names the account.",
  },
  {
    model: "AnalyticsConsent",
    disposition: "retain",
    reason: "A consent decision, which the privacy policy keeps indefinitely so we can prove what was and was not agreed to.",
  },

  // ---------------------------------------------------------------------
  // Anonymize — the row stays for its non-personal content
  // ---------------------------------------------------------------------
  {
    model: "CommunityProfile",
    disposition: "anonymize",
    reason:
      "Other people's threads render authors from this row, so it stays; the display name, bio and "
      + "avatar are the person themselves and go.",
    scrub: ["displayName", "bio", "avatarUrl"],
    matchOn: "userId",
  },
  {
    model: "CommunityMessage",
    disposition: "anonymize",
    reason:
      "Deleting a message would tear holes in other people's conversations; `body` is what the "
      + "person wrote and is the only part of the row that names them.",
    scrub: ["body"],
    matchOn: "authorId",
  },
  {
    model: "Playlist",
    disposition: "anonymize",
    reason:
      "Other people may have saved it (`SavedPlaylist.sourcePlaylistId` cascades on delete), so the "
      + "row stays and only the name the person chose is scrubbed.",
    scrub: ["name"],
    matchOn: "userId",
    note: "The engine must also force `visibility` to `private`: a kept playlist must not stay publicly browsable under an erased account.",
  },
  {
    model: "Folder",
    disposition: "anonymize",
    reason:
      "Playlists reference it with a RESTRICT foreign key, so it cannot be deleted while any of "
      + "them survives; the folder name is the person's own wording.",
    scrub: ["name"],
    matchOn: "userId",
  },
  {
    model: "AgentConfig",
    disposition: "anonymize",
    reason:
      "Other people's `AgentReputationFeedback` about this agent cascades on delete, so the row "
      + "stays; the agent name, taste profile and identity credential are the person.",
    scrub: ["name", "vibes", "learnedTasteProfile", "identityCredential", "reputationSnapshot"],
    matchOn: "userId",
    note:
      "Debatable: this is taste state, which the plan groups under delete. Kept because deleting it "
      + "would destroy statements other people made about the agent.",
  },
  {
    model: "AgentReputationFeedback",
    disposition: "anonymize",
    reason:
      "Feedback this person submitted about somebody else's agent: the score keeps that agent's "
      + "reputation honest, the notes are the person's own words.",
    scrub: ["notes", "submitterIdentifier", "evidenceUri"],
    matchOn: "submitterUserId",
    note: "Feedback *about* this person's agent is another person's statement and is untouched — hence `matchOn: submitterUserId`.",
  },
  {
    model: "RemixProject",
    disposition: "anonymize",
    reason:
      "A remix may have been published and bought (`publishedReleaseId`), so the provenance row "
      + "stays; the title, prompt and attribution are the person's writing.",
    scrub: ["title", "prompt", "attribution"],
    matchOn: "creatorUserId",
  },
  {
    model: "RemixRenderWatermark",
    disposition: "retain",
    reason:
      "A watermark token row is the trail from a leaked remix back to the licence it was rendered under "
      + "(#2573): an owner decision (2026-11-04) keeps it after erasure, with the owner pseudonymised.",
    note:
      "The row holds no free text. `userId` cascades to the rotated pseudonymous id, and the token is random, "
      + "so nothing in it names the person.",
  },
  {
    model: "RemixApprovalRequest",
    disposition: "anonymize",
    reason:
      "The artist's answer on a remix version is the consent record for that remix (#2682) and stays with "
      + "the retained RemixProject; the note the person wrote to the artist is their writing.",
    scrub: ["message"],
    matchOn: "requesterUserId",
  },
  {
    model: "LicenseUseRequest",
    disposition: "delete",
    reason:
      "Requests the person sent to artists for a use with no fixed price (#3133). A request is a message that "
      + "grants nothing, so it has no retention basis once the account is erased; it holds the name, project and "
      + "contact the person wrote.",
  },
  {
    model: "RemixPartTake",
    disposition: "anonymize",
    reason:
      "An AI part take is paid generation output tied to the retained RemixProject and to the "
      + "credit ledger by its id, so the row stays; the style words are the person's writing.",
    scrub: ["style"],
    matchOn: "userId",
  },
  {
    model: "LyriaPilotSourceGrant",
    disposition: "retain",
    reason:
      "Rights and consent audit grant authorizing private Lyria 4 fixture use (#2978); retained while dangling operator user ids are rewritten on account erasure.",
  },
  {
    model: "LyriaPilotAccompanimentJob",
    disposition: "retain",
    reason:
      "Paid private-pilot generation audit row tied to the credit ledger and retained RemixProject (#2979); ownerUserId cascades to the rotated pseudonymous user id and no raw prompt text is stored.",
  },
  {
    model: "LibraryTrack",
    disposition: "anonymize",
    reason:
      "`isOwned`/`tokenId` record that the account holds a purchased edition and must stay "
      + "consistent with the retained `StemPurchase`; the titles, artists and local file paths are the person's own library.",
    scrub: [
      "title",
      "artist",
      "albumArtist",
      "album",
      "genre",
      "label",
      "copyright",
      "isrc",
      "composer",
      "producer",
      "sourcePath",
      "sourceFolder",
      "remoteUrl",
      "remoteArtworkUrl",
      "previewUrl",
    ],
    matchOn: "userId",
    note: "`sourcePath` is a path on the person's own computer and is the most identifying column in the model.",
  },
  {
    model: "ShowCampaignDispute",
    disposition: "anonymize",
    reason:
      "The dispute governs the release of other people's escrowed money and has to stay; `reason` "
      + "is the initiator's own account of it.",
    scrub: ["reason"],
    matchOn: "initiatorUserId",
    note:
      "`operatorNote` is deliberately NOT scrubbed: it is the operator's record of a money decision, "
      + "retained under the financial obligation. `resolvedByUserId` is dangling and is rewritten, but "
      + "matching on it must never trigger this scrub — the text belongs to the initiator.",
  },
  {
    model: "CuratorReputation",
    disposition: "anonymize",
    reason:
      "The abuse counters stay under the legitimate-interest basis, so closing an account cannot "
      + "reset a curator's record; the human-verification outcome is an identity check with no such basis.",
    scrub: [
      "verifiedHuman",
      "humanVerificationProvider",
      "humanVerificationStatus",
      "humanVerificationScore",
      "humanVerificationThreshold",
      "humanVerifiedAt",
      "humanVerificationExpiresAt",
      "humanVerificationNullifier",
    ],
    matchOn: "walletAddress",
    note:
      "Keyed by wallet address only, and this table holds addresses in mixed case "
      + "(see the inventory): the engine must match case-insensitively or it will silently miss rows.",
  },

  // ---------------------------------------------------------------------
  // Delete — no value once the person is gone
  // ---------------------------------------------------------------------
  {
    model: "CommunityVisibilitySettings",
    disposition: "delete",
    reason: "Per-person visibility preferences; every column defaults to the most private value, so absence says the same thing more safely.",
  },
  {
    model: "CommunityBadge",
    disposition: "delete",
    reason: "Badges awarded to the person; they describe the person, nobody else reads them, and nothing references them.",
  },
  {
    model: "CommunityRole",
    disposition: "delete",
    reason: "Roles and moderator grants; a closed account must not keep a privilege it could be signed back into.",
  },
  {
    model: "CommunityCohortMembership",
    disposition: "delete",
    reason: "This person's place in a taste cohort — behavioural state about them with no retention basis.",
  },
  {
    model: "CommunityMembership",
    disposition: "delete",
    reason: "Membership of a room; removing it is the closure, and the messages are anonymized rather than lost.",
  },
  {
    model: "CommunityDiscordBridge",
    disposition: "delete",
    reason:
      "Holds a live webhook URL into a Discord server the departed person runs; keeping it means we "
      + "keep posting into their server after they asked to be erased, and a detached artist profile cannot operate it.",
    note: "Debatable — it is artist-scoped and the artist survives. Deleted because it is a bearer credential to a third-party server the person controls.",
  },
  {
    model: "CommunityDiscordRoleMapping",
    disposition: "delete",
    reason: "Cascades from the deleted bridge; a role mapping without its bridge is unreachable configuration.",
  },
  {
    model: "CommunityDiscordSyncAttempt",
    disposition: "delete",
    reason: "Cascades from the deleted bridge; delivery attempts to a webhook that no longer exists.",
  },
  {
    model: "AgentSignal",
    disposition: "delete",
    reason: "Per-play taste signals — behavioural state about the person, kept only to personalise for them.",
  },
  {
    model: "AgentPickNote",
    disposition: "delete",
    reason:
      "Why the AI DJ picked a track for this person (#2299): listener-specific recommendation reasons, with no use once the "
      + "account is closed. The pick-log `License` it hangs off is retained, so the note carries its own `userId` and is deleted directly.",
    note:
      "Holds only vocabulary sentences, a reason code, the curator and a match flag, never model free text. Deleted "
      + "also (cascade) with its License, which erasure itself never deletes.",
  },
  {
    model: "AssistantOAuthRecord",
    disposition: "delete",
    reason:
      "Codes, tokens, grants and sign-in sessions an assistant holds for this person (#2807); they authorize acting for the account and must not outlive it.",
    note: "Matched on `accountId`, copied from the library's payload; clients and interactions carry none and are untouched.",
  },
  {
    model: "AssistantConnection",
    disposition: "delete",
    reason:
      "Which assistants this person allowed (#2807) is private and authorizes nothing once the account is closed.",
  },
  {
    model: "AssistantAuditEvent",
    disposition: "retain",
    reason:
      "Security audit trail of assistant grants and revocations (#2807); it holds ids and scope names only and stays pseudonymous under the rotated user id.",
  },
  {
    model: "AssistantPlayCheck",
    disposition: "delete",
    reason:
      "Whether this person confirmed an assistant's play request (#2812) is private and needed only to count plays toward payouts; the play events themselves follow their own disposition.",
    note: "The user foreign key cascades, so deleting the user row also removes these.",
  },
  {
    model: "AssistantFocusSession",
    disposition: "delete",
    reason:
      "Focus sessions an assistant started for this person (#2824) describe their listening and are needed only while a session runs.",
    note: "The user foreign key cascades, so deleting the user row also removes these.",
  },
  {
    model: "AssistantToolCallCount",
    disposition: "untouched",
    reason:
      "Daily count of assistant tool calls per tool and per assistant client (#2808); no column names a listener, track, playlist or typed text.",
  },
  {
    model: "ResonanceShare",
    disposition: "delete",
    reason:
      "A public link to the person's year in review exists only because they asked for it; closing the account must stop it.",
    note: "Deleting the row makes the link return 404 at once (public reads are cached for at most two minutes per instance).",
  },
  {
    model: "PlayRecord",
    disposition: "retain",
    reason:
      "Counted plays are the usage record behind artist statements and collecting-society reports, so they are kept; they hold no analytics context.",
    note:
      "The listener foreign key cascades to the rotated pseudonymous user id, so the rows no longer point at the person (#3012).",
  },
  {
    model: "ArtistFollow",
    disposition: "delete",
    reason:
      "Which artists a person follows is private listener preference with no use once the account is closed; the artist profile itself survives.",
    note:
      "Deleting the row also removes the person from demand reads, which count a follow only while this row exists.",
  },
  {
    model: "FirstListenerExposure",
    disposition: "delete",
    reason:
      "A first-listener placement records which release was recommended to this person and when; erase the listener-linked row with their other recommendation history.",
    note:
      "The per-release placement counter is stored separately on Release and remains monotonic so erasure does not replenish the bounded placement budget.",
  },
  {
    model: "ListenerTasteMemorySettings",
    disposition: "delete",
    reason: "Consent-shaped switches for taste memory; with the account closed there is nothing left to switch.",
  },
  {
    model: "ListenerRecentPages",
    disposition: "delete",
    reason: "The pages the person opened lately, kept only to fill Home's Jump back in on their own devices.",
  },
  {
    model: "ListenerTasteSignalControl",
    disposition: "delete",
    reason: "Individual like/ban taste controls the person set; they describe the person and nothing else reads them.",
  },
  {
    model: "ListenerTasteNoteEmbedding",
    disposition: "delete",
    reason: "Cascades from the deleted taste control; the vector of a written note has no use once the note is gone.",
  },
  {
    model: "Crate",
    disposition: "delete",
    reason: "A DJ's saved crates (#1962): the person's own working lists and filters, built only for them, with no retention basis once they are gone.",
  },
  {
    model: "CrateItem",
    disposition: "delete",
    reason: "The tracks in a person's saved crates (#1962): a track id, a position and a lock flag, owned by the person through `userId` and deleted with their crates.",
    note: "`userId` is denormalized from the crate so the engine and the export find the rows directly; the crate delete would also cascade them.",
  },
  {
    model: "CrateRequest",
    disposition: "delete",
    reason: "The person's crate request log (#1962): filters, counts and unmet filter keys that describe what they searched for. It holds no free text, but it is behavioural state about them with no retention basis.",
    note: "`crateId` is SET NULL when the crate above is deleted; this rule deletes the request rows themselves by `userId`, so none survive the erasure.",
  },
  {
    model: "DemandObservation",
    disposition: "delete",
    reason: "Consent-shaped, user-linked request observations have no use after account erasure and expire after 28 days in ordinary retention.",
  },
  {
    model: "DjRequestObservation",
    disposition: "delete",
    reason: "What the person asked the AI DJ for (#2797), as fixed-vocabulary values with a consent timestamp. It has no use after account erasure and expires after 28 days in ordinary retention.",
  },
  {
    model: "CrateQuote",
    disposition: "delete",
    reason: "The priced offers a DJ asked for on their crates (#1964): the person's smart-account address, the transaction they submitted and when. It is behavioural state about them; the settled sales themselves live on in the chain and in StemPurchase, which this rule does not touch.",
    note: "Deleted by `userId`; the crate delete would also cascade the quotes.",
  },
  {
    model: "CrateQuoteLine",
    disposition: "delete",
    reason: "The lines of a person's crate quotes (#1964): which stems at which tier and price they were offered or bought. Owned by the person through the denormalized `userId` and deleted with their quotes; no retention basis once the quote is gone.",
    note: "`userId` is denormalized from the quote so the engine and the export find the rows directly; the quote delete would also cascade them.",
  },
  {
    model: "CrateWatchMatch",
    disposition: "delete",
    reason: "The new releases that matched a person's watching crates (#1967): crate and track ids with the time of each match. It is behavioural state about what they want to hear, with no retention basis once their crates are gone.",
    note: "`userId` is denormalized from the crate so the engine and the export find the rows directly; the crate delete would also cascade them.",
  },
  {
    model: "SavedPlaylist",
    disposition: "delete",
    reason: "This person's saves of other people's playlists; a private bookmark with no value to anyone else.",
  },
  {
    model: "RecommendationProfile",
    disposition: "delete",
    reason: "The derived preference vector and served-track memory — a profile of the person, built only to serve them.",
  },
  {
    model: "Notification",
    disposition: "delete",
    reason: "Messages addressed to the person, with titles and bodies about their activity, and no retention basis once they are gone.",
    note: "Keyed by wallet address in mixed case; match case-insensitively or rows survive.",
  },
  {
    model: "NotificationPreference",
    disposition: "delete",
    reason: "Delivery preferences for notifications that will no longer be sent.",
    note: "`walletAddress` is the primary key here, and it is personal data — this row cannot be anonymized, only removed.",
  },
  {
    model: "Notice",
    disposition: "anonymize",
    reason:
      "What must be provable later is that a notice of a given category was sent on a given date (#2146), so a "
      + "targeted notice keeps its category, audience, dates and dedupe key; its title and body can be personal "
      + "(\"your track X was removed\"), so they are replaced and the link is cleared (#2167). `recipientUserId` "
      + "rotates by cascade so the kept record no longer names the account. Broadcasts have no recipient, match "
      + "nothing here and are untouched.",
    scrub: ["title", "body", "link"],
    matchOn: "recipientUserId",
    note:
      "The engine must write a neutral placeholder into `title` and `body` (a required column's generic empty "
      + "value would leave a blank notice); see `ERASED_NOTICE_TITLE` and `ERASED_NOTICE_BODY`. `createdBy` (the "
      + "sending operator) has no User relation and is listed in `DANGLING_PERSON_COLUMNS`.",
  },
  {
    model: "NoticeRead",
    disposition: "delete",
    reason: "Per-person read receipts for notices (#2146); behavioural state with no retention basis once the person is gone.",
  },
  {
    model: "ContactEmail",
    disposition: "delete",
    reason:
      "The optional address the person gave for platform notices (#2169), given on consent and used only for "
      + "notices; it has no retention basis once the account is erased.",
  },
  {
    model: "PayeeVerification",
    disposition: "delete",
    reason:
      "The link to the payment provider's identity check (#2895): status and country only. The provider keeps its "
      + "own identity records under its own legal obligations; this row has no retention basis once the account is erased.",
  },
  {
    model: "ShowInterest",
    disposition: "delete",
    reason:
      "A fan's \"I would come\" for a show (#2668): a demand signal with no payment behind it and no retention "
      + "basis once the account is erased. Counts the artist already saw were aggregates.",
  },
  {
    model: "UploadLimitRefusal",
    disposition: "delete",
    reason:
      "A count of uploads an upload limit refused (#2670), kept for the operator's preview measures; it has no "
      + "retention basis once the account is erased.",
  },
  {
    model: "TrackComposition",
    disposition: "delete",
    reason:
      "Composition details the artist typed for their tracks (#2669), including other writers' names. The releases "
      + "are withdrawn on erasure, so nothing is reported for them afterwards and the details have no retention basis.",
  },
  {
    model: "TrackArtistNote",
    disposition: "delete",
    reason:
      "A note the person wrote about a track (#2794). It is their writing, the releases are withdrawn on erasure, "
      + "and it has no retention basis afterwards.",
  },
  {
    model: "TrackArtistIntro",
    disposition: "delete",
    reason:
      "An intro the person recorded in their own voice (#2795). A voice recording is their personal data: the row "
      + "and its stored audio are deleted, and the releases are withdrawn on erasure anyway.",
  },
  {
    model: "PersonalUpload",
    disposition: "retain",
    reason:
      "Private online copies of the person's own music files (#3081). The files are deleted right after the commit "
      + "and each row goes with them. A row is kept only while storage still refuses to delete a file, because it is "
      + "the only record of what is left to delete.",
    note:
      "Detached from the library row in the erasure transaction; it then holds sizes, dates and storage locations "
      + "under the rotated user id, no title or name.",
  },
  {
    model: "LibraryCatalogLink",
    disposition: "delete",
    reason:
      "The person's choice to play an artist's release in place of one of their own files, or that the two are not "
      + "the same song (#3180): private to them, with no retention basis once the account is erased.",
  },
  {
    model: "LibraryArtistPicture",
    disposition: "delete",
    reason:
      "Pictures the person chose for the artists of their own music (#3081): private to them, with no retention "
      + "basis once the account is erased. The stored pictures are deleted after the commit.",
  },
  {
    model: "SupportRequest",
    disposition: "delete",
    reason:
      "Messages the person sent to support while signed in (#2667), and their feedback with any picture they added "
      + "(#3034). They exist to answer the person or improve the page, and have no retention basis once the account "
      + "is erased. The stored picture is deleted after the commit.",
  },
  {
    model: "Invitation",
    disposition: "retain",
    reason:
      "The record of who was invited and by whom (#2662), which the founding-artist cap and the admin audit rely on; "
      + "it holds a code hash and counts, no free text, and `createdByUserId` cascades to the rotated id.",
  },
  {
    model: "InvitationRedemption",
    disposition: "retain",
    reason:
      "Which invitation an account used (#2662); it is what the founding-artist cap counts. It holds no free text, "
      + "and `userId` cascades to the rotated id.",
  },
  {
    model: "ParticipationAcceptance",
    disposition: "retain",
    reason:
      "The record that the artist accepted a given agreement version (#2666): it is the basis for the catalogue "
      + "staying on the platform. It holds a version, a text hash and a date, no free text, and `userId` cascades "
      + "to the rotated id.",
  },
  {
    model: "ArtistConsentChange",
    disposition: "retain",
    reason:
      "The dated history of the artist's consent choices (#2666), which shows what each later use of their work "
      + "was allowed under. It holds setting names and values only, and `userId` cascades to the rotated id.",
  },
  {
    model: "WaitlistEntry",
    disposition: "delete",
    reason:
      "The email address and choice a person left on the waiting list (#2662), given on consent to be told about an "
      + "invitation; it has no retention basis once the account is erased.",
  },
  {
    model: "CatalogAccess",
    disposition: "delete",
    reason:
      "The account's request for full catalog access and its answer (#2836). It only decides what the account "
      + "sees and has no retention basis once the account is erased.",
  },
  {
    model: "EmailDelivery",
    disposition: "delete",
    reason:
      "The delivery log of notice emails sent to the person (#2169, kept 180 days); it records that an email "
      + "was sent to their address and has no retention basis once the account is erased.",
  },
  {
    model: "AdminAuditEvent",
    disposition: "retain",
    reason:
      "Durable record that an operator viewed or acted on an account (#2166), kept as audit history under the "
      + "platform's interest in accountability for operator access. Since #2173 it is the one admin audit log: it "
      + "also records notices an operator sent and each step-up confirmation, with an `outcome`. It holds no free "
      + "text: `detail` is a reason category, identifiers, counts and dates, never an operator note or a notice's text.",
    note:
      "`actorUserId` (the operator) and `targetUserId` (the viewed or restricted account) have no User relation "
      + "and are both listed in `DANGLING_PERSON_COLUMNS`, so either person's erasure rewrites their id and the "
      + "retained row stops naming them.",
  },

  // ---------------------------------------------------------------------
  // Detach — legacy artist ownership is cleared; the catalogue survives for
  // the people who bought it and cannot be taken from them (#1793).
  // ---------------------------------------------------------------------
  {
    model: "Artist",
    disposition: "detach",
    reason:
      "`Artist.userId` is nullable by design: the legacy owner link is cleared while the profile and "
      + "catalogue survive for the people who bought them.",
    scrub: ["payoutAddress", "imageStorageUri", "imageMimeType"],
    matchOn: "userId",
    note:
      "A picture the person uploaded (#3031) is likely a photo of them: its file is deleted and `imageUrl` "
      + "cleared with it, while a web link stays. `displayName`, `summary` and `website` are deliberately kept — the released catalogue is "
      + "published under them. The enrichment reference ids (`musicbrainzArtistId`, `wikidataQid`, "
      + "`externalIdMatchConfidence`, `externalIdMatchedAt`, #2258) are public reference metadata about "
      + "the catalogue's artist, kept for the same reason and the catalog attestation report. `payoutAddress` goes so no later payout routes to the erased person's wallet. "
      + "`managementOwnerUserId` is not cleared; if it names the erased person it follows the User "
      + "foreign-key cascade to the rotated, closed id so legacy-owner fallback cannot reauthorize "
      + "another account.",
  },
  {
    model: "Release",
    disposition: "detach",
    reason:
      "Other people bought these releases, so they are withdrawn from streaming through the #1793 "
      + "mechanism (`status = \"withdrawn\"`) rather than deleted.",
    note:
      "The engine writes the withdrawal fields itself rather than calling "
      + "`CatalogService.withdrawRelease`, for two structural reasons: that method "
      + "authorizes from `Artist.userId`, which this erasure has just set to null, and "
      + "it writes through the global client so it cannot join the erasure transaction. "
      + "It copies #1793's semantics exactly — withdrawable statuses only, per-row "
      + "`statusBeforeWithdrawal` — and the two must be kept in step by hand. "
      + "`managementOwnerUserId` is not cleared; if it names the erased person it follows the User "
      + "foreign-key cascade to the rotated, closed id so legacy-owner fallback cannot reauthorize "
      + "another account. Published remixes of the withdrawn releases are put on a source hold "
      + "(#2601) once the erasure transaction has committed (#2606): the reconcile writes through the "
      + "global client, and a failure there is logged without undoing the erasure.",
  },
  {
    model: "ReleaseArtistCredit",
    disposition: "detach",
    reason: "Catalogue credits naming the artist on a release; the credit is part of the published work, not of the account.",
  },
  {
    model: "CreatorTrust",
    disposition: "detach",
    reason: "The trust tier assigned to the artist profile, which future moderation of that catalogue still depends on.",
  },
  {
    model: "CommunityBenefitRule",
    disposition: "detach",
    reason: "A benefit the artist offered; the redemptions against it are retained, so the rule that explains them has to be too.",
  },
  {
    model: "CommunityRoom",
    disposition: "detach",
    reason: "Rooms owned by an artist, campaign or cohort rather than by a user; the conversations in them belong to their members.",
    note: "`ownerId` is polymorphic and is in `DANGLING_PERSON_COLUMNS` defensively — no room type is user-owned today.",
  },
  {
    model: "TrustedSourceArtistLink",
    disposition: "detach",
    reason: "A verified link between the artist profile and an external catalogue source; it describes the catalogue, not the account.",
  },
  {
    model: "TrustedSourceLinkRequest",
    disposition: "detach",
    reason: "The request and its proof that justified a trust decision; `proofSummary` is retained evidence for that decision.",
  },
  {
    model: "ReleaseRightsUpgradeRequest",
    disposition: "detach",
    reason: "The rights-upgrade claim a release's current route rests on; erasing it would leave the route unexplained.",
  },
  {
    model: "ShowCampaign",
    disposition: "detach",
    reason: "A campaign holding other people's escrowed money; it cannot follow the person out, and its beneficiary address is what funds already route to on-chain.",
  },
  {
    model: "PunchlineDrop",
    disposition: "detach",
    reason: "The artist's drop, whose collectibles other people bought and are retained.",
  },
  {
    model: "SceneScoutCityDemand",
    disposition: "detach",
    reason: "Thresholded city/release counts name no listener and follow the detached artist profile; source events remain governed and reads rebuild the snapshot.",
  },
  {
    model: "DemandSignal",
    disposition: "detach",
    reason: "Thresholded request-demand counts name no requester and follow the artist catalog that survives account erasure.",
  },
  {
    model: "ArtistEngagement",
    disposition: "detach",
    reason: "Aggregate engagement computed about the artist profile; it names no listener and follows the detached profile.",
  },

  // ---------------------------------------------------------------------
  // Governance — analytics, handled by AnalyticsGovernanceService (#1770)
  // ---------------------------------------------------------------------
  {
    model: "AnalyticsEvent",
    disposition: "governance",
    reason:
      "Behaviour events are deleted or redacted by `AnalyticsGovernanceService`, which since #1770 "
      + "also reaches the warehouse; the erasure engine calls it rather than writing SQL of its own.",
    note:
      "`actorId` is NOT always the pseudonymous hash. `analytics_domain_event_bridge.service.ts` "
      + "passes a raw `userId` through as `actorId` and `subjectId` for many events, and nothing "
      + "between there and `analytics_event_store.ts` pseudonymizes it — so these columns can hold "
      + "the person's wallet address verbatim. Both are listed in `DANGLING_PERSON_COLUMNS`.",
  },
  {
    model: "AnalyticsGovernanceLog",
    disposition: "governance",
    reason: "Deletion lineage, deliberately retained so a deletion stays provable; the governance service owns what it may redact in it.",
  },

  // ---------------------------------------------------------------------
  // Untouched — no column of this model names the person
  // ---------------------------------------------------------------------
  {
    model: "Track",
    disposition: "untouched",
    reason: "Catalogue record keyed by releaseId; the artist link runs through the detached Release.",
  },
  {
    model: "TrackEmbedding",
    disposition: "untouched",
    reason: "Machine-generated similarity vector keyed by trackId, with no column naming a person.",
  },
  {
    model: "TrackDescriptor",
    disposition: "untouched",
    reason: "Derived genre-family, style and measured-band tags keyed by trackId, with no column naming a person; deleted with its track (#2240).",
  },
  {
    model: "StemLoudness",
    disposition: "untouched",
    reason: "How loud a stem is over time, measured from its audio and keyed by stemId, with no column naming a person; deleted with its stem (#3033).",
  },
  {
    model: "Stem",
    disposition: "untouched",
    reason: "Audio component keyed by trackId; it names no person and carries only the audio itself.",
  },
  {
    model: "StemPricing",
    disposition: "untouched",
    reason: "Price configuration keyed by stemId, reachable only through a stem.",
  },
  {
    model: "AudioFingerprint",
    disposition: "untouched",
    reason: "Acoustic fingerprint of a track, keyed by trackId and naming no person.",
  },
  {
    model: "RemixProjectStem",
    disposition: "untouched",
    reason: "Track-layer rows keyed by remixProjectId, reachable only through the anonymized RemixProject.",
  },
  {
    model: "PunchlineMoment",
    disposition: "untouched",
    reason: "Clip definition keyed by dropId, describing the work rather than any listener.",
  },
  {
    model: "PunchlineUnlock",
    disposition: "untouched",
    reason: "Reward rule keyed by dropId; the person's grants are retained separately as PunchlineUnlockGrant.",
  },
  {
    model: "ShowCampaignVisual",
    disposition: "untouched",
    reason: "Campaign imagery keyed by campaignId, reachable only through the detached ShowCampaign.",
  },
  {
    model: "ShowCampaignTier",
    disposition: "untouched",
    reason: "Pledge tier definitions keyed by campaignId; they describe the offer, not a backer.",
  },
  {
    model: "CommunityCohort",
    disposition: "untouched",
    reason: "A group definition rather than a person; this person's place in it is deleted as CommunityCohortMembership.",
  },
  {
    model: "TrackPopularity",
    disposition: "untouched",
    reason: "Aggregate popularity of a track across all listeners, in which no individual is identifiable.",
  },
  {
    model: "DmcaReport",
    disposition: "untouched",
    reason:
      "A takedown notice keyed by trackId whose personal content — claimant name and email — belongs "
      + "to the reporter, not to the person being erased; it is theirs to request, not ours to delete.",
  },
  {
    model: "RemixWatermarkDetection",
    disposition: "untouched",
    reason:
      "One admin check of an uploaded clip for the remix watermark (#2575): the clip's hash and size, the decoder's "
      + "figures and a reference to the matched token row. It has no column naming a person; the admin who ran it is "
      + "in AdminAuditEvent, and the matched render's owner is on RemixRenderWatermark, which has its own rule.",
  },
  {
    model: "IndexerState",
    disposition: "untouched",
    reason: "Per-chain block cursor and worker lease for the contract indexer; operator infrastructure, and `leaseOwnerId` is a worker process.",
  },
  {
    model: "ShowEscrowIndexerState",
    disposition: "untouched",
    reason: "Per-chain escrow cursor and worker lease; `feeRecipient` is the platform and `leaseOwnerId` is a worker process.",
  },
];

/** Indexed by model name, for the engine to look a disposition up in O(1). */
export const ERASURE_RULES_BY_MODEL: Readonly<Record<string, ErasureRule>> = Object.freeze(
  Object.fromEntries(ERASURE_RULES.map((rule) => [rule.model, rule])),
);

/**
 * `retain` normally implies the person can still see the row, because the
 * export shows them everything we keep. These two are the exceptions, recorded
 * rather than quietly allowed.
 */
export const RETAINED_BUT_NOT_EXPORTED: Readonly<Record<string, string>> = {
  CreditTopUpRefund:
    "Retained as a billing record (#2497), but not exported: it has no column naming the person and is reached only through its CreditTopUp, which is exported; it adds no personal data (amounts, a status code and the Stripe event time).",
  StripeDispute:
    "Retained as a billing record (#2596), but not exported: it has no column naming the person and is reached only through its CreditTopUp, which is exported; the dispute itself was raised by the person with their bank.",
  SubscriptionInvoice:
    "Retained as a billing record (#2497), but not exported: it has no column naming the person and is reached only through its Subscription, which is exported; invoices themselves are at Stripe, reachable from the Customer Portal.",
  ArtistClaimDecisionEvent:
    "Retained as internal operator audit history, but not exported: `actorUserId` identifies a reviewer whose actions may concern another claimant, and the claimant's current request and decision remain in the ArtistClaimRequest export.",
  LyriaPilotSourceGrant:
    "Retained as an internal private-pilot fixture consent audit grant (#2978), but not exported: `grantedByUserId` identifies an operator or rights-holder actor whose actions govern track-level pilot eligibility.",
  ContractEvent:
    "Retained as an indexed copy of a public ledger, but not exported: a person's address appears only inside the untyped `args` JSON, so there is no column to query them by. Their transactions reach the export through the typed mirrors instead.",
  ShowCampaignEscrowEvent:
    "Same shape as ContractEvent — keyed by contract address and block position, with the person reachable only through ShowPledge, ShowCampaign and ShowCampaignEvent, which are exported.",
};

// -------------------------------------------------------------------------
// The columns `ON UPDATE CASCADE` will not reach
// -------------------------------------------------------------------------

/**
 * What the engine does with a dangling column when it rotates `User.id`.
 */
export type DanglingColumnAction =
  /** Overwrite the old user id with the new UUID. */
  | "rewrite"
  /** Clear the identifier and associated private text before id rotation. */
  | "scrubbed"
  /** Nothing: the model's disposition deletes the whole row anyway. */
  | "deleted-with-row"
  /** Left to `AnalyticsGovernanceService`, which owns these rows end to end. */
  | "governance";

export interface DanglingPersonColumn {
  model: string;
  /** Exact column name, as it appears in the datamodel. */
  column: string;
  action: DanglingColumnAction;
  reason: string;
}

/**
 * Every column that holds a `User.id` **without** a declared `User` relation
 * behind it.
 *
 * These are the rows `ON UPDATE CASCADE` does not reach. For a wallet or
 * passkey account the value sitting in them is the person's wallet address, so
 * a column missing from this list keeps that address forever and nothing fails.
 * `personal_data_erasure_manifest.spec.ts` re-derives the candidates from the
 * datamodel and fails until every one of them is either here or in
 * `REVIEWED_NON_PERSON_ID_COLUMNS` with a written reason.
 *
 * The inventory's category 2a was treated as a starting point, not as complete
 * — it was already wrong once. Re-deriving found `ShowCampaignDispute.resolvedByUserId`,
 * which it does not mention and which sits on a model that *does* have a User
 * relation (on `initiatorUserId`), so a per-model check would have missed it too.
 */
export const DANGLING_PERSON_COLUMNS: readonly DanglingPersonColumn[] = [
  {
    model: "User",
    column: "accountStatusChangedBy",
    action: "rewrite",
    reason:
      "The operator who suspended, unsuspended or closed an account (#2147). It has no User relation, so when "
      + "that operator is erased the retained status record on other accounts must stop naming them.",
  },
  {
    model: "AdminAuditEvent",
    column: "actorUserId",
    action: "rewrite",
    reason:
      "The operator who viewed or acted on an account (#2166). It has no User relation, so when that operator is "
      + "erased the retained audit record must stop naming them.",
  },
  {
    model: "AdminAuditEvent",
    column: "targetUserId",
    action: "rewrite",
    reason:
      "The account that was viewed or acted on (#2166). It has no User relation, so the id rotation never reaches "
      + "it; the retained audit record carries the rewritten id and no longer names the person.",
  },
  {
    model: "RemixApprovalRequest",
    column: "decidedByUserId",
    action: "rewrite",
    reason:
      "The account that answered for the source artist (#2682). It has no User relation, so when that account is "
      + "erased the retained consent record must stop naming it.",
  },
  {
    model: "TrackArtistIntro",
    column: "authorUserId",
    action: "deleted-with-row",
    reason: "The whole row is deleted, and its stored audio after the commit: it is the person's recorded voice (#2795).",
  },
  {
    model: "TrackArtistNote",
    column: "authorUserId",
    action: "deleted-with-row",
    reason: "The whole row is deleted: a track note is the person's own writing (#2794).",
  },
  {
    model: "ReleaseArtistCredit",
    column: "identityReviewerUserId",
    action: "scrubbed",
    reason:
      "This optional reviewer id has no User relation; erasure clears it and the private review note before rotating the account id.",
  },
  {
    model: "SignupFaucetAttempt",
    column: "userId",
    action: "deleted-with-row",
    reason: "The whole row is deleted; it exists to map an address to an account, which is what erasure severs.",
  },
  {
    model: "WebAuthnCredential",
    column: "userId",
    action: "deleted-with-row",
    reason: "The whole row is deleted; a passkey credential pointing at an anonymized account is still a working key.",
  },
  {
    model: "AgentTransaction",
    column: "userId",
    action: "rewrite",
    reason: "The row is retained as a financial record, so the id must be rewritten or the wallet address stays in it.",
  },
  {
    model: "KeyAuditLog",
    column: "userId",
    action: "rewrite",
    reason: "Security audit rows are retained; rewriting the id keeps the trail intact without naming the person.",
  },
  {
    model: "ShowEscrowReconciliationAcknowledgement",
    column: "acknowledgedByUserId",
    action: "rewrite",
    reason: "Retained operator audit; the acknowledging actor may be this person.",
  },
  {
    model: "ShowEscrowReconciliationAcknowledgement",
    column: "revokedByUserId",
    action: "rewrite",
    reason: "The second, independent actor column on the same row; either may be this person.",
  },
  {
    model: "ShowCampaignDispute",
    column: "resolvedByUserId",
    action: "rewrite",
    reason:
      "The operator who resolved the dispute. Not in the inventory, and easy to miss because the "
      + "model already has a User relation on `initiatorUserId` — that relation cascades, this column does not.",
  },
  {
    model: "EntitlementGrant",
    column: "createdByUserId",
    action: "rewrite",
    reason:
      "The admin who granted the Pro plan (#2406). It has no User relation, so when that admin is erased the "
      + "retained grant on somebody else's account must stop naming them.",
  },
  {
    model: "EntitlementGrant",
    column: "revokedByUserId",
    action: "rewrite",
    reason:
      "The admin who revoked a Pro grant (#2406). It has no User relation, so the id rotation never reaches it "
      + "and the retained grant must stop naming an erased admin.",
  },
  {
    model: "GenerationCreditRequest",
    column: "resolvedBy",
    action: "rewrite",
    reason:
      "The operator who granted or dismissed a credit request (#1885). It has no User relation, so the "
      + "cascade that rotates the requester's `userId` never reaches it.",
  },
  {
    model: "Notice",
    column: "createdBy",
    action: "rewrite",
    reason:
      "The operator who sent a platform notice (#2146). It has no User relation (system senders use a "
      + "`system:<source>` actor), so the id rotation never reaches it; the kept notice record carries a rewritten id.",
  },
  {
    model: "LyriaPilotSourceGrant",
    column: "grantedByUserId",
    action: "rewrite",
    reason:
      "The operator or rights-holder user id who granted private Lyria 4 pilot fixture access (#2978). It has no User relation, so the retained grant rewrites it when that account is erased.",
  },
  {
    model: "LyriaPilotSourceGrant",
    column: "revokedByUserId",
    action: "rewrite",
    reason:
      "The operator or rights-holder user id who revoked a private Lyria 4 pilot fixture grant (#2978). It has no User relation, so the retained grant rewrites it when that account is erased.",
  },
  {
    model: "CommunityRoom",
    column: "ownerId",
    action: "rewrite",
    reason:
      "Polymorphic owner. Today `ownerType` is only artist, show_campaign or cohort, so no row should "
      + "match; rewritten defensively because a user-owned room type would otherwise keep the address silently, "
      + "and artist/campaign/cohort ids can never collide with a user id.",
  },
  {
    model: "AnalyticsEvent",
    column: "actorId",
    action: "governance",
    reason:
      "Usually the pseudonymous actor id, but the domain-event bridge writes a raw `userId` here for "
      + "many events and nothing pseudonymizes it on the way to the store. `AnalyticsGovernanceService` "
      + "must be given both the pseudonymous id and the old raw user id.",
  },
  {
    model: "AnalyticsEvent",
    column: "subjectId",
    action: "governance",
    reason: "Holds a raw `userId` whenever `subjectType` is \"user\"; same governance path as `actorId`.",
  },
  {
    model: "AnalyticsGovernanceLog",
    column: "actorId",
    action: "governance",
    reason: "Mirrors the event it logs, so it can carry the same raw user id; the governance service owns what it may redact.",
  },
  {
    model: "AnalyticsGovernanceLog",
    column: "subjectId",
    action: "governance",
    reason: "Mirrors the event's subject, with the same raw-user-id exposure.",
  },
];

/**
 * Field-name patterns the coverage test uses to find columns that might hold a
 * `User.id`.
 *
 * Deliberately wider than `userId`: several models spell the user column
 * something else, and the polymorphic `ownerId`/`subjectId`/`actorId` shapes
 * are exactly where a person hides without the word "user" appearing anywhere.
 */
export const PERSON_ID_COLUMN_PATTERNS: readonly RegExp[] = [
  /user_?id$/i,
  /owner_?id$/i,
  /subject_?id$/i,
  /^actor_?id$/i,
];

/**
 * Columns that match a pattern above but do not hold a `User.id`, each with the
 * reason it was cleared. Reviewed individually; this list is the record of that
 * review, and the test keeps it honest by failing on an entry no pattern flags.
 */
export const REVIEWED_NON_PERSON_ID_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  IndexerState: {
    leaseOwnerId: "The id of the worker process holding the distributed contract indexer lease, not a person.",
  },
  ShowEscrowIndexerState: {
    leaseOwnerId: "The id of the worker process holding the distributed indexer lease, not a person.",
  },
  RightsEvidenceBundle: {
    subjectId:
      "Typed by `RightsEvidenceSubjectType`, whose values are upload, release, track, dispute and trusted_source_link_request — never a user.",
  },
  RightsEvidence: {
    subjectId: "Same `RightsEvidenceSubjectType` enum as the bundle it belongs to; the subject is always a work or a case.",
  },
  RightsRouteReassessment: {
    evidenceSubjectId: "Copied from the evidence bundle's subject, so it carries the same enum-constrained work or case id.",
  },
  ContractWithdrawal: {
    subjectId: "The contract withdrawn from (#2594): a SubscriptionInvoice id or a CreditTopUp id, named by `contract`, never a person; the person is `userId`, which has a User relation.",
  },
  ClosureRefund: {
    subjectId: "The paid record refunded after an operator closure (#2595): a SubscriptionInvoice id or a CreditTopUp id, named by `kind`, never a person; the person is `userId`, which has a User relation.",
  },
  PurchaseConsent: {
    subjectId: "The item bought (a stem, a punchline moment, a credit pack or a plan such as `artist_pro_month`, named by `surface`), never a person; the buyer is `userId`, which has a User relation.",
  },
};

// -------------------------------------------------------------------------
// The erased placeholder
// -------------------------------------------------------------------------

/**
 * Domain of the placeholder email an erased account is left with.
 *
 * Distinct from `wallet.resonate`, which `auth.service.ts` uses for live wallet
 * accounts, so an erased row is never mistaken for a signed-up one.
 */
export const ERASED_EMAIL_DOMAIN = "erased.resonate";

/**
 * The placeholder that replaces `User.email`.
 *
 * Derived from the new user id rather than being a constant, because
 * `User.email` is `@unique`: a fixed string would let exactly one account in the
 * database ever be erased, and every erasure after the first would fail on a
 * unique-constraint violation at the last step of an irreversible operation.
 */
export function erasedEmailFor(newUserId: string): string {
  return `${newUserId}@${ERASED_EMAIL_DOMAIN}`;
}
