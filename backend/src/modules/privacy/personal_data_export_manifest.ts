/**
 * What a personal-data export contains, and what it deliberately does not.
 *
 * This file is the reviewable artifact for #1771 slice 2. The export service
 * reads it and nothing else: there is no "serialize every table" path, because
 * a naive dump of this schema would hand a raw ECDSA private key
 * (`SessionKey.agentPrivateKey`) to anyone who could call the endpoint, turning
 * a download button into a key-exfiltration API.
 *
 * Source of truth for coverage: `docs/engineering/personal-data-inventory.md`,
 * verified against `backend/prisma/schema.prisma`. The companion unit test
 * (`src/tests/personal_data_export_manifest.spec.ts`) drives itself from the
 * generated Prisma DMMF, so a model added to the schema fails the build until
 * someone classifies it here.
 *
 * ## The classification rule
 *
 * A model is **exported** when it carries at least one column holding one of
 * the five identifiers `PersonalDataResolverService` resolves: the user id, a
 * wallet/owner address, an artist id, the pseudonymous analytics actor id, or
 * a session id.
 *
 * A model is **not exported** when no column of its own names the person —
 * typically because it is reachable only by joining through a row that *is*
 * exported (a track hangs off a release, a tier off a campaign), because it is
 * operator infrastructure, or because its personal content belongs to somebody
 * else. Each such model states its reason below, in one sentence a reviewer
 * can check against the schema.
 */

/**
 * How a model is keyed to a person. Several models need more than one of
 * these; the service ORs them together.
 */
export type PersonalDataKey =
  /**
   * A column holding `User.id`. Several models spell it something other than
   * `userId` — for example `authorId`, `reporterUserId`, `claimantUserId`,
   * `curatorUserId`, `creatorUserId`, `submitterUserId`, `initiatorUserId`,
   * `actorUserId`, `collectorUserId`, and `acknowledgedByUserId` — which is
   * exactly why the column name is declared per model rather than assumed.
   */
  | { kind: "userId"; column: string }
  /**
   * A column holding an Ethereum address. Matched against the union of the
   * person's smart-account addresses and the EOA owner addresses behind them:
   * different writers record whichever address signed, and both are the same
   * person. Compared case-insensitively — see the service for why.
   */
  | { kind: "address"; column: string }
  /** A column holding `Artist.id`. */
  | { kind: "artistId"; column: string }
  /** A column holding the pseudonymous analytics actor id. */
  | { kind: "actorId"; column: string }
  /** A column holding `Session.id` (the agent-session row, not a browser session). */
  | { kind: "sessionId"; column: string };

export interface ExportedModel {
  /** Prisma model name, as it appears in `PRISMA_DATAMODEL_MODELS` (`src/db/generated`). */
  model: string;
  /**
   * Single-column primary key, used to order and cursor-paginate the model so
   * the export streams instead of buffering. Every exported model has one.
   */
  primaryKey: string;
  /** Key strategies, ORed together. */
  keys: PersonalDataKey[];
  /** Why this model holds the person's data, when it is not obvious. */
  note?: string;
}

/**
 * Every model whose rows are included in a person's export.
 *
 * Grouped to mirror the inventory's categories so the two can be diffed by eye.
 */
