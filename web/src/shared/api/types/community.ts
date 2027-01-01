export type CommunityProfileVisibility = "private" | "community" | "followers" | "public";

export type CommunityVisibilitySettings = {
  showTasteBadges: boolean;
  showOwnedItems: boolean;
  showCampaignSupport: boolean;
  showShowAttendance: boolean;
  showPlaylists: boolean;
  showWalletAddress: boolean;
  showSupporterBadges: boolean;
  showCollectorBadges: boolean;
  allowTasteMatching: boolean;
  allowCityScenes: boolean;
};

/**
 * Opt-in public supporter/collector badge (#1106). One per artist; carries no
 * wallet, spend, pledge, refund, holdings, or room membership by design.
 */
export type PublicCommunityBadge = {
  schemaVersion: "public-community-credential/v1";
  credentialId: string;
  credentialType: "artist_supporter" | "artist_collector";
  displayLabel: string;
  artistId: string | null;
  artistDisplayName: string;
  tier: "supporter" | "collector";
  status: "active";
  visibility: "public_profile";
  issuedAt: string | null;
  expiresAt: string | null;
  proofMethod: "campaign_support" | "manual_grant" | "indexed_ownership";
};

export type CommunityProfile = {
  id: string;
  userId: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  profileVisibility: CommunityProfileVisibility;
  createdAt: string;
  updatedAt: string;
};

export type CommunityProfileResponse = {
  schemaVersion: "community-profile/v1";
  profile: CommunityProfile;
  visibility: CommunityVisibilitySettings;
  privacy?: {
    notes: string[];
  };
};

export type PublicCommunityProfileResponse = {
  schemaVersion: "community-public-profile/v1";
  profile: Pick<CommunityProfile, "userId" | "displayName" | "bio" | "avatarUrl" | "profileVisibility">;
  showcase: {
    tasteBadgesVisible: boolean;
    ownedItemsVisible: boolean;
    // Present only when the collector opted in (showOwnedItems). Absent — not
    // `[]` — when hidden; the `owned_items_hidden` redaction is the signal.
    // Never carries payment provenance or a wallet (#1477 slice 1).
    ownedMoments?: Array<{
      collectibleId: string;
      editionNumber: number;
      editionSize: number;
      acquiredAt: string | null;
      moment: {
        id: string;
        title: string;
        lyricText: string;
        artworkUrl: string | null;
        startMs: number;
        endMs: number;
        clipAssetUri: string | null;
        rightsLabel: string;
        priceCents: number;
        collectedCount: number;
        /** Punchline, Crescendo, Hook or Solo (#2522); older servers omit it. */
        momentKind?: string;
        sourceStemType?: string;
      };
      drop: {
        id: string;
        title: string | null;
        trackId: string;
        trackTitle: string | null;
        releaseId: string | null;
        artistName: string | null;
      };
    }>;
    supporterBadgesVisible?: boolean;
    // Present only under the matching opt-in; absent when hidden.
    supporterBadges?: PublicCommunityBadge[];
    collectorBadgesVisible?: boolean;
    collectorBadges?: PublicCommunityBadge[];
    campaignSupportVisible: boolean;
    campaignSupport: Array<{
      campaignId: string;
      campaignSlug: string;
      campaignTitle: string;
      artistDisplayName: string;
      city: string;
      country: string;
      grantedAt: string;
    }>;
    showAttendanceVisible: boolean;
    playlistsVisible: boolean;
    walletAddress: string | null;
  };
  redactions: string[];
};

export type CommunityCohortType = "taste" | "artist_affinity" | "city_scene" | "collector" | "campaign";

export type CommunityCohortMembershipStatus = "suggested" | "joined" | "left" | "hidden";

export type CommunityCohortMembership = {
  status: CommunityCohortMembershipStatus | string;
  suggestedAt: string;
  joinedAt: string | null;
  leftAt: string | null;
  hiddenAt: string | null;
};

