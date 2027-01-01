import type { AccountStatusValue } from "./account";

/** The server's words to sign, and the opaque token that goes back with the signature. */
export type AdminStepUpChallenge = {
  address: string;
  message: string;
  challengeToken: string;
  expiresAt: string;
};

export type AdminStepUpProof = {
  proof: string;
  expiresAt: string;
  ttlSeconds: number;
};

export type AdminAuditAction =
  | "user.detail_viewed"
  | "account.suspended"
  | "account.unsuspended"
  | "account.closed"
  | "agent_session.events_viewed"
  | "notice.broadcast_sent"
  | "notice.targeted_sent"
  | "notice.broadcast_ended"
  | "admin.step_up_verified"
  | "admin.step_up_refused"
  | "credits.granted"
  | "credit_requests.viewed"
  | "credit_request.granted"
  | "credit_request.dismissed"
  | "entitlement_grant.created"
  | "entitlement_grant.revoked"
  | "dmca.reports_viewed"
  | "disputes.queue_viewed"
  | "dispute.review_started"
  | "dispute.resolved"
  | "dispute.escalated_to_jury"
  | "dispute.jury_finalized"
  | "dmca.report_resolved"
  | "trust.artist_verified"
  | "trust.upload_limits_changed"
  | "invitations.viewed"
  | "artist_participation.viewed"
  | "invitation.created"
  | "invitation.revoked"
  | "waitlist.viewed"
  | "waitlist.entry_invited"
  | "waitlist.entry_deleted"
  | "catalog_access.viewed"
  | "catalog_access.decided"
  | "catalog_visibility.viewed"
  | "catalog_visibility.artist_set"
  | "catalog_visibility.all_set"
  | "catalog_visibility.releases_viewed"
  | "catalog_visibility.release_set"
  | "assistant_client.revoked"
  | "personal_uploads.viewed"
  | "personal_uploads.block_set"
  | "personal_uploads.files_removed"
  | "curation.reports_viewed"
  | "catalog_credit.identity_reviewed"
  | "catalog.artist_note_removed"
  | "catalog.artist_intro_removed"
  | "artist_claims.viewed"
  | "artist_claim.reviewed"
  | "management_recovery.queue_viewed"
  | "management_recovery.reviewed"
  | "show_authority.approved"
  | "show_authority.rejected"
  | "show_authority.revoked"
  | "show_authority.expired"
  | "show_campaign.chain_resynced"
  | "show_campaign.onchain_discovered"
  | "show_campaign.booking_confirmed"
  | "show_campaign.fulfillment_confirmed"
  | "show_reconciliation.acknowledged"
  | "show_reconciliation.acknowledgement_removed"
  | "show_dispute.opened"
  | "show_dispute.resolved"
  | "x402_refunds.viewed"
  | "x402_refund.marked_refunded"
  | "rights_reassessments.viewed"
  | "rights_reassessment.created"
  | "rights_reassessment.audit_sampled"
  | "rights_reassessment.reviewed"
  | "trusted_source_link_requests.viewed"
  | "trusted_source_link.reviewed"
  | "trusted_source_link.revoked"
  | "release_rights_requests.viewed"
  | "release_rights_request.viewed"
  | "release_rights_request.reviewed"
  | "indexer.reset"
  | "indexer.tx_reindexed"
  | "maintenance.stem_features_backfill_run"
  | "maintenance.stream_renditions_backfill_run"
  | "maintenance.track_embeddings_backfill_run"
  | "maintenance.retention_cleanup_run"
  | "maintenance.erasures_run"
  | "maintenance.analytics_warehouse_loaded"
  | "maintenance.analytics_warehouse_backfilled"
  | "maintenance.community_cohorts_generated"
  | "maintenance.releases_wiped"
  | "community_moderation.queue_viewed"
  | "community_moderation.report_resolved"
  | "wallet.provider_set"
  | "wallet.refreshed"
  | "wallet.paymaster_configured"
  | "wallet.paymaster_reset"
  | "wallet.session_key_issued"
  | "agents.run_invoked"
  | "agents.orchestrated"
  | "agents.evaluated"
  | "agents.golden_eval_run"
  | "agents.runtime_run"
  | "wallet.support_viewed"
  | "wallet.support_changed"
  | "collection.support_viewed"
  | "notifications.support_viewed"
  | "seller_listings.support_viewed"
  | "listing_intent.support_recorded"
  | "rights_evidence.privileged_submitted"
  | "release_rights_request.support_viewed"
  | "rights_reassessment_history.support_viewed"
  | "artist_analytics.support_viewed"
  | "show_campaign.operator_accessed"
  | "show_pledge.operator_acted"
  | "community_campaign_update.operator_posted"
  | "community_benefit_rule.operator_managed"
  | "billing.reconciliation_viewed"
  | "remix_watermark.detect_started"
  | "remix_watermark.detect_viewed"
  | "remix_watermark.evidence_attached"
  | "support.requests_viewed"
  | "support.request_status_changed"
  | "support.screenshot_viewed"
  | "preview_measures.viewed"
  | "composition.usage_exported"
  | "composition.support_viewed";

export type AdminAuditOutcome = "success" | "denied";