export const EXPORTED_MODELS: readonly ExportedModel[] = [
  // ---------------------------------------------------------------------
  // The account itself
  // ---------------------------------------------------------------------
  {
    model: "User",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "id" }],
    note:
      "The account row: email, signup date, since #2147 the operator account state "
      + "(status, reason category, end date, change date) and, since #2166, the last sign-in and last activity "
      + "timestamps kept for account administration, and since #2169 the confirmation-email limiter "
      + "(send count and timestamps), and since #3000 the date the person confirmed they are 18 or older. The acting operator's id is redacted.",
  },
  {
    model: "AccountClosureRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1771 slice 3. The person's own request to close the account, the date it "
      + "becomes due and the reason they gave — their own words about their own account, and "
      + "the one record that tells them an erasure is scheduled.",
  },

  // ---------------------------------------------------------------------
  // Inventory category 1 — models with a declared User relation
  // ---------------------------------------------------------------------
  {
    model: "GenerationCreditAccount",
    primaryKey: "userId",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "GenerationCreditTransaction",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "GenerationAllowanceGrant",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2408. The Artist Pro monthly generation allowance each paid invoice credited: the month it "
      + "covers, how much it granted and how much was spent. The ledger rows that spent it are exported as "
      + "GenerationCreditTransaction.",
  },
  {
    model: "GenerationCreditRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #1885. The person's requests for an operator credit top-up and how each was resolved.",
  },
  {
    model: "EntitlementGrant",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2406. Grants of the Pro plan an admin gave this person: plan, source, validity dates, revocation "
      + "date and the admin's note. The granting and revoking admins' ids are redacted.",
  },
  {
    model: "Subscription",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2407. The person's Artist Pro subscription as mirrored from Stripe: the Stripe customer and "
      + "subscription ids, plan, interval, status, billing period, cancellation and past-due dates, and (#2430) "
      + "whether Resonate cancelled it for an account erasure or closure, paused collection for a suspension, or has "
      + "a billing email still to send to Stripe. No card data is held here; invoices and payment details are at "
      + "Stripe, reachable from the Customer Portal.",
  },
  {
    model: "CreditTopUp",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1422. The person's credit pack purchases: pack, price, credits, the Stripe Checkout Session and "
      + "payment intent ids, the delivery choice, the 14-day hold and its release, refunds and (#2497) the total "
      + "charged including tax (`amountTotalCents`). No card data is held here; receipts and payment details are at "
      + "Stripe.",
  },
  {
    model: "ContractWithdrawal",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2594. The person's withdrawals from Artist Pro or a held credit pack: the contract, the name they "
      + "gave in the statement, when it was received, what was paid and refunded, and the refund's progress.",
  },
  {
    model: "ClosureRefund",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2595. Refunds owed to the person after an operator closure that was not for a breach: what was "
      + "paid and refunded, when, and the refund's progress.",
  },
  {
    model: "GenerationJobOutcome",
    primaryKey: "jobId",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "GenerationCostRecord",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "Wallet",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityProfile",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityVisibilitySettings",
    primaryKey: "userId",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityBadge",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityRole",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityCohortMembership",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityBenefitRedemption",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityMembership",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "CommunityMessage",
    primaryKey: "id",
    // Not `userId`: the author column is `authorId`.
    keys: [{ kind: "userId", column: "authorId" }],
  },
  {
    model: "CommunityModerationReport",
    primaryKey: "id",
    // Not `userId`: the reporter column is `reporterUserId`.
    keys: [{ kind: "userId", column: "reporterUserId" }],
    note: "Reports this person filed. Reports filed about them belong to the reporter.",
  },
  {
    model: "PasskeyIdentity",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Existence of a passkey identity; the key hash itself is redacted.",
  },
  {
    model: "EmailSignInSigner",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "An email sign-in added next to the passkey: when it was added and the signer address the email unlocks.",
  },
  {
    model: "PasskeySignInSigner",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "A passkey added next to the email sign-in: when it was added and its public key.",
  },
  {
    model: "ClaudeIdentity",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "A Claude account linked through \"Continue with Claude\" (#3004): when it was linked and last used.",
  },
  {
    model: "Artist",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "ArtistClaimRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "claimantUserId" }],
    note: "A claim this person submitted, including their evidence and the decision recorded for it.",
  },
  {
    model: "ManagementGrant",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "granteeUserId" },
      { kind: "userId", column: "inviterUserId" },
    ],
    note: "Management grants this person received or issued, including their retained status and scope audit.",
  },
  {
    model: "ManagementTransfer",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "proposerUserId" },
      { kind: "userId", column: "recipientUserId" },
    ],
    note: "Ownership transfers this person proposed or received, including the recorded resource ID snapshot.",
  },
  {
    model: "ManagementTransferRecoveryRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "requesterUserId" }],
    note: "A transfer recovery request this person submitted, its evidence, and the operator's decision. Reviewer identity is redacted.",
  },
  {
    model: "StemQualityRating",
    primaryKey: "id",
    // Not `userId`: the curator column is `curatorUserId`.
    keys: [{ kind: "userId", column: "curatorUserId" }],
  },
  {
    model: "RemixProject",
    primaryKey: "id",
    // Not `userId`: the creator column is `creatorUserId`.
    keys: [{ kind: "userId", column: "creatorUserId" }],
  },
  {
    model: "RemixPartTake",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "AI part takes this person generated in Remix Studio (#1901): role, style words, seed, provider and conform parameters.",
  },
  {
    model: "RemixApprovalRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "requesterUserId" }],
    note: "Added by #2682. Approval requests this person sent to source artists for AI-assisted remix versions: the note they wrote, the artist's answer and when.",
  },
  {
    model: "LicenseUseRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "requesterUserId" }],
    note:
      "Added by #3133. Requests this person sent to artists for business use of a song or for releasing a remix "
      + "outside Resonate: the name, project, media and contact they wrote, the artist's answer and when.",
  },
  {
    model: "RemixRenderWatermark",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2573. One row per watermarked remix render: the project, source track, stems, licence proof "
      + "and when. The embedded token and the key id are redacted.",
  },
  {
    model: "LyriaPilotAccompanimentJob",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "ownerUserId" }],
    note:
      "Added by #2979/#2980. Private Lyria 4 accompaniment pilot jobs owned by this person, including quoted cost, credit status, decision state, and provenance metadata (raw prompts are never stored).",
  },
  {
    model: "Session",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "AgentSignal",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "AgentPickNote",
    primaryKey: "licenseId",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2299. The bounded reason the AI DJ gave for each pick of this person's sessions: at most two sentences "
      + "from the shared explanation vocabulary, the reason code, who curated it and whether it matched the described session.",
  },
  {
    model: "AssistantConnection",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Assistants this person allowed to act for them (#2807), with the permissions and last use.",
  },
  {
    model: "AssistantAuditEvent",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "This person's record of assistant grants, refusals, token refreshes and disconnects (#2807): ids and scope names only.",
  },
  {
    model: "AssistantPlayCheck",
    primaryKey: "commandId",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Plays an assistant asked for on this person's Resonate (#2812) and whether the person confirmed them: ids, a track count and a status only.",
  },
  {
    model: "AssistantFocusSession",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Focus sessions an assistant started for this person (#2824): the track ids, length, energy and vocals choices, and when it started and ended.",
  },
  {
    model: "ResonanceShare",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Public links the person made to a year of Resonance (their year in review): the year and when each was made. The link token is redacted.",
  },
  {
    model: "PlayRecord",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "listenerUserId" }],
    note:
      "Plays counted on the server for artist reporting (#3012): track, times and whether each counted. The play token is redacted.",
  },
  {
    model: "ArtistFollow",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "The artists this person follows. Only the follower's own rows are exported; an artist's export never lists their followers.",
  },
  {
    model: "FirstListenerExposure",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "A placement of a fresh release in this person's discovery feed. The userId key exports only this listener's exposure row.",
  },
  {
    model: "AnalyticsConsent",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1772 after the inventory was written; it is the record of the "
      + "person's own consent decision and belongs in their export.",
  },
  {
    model: "AnalyticsConsentWithdrawal",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2119. The record that the person withdrew product-analytics consent and whether the deletion of "
      + "the events captured under it has run: timestamps and counts only.",
  },
  {
    model: "ListenerTasteMemorySettings",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "ListenerRecentPages",
    primaryKey: "userId",
    keys: [{ kind: "userId", column: "userId" }],
    note: "The pages the person opened lately, shown in Home's Jump back in on their devices, and when they last cleared it.",
  },
  {
    model: "ListenerTasteSignalControl",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "Crate",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #1962. The person's saved crates: title, status and the filters each was built with.",
  },
  {
    model: "CrateItem",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #1962. The tracks in the person's saved crates: track id, position, locked flag and when it was added, keyed by the owner's userId (denormalized from the crate).",
  },
  {
    model: "CrateRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1962. The person's crate requests: source, filters, parser strategy, counts and the filter keys "
      + "that left gaps. The free text they typed is never stored, so there is none to export.",
  },
  {
    model: "DemandObservation",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "The person's consented, categorized request shortfalls retained for at most 28 days; prompt text and session identifiers are never stored.",
  },
  {
    model: "DjRequestObservation",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2797. What the person asked the AI DJ for in a live session (genre family, mood, energy, tempo band, "
      + "vocals) and whether nothing fit, kept at most 28 days with their consent. The sentence they typed and the session id are never stored.",
  },
  {
    model: "CrateQuote",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1964. The person's crate quotes: the marketplace, their smart-account address at quote time, "
      + "expiry, the transaction they submitted and the settlement status.",
  },
  {
    model: "CrateQuoteLine",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1964. The lines of the person's crate quotes: track, stem, license tier, on-chain listing and "
      + "token ids, raw price units from the chain and the settlement receipt of each line; keyed by the owner's "
      + "userId (denormalized from the quote).",
  },
  {
    model: "CrateWatchMatch",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1967. The new releases that fit the person's watching crates: the crate and track ids, when "
      + "each matched and when (if ever) a notification was sent; keyed by the owner's userId (denormalized "
      + "from the crate).",
  },
  {
    model: "Playlist",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "SavedPlaylist",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "Folder",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "AgentConfig",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "The person's agent settings and learned taste profile; identity credential redacted.",
  },
  {
    model: "AgentReputationFeedback",
    primaryKey: "id",
    // Not `userId`: the submitter column is `submitterUserId`.
    keys: [{ kind: "userId", column: "submitterUserId" }],
    note: "Feedback this person submitted. Feedback about their agent is another person's statement.",
  },
  {
    model: "SessionKey",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Existence, validity window and revocation status of each agent session "
      + "key, so a person can see what was authorized on their behalf. The key "
      + "material itself never leaves the backend.",
  },
  {
    model: "LibraryTrack",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "PersonalUpload",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "LibraryArtistPicture",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "ShowCampaignDispute",
    primaryKey: "id",
    // Not `userId`: the initiator column is `initiatorUserId`.
    keys: [{ kind: "userId", column: "initiatorUserId" }],
  },
  {
    model: "ShowPledge",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "userId" },
      // A pledge can be made from a wallet before the row is linked to an
      // account, so the address has to be matched too.
      { kind: "address", column: "walletAddress" },
    ],
  },
  {
    model: "ShowPledgeDemandContext",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "The person's optional, consented city attached to a pledge intent and expires after 28 days; expired rows await bounded cleanup.",
  },
  {
    model: "ShowCampaignEvent",
    primaryKey: "id",
    keys: [
      // Not `userId`: the actor column is `actorUserId`.
      { kind: "userId", column: "actorUserId" },
      { kind: "address", column: "actorWalletAddress" },
    ],
  },
  {
    model: "PunchlineCollectible",
    primaryKey: "id",
    keys: [
      // Not `userId`: the collector column is `collectorUserId`.
      { kind: "userId", column: "collectorUserId" },
      { kind: "address", column: "collectorWallet" },
    ],
  },
  {
    model: "PurchaseConsent",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #1776. The person's recorded delivery choice at checkout: what they bought, whether they asked for "
      + "immediate delivery and acknowledged losing the withdrawal right (or chose to wait), the wording version "
      + "shown, the linked payment reference and the date a held delivery is released.",
  },
  {
    model: "RecommendationProfile",
    primaryKey: "userId",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "PunchlineUnlockGrant",
    primaryKey: "id",
    // Not `userId`: the collector column is `collectorUserId`.
    keys: [{ kind: "userId", column: "collectorUserId" }],
  },

  // ---------------------------------------------------------------------
  // Inventory category 2a — a dangling userId, with no relation and so no
  // cascade. These are the rows that outlive a deleted account.
  // ---------------------------------------------------------------------
  {
    model: "SignupFaucetAttempt",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "userId" },
      { kind: "address", column: "walletAddress" },
    ],
  },
  {
    model: "AgentTransaction",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "userId" },
      { kind: "sessionId", column: "sessionId" },
    ],
  },
  {
    model: "WebAuthnCredential",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Authentication material with a dangling userId. Exported as existence "
      + "only — name, relying party, created date — so a person can see which "
      + "passkeys are registered without the export carrying the key.",
  },
  {
    model: "KeyAuditLog",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
  },
  {
    model: "ShowEscrowReconciliationAcknowledgement",
    primaryKey: "id",
    keys: [
      { kind: "userId", column: "acknowledgedByUserId" },
      { kind: "userId", column: "revokedByUserId" },
    ],
    note: "Operator action record; two distinct actor columns, either of which may be this person.",
  },

  // ---------------------------------------------------------------------
  // Inventory category 2b — keyed by wallet address only
  // ---------------------------------------------------------------------
  {
    model: "Notification",
    primaryKey: "id",
    keys: [{ kind: "address", column: "walletAddress" }],
  },
  {
    model: "NotificationPreference",
    primaryKey: "walletAddress",
    keys: [{ kind: "address", column: "walletAddress" }],
  },
  {
    model: "Notice",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "recipientUserId" }],
    note: "Added by #2146. Platform notices addressed to this person; broadcasts name nobody and are not exported.",
  },
  {
    model: "ContactEmail",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2169. The optional address the person gave for platform notices, whether it is confirmed, "
      + "the dates and the categories they turned off. The confirmation token hash is redacted.",
  },
  {
    model: "PayeeVerification",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2895. Whether the payment provider verified this person's identity for payouts, the country "
      + "they chose and the dates. The identity details themselves are held by the provider, not by Resonate.",
  },
  {
    model: "ShowInterest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #2668. Shows this person said they would come to, the city they chose and whether they asked to be told when it opens.",
  },
  {
    model: "SupportRequest",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2667. Messages this person sent to support while signed in: topic, message, the reply address "
      + "they gave, status and dates. Requests sent signed out are not linked to an account. #3034: also their "
      + "feedback: the feeling, the kind of page, the app version and whether they added a picture (its storage "
      + "location is redacted).",
  },
  {
    model: "Invitation",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "createdByUserId" }],
    note:
      "Added by #2662. Invitation codes this person created (a founding artist's listener codes, or an "
      + "operator's): role, uses, expiry and state. The code itself is never stored; its hash is redacted.",
  },
  {
    model: "InvitationRedemption",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #2662. The invitation this account signed up or became a founding artist with, and when.",
  },
  {
    model: "ParticipationAcceptance",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #2666. Each artist participation agreement version this account accepted, the hash of the text shown and when.",
  },
  {
    model: "ArtistConsentChange",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note: "Added by #2666. Every artist consent choice this account set or changed (remixing, AI approval, AI use, stem listing), from where and when.",
  },
  {
    model: "WaitlistEntry",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2662. The waiting-list entry linked to this account: the address given, listener or artist, "
      + "and the consent wording version and date.",
  },
  {
    model: "CatalogAccess",
    primaryKey: "userId",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2836. Whether this account asked for full catalog access and the answer (status and dates). "
      + "The deciding operator's id is redacted.",
  },
  {
    model: "EmailDelivery",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "userId" }],
    note:
      "Added by #2169. The log of notice emails sent to this person (category, status, attempts, dates), "
      + "kept 180 days. The provider's message id is redacted.",
  },
  {
    model: "AdminAuditEvent",
    primaryKey: "id",
    keys: [{ kind: "userId", column: "targetUserId" }],
    note:
      "Added by #2166. Records of an operator viewing or acting on this person's account (what, when, reason "
      + "category), and, since #2173, a notice an operator sent to them alone (category and count only, never its "
      + "text). The operator's id is redacted.",
  },
  {
    model: "CuratorReputation",
    primaryKey: "id",
    keys: [{ kind: "address", column: "walletAddress" }],
  },

  // ---------------------------------------------------------------------
  // Inventory category 2c — mirrors of on-chain records. Included in an
  // export (a person is entitled to their own transaction history) even
  // though erasure deliberately retains them.
  // ---------------------------------------------------------------------
  {
    model: "StemNftMint",
    primaryKey: "id",
    keys: [{ kind: "address", column: "creatorAddress" }],
  },
  {
    model: "StemListing",
    primaryKey: "id",
    keys: [{ kind: "address", column: "sellerAddress" }],
  },
  {
    model: "StemListingIntent",
    primaryKey: "id",
    keys: [{ kind: "address", column: "sellerAddress" }],
  },
  {
    model: "StemPurchase",
    primaryKey: "id",
    keys: [{ kind: "address", column: "buyerAddress" }],
  },
  {
    model: "RoyaltyPayment",
    primaryKey: "id",
    keys: [{ kind: "address", column: "recipientAddress" }],
  },
  {
    model: "X402Settlement",
    primaryKey: "id",
    keys: [{ kind: "address", column: "payerAddress" }],
  },
  {
    model: "ShowCampaign",
    primaryKey: "id",
    keys: [
      { kind: "artistId", column: "artistId" },
      { kind: "address", column: "beneficiaryAddress" },
    ],
  },
  {
    model: "ContentProtectionStake",
    primaryKey: "id",
    keys: [{ kind: "address", column: "stakerAddress" }],
  },
  {
    model: "ContentAttestation",
    primaryKey: "id",
    keys: [{ kind: "address", column: "attesterAddress" }],
  },
  {
    model: "TrustedSource",
    primaryKey: "id",
    keys: [{ kind: "address", column: "createdByAddress" }],
  },
  {
    model: "TrustedSourceLinkRequest",
    primaryKey: "id",
    keys: [
      { kind: "artistId", column: "artistId" },
      { kind: "address", column: "requesterAddress" },
    ],
  },
  {
    model: "ReleaseRightsUpgradeRequest",
    primaryKey: "id",
    keys: [
      { kind: "artistId", column: "artistId" },
      { kind: "address", column: "requestedByAddress" },
    ],
  },
  {
    model: "RightsRouteReassessment",
    primaryKey: "id",
    keys: [{ kind: "address", column: "actorAddress" }],
  },
  {
    model: "RightsEvidenceBundle",
    primaryKey: "id",
    keys: [{ kind: "address", column: "submittedByAddress" }],
  },
  {
    model: "RightsEvidence",
    primaryKey: "id",
    keys: [{ kind: "address", column: "submittedByAddress" }],
  },
  {
    model: "Dispute",
    primaryKey: "id",
    keys: [
      { kind: "address", column: "reporterAddr" },
      { kind: "address", column: "creatorAddr" },
    ],
    note:
      "Not named in the inventory's category 2c, but both `reporterAddr` and "
      + "`creatorAddr` are wallet addresses and therefore personal data. Added "
      + "here on verification against the schema.",
  },
  {
    model: "DisputeEvidence",
    primaryKey: "id",
    keys: [{ kind: "address", column: "submitter" }],
    note: "`submitter` is a wallet address. Also missing from the inventory's list.",
  },
  {
    model: "DisputeJurorAssignment",
    primaryKey: "id",
    keys: [{ kind: "address", column: "jurorAddr" }],
    note: "Jury service by wallet address. Also missing from the inventory's list.",
  },

  // ---------------------------------------------------------------------
  // Inventory category 2d — analytics, keyed by the pseudonymous actor id
  // ---------------------------------------------------------------------
  {
    model: "AnalyticsEvent",
    primaryKey: "id",
    // `actorId` is NOT always the pseudonymous hash, which this manifest
    // originally assumed and which the inventory still asserts.
    // `analytics_domain_event_bridge.service.ts` declares
    // `actorIdKeys: ["userId"]` (and `subjectIdKeys: ["userId"]`) for around
    // twenty event types, and `recordConfiguredDomainEvent` passes that value
    // straight through — nothing on the ingest path pseudonymizes it. So these
    // columns hold the raw `User.id`, which for a wallet or passkey account is
    // the person's wallet address. One bridge config keys on `resolverAddress`,
    // an address outright.
    //
    // Matching only the derived actor id therefore missed a person's own
    // server-emitted analytics entirely while reporting a complete export.
    // All three forms are matched, and the address form case-insensitively,
    // because different writers record whichever casing they were handed.
    //
    // `AnalyticsEvent.sessionId` is still deliberately absent: it is a browser
    // playback/product session identifier, not a `Session.id`, so matching it
    // against the resolved session ids would be a category error.
    keys: [
      { kind: "actorId", column: "actorId" },
      { kind: "userId", column: "actorId" },
      { kind: "userId", column: "subjectId" },
      { kind: "address", column: "actorId" },
    ],
  },
  {
    model: "AnalyticsGovernanceLog",
    primaryKey: "id",
    // Same three forms as `AnalyticsEvent`: the governance log copies the
    // identifiers of the events it records, so it inherits their shape.
    keys: [
      { kind: "actorId", column: "actorId" },
      { kind: "userId", column: "actorId" },
      { kind: "userId", column: "subjectId" },
      { kind: "address", column: "actorId" },
    ],
  },

  // ---------------------------------------------------------------------
  // Keyed by artistId or by the agent session — the person's own creative
  // and session records.
  // ---------------------------------------------------------------------
  {
    model: "Release",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Releases this person published as an artist. Binary artwork is redacted for size.",
  },
  {
    model: "UploadLimitRefusal",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Added by #2670. Uploads by this person's artist profile that an upload limit refused: which limit and when.",
  },
  {
    model: "TrackComposition",
    primaryKey: "trackId",
    keys: [{ kind: "artistId", column: "artistId" }],
    note:
      "Added by #2669. Composition details this person entered for their tracks: writer names, roles, shares, "
      + "societies and IPI numbers, publisher, work code and the cover or samples note.",
  },
  {
    model: "TrackArtistIntro",
    primaryKey: "trackId",
    keys: [{ kind: "userId", column: "authorUserId" }],
    note:
      "Added by #2795. Intros this person recorded for tracks: length, when they confirmed it was their own voice, "
      + "and whether an operator removed one. The audio itself is theirs to download from the release page.",
  },
  {
    model: "TrackArtistNote",
    primaryKey: "trackId",
    keys: [{ kind: "userId", column: "authorUserId" }],
    note: "Added by #2794. Notes this person wrote about tracks, and whether an operator removed one.",
  },
  {
    model: "ReleaseArtistCredit",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Credits naming this person on any release, including other artists' releases.",
  },
  {
    model: "CreatorTrust",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "The trust tier we assign to this artist — a judgement about them, so theirs to see.",
  },
  {
    model: "CommunityBenefitRule",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
  },
  {
    model: "CommunityRoom",
    primaryKey: "id",
    keys: [
      { kind: "artistId", column: "artistId" },
      // `ownerType`/`ownerId` is polymorphic; matching the uuid is unambiguous
      // because user, artist and campaign ids never collide.
      { kind: "userId", column: "ownerId" },
    ],
  },
  {
    model: "CommunityDiscordBridge",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "The artist's own Discord integration; the webhook URL is a bearer credential and is redacted.",
  },
  {
    model: "TrustedSourceArtistLink",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
  },
  {
    model: "PunchlineDrop",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
  },
  {
    model: "SceneScoutCityDemand",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Thresholded city/release counts about this artist, with no listener identifiers.",
  },
  {
    model: "DemandSignal",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Thresholded aggregate request shortfalls about this artist, with no requester or source identifiers.",
  },
  {
    model: "ArtistEngagement",
    primaryKey: "id",
    keys: [{ kind: "artistId", column: "artistId" }],
    note: "Aggregate engagement computed about this artist.",
  },
  {
    model: "License",
    primaryKey: "id",
    keys: [{ kind: "sessionId", column: "sessionId" }],
  },
  {
    model: "Payment",
    primaryKey: "id",
    keys: [{ kind: "sessionId", column: "sessionId" }],
  },
];