export type CommunityCohort = {
  id: string;
  cohortType: CommunityCohortType | string;
  reasonCode: string;
  title: string;
  safeExplanation: string;
  minimumSize: number;
  visibleMemberCount: number;
  memberCountLabel: string;
  status: string;
  membership: CommunityCohortMembership;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommunityCohortDetailSummary = Omit<CommunityCohort, "minimumSize" | "visibleMemberCount">;

export type CommunityCohortDetailAction = {
  id: string;
  label: string;
  description: string;
  href: string;
  status: "available" | "coming_soon" | string;
};

export type CommunityCohortVisibleMember = {
  memberKey: string;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  profileVisibility: CommunityProfileVisibility | string;
  cohortMembershipStatus: CommunityCohortMembershipStatus | string;
  profileHref: string | null;
};

export type CommunityCohortMemberVisibility = {
  visibilityScope: string;
  memberListLabel: string;
  anonymousMemberLabel: string;
  visibleMemberLimit: number;
  visibleMembers: CommunityCohortVisibleMember[];
  currentViewer: {
    canAppear: boolean;
    profileVisibility: CommunityProfileVisibility | string;
    cohortMembershipStatus: CommunityCohortMembershipStatus | string;
    matchingConsentEnabled: boolean;
    reason: string;
  };
};

export type CommunityCohortSuggestionsResponse = {
  schemaVersion: "community-cohort-suggestions/v1";
  cohorts: CommunityCohort[];
  privacy: {
    minimumSizeEnforced: boolean;
    explanationScope: string;
    otherListenerIdentities: string;
  };
};

export type CommunityCohortDetailResponse = {
  schemaVersion: "community-cohort-detail/v1";
  cohort: CommunityCohortDetailSummary;
  context: {
    signalLabel: string;
    reasonCode: string;
    memberCountLabel: string;
    visibility: string;
    status: string;
  };
  actions: CommunityCohortDetailAction[];
  redactions: string[];
  memberVisibility?: CommunityCohortMemberVisibility;
  privacy: {
    minimumSizeEnforced: boolean;
    memberCountsAreBucketed: boolean;
    otherListenerIdentities: string;
    walletAddresses: string;
    rawListeningHistory: string;
    visibilityScope: string;
  };
};

export type CommunityCohortMembershipResponse = {
  schemaVersion: "community-cohort-membership/v1";
  cohort: CommunityCohort;
  membership: CommunityCohortMembership;
  privacy: {
    onChain: boolean;
    deletable: boolean;
    otherListenerIdentities: string;
  };
};

export type CommunityRoomMembership = {
  role: string;
  status: string;
  joinedAt: string;
  endedAt: string | null;
};

export type CommunityCohortRoomAccess = {
  joinable: boolean;
  reason: string;
  reasons?: string[];
};

export type CommunityRoomSummary = {
  id: string;
  roomType: string;
  ownerType: string;
  ownerId: string;
  artistId: string | null;
  title: string;
  description: string | null;
  status: string;
  membership: CommunityRoomMembership | null;
  access: CommunityCohortRoomAccess;
  createdAt: string;
  updatedAt: string;
};

export type CommunityCohortRoomResponse = {
  schemaVersion: "community-cohort-room/v1";
  cohort: CommunityCohortDetailSummary;
  room: CommunityRoomSummary;
  emptyState: {
    title: string;
    description: string;
  };
  privacy: {
    onChain: boolean;
    otherListenerIdentities: string;
    memberList: string;
    walletAddresses: string;
    rawListeningHistory: string;
    accessDerivedServerSide: boolean;
    moderation: string;
  };
};

export type CommunityCohortRoomMembershipResponse = {
  schemaVersion: "community-cohort-room-membership/v1";
  cohort: CommunityCohortDetailSummary;
  room: CommunityRoomSummary;
  membership: CommunityRoomMembership;
  privacy: CommunityCohortRoomResponse["privacy"];
};

export type CommunityCohortQualityReasonSummary = {
  cohortType: string;
  reasonCode: string;
  cohortCount: number;
  activeCount: number;
  archivedCount: number;
  expiredCount: number;
  belowThresholdCount: number;
  visibleMemberBucket: string;
};

export type CommunityCohortQualityResponse = {
  schemaVersion: "community-cohort-quality/v1";
  generatedAt: string;
  cohorts: {
    total: number;
    visibleNow: number;
    belowThreshold: number;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
    generated: {
      total: number;
      visibleNow: number;
      belowThreshold: number;
      byStatus: Record<string, number>;
      byType: Record<string, number>;
    };
  };
  memberships: {
    total: number;
    stale: number;
    byStatus: Record<string, number>;
    disabledConsent: {
      total: number;
      byType: Record<string, number>;
    };
  };
  actions: {
    total: number;
    byEvent: Array<{ key: string; count: number }>;
    source: string;
  };
  reasonCodes: {
    limit: number;
    total: number;
    summaries: CommunityCohortQualityReasonSummary[];
  };
  privacy: {
    aggregateOnly: boolean;
    noListenerIdentifiers: boolean;
    noWalletAddresses: boolean;
    noRawListeningHistory: boolean;
    noFineLocation: boolean;
    reasonCodesAreBounded: boolean;
    memberCountsAreBucketed: boolean;
  };
};

export type CommunityCohortGenerationResponse = {
  schemaVersion: "community-cohort-generation/v1";
  generatedAt: string;
  summary: {
    candidateCohorts: number;
    cohortsMaterialized: number;
    cohortsReconciled: number;
    visibleCohorts: number;
    cohortsActivated: number;
    cohortsArchived: number;
    cohortsExpired: number;
    membershipsCreated: number;
    membershipsPreserved: number;
    hiddenMembershipsPreserved: number;
    staleMembershipsMarked: number;
    staleMembershipsRestored: number;
  };
  cohorts: Array<{
    cohortId: string;
    cohortType: string;
    reasonCode: string;
    status: string;
    lifecycleAction: "activated" | "archived" | "expired" | "unchanged" | string;
    visibleMemberCount: number;
    minimumSize: number;
    membershipsCreated: number;
    membershipsPreserved: number;
    hiddenMembershipsPreserved: number;
    staleMembershipsMarked: number;
    staleMembershipsRestored: number;
  }>;
  privacy: {
    minimumSizeEnforced: boolean;
    consentGated: boolean;
    aggregateCountsOnly: boolean;
    otherListenerIdentities: string;
  };
};

export type CommunityModerationAction =
  | "no_action"
  | "delete_message"
  | "remove_member"
  | "ban_member"
  | "pause_room"
  | "archive_room";

export type CommunityModerationReport = {
  id: string;
  status: "open" | "resolved" | "dismissed" | string;
  reason: string;
  reporterUserId: string;
  createdAt: string;
  resolvedAt: string | null;
  room: {
    id: string;
    roomType: string;
    ownerType: string;
    ownerId: string;
    artistId: string | null;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  };
  message: {
    id: string;
    roomId: string;
    authorUserId: string;
    bodyPreview: string | null;
    messageType: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    deletedAt: string | null;
  } | null;
  context: {
    roomOpenReports: number;
    messageReportCount: number;
    roomMembershipsByStatus: Record<string, number>;
  };
  assist?: {
    summary: string;
    severity: "low" | "medium" | "high" | string;
    likelihood: "low" | "medium" | "high" | string;
    reasonCodes: string[];
    reviewFocus: string[];
    source: "bounded_moderation_context" | string;
    strategy?: "deterministic" | "model-assisted" | "decision" | string;
    model?: string;
    fallbackReason?: string;
    /** Decision triage only (#2584): `false` hints the report looks unfounded. Advisory. */
    needsReview?: boolean;
    advisory: {
      noAutoEnforcement: boolean;
      copy: string;
    };
  };
};

export type CommunityModerationQueueResponse = {
  schemaVersion: "community-moderation-queue/v1";
  generatedAt: string;
  filters: { status: string; limit: number };
  summary: {
    returnedReports: number;
    openReports: number;
    pausedRooms: number;
    archivedRooms: number;
  };
  reports: CommunityModerationReport[];
  actions: CommunityModerationAction[];
  privacy: {
    operatorOnly: boolean;
    noWalletAddresses: boolean;
    noUserEmails: boolean;
    noAccessPolicyPayloads: boolean;
    messageBodiesArePreviewed: boolean;
    actionNotesStored: boolean;
  };
};

export type CommunityModerationResolutionResponse = {
  schemaVersion: "community-moderation-resolution/v1";
  report: CommunityModerationReport;
  action: {
    type: CommunityModerationAction;
    status: string;
    noteStored: boolean;
  };
  privacy: CommunityModerationQueueResponse["privacy"];
};

export type CommunityRoomType = "artist_public" | "artist_holder" | "show_campaign_supporter" | "show_city_demand";

export type CommunityRoomStatus = "active" | "paused" | "archived";

export type CommunityMembershipStatus = "active" | "left" | "removed" | "banned";

export type CommunityMessageType = "message" | "announcement" | "campaign_update";

export type CommunityRoomAccess = {
  joinable: boolean;
  reason: "open" | "eligible" | "holder_required" | string;
  reasons?: string[];
};

export type CommunityMembership = {
  role: string;
  status: CommunityMembershipStatus | string;
  joinedAt: string;
  endedAt: string | null;
};

export type CommunityArtistRoom = {
  id: string;
  roomType: CommunityRoomType | string;
  ownerType: string;
  ownerId: string;
  artistId: string | null;
  title: string;
  description: string | null;
  status: CommunityRoomStatus | string;
  membership: CommunityMembership | null;
  access: CommunityRoomAccess;
  createdAt: string;
  updatedAt: string;
};

export type CommunityArtistRoomsResponse = {
  schemaVersion: "community-artist-rooms/v1";
  artist: {
    id: string;
    displayName: string;
    imageUrl: string | null;
  };
  discord?: CommunityDiscordPublicLink | null;
  rooms: CommunityArtistRoom[];
};

export type CommunityDiscordPublicLink = {
  serverName: string | null;
  inviteUrl: string | null;
};

export type CommunityDiscordRoleMapping = {
  id: string;
  resonateRole: string;
  scopeType: string;
  scopeId: string;
  discordRoleId: string;
  label: string | null;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastStatus: string;
  lastReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommunityDiscordAttempt = {
  id: string;
  action: string;
  status: string;
  messageId: string | null;
  roleMappingId: string | null;
  retryOfId: string | null;
  attemptCount: number;
  requestSummary: unknown;
  responseStatus: number | null;
  errorReason: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type CommunityDiscordBridge = {
  id: string;
  artistId: string;
  provider: "discord" | string;
  serverId?: string | null;
  serverName: string | null;
  channelId?: string | null;
  channelName: string | null;
  webhookUrlMasked?: string;
  inviteUrl: string | null;
  publicLinkEnabled: boolean;
  announcementMirrorEnabled?: boolean;
  roleSyncEnabled?: boolean;
  status: string;
  lastTestedAt: string | null;
  lastMirroredAt: string | null;
  lastRoleSyncAt: string | null;
  lastFailureAt: string | null;
  lastFailureReason: string | null;
  roleMappings: CommunityDiscordRoleMapping[];
  recentAttempts: CommunityDiscordAttempt[];
  createdAt: string;
  updatedAt: string;
  privacy: {
    webhookUrlReturned: false;
    memberDetailsReturned: false;
  };
};

export type CommunityDiscordBridgeResponse = {
  schemaVersion: "community-discord-bridge/v1";
  artistId: string;
  bridge: CommunityDiscordBridge | null;
};

export type CommunityBenefitRuleStatus = "draft" | "active" | "paused" | "expired";

export type CommunityBenefitType =
  | "room_access"
  | "discount"
  | "early_access"
  | "fee_discount"
  | "drop_priority"
  | "ticket_priority"
  | "remix_eligibility";

export type CommunityBenefitRule = {
  id: string;
  artistId: string | null;
  title: string;
  description: string | null;
  benefitType: CommunityBenefitType | string;
  status: CommunityBenefitRuleStatus | string;
  eligibility: {
    type: string;
    label: string;
    scope?: string;
    campaignId?: string | null;
    minStatus?: string;
    sourceType?: string | null;
    scopeType?: string | null;
    policyCount?: number;
  };
  redemption: {
    singleUse: boolean;
    settlementType: string;
  };
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommunityBenefit = {
  id: string;
  title: string;
  description: string | null;
  benefitType: CommunityBenefitType | string;
  artistId: string | null;
  eligible: boolean;
  redeemable: boolean;
  redeemed: boolean;
  redemptionStatus: string | null;
  redeemedAt: string | null;
  reasons: string[];
  privacy: {
    proofDetails: "private" | string;
  };
};

export type CommunityBenefitsResponse = {
  schemaVersion: "community-benefits/v1";
  benefits: CommunityBenefit[];
  privacy: {
    proofDetails: "private" | string;
    walletAddressVisible: boolean;
    ownershipDisplayVisible: boolean;
  };
};

export type CommunityBenefitRedemptionResponse = {
  schemaVersion: "community-benefit-redemption/v1";
  idempotent: boolean;
  benefit: CommunityBenefit;
  redemption: {
    id: string;
    status: string;
    settlementType: string;
    settlementReference: string | null;
    redeemedAt: string | null;
  };
};

export type CommunityBenefitRuleInput = {
  title: string;
  description?: string;
  benefitType: CommunityBenefitType;
  status?: "draft" | "active";
  eligibilityPolicy: Record<string, unknown>;
  redemptionPolicy?: Record<string, unknown>;
  startsAt?: string | null;
  endsAt?: string | null;
};

export type CommunityBenefitRulesResponse = {
  schemaVersion: "community-benefit-rules/v1";
  artistId: string;
  rules: CommunityBenefitRule[];
};

export type CommunityBenefitRuleResponse = {
  schemaVersion: "community-benefit-rule/v1";
  artistId: string;
  rule: CommunityBenefitRule;
};

export type CommunityMessage = {
  id: string;
  roomId: string;
  // `authorId` is redacted to `null` for other listeners in privacy-scoped rooms
  // (e.g. cohort rooms); it is only present for the viewer's own messages there.
  authorId: string | null;
  // Server-provided display label for privacy-scoped rooms: "You" for the
  // viewer's own messages, "Cohort member" for redacted peers, otherwise null.
  // Optional so parallel message shapes (e.g. campaign rooms) stay assignable.
  authorLabel?: string | null;
  body: string | null;
  messageType: CommunityMessageType | string;
  status: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type CommunityMessagesResponse = {
  schemaVersion: "community-messages/v1";
  room: CommunityArtistRoom;
  messages: CommunityMessage[];
};