export type AdminAuditEvent = {
  id: string;
  createdAt: string;
  actorUserId: string;
  action: string;
  targetUserId: string | null;
  outcome: string;
  detail: unknown;
};

export type AdminAuditEventsPage = {
  items: AdminAuditEvent[];
  page: number;
  pageSize: number;
  total: number;
};

export type AdminAuditEventsQuery = {
  action?: AdminAuditAction;
  outcome?: AdminAuditOutcome;
  actor?: string;
  target?: string;
  page?: number;
  pageSize?: number;
};

// ============ Admin users directory (#2166) ============

export type AdminUserRole = "admin" | "operator" | "agent" | "artist";

/** A role filter also accepts "listener": none of the roles above. */
export type AdminUserRoleFilter = AdminUserRole | "listener";

export type AdminUserSort = "createdAt" | "lastActiveAt" | "lastSignInAt";

export type AdminUserOrder = "asc" | "desc";

export type AdminUsersOverview = {
  totalUsers: number;
  newUsers: { d7: number; d30: number };
  activeUsers: { d1: number; d7: number; d30: number };
  suspended: number;
  closed: number;
  generatedAt: string;
};

export type AdminUserRow = {
  id: string;
  walletAddress: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  /** "YYYY-MM-DD" (UTC): activity is shown to the day only. */
  lastActiveDay: string | null;
  roles: AdminUserRole[];
  artistName: string | null;
  /** The artist profile id when the person has one (#2659). */
  artistId?: string | null;
  accountStatus: AccountStatusValue;
  counts: { purchases: number; pledges: number; releases: number };
  /** Another account's id equals this one apart from letter case (a likely duplicate). */
  possibleDuplicate: boolean;
};

export type AdminUsersPage = {
  items: AdminUserRow[];
  page: number;
  pageSize: number;
  total: number;
};

export type AdminUsersQuery = {
  q?: string;
  status?: AccountStatusValue;
  role?: AdminUserRoleFilter;
  activeWithinDays?: number;
  inactiveForDays?: number;
  sort?: AdminUserSort;
  order?: AdminUserOrder;
  page?: number;
  pageSize?: number;
};

export type AdminUserDetail = AdminUserRow & {
  wallet: { address: string; ownerAddress: string | null; accountType: string; chainId: number } | null;
  passkeyCount: number;
  /** The notice address on file; for an email account, the address it signs in with. `address` is null for an operator. */
  contactEmail: { address: string | null; status: string } | null;
  /** An email sign-in was added next to a passkey. */
  emailSignInAdded: boolean;
  /** A passkey was added to an account opened with an emailed code. */
  passkeyAdded?: boolean;
  /** `accountStatus` is the effective status: an expired suspension reads as "active". */
  status: {
    accountStatus: AccountStatusValue;
    reason: string | null;
    until: string | null;
    changedAt: string | null;
    /** When a scheduled erasure is due (a pending account closure), if any. */
    scheduledErasureAt: string | null;
  };
  activity: {
    /** `totalPaid` and `amountUnits` are base-unit strings; format with the asset's decimals. */
    recentPurchases: Array<{
      id: string;
      purchasedAt: string;
      totalPaid: string;
      assetSymbol: string;
      assetDecimals: number;
    }>;
    recentPledges: Array<{
      id: string;
      campaignId: string;
      createdAt: string;
      status: string;
      amountUnits: string;
      assetSymbol: string;
      assetDecimals: number;
    }>;
    recentReleases: Array<{ id: string; title: string; createdAt: string; status: string }>;
    noticesReceived: number;
  };
  adminActions: Array<{ action: string; actorUserId: string; createdAt: string; detail: unknown }>;
};

/** #2259: one agent event of a session, as an operator sees it. Codes, identifiers and counts only. */
export type AdminAgentCoverage = {
  picks: number;
  gaps: Array<{ filter: "genres" | "moods" | "energy" | "bpm"; matched: number }>;
  heldBack?: { variety: number; explicit: number };
  capRelaxed?: { artists: number };
  shortfallReason?: "catalog_short";
};

export type AdminAgentSessionEvent = {
  id: string;
  eventName: string;
  occurredAt: string;
  producer: string;
  trackId?: string;
  artistId?: string;
  releaseId?: string;
  listingId?: string;
  tokenId?: string;
  reason?: string;
  strategy?: string;
  source?: string;
  transition?: string;
  licenseType?: string;
  curatedBy?: string;
  status?: string;
  runtimeStatus?: string;
  action?: string;
  seedKind?: string;
  mode?: string;
  pickIndex?: number;
  pickCount?: number;
  trackCount?: number;
  shortfall?: number;
  count?: number;
  candidateCount?: number;
  latencyMs?: number;
  amount?: number;
  priceUsd?: number;
  runtimeFallback?: { from: string; reason: string };
  unmetIntent?: string[];
  coverage?: AdminAgentCoverage;
  redactedFields?: string[];
};

export type AdminAgentSessionEvents = {
  sessionId: string;
  userId: string | null;
  startedAt: string | null;
  endedAt: string | null;
  events: AdminAgentSessionEvent[];
  eventCount: number;
  truncated: boolean;
  retentionDays: number;
};