/**
 * Models deliberately left out of an export, each with the reason.
 *
 * "Reachable only through X" is the commonest reason: the model has no column
 * naming the person, and the row that does name them is exported, so the link
 * is visible in the export even though the leaf row is not.
 */
export const NOT_EXPORTED_MODELS: Readonly<Record<string, string>> = {
  // #2807: the OAuth library's own storage. The person's connections and their
  // audit trail are exported as AssistantConnection and AssistantAuditEvent.
  AssistantOAuthRecord:
    "OAuth server storage (clients, codes, tokens, sessions); secrets with minutes-to-weeks lifetimes, deleted at erasure. The person's connections and their audit are exported through AssistantConnection and AssistantAuditEvent.",
  // #2808: which tool an assistant called and how often, per day; names no person.
  AssistantToolCallCount:
    "Daily count of assistant tool calls per tool and per assistant client; it names no listener and holds no track, playlist or typed text.",
  // Catalogue and content records, keyed to a work rather than to a person.
  Track: "Catalogue record keyed by releaseId; the person's authorship is exported through Release and ReleaseArtistCredit.",
  TrackEmbedding: "Machine-generated similarity vector keyed by trackId, with no column naming a person.",
  StemLoudness: "How loud a stem is over time, measured from its audio and keyed by stemId, with no column naming a person (#3033).",
  TrackDescriptor: "Derived genre-family, style and measured-band tags keyed by trackId, with no column naming a person (#2240).",
  Stem: "Audio component keyed by trackId; it names no person and carries the audio blob itself.",
  StemPricing: "Price configuration keyed by stemId, reachable only through a stem.",
  AudioFingerprint: "Acoustic fingerprint of a track, keyed by trackId and naming no person.",
  PunchlineMoment: "Clip definition keyed by dropId; the drop is exported and the collectible grants are exported.",
  PunchlineUnlock: "Reward rule keyed by dropId; the person's grants are exported as PunchlineUnlockGrant.",
  RemixProjectStem: "Track-layer rows keyed by remixProjectId, reachable only through the exported RemixProject.",
  ShowCampaignVisual: "Campaign imagery keyed by campaignId, reachable only through the exported ShowCampaign.",
  ShowCampaignTier: "Pledge tier definitions keyed by campaignId, reachable only through the exported ShowCampaign.",
  CommunityCohort: "A group definition, not a person; this person's place in it is exported as CommunityCohortMembership.",
  CommunityDiscordRoleMapping: "Role mapping keyed by bridgeId, reachable only through the exported CommunityDiscordBridge.",
  CommunityDiscordSyncAttempt: "Delivery attempt log keyed by bridgeId, reachable only through the exported CommunityDiscordBridge.",
  ListenerTasteNoteEmbedding: "Machine-generated vector of a written taste note, keyed by controlId; the note text itself is exported with ListenerTasteSignalControl.",
  TrackPopularity: "Aggregate popularity of a track across all listeners; no individual is identifiable in it.",
  NoticeRead:
    "Read receipts for platform notices (#2146) keyed by the composite (noticeId, userId), with no single-column key to page by; the person's targeted notices themselves are exported as Notice.",

  // Someone else's personal data.
  DmcaReport:
    "A takedown notice keyed by trackId whose personal content — claimant name and email — belongs to the reporter, not to the person exporting.",

  // Operator and indexer infrastructure.
  ArtistClaimDecisionEvent:
    "Internal artist-claim audit history; `actorUserId` identifies a reviewer whose decisions may concern another claimant, so historical free-text review notes are not exposed through an operator's personal export. The claimant's own current request and decision remain in the ArtistClaimRequest export.",
  RemixWatermarkDetection:
    "One admin check of an uploaded clip for the remix watermark (#2575): the clip's hash and size and the decoder's figures, with no column naming a person. That a render of theirs was watermarked is exported as RemixRenderWatermark.",
  LyriaPilotSourceGrant:
    "Internal private-pilot fixture grant keyed by track and operator/rights-holder actor (`grantedByUserId`); operator audit identifiers are kept out of personal exports (#2978).",
  IndexerState: "Per-chain block cursor for the indexer; operator infrastructure with no personal column.",
  CreditTopUpRefund:
    "One dated refund of a credit pack (#2497): amounts, a status code and the Stripe event time, with no column naming a person; the purchase it belongs to is exported as CreditTopUp, which carries the cumulative refund totals.",
  StripeDispute:
    "One card dispute reported by Stripe (#2596): Stripe ids, amount, reason code, state and the credits paused or given back, with no column naming a person; the purchase it concerns is exported as CreditTopUp (or the subscription as Subscription for an Artist Pro invoice, #2596), and the person is told of every change by a notice.",
  SubscriptionInvoice:
    "One paid Artist Pro invoice (#2497): Stripe invoice id, amounts, currency and service period, with no column naming a person; the subscription it belongs to is exported as Subscription, and the invoices themselves are at Stripe, reachable from the Customer Portal.",
  StripeEvent:
    "Stripe webhook idempotency log (#2407): an event id, its type and when it was received and processed, with no payload and no column naming a person; the subscription it changed is exported as Subscription.",
  ShowEscrowIndexerState:
    "Per-chain escrow indexer cursor and worker lease; `feeRecipient` is the platform's address and `leaseOwnerId` is a worker process id, not a person.",
  ContractEvent:
    "Raw indexed chain log keyed by contract address and block position; a person's address appears only inside the untyped `args` JSON, and their transactions are exported through the typed mirrors (StemPurchase, RoyaltyPayment, StemListing, X402Settlement).",
  ShowCampaignEscrowEvent:
    "Raw indexed escrow log keyed by contract address and block position; the person's pledges and campaign history are exported through ShowPledge, ShowCampaign and ShowCampaignEvent.",
};

/**
 * Fields on exported models that must never leave the server, and why.
 *
 * The service builds its Prisma `select` from the DMMF minus these, so a
 * redacted column is never read out of the database in the first place —
 * redaction is not a filter applied to a row that already exists in memory.
 */
export const REDACTED_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  PlayRecord: {
    token:
      "The one-time value that finishes an open play (#3012); while the play is open, whoever holds it could finish it for the listener.",
  },
  PersonalUpload: {
    fileUri: "Where the copy is stored: a location inside our storage, not a fact about the person.",
    partUris: "Where parts of a file being sent are stored: locations inside our storage.",
    artworkUri: "Where the cover is stored: a location inside our storage.",
  },
  LibraryArtistPicture: {
    imageUri: "Where the picture is stored: a location inside our storage.",
  },
  SupportRequest: {
    screenshotUri: "Where the picture added to feedback is stored (#3034): a location inside our storage, not a fact about the person.",
    statusChangedBy: "The operator who last changed the status: another person's id.",
  },
  ResonanceShare: {
    token:
      "The secret part of a live public link: whoever holds it can watch that year. The person sees it in the app; an export file should not carry it.",
  },
  Invitation: {
    codeHash:
      "Hash of an invitation code (#2662); while the code is unused it lets whoever holds the code create an account.",
  },
  ContactEmail: {
    confirmTokenHash:
      "Hash of the emailed confirmation link (#2169); while it is unexpired it is a bearer credential for confirming the address.",
  },
  EmailDelivery: {
    providerMessageId: "The mail provider's internal message id (#2169); an operational reference, not the person's data.",
  },
  RemixRenderWatermark: {
    token:
      "The forensic watermark payload (#2573); handing it out would help strip or forge the mark. The row says the render was watermarked.",
    keyId: "Internal watermark key reference (#2573); operational, not the person's data.",
  },
  CatalogAccess: {
    decidedBy: "Internal operator identity (#2836); the person can export the answer and its date without the operator's account id.",
  },
  AdminAuditEvent: {
    actorUserId: "Internal operator identity (#2166); the person can export that their account was viewed or acted on, and when, without the operator's account id.",
  },
  User: {
    accountStatusChangedBy: "Internal operator identity (#2147); the person can export their account state, reason category and dates without the operator's account id.",
  },
  ArtistClaimRequest: {
    reviewerUserId: "Internal operator identity; the claimant can export the decision and note without the operator's account id.",
  },
  ManagementTransferRecoveryRequest: {
    reviewerUserId: "Internal operator identity; the requester can export the decision and note without the operator's account id.",
  },
  GenerationCreditRequest: {
    resolvedBy: "Internal operator identity; the requester can export the outcome, amount and note without the operator's account id.",
  },
  EntitlementGrant: {
    createdByUserId: "Internal operator identity (#2406); the person can export the grant, its dates and note without the admin's account id.",
    revokedByUserId: "Internal operator identity (#2406); the person can export when a grant was revoked without the admin's account id.",
  },
  SessionKey: {
    agentPrivateKey:
      "A raw ECDSA private key. The schema comment says it never leaves the backend; an export that included it would let anyone who obtained the file spend from the person's agent.",
    approvalData:
      "Serialized permission approval signed by the person's passkey — replayable authorization material, not a description of what was authorized (`permissions` covers that).",
  },
  AgentConfig: {
    identityCredential:
      "The agent's identity credential document; a bearer artifact that would let a holder impersonate the agent.",
  },
  WebAuthnCredential: {
    publicKey: "Raw authenticator public key material, of no use to the person and of use to an attacker correlating devices.",
    counter: "Authenticator signature counter — anti-replay state, not information about the person.",
    credentialId: "The authenticator handle used to look the credential up; exported as existence only via passkeyName and rpId.",
  },
  PasskeyIdentity: {
    publicKeyHash:
      "The hash the account is derived and looked up by; publishing it would expose the link between a passkey and the smart account it controls.",
  },
  ClaudeIdentity: {
    subject:
      "Claude's opaque identifier for this account within Resonate's sign-in app; it identifies nothing to the person and is the key a Claude sign-in is looked up by.",
  },
  PasskeySignInSigner: {
    publicKeyHash:
      "The hash an added passkey is looked up by; redacted like PasskeyIdentity's, the export keeps when the passkey was added.",
  },
  Wallet: {
    salt: "Smart-account derivation material: address derivation depends on it, so it is treated as account-control material rather than a description of the account.",
  },
  CommunityDiscordBridge: {
    webhookUrl:
      "A Discord webhook URL is a bearer credential — anyone holding it can post to the artist's server. `webhookUrlMasked` is exported instead.",
  },
  Release: {
    artworkData:
      "The artwork image bytes. Omitted for size, not secrecy: `artworkUrl` locates the same image and base64 blobs would make the export unusable.",
  },
};

/**
 * Field-name patterns that make the manifest test demand an explicit decision.
 *
 * Chosen for the shapes that have actually leaked from data exports elsewhere:
 * key material, bearer credentials, shared secrets, and derivation inputs. The
 * set is deliberately broader than the fields that exist today, so a future
 * column named `apiKey` or `sessionSecret` on an exported model fails the test
 * rather than shipping.
 *
 * `token` and `counter` match a great deal of legitimate on-chain vocabulary
 * (`tokenId`, `paymentToken`, `counterStakeAmount`). Those are not exempted by
 * pattern — they are listed one by one in REVIEWED_SAFE_FIELDS, so the
 * judgement is recorded rather than inferred.
 */
export const SENSITIVE_FIELD_NAME_PATTERNS: readonly RegExp[] = [
  /private/i, // raw key material
  /secret/i,
  /password/i,
  /credential/i, // WebAuthn and agent identity credentials
  /token/i, // bearer tokens — and, unavoidably, ERC-1155 token ids
  /salt/i, // account-derivation material
  /publickey/i,
  /ciphertext|encrypt/i,
  /approv/i, // signed approvals and the audit trail around them
  /counter/i, // authenticator counters — and dispute counter-stakes
  /webhook/i, // webhook URLs are bearer credentials
  /api[-_]?key/i,
];

/**
 * Fields that match a sensitive-name pattern but are safe to export, with the
 * reason each one is safe. Reviewed individually; this list is the record of
 * that review.
 */
export const REVIEWED_SAFE_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Artist: {
    aiRemixApproval: "The artist's choice whether AI remixes of their work need their approval (#2666): a setting, not a credential.",
  },
  ContactEmail: {
    confirmTokenExpiresAt: "When the confirmation link expires (#2169): a date, not a credential; the token hash itself is redacted.",
  },
  StemNftMint: { tokenId: "ERC-1155 token id of a public mint, not a credential." },
  StemListing: {
    tokenId: "ERC-1155 token id of a public listing.",
    paymentToken: "The ERC-20 contract address payment was denominated in.",
  },
  StemListingIntent: {
    tokenId: "ERC-1155 token id of a pending listing.",
    paymentToken: "The ERC-20 contract address payment was denominated in.",
  },
  StemPurchase: { paymentToken: "The ERC-20 contract address payment was denominated in." },
  RoyaltyPayment: {
    tokenId: "ERC-1155 token id the royalty was paid on.",
    paymentToken: "The ERC-20 contract address payment was denominated in.",
  },
  X402Settlement: {
    listingTokenId: "ERC-1155 token id of the settled listing.",
    paymentToken: "The ERC-20 contract address payment was denominated in.",
  },
  ContentProtectionStake: {
    tokenId: "ERC-1155 token id the stake protects.",
    paymentToken: "The ERC-20 contract address the stake was denominated in.",
  },
  ContentAttestation: { tokenId: "ERC-1155 token id the attestation covers." },
  AgentTransaction: { tokenId: "ERC-1155 token id the agent transacted on." },
  CrateQuoteLine: {
    tokenId: "ERC-1155 token id of the public listing the line was priced from.",
    paymentToken: "The ERC-20 contract address the line was priced in.",
  },
  LibraryTrack: { tokenId: "ERC-1155 token id of a stem the person owns." },
  StemQualityRating: { curatorIdentityTokenId: "The curator agent's on-chain identity NFT id, a public identifier." },
  AgentConfig: { identityTokenId: "The agent's on-chain identity NFT id, a public identifier." },
  ShowCampaign: {
    paymentTokenAddress: "The ERC-20 contract address the campaign is denominated in.",
    authorityCredentialId: "A reference to an artist-authority record, not the credential itself.",
    approvedTermsHash: "A tamper-evidence hash of publicly displayed campaign terms.",
  },
  ShowPledge: { paymentTokenAddress: "The ERC-20 contract address the pledge is denominated in." },
  Dispute: {
    tokenId: "ERC-1155 token id the dispute concerns.",
    counterStake: "The wei amount the creator staked to contest — a financial fact of the person's own dispute.",
    counterStakeToken: "The ERC-20 contract address the counter-stake was denominated in.",
    counterStakeAssetId: "Canonical asset identifier for the counter-stake.",
    counterStakeAssetSymbol: "Display symbol for the counter-stake asset.",
    counterStakeAssetDecimals: "Decimal precision for the counter-stake asset.",
    counterStakeAmount: "Counter-stake amount in asset units.",
    counterStakeAmountUnits: "Counter-stake amount in base units.",
    counterStakeAmountUsd: "Counter-stake amount converted to USD.",
    appealStakeToken: "The ERC-20 contract address an appeal stake was denominated in.",
  },
  TrustedSourceArtistLink: {
    approvedBy: "The reviewer handle that approved the link — part of the decision record shown to the artist.",
    approvedAt: "When the link was approved.",
  },
  CommunityDiscordBridge: {
    webhookUrlMasked: "The deliberately masked form, which exists so the URL can be displayed without disclosing it.",
  },
  LyriaPilotAccompanimentJob: {
    quoteApprovedAt: "Timestamp when the job owner explicitly approved the quoted credit cost (#2979), not a credential or secret.",
  },
};
