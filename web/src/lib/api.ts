import type {
  ContentProvenanceState,
  HumanVerificationState,
  PlatformReviewState,
  RightsReviewState,
  RightsVerificationState,
} from "./verificationSemantics";
import {
  ApiRequestError,
  createApiRequest,
  formatApiErrorMessage,
  isApiStatusError,
} from "../shared/api/request";
import { invalidateStoredAuthSession } from "./authSession";
import { rememberDjAttribution } from "./discoveryAttribution";
import { withCurrentMyMixContext } from "./agentMyMix";
import type { BillingCurrency } from "./billingCurrency";
import type { RemixBeatRecipe } from "./remixBeat";
import type { RemixPartRole, RemixParts } from "./remixParts";
import type { RemixFxRecipe } from "./remixFx";
import type { RemixMashup } from "./remixMashup";
import type {
  CrateDto,
  CrateExportFormat,
  CrateExportManifest,
  CrateListEntry,
  CrateQuote,
  CreateCrateQuoteBody,
  CreateCrateRequestBody,
  CreateCrateResponse,
  GetCrateResponse,
  SettleCrateQuoteBody,
  SettleCrateQuoteResult,
  UpdateCrateBody,
  UpdateCrateWatchBody,
} from "./crates";
import type { RemixStructure, RemixStructureSegment } from "./remixStructure";

import type {
  APIFolder,
  APILibraryTrack,
  APIListing,
  APIPlaylist,
  AccountClosureChallenge,
  AccountClosureRequest,
  AccountClosureRequestResult,
  AccountStatusReason,
  AdminAccountStatus,
  AdminAgentSessionEvents,
  AdminAuditEventsPage,
  AdminAuditEventsQuery,
  AdminStepUpChallenge,
  AdminStepUpProof,
  AdminSupportRequest,
  AdminTakedownNotice,
  AdminUserDetail,
  AdminUsersOverview,
  AdminUsersPage,
  AdminUsersQuery,
  AgentConfig,
  AgentHistorySummary,
  AgentMixCoverage,
  AgentMixVocabulary,
  AgentNextPickResponse,
  AgentNextPreferences,
  AgentQualityDashboard,
  AgentRightNow,
  AgentSession,
  AgentSessionRequestParse,
  AgentSounds,
  AgentTransaction,
  AgentWalletStatus,
  AiDisclosure,
  AiDisclosureValidationIssue,
  AlbumLookupDetails,
  AlbumLookupMatch,
  AnalyticsConsentResponse,
  AnalyticsConsentUpdateResult,
  ArtistAnalyticsDashboard,
  ArtistClaim,
  ArtistClaimDecision,
  ArtistEnrichmentCandidate,
  ArtistEnrichmentSuggestions,
  ArtistFollowContext,
  ArtistFollowStatus,
  ArtistParticipationStatus,
  ArtistProfile,
  ArtistRemixConsent,
  ArtistSearchResult,
  ArtistSettingsResponse,
  ArtistSocialLinks,
  AttestationVoucher,
  AuthInviteStatus,
  BillingInterval,
  BillingReconciliationReport,
  BillingSubscriptionStatus,
  BroadcastNoticeInput,
  ClientTelemetryRefused,
  ClientTelemetryResponse,
  CommunityArtistRoom,
  CommunityArtistRoomsResponse,
  CommunityBenefitRedemptionResponse,
  CommunityBenefitRuleInput,
  CommunityBenefitRuleResponse,
  CommunityBenefitRulesResponse,
  CommunityBenefitsResponse,
  CommunityCohortDetailResponse,
  CommunityCohortGenerationResponse,
  CommunityCohortMembershipResponse,
  CommunityCohortQualityResponse,
  CommunityCohortRoomMembershipResponse,
  CommunityCohortRoomResponse,
  CommunityCohortSuggestionsResponse,
  CommunityDiscordAttempt,
  CommunityDiscordBridge,
  CommunityDiscordBridgeResponse,
  CommunityMembership,
  CommunityMessage,
  CommunityMessageType,
  CommunityMessagesResponse,
  CommunityModerationAction,
  CommunityModerationQueueResponse,
  CommunityModerationResolutionResponse,
  CommunityProfileResponse,
  CommunityProfileVisibility,
  CommunityVisibilitySettings,
  ConfirmedTasteEdit,
  ContactEmailState,
  ContractWithdrawalView,
  CreatedInvitation,
  CreatorTakedownNotice,
  CreditPackId,
  CreditPurchase,
  CreditRequest,
  CreditRequestStatusFilter,
  CuratorProfile,
  CuratorReportingPolicy,
  DiscoveryJournal,
  DropsBrowseOptions,
  DropsBrowseResponse,
  EnableAgentWalletResponse,
  EntitlementGrant,
  EntitlementGrantSource,
  FeaturedDrop,
  GenerationAnalytics,
  GenerationCreditBalance,
  GenerationListItem,
  GenerationStatusResponse,
  HomeFeedResponse,
  HumanVerificationStatus,
  IncomingRemixApproval,
  InvitationCheck,
  InvitationRole,
  InvitationSummary,
  ListeningLaneContextKey,
  ListeningMoment,
  ListeningRecent,
  ListeningStatsTag,
  ManagementGrant,
  ManagementRecoveryDecision,
  ManagementScope,
  ManagementTransfer,
  ManagementTransferRecovery,
  ManualTasteSignalAction,
  MyArtistClaim,
  MyManagement,
  MyManagementRecoveriesResponse,
  OfficialStemUploadResponse,
  OfficialStemWithdrawResponse,
  OwnAccountStatus,
  ParticipationAgreementText,
  ParticipationConsentChoices,
  PayoutEligibility,
  PendingArtistClaim,
  PendingManagementInvitations,
  PendingManagementRecoveriesResponse,
  PersonalDataExportResult,
  PlatformNoticeCategory,
  PlatformNoticeList,
  PlaybackCapability,
  PlaybackCompletedAnalyticsInput,
  PlaybackConfirmationMode,
  PlaybackDevice,
  PlaybackIntentCommand,
  PlaybackIntentOutcome,
  PlaybackIntentResolveResponse,
  PlaybackLifecycleAnalyticsInput,
  PlayerTrackActionsResponse,
  PlaylistVisibility,
  PopularityResponse,
  PopularityWindow,
  ProductAnalyticsInput,
  PublicCommunityProfileResponse,
  PublicPlaylistSummary,
  PublicPlaylistView,
  PunchlineCollectResult,
  PunchlineCollectibleItem,
  PunchlineDrop,
  PunchlineDropListResult,
  PunchlineDropMetrics,
  PunchlineEligibility,
  PunchlineMomentInput,
  PunchlineMomentQuote,
  PunchlineUnlockGrantItem,
  PunchlineUnlockReward,
  PurchaseConsentRecord,
  PurchaseConsentSurface,
  PurchaseConsentWording,
  RecentArtwork,
  RegistrationStatus,
  Release,
  ReleaseArtworkUrlOptions,
  ReleaseRightsUpgradeRequestStatus,
  ReleaseRightsUpgradeRequestedRoute,
  ReleaseWithdrawalState,
  RemixAiTarget,
  RemixAiTargetKind,
  RemixApproval,
  RemixApprovalStatus,
  RemixAutomation,
  RemixCommerce,
  RemixCues,
  RemixDjExportReason,
  RemixEligibilityResponse,
  RemixGenerationMetadata,
  RemixGridOverride,
  RemixMashupCandidate,
  RemixPartTakeStatus,
  RemixProjectApprovalState,
  RemixProjectAvailableStem,
  RemixProjectEntitlements,
  RemixProjectSource,
  RemixProjectStem,
  RemixSectionGrid,
  RemixStemsExportReason,
  RemixWatermarkDetection,
  RemixWatermarkDetectionList,
  RemixWatermarkEvidenceSubjectType,
  ResourceManagementAccess,
  RightsEvidenceBundleInput,
  RightsEvidenceBundleRecord,
  RightsEvidenceInput,
  RightsRouteReassessmentRecord,
  RightsRouteReassessmentTrigger,
  SavedPlaylistView,
  SentBroadcastNotice,
  ServiceStatus,
  SessionKeyPermissions,
  SongRecommendationsResponse,
  StemAnalysisResult,
  StemMintAuthorization,
  SubscriptionConsentWording,
  SuggestedMomentRange,
  SupportRequestInput,
  SupportRequestReceipt,
  SupportRequestStatus,
  TakedownNoticeInput,
  TakedownNoticeReceipt,
  TakedownStatus,
  TasteEditPreviewResponse,
  TasteMemoryResponse,
  TasteMemorySettings,
  TasteSignalControl,
  TopArtistItem,
  Track,
  TrackDescriptor,
  TrackDescriptorVocabulary,
  TrendingTrackItem,
  TrustedSourceArtistLinkRecord,
  TrustedSourceLinkRequestRecord,
  TrustedSourceTrustLevel,
  TrustedSourceType,
  UploadAllowance,
  UploadRightsRoute,
  UsagePlan,
  UsageSummary,
  WaitlistEntry,
  WalletRecord,
  WelcomeFundsClaim,
  WelcomeFundsStatus,
  WithdrawableContract,
  WithdrawalState,
} from "../shared/api/types";

export type * from "../shared/api/types";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export { ApiRequestError };

const PUBLIC_RELEASE_ROUTES = new Set([
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
]);

export function getReleaseArtworkUrl(
  releaseId: string,
  options?: ReleaseArtworkUrlOptions,
) {
  const revision = Number.isInteger(options?.artworkRevision) && (options?.artworkRevision ?? 0) > 0
    ? `/v${options?.artworkRevision}`
    : "";
  if (options?.ownerScoped) {
    return `${API_BASE}/catalog/me/releases/${releaseId}/artwork${revision}`;
  }
  return `${API_BASE}/catalog/releases/${releaseId}/artwork${revision}`;
}

export function getReleaseTrackStreamUrl(
  releaseId: string,
  trackId: string,
  options?: { ownerScoped?: boolean },
) {
  if (options?.ownerScoped) {
    return `${API_BASE}/catalog/me/releases/${releaseId}/tracks/${trackId}/stream`;
  }
  return `${API_BASE}/catalog/releases/${releaseId}/tracks/${trackId}/stream`;
}

export function getStemPreviewUrl(stemId: string) {
  return `${API_BASE}/catalog/stems/${stemId}/preview`;
}

type AuthVerifyResponse =
  | {
      accessToken: string;
      address?: string;
      signupFaucet?: {
        status: "sent";
        chainId: number;
        /** ETH for fees; absent when only test dollars were sent. */
        txHash?: `0x${string}`;
        amountEth?: string;
        /** Welcome test dollars (test USDC). */
        usdcTxHash?: `0x${string}`;
        amountUsdc?: string;
      };
    }
  | { status: "invalid_signature" | "invalid_nonce" | "error" | AuthInviteStatus; message?: string };

function isPublicReleaseRoute(route?: string | null) {
  return !route || PUBLIC_RELEASE_ROUTES.has(route);
}

async function getOwnerScopedArtworkObjectUrl(
  releaseId: string,
  token: string,
  artworkRevision?: number | null,
): Promise<string | undefined> {
  if (
    typeof window === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return undefined;
  }

  const response = await fetch(getReleaseArtworkUrl(releaseId, { ownerScoped: true, artworkRevision }), {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    return undefined;
  }

  const contentType =
    response.headers.get("Content-Type") || "application/octet-stream";
  const body = await response.arrayBuffer();
  return URL.createObjectURL(new Blob([body], { type: contentType }));
}

export async function getOwnerScopedTrackStreamObjectUrl(
  releaseId: string,
  trackId: string,
  token: string,
): Promise<string | undefined> {
  if (
    typeof window === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return undefined;
  }

  const response = await fetch(
    getReleaseTrackStreamUrl(releaseId, trackId, { ownerScoped: true }),
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!response.ok) {
    return undefined;
  }

  const contentType =
    response.headers.get("Content-Type") || "audio/mpeg";
  const body = await response.arrayBuffer();
  return URL.createObjectURL(new Blob([body], { type: contentType }));
}

const apiRequest = createApiRequest({
  baseUrl: API_BASE,
  // Late-bound so tests that mock the session module see their mock.
  onUnauthorized: () => invalidateStoredAuthSession(),
});

export async function fetchNonce(address: string) {
  return apiRequest<{ nonce: string }>(
    "/auth/nonce",
    { method: "POST", body: JSON.stringify({ address }) },
  );
}

export async function verifySignature(input: {
  address: string;
  message: string;
  signature: `0x${string}`;
  role?: string;
  authMode?: "login" | "register";
  chainId?: number;
  /** For local dev (chainId 31337): EOA that signed; backend verifies this and issues token for address */
  signerAddress?: string;
  /** P-256 public key X coordinate (hex) for off-chain verification */
  pubKeyX?: string;
  /** P-256 public key Y coordinate (hex) for off-chain verification */
  pubKeyY?: string;
  /** #2662: the invitation code a new account signs up with, in invitation mode. */
  inviteCode?: string;
}) {
  return apiRequest<AuthVerifyResponse>(
    "/auth/verify",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export async function fetchWallet(userId: string, token: string) {
  return apiRequest<WalletRecord>(`/wallet/${userId}`, {}, token);
}

export async function refreshWallet(userId: string, token: string) {
  return apiRequest<WalletRecord>(
    "/wallet/refresh",
    { method: "POST", body: JSON.stringify({ userId }) },
    token
  );
}

export async function setWalletProvider(
  userId: string,
  provider: "local" | "erc4337",
  token: string
) {
  return apiRequest<WalletRecord>(
    "/wallet/provider",
    { method: "POST", body: JSON.stringify({ userId, provider }) },
    token
  );
}

export async function deploySmartAccount(userId: string, token: string) {
  return apiRequest<WalletRecord>(
    "/wallet/deploy",
    { method: "POST", body: JSON.stringify({ userId }) },
    token
  );
}

export async function enableSmartAccount(token: string) {
  return apiRequest<WalletRecord>("/wallet/aa/enable", { method: "POST" }, token);
}

export async function refreshSmartAccount(token: string) {
  return apiRequest<WalletRecord>("/wallet/aa/refresh", { method: "POST" }, token);
}

export async function deploySmartAccountSelf(token: string) {
  return apiRequest<WalletRecord>("/wallet/aa/deploy", { method: "POST" }, token);
}

export async function getWelcomeFunds(token: string) {
  return apiRequest<WelcomeFundsStatus>("/welcome-funds", {}, token);
}

export async function claimWelcomeFunds(token: string) {
  return apiRequest<WelcomeFundsClaim>("/welcome-funds", { method: "POST" }, token);
}

export async function configurePaymaster(
  token: string,
  input: { sponsorMaxUsd: number; paymasterAddress: string }
) {
  return apiRequest<{ status: string }>("/wallet/paymaster", {
    method: "POST",
    body: JSON.stringify(input),
  }, token);
}

export async function getPaymasterStatus(token: string, userId?: string) {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  return apiRequest<{
    sponsorMaxUsd: number;
    paymasterAddress: string;
    spentUsd?: number;
  }>(`/wallet/paymaster${query}`, {}, token);
}

export async function resetPaymaster(token: string, userId: string) {
  return apiRequest<{ status: string }>(
    "/wallet/paymaster/reset",
    { method: "POST", body: JSON.stringify({ userId }) },
    token
  );
}

export function getAiDisclosureValidationIssue(
  disclosure: Pick<AiDisclosure, "level" | "facets">,
): AiDisclosureValidationIssue | null {
  if (disclosure.level === "undeclared") return "declaration_required";
  if (disclosure.level === "partly" && disclosure.facets.length === 0) {
    return "facets_required";
  }
  if (disclosure.level === "none" && disclosure.facets.length > 0) {
    return "facets_not_allowed";
  }
  return null;
}

export const TRACK_AUDIO_MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;
export const TRACK_AUDIO_SUPPORTED_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".flac",
  ".aif",
  ".aiff",
  ".m4a",
  ".aac",
  ".ogg",
] as const;
export const TRACK_AUDIO_FILE_ACCEPT = TRACK_AUDIO_SUPPORTED_EXTENSIONS.join(",");

export function getTrackAudioFileValidationError(file: Pick<File, "name" | "size">): string | null {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!TRACK_AUDIO_SUPPORTED_EXTENSIONS.includes(extension as (typeof TRACK_AUDIO_SUPPORTED_EXTENSIONS)[number])) {
    return "Choose an MP3, WAV, FLAC, AIFF, M4A, AAC, or OGG audio file.";
  }
  if (file.size > TRACK_AUDIO_MAX_FILE_SIZE_BYTES) {
    return "Audio files must be 100 MiB or smaller.";
  }
  return null;
}

export async function getArtistMe(token: string) {
  const isMockAuth = (typeof window !== "undefined" && localStorage.getItem("resonate.mock_auth") === "true") || process.env.NEXT_PUBLIC_MOCK_AUTH === "true";

  if (isMockAuth) {
    return {
      id: "test-artist-id",
      userId: "test-user",
      displayName: "Test Artist",
      payoutAddress: "0x742d35Cc6634C0532925a3b844Bc17e7595f1ea2c",
      remixConsent: "allowed" as const,
    };
  }
  return apiRequest<ArtistProfile | null>("/artists/me", { silentErrorCodes: [401] }, token);
}

/**
 * Typeahead lookup of existing artist profiles, used by the upload studio so
 * artists can reuse an existing profile instead of accidentally creating a
 * duplicate via a typo or casing/spacing difference. Degrades gracefully: on
 * any error (offline, unauthenticated, mock mode) it returns an empty list so
 * the field still works as a plain text input.
 */
export async function searchArtists(
  token: string | null | undefined,
  query: string,
  limit = 8,
): Promise<ArtistSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const params = new URLSearchParams({ q, limit: String(limit) });
    const results = await apiRequest<ArtistSearchResult[]>(
      `/artists/search?${params}`,
      { silentErrorCodes: [400, 401, 403] },
      token,
    );
    return Array.isArray(results) ? results : [];
  } catch {
    return [];
  }
}

/** Claim requests surface search failures so an outage cannot look like no matching artist. */
export async function searchArtistsForClaim(token: string, query: string, limit = 10): Promise<ArtistSearchResult[]> {
  const params = new URLSearchParams({ q: query.trim(), limit: String(limit) });
  const results = await apiRequest<ArtistSearchResult[]>(`/artists/search?${params}`, { cache: "no-store" }, token);
  return Array.isArray(results) ? results : [];
}

export async function getArtistSettings(token: string, artistId: string) {
  return apiRequest<ArtistSettingsResponse>(
    `/artists/${encodeURIComponent(artistId)}/settings`,
    { cache: "no-store", silentErrorCodes: [403, 404] },
    token,
  );
}

export async function updateArtistSettings(
  token: string,
  artistId: string,
  input: { remixConsent: ArtistRemixConsent },
) {
  return apiRequest<ArtistSettingsResponse>(
    `/artists/${encodeURIComponent(artistId)}/settings`,
    {
      method: "PATCH",
      body: JSON.stringify({ remixConsent: input.remixConsent }),
      silentErrorCodes: [403, 404],
    },
    token,
  );
}

export async function getParticipationAgreement() {
  return apiRequest<ParticipationAgreementText>("/participation/agreement", { cache: "no-store" });
}

export async function getArtistParticipation(token: string, artistId: string) {
  return apiRequest<ArtistParticipationStatus>(
    `/artists/${encodeURIComponent(artistId)}/participation`,
    { cache: "no-store", silentErrorCodes: [403, 404] },
    token,
  );
}

export async function acceptParticipationAgreement(
  token: string,
  artistId: string,
  input: { version: string; textHash: string; choices: ParticipationConsentChoices },
) {
  return apiRequest<ArtistParticipationStatus>(
    `/artists/${encodeURIComponent(artistId)}/participation/accept`,
    { method: "POST", body: JSON.stringify(input), silentErrorCodes: [409, 503] },
    token,
  );
}

export async function updateParticipationChoices(
  token: string,
  artistId: string,
  choices: Partial<ParticipationConsentChoices>,
) {
  return apiRequest<ArtistParticipationStatus>(
    `/artists/${encodeURIComponent(artistId)}/participation/choices`,
    { method: "PATCH", body: JSON.stringify(choices) },
    token,
  );
}

export async function getAdminArtistParticipation(token: string, artistId: string) {
  return apiRequest<ArtistParticipationStatus>(
    `/admin/artists/${encodeURIComponent(artistId)}/participation`,
    { cache: "no-store", silentErrorCodes: [404] },
    token,
  );
}

/** Crate Digger (#1963): build, list, read, shape and swap lines of a crate. */
export async function createCrateRequest(token: string, body: CreateCrateRequestBody) {
  return apiRequest<CreateCrateResponse>(
    "/crates/requests",
    { method: "POST", body: JSON.stringify(body), silentErrorCodes: [400, 403] },
    token,
  );
}

export async function listCrates(token: string) {
  return apiRequest<{ crates: CrateListEntry[] }>("/crates", { cache: "no-store" }, token);
}

export async function getCrate(token: string, crateId: string) {
  return apiRequest<GetCrateResponse>(
    `/crates/${encodeURIComponent(crateId)}`,
    { cache: "no-store", silentErrorCodes: [404] },
    token,
  );
}

/**
 * Add a track to a crate as a new line (#2032). The response is the same as
 * `getCrate`. Failures carry a `code`: `track_not_found` (404), `line_exists`
 * (409) and `crate_full` (409); see `crateErrorMessage`.
 */
export async function addCrateItem(token: string, crateId: string, trackId: string) {
  return apiRequest<GetCrateResponse>(
    `/crates/${encodeURIComponent(crateId)}/items`,
    {
      method: "POST",
      body: JSON.stringify({ trackId }),
      silentErrorCodes: [404, 409],
    },
    token,
  );
}

/**
 * Delete one of the DJ's crates: its lines, price quotes and receipts go with
 * it, while stems already bought stay owned. `404` means the crate is gone or
 * is not theirs; `409` carries the code `purchase_in_progress` while a purchase
 * from the crate is still settling (see `crateErrorMessage`).
 */
export async function deleteCrate(token: string, crateId: string): Promise<void> {
  await apiRequest<void>(
    `/crates/${encodeURIComponent(crateId)}`,
    { method: "DELETE", silentErrorCodes: [404, 409] },
    token,
  );
}

export async function updateCrate(token: string, crateId: string, body: UpdateCrateBody) {
  return apiRequest<{ crate: CrateDto }>(
    `/crates/${encodeURIComponent(crateId)}`,
    { method: "PATCH", body: JSON.stringify(body), silentErrorCodes: [400, 403, 404, 409] },
    token,
  );
}

/**
 * Turn watching on or off for a saved crate (#1967). Only the watch is sent:
 * the title and lines are left exactly as they are. `crate_not_saved` (409) and
 * `pro_required` (403) carry a `code`; see `crateErrorMessage`.
 */
export async function setCrateWatch(token: string, crateId: string, watch: UpdateCrateWatchBody) {
  return updateCrate(token, crateId, { watch });
}

export async function swapCrateLine(token: string, crateId: string, trackId: string) {
  return apiRequest<{ crate: CrateDto; swapped: boolean }>(
    `/crates/${encodeURIComponent(crateId)}/items/${encodeURIComponent(trackId)}/swap`,
    { method: "POST", silentErrorCodes: [404, 409] },
    token,
  );
}

/**
 * Crate quote (#1964): price the crate's lines from the chain for the DJ to
 * approve, read a quote, and report the transaction that bought it. Nothing is
 * bought by these calls. The expected failures (409 wallet and transaction
 * conflicts, 503 marketplace) carry a `code`; see `crateQuoteErrorMessage`.
 */
export async function createCrateQuote(
  token: string,
  crateId: string,
  body: CreateCrateQuoteBody,
) {
  return apiRequest<CrateQuote>(
    `/crates/${encodeURIComponent(crateId)}/quote`,
    { method: "POST", body: JSON.stringify(body), silentErrorCodes: [400, 404, 409, 503] },
    token,
  );
}

export async function getCrateQuote(token: string, crateId: string, quoteId: string) {
  return apiRequest<CrateQuote>(
    `/crates/${encodeURIComponent(crateId)}/quotes/${encodeURIComponent(quoteId)}`,
    { cache: "no-store", silentErrorCodes: [404] },
    token,
  );
}

/**
 * Reports the transaction of an approved quote. The backend answers 202 while
 * the transaction has no receipt yet; `apiRequest` hides the HTTP status, so it
 * is read back from the quote the same way the controller sets it: a quote that
 * is still `submitted` is a 202, every other state a 200.
 */
export async function settleCrateQuote(
  token: string,
  crateId: string,
  quoteId: string,
  body: SettleCrateQuoteBody,
): Promise<SettleCrateQuoteResult> {
  const quote = await apiRequest<CrateQuote>(
    `/crates/${encodeURIComponent(crateId)}/quotes/${encodeURIComponent(quoteId)}/settle`,
    { method: "POST", body: JSON.stringify(body), silentErrorCodes: [400, 404, 409, 503] },
    token,
  );
  return { status: quote.status === "submitted" ? 202 : 200, quote };
}

/**
 * Crate export (#1965): what exporting the crate would contain, the stems the
 * wallet owns with the names to save them under, the lines left out and why.
 * Needs no folder.
 */
export async function getCrateExportManifest(token: string, crateId: string) {
  return apiRequest<CrateExportManifest>(
    `/crates/${encodeURIComponent(crateId)}/export/manifest`,
    { cache: "no-store", silentErrorCodes: [403, 404, 409] },
    token,
  );
}

/**
 * Downloads the crate as a rekordbox XML or a Serato crate. `folder` is the
 * absolute path the DJ saved the stems in; the backend writes it into the file
 * and keeps nothing. It is sent in the POST body, never in the URL, because
 * proxies and load balancers log URLs and the folder can contain the DJ's
 * username. This does not go through `apiRequest` because that returns JSON (a
 * file is needed) and logs its calls; nothing here is logged. Errors carry the
 * backend's `code` like `apiRequest` errors.
 */
export async function downloadCrateExport(
  token: string,
  crateId: string,
  format: CrateExportFormat,
  folder: string,
): Promise<{ blob: Blob; contentDisposition: string | null }> {
  const response = await fetch(`${API_BASE}/crates/${encodeURIComponent(crateId)}/export`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ format, folder }),
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = await response.text();
    } catch {
      // ignore
    }
    if (response.status === 401) invalidateStoredAuthSession();
    let details: unknown;
    try {
      details = JSON.parse(detail);
    } catch {
      details = undefined;
    }
    throw new ApiRequestError(
      formatApiErrorMessage(response.status, response.statusText, detail),
      response.status,
      details,
    );
  }
  return {
    blob: await response.blob(),
    contentDisposition: response.headers.get("Content-Disposition"),
  };
}

/**
 * Downloads a stem the wallet owns through the licensed download path (the
 * same call the library page makes). The backend verifies the purchase; this
 * never grants a right.
 */
export async function downloadOwnedStem(
  token: string,
  stemId: string,
  walletAddress: string,
): Promise<Blob> {
  const response = await fetch("/api/encryption/download", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ stemId, walletAddress }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      response.status === 429
        ? "You are doing that a bit too quickly. Please wait a moment and try again."
        : text.trim() || "Download failed",
    );
  }
  return response.blob();
}

export async function getArtistAnalyticsDashboard(
  token: string,
  artistId: string,
  days = 30,
) {
  const search = new URLSearchParams({ days: String(days) });
  return apiRequest<ArtistAnalyticsDashboard>(
    `/analytics/artist/${encodeURIComponent(artistId)}/v1?${search.toString()}`,
    { cache: "no-store" },
    token,
  );
}

export async function getAgentQualityDashboard(
  token: string,
  days = 30,
) {
  const search = new URLSearchParams({ days: String(days) });
  return apiRequest<AgentQualityDashboard>(
    `/analytics/agent/quality?${search.toString()}`,
    { cache: "no-store" },
    token,
  );
}

export function isClientTelemetryRefused(
  response: ClientTelemetryResponse | null | undefined,
): response is ClientTelemetryRefused {
  return Boolean(response && (response as ClientTelemetryRefused).recorded === false);
}

export async function recordPlaybackCompleted(
  token: string,
  input: PlaybackCompletedAnalyticsInput,
) {
  return apiRequest<ClientTelemetryResponse>(
    "/analytics/playback/completed",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function recordPlaybackEvent(
  token: string,
  input: PlaybackLifecycleAnalyticsInput,
) {
  return apiRequest<ClientTelemetryResponse>(
    "/analytics/playback/event",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function getPlaybackCapabilities(token: string) {
  return apiRequest<{
    ownerUserId: string;
    capability: PlaybackCapability;
    activeDevices: PlaybackDevice[];
    available: boolean;
    policy: {
      accountlessPlayback: false;
      paymentOrLicensingAllowed: false;
      defaultConfirmationMode: PlaybackConfirmationMode;
      analyticsMarkersRequired: true;
    };
  }>("/sessions/playback/capabilities", { cache: "no-store" }, token);
}

export async function registerPlaybackDevice(
  token: string,
  input: Partial<Pick<PlaybackDevice, "deviceId" | "label" | "active" | "supports" | "currentTrackId" | "state">>,
) {
  return apiRequest<PlaybackDevice>(
    "/sessions/playback/device",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function resolvePlaybackIntent(
  token: string,
  input: {
    query?: string;
    constraints?: {
      maxTracks?: number;
      explicit?: boolean;
      source?: "resonate_catalog" | "library" | "purchased" | "preview";
      genres?: string[];
      mood?: string;
    };
    capabilityId?: string;
    initiator?: "listener" | "external_agent" | "ai_dj";
    sessionId?: string;
  },
) {
  return apiRequest<PlaybackIntentResolveResponse>(
    "/sessions/playback/resolve",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function queuePlaybackIntent(
  token: string,
  input: {
    trackIds: string[];
    deviceId?: string;
    sessionId?: string;
    capabilityId?: string;
    source?: "resonate_catalog" | "library" | "purchased" | "preview";
    initiator?: "listener" | "external_agent" | "ai_dj";
    agentOriginated?: boolean;
  },
) {
  return apiRequest<PlaybackIntentCommand>(
    "/sessions/playback/queue",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function playPlaybackIntent(
  token: string,
  input: Parameters<typeof queuePlaybackIntent>[1],
) {
  return apiRequest<PlaybackIntentCommand>(
    "/sessions/playback/play",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function confirmPlaybackCommand(
  token: string,
  commandId: string,
  input: {
    deviceId?: string;
    outcome: PlaybackIntentOutcome;
    status?: PlaybackIntentCommand["status"];
    currentTrackId?: string;
    reason?: string;
  },
) {
  return apiRequest<PlaybackIntentCommand>(
    `/sessions/playback/commands/${encodeURIComponent(commandId)}/confirm`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function getPlaybackIntentStatus(token: string, commandId?: string) {
  const search = commandId ? `?commandId=${encodeURIComponent(commandId)}` : "";
  return apiRequest<PlaybackIntentCommand | {
    ownerUserId: string;
    activeDevices: PlaybackDevice[];
    commands: PlaybackIntentCommand[];
  }>(`/sessions/playback/status${search}`, { cache: "no-store" }, token);
}

export async function recordProductAnalyticsEvent(
  token: string,
  input: ProductAnalyticsInput,
) {
  return apiRequest<ClientTelemetryResponse>(
    "/analytics/product/event",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function getAnalyticsConsent(token: string) {
  return apiRequest<AnalyticsConsentResponse>(
    "/analytics/consent",
    { cache: "no-store" },
    token,
  );
}

export async function updateAnalyticsConsent(
  token: string,
  input: { productAnalytics: boolean; policyVersion: string; consentTextVersion: string },
): Promise<AnalyticsConsentUpdateResult> {
  try {
    const decision = await apiRequest<AnalyticsConsentResponse>(
      "/analytics/consent",
      {
        method: "PUT",
        body: JSON.stringify(input),
        silentErrorCodes: [409],
      },
      token,
    );
    return { status: "recorded", decision };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409) {
      const details = error.details as
        | { error?: string; currentVersion?: string }
        | undefined;
      return {
        status: "policy_version_stale",
        currentVersion:
          typeof details?.currentVersion === "string" ? details.currentVersion : undefined,
      };
    }
    throw error;
  }
}

function personalDataExportFallbackFilename(now: Date = new Date()) {
  return `resonate-data-export-${now.toISOString().slice(0, 10)}.json`;
}

/** The server names the file; we only fall back when it did not. */
function filenameFromContentDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  const value = match?.[1]?.trim();
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function requestPersonalDataExport(
  token: string,
): Promise<PersonalDataExportResult> {
  const response = await fetch(`${API_BASE}/privacy/export`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (response.status === 429) {
    return { status: "rate_limited" };
  }

  if (!response.ok) {
    let errorDetail = "";
    try {
      errorDetail = await response.text();
    } catch {
      // ignore
    }
    if (response.status === 401) {
      invalidateStoredAuthSession();
    }
    let details: unknown;
    try {
      details = JSON.parse(errorDetail);
    } catch {
      details = undefined;
    }
    throw new ApiRequestError(
      formatApiErrorMessage(response.status, response.statusText, errorDetail),
      response.status,
      details,
    );
  }

  return {
    status: "ready",
    blob: await response.blob(),
    filename:
      filenameFromContentDisposition(response.headers.get("Content-Disposition")) ??
      personalDataExportFallbackFilename(),
  };
}

/**
 * Hand an already-fetched file to the browser's own download.
 *
 * The object URL pins the whole body in memory, so it is released once the
 * click has been dispatched — on a turn of the event loop rather than
 * synchronously, because revoking in the same tick can cancel the download
 * the click just started.
 */
export function saveBlobAsDownload(blob: Blob, filename: string): boolean {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  return true;
}

export async function requestAccountClosureChallenge(token: string) {
  return apiRequest<AccountClosureChallenge>(
    "/privacy/account/closure/challenge",
    { method: "POST" },
    token,
  );
}

/**
 * The closure routes answer with `{ request, windowDays }`, and the request is
 * null when nothing is pending. Both the envelope and a bare request object are
 * accepted here so one shape landing on the other side of a deploy cannot make
 * a pending deletion silently invisible — which, on this feature, is the one
 * failure nobody would notice until the account was gone.
 */
function unwrapAccountClosure(payload: unknown): AccountClosureRequest | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate =
    "request" in (payload as Record<string, unknown>)
      ? (payload as { request?: unknown }).request
      : payload;
  if (!candidate || typeof candidate !== "object") return null;
  return typeof (candidate as AccountClosureRequest).dueAt === "string"
    ? (candidate as AccountClosureRequest)
    : null;
}

/**
 * Deliberately not routed through `apiRequest`.
 *
 * The server answers a refused step-up signature with 400, because the bearer
 * token was valid — the request reached the signature check only by passing the
 * auth guard. But `apiRequest` clears the stored session on any 401, so if that
 * status ever drifted back, a rejected signature would sign a person out in the
 * middle of deleting their account. A failed step-up must cost them a retry,
 * not their session, and that guarantee should not depend on a status code
 * staying put in another codebase. Hence the direct `fetch`, and hence 401 is
 * still treated as a rejected signature below rather than as a dead session.
 */
export async function requestAccountClosure(
  token: string,
  input: { address: string; signature: string; reason?: string },
): Promise<AccountClosureRequestResult> {
  const response = await fetch(`${API_BASE}/privacy/account/closure`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });

  if (response.status === 403) {
    return { status: "wrong_account" };
  }

  // 400 (nothing usable was sent) and 401 (it did not verify, or the challenge
  // was already spent) are the same sentence to a person: that did not work,
  // try again.
  if (response.status === 400 || response.status === 401) {
    return { status: "signature_rejected" };
  }

  const body = await readResponseBody(response);

  if (!response.ok) {
    throw new ApiRequestError(
      formatApiErrorMessage(response.status, response.statusText, body.text),
      response.status,
      body.json,
    );
  }

  const request = unwrapAccountClosure(body.json);
  if (!request) {
    // Reporting success without a due date would leave someone believing a
    // deletion is scheduled with no way to see or stop it.
    throw new ApiRequestError(
      "The server did not say when the deletion would run.",
      response.status,
      body.json,
    );
  }

  return { status: "scheduled", request };
}

async function readResponseBody(response: Response): Promise<{ text: string; json: unknown }> {
  let text = "";
  try {
    text = await response.text();
  } catch {
    // ignore
  }
  try {
    return { text, json: text ? JSON.parse(text) : null };
  } catch {
    return { text, json: null };
  }
}

/** The pending deletion, or `null` when nothing is scheduled. */
export async function getAccountClosure(token: string): Promise<AccountClosureRequest | null> {
  return unwrapAccountClosure(
    await apiRequest<unknown>("/privacy/account/closure", { cache: "no-store" }, token),
  );
}

/** Stop a scheduled deletion. No signature: cancelling is the safe direction. */
export async function cancelAccountClosure(token: string) {
  await apiRequest<unknown>("/privacy/account/closure", { method: "DELETE" }, token);
}

export type TrustTier = {
  artistId: string;
  tier: string;
  economicTier?: string;
  stakeAmountWei: string;
  stakeAmountUsd?: string;
  tierStakeAmountWei?: string;
  tierStakeAmountUsd?: string;
  protocolMinimumStakeAmountWei?: string;
  protocolMinimumStakeAmountUsd?: string;
  policySource?: "contract" | "fallback";
  escrowDays: number;
  maxPriceMultiplier: number;
  maxListingPriceWei: string | null;
  maxListingPriceUsd?: string | null;
  maxListingPriceUncapped: boolean;
  /** True when publishing takes no deposit at all on this deployment (#2659). */
  depositWaived?: boolean;
  /** An operator lifted the upload limits for this artist (#2659). */
  uploadLimitsLifted?: boolean;
  totalUploads: number;
  cleanHistory: number;
  disputesLost: number;
  humanVerificationStatus?: HumanVerificationState;
  humanVerifiedAt?: string | null;
  platformReviewStatus?: PlatformReviewState;
};

export type ReleaseContentProtectionData = {
  tokenId?: string | null;
  staked: boolean;
  attested: boolean;
  /** Base units of `stakeAssetSymbol` (e.g. 5000000 for 5 USDC, wei for ETH). */
  stakeAmount: string;
  /** Asset the stake was paid in; ETH/18 when no stake is recorded yet. */
  stakeAssetSymbol?: string;
  stakeAssetDecimals?: number;
  stakeAssetToken?: string;
  /** Canonical USD value of the stake (or of the policy requirement when unstaked). */
  stakeAmountUsd?: string | null;
  depositedAt: string;
  active: boolean;
  escrowDays: number;
  /** Publishing needs no deposit right now (#2659), so "not staked" is expected. */
  depositWaived?: boolean;
  trustTier: string;
  economicTrustTier?: string;
  humanVerificationStatus?: HumanVerificationState;
  humanVerifiedAt?: string | null;
  platformReviewStatus?: PlatformReviewState;
  attestedAt: string;
  provenanceStatus?: ContentProvenanceState;
  rightsReviewState?: RightsReviewState;
  rightsVerificationStatus?: RightsVerificationState;
  rightsUpgradeRequestStatus?: ReleaseRightsUpgradeRequestStatus | null;
  rightsUpgradeRequestedRoute?: "STANDARD_ESCROW" | "TRUSTED_FAST_PATH" | null;
  rightsUpgradeDecisionReason?: string | null;
  rightsUpgradeReviewedAt?: string | null;
};

export type ReleaseRightsUpgradeRequestRecord = {
  id: string;
  releaseId: string;
  artistId: string;
  requestedByAddress: string;
  status: ReleaseRightsUpgradeRequestStatus;
  derivedRightsReviewState?: RightsReviewState | null;
  derivedRightsVerificationStatus?: RightsVerificationState | null;
  requestedRoute: ReleaseRightsUpgradeRequestedRoute;
  currentRouteAtSubmission?: string | null;
  summary?: string | null;
  decisionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  release?: {
    id: string;
    title: string;
    rightsRoute?: string | null;
    rightsFlags?: string[] | null;
    rightsReason?: string | null;
    artist?: {
      id: string;
      userId: string;
      displayName: string;
    } | null;
  } | null;
  evidenceBundles?: RightsEvidenceBundleRecord[];
};

export async function getMyUploadLimits(token: string) {
  return apiRequest<UploadAllowance>("/api/trust/me/upload-limits", {}, token);
}

/** Operator: lift or restore one artist's upload limits (#2659). */
export async function setArtistUploadLimitsLifted(artistId: string, lifted: boolean, token: string) {
  return apiRequest<{ artistId: string; liftedAt: string | null }>(
    `/api/trust/${encodeURIComponent(artistId)}/upload-limits`,
    { method: "POST", body: JSON.stringify({ lifted }) },
    token,
  );
}

export async function getTrustTier(artistId: string, token: string) {
  return apiRequest<TrustTier>(`/api/trust/${artistId}`, { silentErrorCodes: [404] }, token);
}

export async function getArtistPublic(artistId: string) {
  const artist = await apiRequest<ArtistProfile>(`/artists/${artistId}`, {});
  // Profile images can be API-relative paths (e.g. a Shows visual); an
  // unresolved path would load from the web origin and 404.
  return artist ? { ...artist, imageUrl: resolveApiAssetUrl(artist.imageUrl ?? null) } : artist;
}

export async function getArtistFollowStatus(artistId: string, token: string) {
  return apiRequest<ArtistFollowStatus>(
    `/artists/${encodeURIComponent(artistId)}/follow`,
    {},
    token,
  );
}

export async function followArtist(
  artistId: string,
  token: string,
  context: ArtistFollowContext = {},
) {
  return apiRequest<ArtistFollowStatus>(
    `/artists/${encodeURIComponent(artistId)}/follow`,
    { method: "PUT", body: JSON.stringify(context) },
    token,
  );
}

export async function unfollowArtist(artistId: string, token: string) {
  return apiRequest<ArtistFollowStatus>(
    `/artists/${encodeURIComponent(artistId)}/follow`,
    { method: "DELETE" },
    token,
  );
}

export async function createArtist(
  token: string,
  input: { displayName: string; payoutAddress: string }
) {
  return apiRequest<ArtistProfile>(
    "/artists",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

/** Owner-scoped artist profile edit (#1419): image, bio, website, social links. */
export async function updateArtistProfile(
  token: string,
  artistId: string,
  input: {
    imageUrl?: string;
    summary?: string;
    website?: string;
    socialLinks?: ArtistSocialLinks;
  }
) {
  return apiRequest<ArtistProfile>(
    `/artists/${artistId}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token
  );
}

export function getArtistEnrichmentCandidates(token: string, artistId: string) {
  return apiRequest<ArtistEnrichmentCandidate[]>(
    `/artists/${encodeURIComponent(artistId)}/enrichment/candidates`,
    { cache: "no-store" },
    token,
  );
}

export function getArtistEnrichmentSuggestions(token: string, artistId: string, candidateId: string) {
  return apiRequest<ArtistEnrichmentSuggestions>(
    `/artists/${encodeURIComponent(artistId)}/enrichment/suggestions`,
    { method: "POST", body: JSON.stringify({ candidateId }) },
    token,
  );
}

export async function listMyArtistClaims(token: string) {
  return apiRequest<MyArtistClaim[]>("/artists/claims/me", { cache: "no-store" }, token);
}

export async function getMyArtistClaim(token: string, artistId: string) {
  return apiRequest<ArtistClaim | null>(
    `/artists/${encodeURIComponent(artistId)}/claims/me`,
    {},
    token,
  );
}

export async function submitArtistClaim(token: string, artistId: string, evidence: string) {
  return apiRequest<ArtistClaim>(
    `/artists/${encodeURIComponent(artistId)}/claims`,
    { method: "POST", body: JSON.stringify({ evidence }) },
    token,
  );
}

export function getPendingArtistClaims(token: string) {
  return apiRequest<PendingArtistClaim[]>(
    "/artists/claims/pending",
    { cache: "no-store" },
    token,
  );
}

export function reviewArtistClaim(
  token: string,
  claimId: string,
  input: { decision: ArtistClaimDecision; note: string },
) {
  return apiRequest<unknown>(
    `/artists/claims/${encodeURIComponent(claimId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  ).then(() => undefined);
}

export async function getCuratorProfile(address: string) {
  return apiRequest<CuratorProfile>(`/metadata/curators/${address.toLowerCase()}`);
}

export async function getCuratorLeaderboard(limit = 20) {
  return apiRequest<CuratorProfile[]>(`/metadata/curators/leaderboard?limit=${limit}`);
}

export async function getCuratorReportingPolicy(address: string) {
  return apiRequest<CuratorReportingPolicy>(`/metadata/curators/${address.toLowerCase()}/reporting-policy`);
}

export async function getHumanVerificationStatus(address: string) {
  return apiRequest<HumanVerificationStatus>(`/metadata/curators/${address.toLowerCase()}/verification`);
}

export async function getReleaseContentProtectionStatus(releaseId: string) {
  const response = await fetch(`${API_BASE}/metadata/content-protection/release/${releaseId}`, {
    cache: "no-store",
    headers: { "Cache-Control": "no-cache" },
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${detail || response.statusText}`);
  }
  return response.json() as Promise<ReleaseContentProtectionData>;
}

export async function submitHumanVerification(
  address: string,
  input: { provider?: string; proof?: string },
) {
  return apiRequest<CuratorProfile>(`/metadata/curators/${address.toLowerCase()}/verification`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function submitRightsEvidenceBundle(
  input: RightsEvidenceBundleInput,
  token: string,
) {
  return apiRequest<RightsEvidenceBundleRecord>("/metadata/evidence/bundles", {
    method: "POST",
    body: JSON.stringify(input),
  }, token);
}

export async function createRightsRouteReassessment(
  releaseId: string,
  input: {
    trigger?: RightsRouteReassessmentTrigger;
    reason?: string;
    recommendedRoute?: UploadRightsRoute;
    evidenceSubjectType?: string;
    evidenceSubjectId?: string;
    trustedSourceLinkId?: string;
    rightsUpgradeRequestId?: string;
    flags?: string[];
  },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord>(
    `/metadata/rights-reassessments/releases/${releaseId}`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function sampleRightsRouteAudits(
  input: { limit?: number; reason?: string },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord[]>(
    "/metadata/rights-reassessments/audit-sample",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function listPendingRightsRouteReassessments(
  token: string,
  limit = 20,
) {
  return apiRequest<RightsRouteReassessmentRecord[]>(
    `/metadata/rights-reassessments/pending?limit=${limit}`,
    {},
    token,
  );
}

export async function listReleaseRightsRouteReassessmentHistory(
  releaseId: string,
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord[]>(
    `/metadata/rights-reassessments/releases/${releaseId}`,
    {},
    token,
  );
}

export async function reviewRightsRouteReassessment(
  reassessmentId: string,
  input: {
    action: "apply_route" | "confirm_current" | "dismiss";
    nextRoute?: UploadRightsRoute;
    reason?: string;
  },
  token: string,
) {
  return apiRequest<RightsRouteReassessmentRecord>(
    `/metadata/rights-reassessments/${reassessmentId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function submitTrustedSourceLinkRequest(
  input: {
    requestedSourceType: TrustedSourceType;
    sourceName: string;
    sourceKey?: string;
    requestedTrustLevel?: TrustedSourceTrustLevel;
    proofSummary: string;
    domain?: string;
    feedUrl?: string;
    traceability?: Record<string, unknown>;
    evidences?: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<TrustedSourceLinkRequestRecord>(
    "/metadata/trusted-sources/link-requests",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function listMyTrustedSourceLinkRequests(token: string) {
  return apiRequest<TrustedSourceLinkRequestRecord[]>(
    "/metadata/trusted-sources/link-requests/me",
    {},
    token,
  );
}

export async function listMyTrustedSourceLinks(token: string) {
  return apiRequest<TrustedSourceArtistLinkRecord[]>(
    "/metadata/trusted-sources/links/me",
    {},
    token,
  );
}

export async function listPendingTrustedSourceLinkRequests(
  token: string,
  limit = 20,
) {
  return apiRequest<TrustedSourceLinkRequestRecord[]>(
    `/metadata/trusted-sources/link-requests/pending?limit=${limit}`,
    {},
    token,
  );
}

export async function reviewTrustedSourceLinkRequest(
  requestId: string,
  input: {
    action: "under_review" | "approve" | "deny";
    decisionReason?: string;
    trustLevel?: TrustedSourceTrustLevel;
    reviewState?: "active" | "suspended" | "revoked";
  },
  token: string,
) {
  return apiRequest<TrustedSourceLinkRequestRecord>(
    `/metadata/trusted-sources/link-requests/${requestId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function revokeTrustedSourceArtistLink(
  linkId: string,
  input: { reason?: string },
  token: string,
) {
  return apiRequest<TrustedSourceArtistLinkRecord>(
    `/metadata/trusted-sources/links/${linkId}/revoke`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function getLatestReleaseRightsUpgradeRequest(
  releaseId: string,
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord | null>(
    `/metadata/release-rights/releases/${releaseId}`,
    {},
    token,
  );
}

/**
 * Explainable allow/deny for creating a Punchline Drop from a track. JWT
 * required; the create/publish APIs re-run the same gate server-side.
 */
export async function checkPunchlineEligibility(
  trackId: string,
  token: string,
) {
  return apiRequest<PunchlineEligibility>(
    `/punchline/eligibility?trackId=${encodeURIComponent(trackId)}`,
    {},
    token,
  );
}

/** Public, server-renderable Drops gallery feed. */
export async function fetchDropsBrowse(
  options: DropsBrowseOptions = {},
): Promise<DropsBrowseResponse> {
  const query = new URLSearchParams();
  if (options.page !== undefined) query.set("page", String(options.page));
  if (options.limit !== undefined) query.set("limit", String(options.limit));
  if (options.kind) query.set("kind", options.kind);
  if (options.genre) query.set("genre", options.genre);
  if (options.price) query.set("price", options.price);
  if (options.availability) query.set("availability", options.availability);

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return apiRequest<DropsBrowseResponse>(`/punchline/drops${suffix}`, {
    cache: "no-store",
  });
}

/** Momentum-ranked published drops for the Home shelf (#1479). Public. */
export async function fetchFeaturedDrops(limit = 6): Promise<{ items: FeaturedDrop[] }> {
  return apiRequest<{ items: FeaturedDrop[] }>(
    `/punchline/featured?limit=${encodeURIComponent(String(limit))}`,
    {},
  );
}

/** Create a draft drop on an owned, eligible track. */
export async function createPunchlineDraft(
  input: { trackId: string; title?: string | null; description?: string | null },
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    "/punchline/drops",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Update a draft drop's title/description. */
export async function updatePunchlineDraft(
  dropId: string,
  input: { title?: string | null; description?: string | null },
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Add a collectible moment to a draft drop. Returns the full updated drop. */
export async function addPunchlineMoment(
  dropId: string,
  input: PunchlineMomentInput,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Edit a moment on a draft drop. Omitted fields keep their stored value. */
export async function updatePunchlineMoment(
  dropId: string,
  momentId: string,
  input: Partial<PunchlineMomentInput>,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments/${encodeURIComponent(momentId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Remove a moment from a draft drop. Returns the full updated drop. */
export async function removePunchlineMoment(
  dropId: string,
  momentId: string,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments/${encodeURIComponent(momentId)}`,
    { method: "DELETE" },
    token,
  );
}

/** Publish a draft: re-gate, extract each clip, persist, emit the event. */
export async function publishPunchlineDrop(dropId: string, token: string) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/publish`,
    { method: "POST" },
    token,
  );
}

/** Drop detail. Published drops are public; drafts only for the owner. */
export async function getPunchlineDrop(dropId: string, token?: string | null) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}`,
    {},
    token,
  );
}

/** The caller's own drops (any status) on a track — the builder resume feed. */
export async function listMyPunchlineTrackDrops(trackId: string, token: string) {
  return apiRequest<PunchlineDropListResult>(
    `/punchline/me/track-drops?trackId=${encodeURIComponent(trackId)}`,
    {},
    token,
  );
}

/** Public list of published drops for a track. */
export async function listTrackPunchlineDrops(trackId: string) {
  return apiRequest<PunchlineDropListResult>(
    `/punchline/tracks/${encodeURIComponent(trackId)}/drops`,
  );
}

/**
 * Collect one edition of a published moment. Free moments grant immediately;
 * paid moments currently return the `payment_rail_pending` denial (#1462).
 */
export async function collectPunchlineMoment(
  momentId: string,
  token: string,
  collectorWallet?: string | null,
) {
  return apiRequest<PunchlineCollectResult>(
    `/punchline/moments/${encodeURIComponent(momentId)}/collect`,
    {
      method: "POST",
      body: JSON.stringify({ collectorWallet: collectorWallet ?? null }),
    },
    token,
  );
}

/**
 * Fetch the x402 quote for a priced moment. Public (no auth). Throws an
 * ApiError carrying the backend `{ code }` for free / sold-out / not-published.
 */
export async function fetchPunchlineMomentQuote(momentId: string) {
  return apiRequest<PunchlineMomentQuote>(
    `/punchline/moments/${encodeURIComponent(momentId)}/collect/quote`,
  );
}

/**
 * Paid collect (#1462): the passkey wallet already sent USDC; this verifies the
 * on-chain payment and grants the edition. Idempotent on txHash. Errors carry a
 * `{ code }` (payment_verification_failed, paid_but_unfulfilled, …).
 */
export async function collectPunchlineMomentWithSmartAccount(
  momentId: string,
  body: { txHash: string; payer: string; collectorWallet?: string | null },
  token: string,
) {
  return apiRequest<PunchlineCollectResult>(
    `/punchline/moments/${encodeURIComponent(momentId)}/collect/smart-account`,
    { method: "POST", body: JSON.stringify(body) },
    token,
  );
}

/** The caller's owned collectibles — the inventory read (#485/#487). */
export async function listMyPunchlineCollectibles(token: string) {
  return apiRequest<{
    items: PunchlineCollectibleItem[];
    meta: { count: number };
  }>(`/punchline/me/collectibles`, {}, token);
}

/** Suggested ranges for a new moment on an owned drop, per source layer (#1476 slice 3). */
export async function getPunchlineSuggestedRanges(dropId: string, sourceLayer: string, token: string) {
  const query = new URLSearchParams({ sourceLayer });
  return apiRequest<{ sourceLayer: string; tempoBpm: number | null; ranges: SuggestedMomentRange[] }>(
    `/punchline/drops/${encodeURIComponent(dropId)}/suggested-ranges?${query.toString()}`,
    {},
    token,
  );
}

/** Configure (create/replace) a draft drop's complete-set bonus (#488). */
export async function setPunchlineDropUnlock(
  dropId: string,
  input: { startMs: number; endMs: number; message?: string | null },
  token: string,
) {
  return apiRequest<{
    id: string;
    unlockType: string;
    reward: PunchlineUnlockReward | null;
    grantedCount: number;
  } | null>(
    `/punchline/drops/${encodeURIComponent(dropId)}/unlock`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/** Remove a draft drop's complete-set bonus. */
export async function removePunchlineDropUnlock(dropId: string, token: string) {
  return apiRequest<{ removed: boolean }>(
    `/punchline/drops/${encodeURIComponent(dropId)}/unlock`,
    { method: "DELETE" },
    token,
  );
}

/** Owner-only funnel metrics for a drop (#489). */
export async function getPunchlineDropMetrics(dropId: string, token: string) {
  return apiRequest<PunchlineDropMetrics>(
    `/punchline/me/drops/${encodeURIComponent(dropId)}/metrics`,
    {},
    token,
  );
}

/** The caller's granted set rewards, revealed (#488). */
export async function listMyPunchlineUnlocks(token: string) {
  return apiRequest<{
    items: PunchlineUnlockGrantItem[];
    meta: { count: number };
  }>(`/punchline/me/unlocks`, {}, token);
}

export async function submitReleaseRightsUpgradeRequest(
  releaseId: string,
  input: {
    summary: string;
    requestedRoute?: ReleaseRightsUpgradeRequestedRoute;
    evidences: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord>(
    `/metadata/release-rights/releases/${releaseId}/request`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function listPendingReleaseRightsUpgradeRequests(
  token: string,
  limit = 20,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord[]>(
    `/metadata/release-rights/requests/pending?limit=${limit}`,
    {},
    token,
  );
}

export async function getReleaseRightsUpgradeRequestById(
  requestId: string,
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord>(
    `/metadata/release-rights/requests/${requestId}`,
    {},
    token,
  );
}

export async function reviewReleaseRightsUpgradeRequest(
  requestId: string,
  input: {
    action: ReleaseRightsUpgradeRequestStatus;
    decisionReason?: string;
    note?: string;
    evidences?: RightsEvidenceInput[];
  },
  token: string,
) {
  return apiRequest<ReleaseRightsUpgradeRequestRecord>(
    `/metadata/release-rights/requests/${requestId}/review`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
    token,
  );
}

export async function createRelease(
  token: string,
  input: {
    title: string;
    type?: string;
    primaryArtist?: string;
    featuredArtists?: string[];
    artistCredits?: Array<{
      artistId?: string | null;
      displayName?: string | null;
      role: string;
      sortOrder?: number;
    }>;
    genre?: string;
    moods?: string[];
    label?: string;
    releaseDate?: string;
    explicit?: boolean;
    tracks?: Array<{ title: string; position: number; explicit?: boolean }>;
  }
) {
  return apiRequest<Release>(
    "/catalog",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function getRelease(releaseId: string, token?: string | null) {
  let release: Release | null = null;
  let usedOwnerScopedEndpoint = false;

  if (token) {
    try {
      release = await apiRequest<Release>(
        `/catalog/me/releases/${releaseId}`,
        {},
        token,
      );
      usedOwnerScopedEndpoint = !!release;
    } catch (error) {
      if (!isApiStatusError(error, [401, 403, 404])) {
        throw error;
      }
    }
  }

  if (!release) {
    release = await apiRequest<Release>(`/catalog/releases/${releaseId}`, {}, token);
  }

  if (release && release.artworkMimeType) {
    if (
      token &&
      usedOwnerScopedEndpoint &&
      !isPublicReleaseRoute(release.rightsRoute)
    ) {
      release.artworkUrl =
        (await getOwnerScopedArtworkObjectUrl(release.id, token, release.artworkRevision)) ||
        undefined;
    } else {
      release.artworkUrl = getReleaseArtworkUrl(release.id, {
        artworkRevision: release.artworkRevision,
      });
    }
  }
  return release;
}

export async function waitForReleaseAvailability(
  releaseId: string,
  options: {
    token?: string | null;
    timeoutMs?: number;
    intervalMs?: number;
  } = {}
) {
  const timeoutMs = options.timeoutMs ?? 10000;
  const intervalMs = options.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastError: Error | null = null;

  while (Date.now() < deadline) {
    try {
      return await getRelease(releaseId, options.token);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("API 404:")) {
        throw error;
      }
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  throw lastError ?? new Error(`Release ${releaseId} is not available yet`);
}

export async function getTrack(trackId: string, token?: string | null) {
  const track = await apiRequest<Track>(`/catalog/tracks/${trackId}`, {}, token);
  if (track && track.release && track.release.artworkMimeType) {
    track.release.artworkUrl = getReleaseArtworkUrl(track.release.id, {
      artworkRevision: track.release.artworkRevision,
    });
  }
  return track;
}

export async function getPlayerTrackActions(
  trackId: string,
  input: { reasons?: string[] } = {},
  token?: string | null,
) {
  const params = new URLSearchParams();
  for (const reason of input.reasons ?? []) {
    if (reason.trim()) params.append("reason", reason.trim());
  }
  const query = params.toString();
  return apiRequest<PlayerTrackActionsResponse>(
    `/catalog/tracks/${encodeURIComponent(trackId)}/actions${query ? `?${query}` : ""}`,
    {},
    token,
  );
}

export async function listArtistReleases(artistId: string, token?: string | null) {
  const releases = await apiRequest<Release[]>(`/catalog/artist/${artistId}`, {}, token);
  return releases.map(r => ({
    ...r,
    artworkUrl: r.artworkMimeType
      ? getReleaseArtworkUrl(r.id, { artworkRevision: r.artworkRevision })
      : null
  }));
}

export async function listMyReleases(token: string) {
  const releases = await apiRequest<Release[]>("/catalog/me", {}, token);
  return releases.map(r => ({
    ...r,
    artworkUrl: r.artworkMimeType
      ? getReleaseArtworkUrl(r.id, { artworkRevision: r.artworkRevision })
      : null
  }));
}

export async function listPublishedReleases(limit = 20, primaryArtist?: string) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (primaryArtist) params.set('primaryArtist', primaryArtist);
  const releases = await apiRequest<Release[]>(`/catalog/published?${params}`, {});
  return releases.map(r => ({
    ...r,
    artworkUrl: r.artworkMimeType
      ? getReleaseArtworkUrl(r.id, { artworkRevision: r.artworkRevision })
      : null
  }));
}

/** Engagement-ranked trending tracks (empty items = not enough listening data yet). */
export async function fetchTrendingTracks(options?: {
  window?: PopularityWindow;
  genre?: string;
  limit?: number;
}): Promise<PopularityResponse<TrendingTrackItem>> {
  const params = new URLSearchParams();
  if (options?.window) params.set("window", options.window);
  if (options?.genre) params.set("genre", options.genre);
  if (options?.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  return apiRequest<PopularityResponse<TrendingTrackItem>>(
    `/catalog/trending${query ? `?${query}` : ""}`,
    {},
  );
}

/** Engagement-ranked top artists (empty items = not enough listening data yet). */
export async function fetchTopArtists(options?: {
  window?: PopularityWindow;
  genre?: string;
  limit?: number;
}): Promise<PopularityResponse<TopArtistItem>> {
  const params = new URLSearchParams();
  if (options?.window) params.set("window", options.window);
  if (options?.genre) params.set("genre", options.genre);
  if (options?.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  const response = await apiRequest<PopularityResponse<TopArtistItem>>(
    `/catalog/top-artists${query ? `?${query}` : ""}`,
    {},
  );
  return {
    ...response,
    items: response.items.map(mapTopArtistItem),
  };
}

/** Resolve backend-served artist portraits without treating relative paths as frontend assets. */
export function resolveApiAssetUrl(value: string | null): string | null {
  const candidate = value?.trim();
  if (!candidate) return null;

  try {
    const url = new URL(candidate, `${API_BASE.replace(/\/$/, "")}/`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function mapTopArtistItem(item: TopArtistItem): TopArtistItem {
  return {
    ...item,
    imageUrl: resolveApiAssetUrl(item.imageUrl),
  };
}

type PublicPlaylistSummaryResponse = Omit<PublicPlaylistSummary, "coverArtworkUrls"> & {
  coverArtworkPaths?: string[];
};

/** Resolve the backend's relative catalog artwork paths into absolute, renderable URLs. */
export function mapPublicPlaylistSummary(item: PublicPlaylistSummaryResponse): PublicPlaylistSummary {
  const { coverArtworkPaths, ...rest } = item;
  return {
    ...rest,
    coverArtworkUrls: (coverArtworkPaths ?? []).map((path) => `${API_BASE}${path}`),
  };
}

/** Public playlists for the global catalog / home discovery surfaces (no auth required). */
export async function listPublicPlaylists(limit = 50): Promise<PublicPlaylistSummary[]> {
  const items = await apiRequest<PublicPlaylistSummaryResponse[]>(
    `/catalog/playlists?limit=${encodeURIComponent(String(limit))}`,
    {},
  );
  return items.map(mapPublicPlaylistSummary);
}

/** Multi-rail personalized Home feed (#1454 WS-7). */
export async function fetchHomeFeed(userId: string, token: string): Promise<HomeFeedResponse> {
  return apiRequest<HomeFeedResponse>(
    `/recommendations/${encodeURIComponent(userId)}/home-feed`,
    {},
    token,
  );
}

export async function getSongRecommendations(
  userId: string,
  token: string,
  limit = 6,
  preferences?: {
    mood?: string;
    energy?: "low" | "medium" | "high";
    genres?: string[];
    allowExplicit?: boolean;
  },
): Promise<SongRecommendationsResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (preferences?.mood) params.set("mood", preferences.mood);
  if (preferences?.energy) params.set("energy", preferences.energy);
  if (preferences?.genres?.length) params.set("genres", preferences.genres.join(","));
  if (preferences?.allowExplicit !== undefined) {
    params.set("allowExplicit", String(preferences.allowExplicit));
  }
  return apiRequest<SongRecommendationsResponse>(
    `/recommendations/${encodeURIComponent(userId)}?${params}`,
    {},
    token,
  );
}

/** Source the backend stamps on every control written by a confirmed taste edit. */
export const DECLARED_TEXT_EDIT_SOURCE = "declared_text_edit";

export async function getTasteMemory(token: string): Promise<TasteMemoryResponse> {
  return apiRequest<TasteMemoryResponse>("/recommendations/taste-memory", {}, token);
}

export async function updateTasteMemorySettings(
  token: string,
  input: Partial<Omit<TasteMemorySettings, "resetAt">>,
): Promise<TasteMemorySettings> {
  return apiRequest<TasteMemorySettings>(
    "/recommendations/taste-memory/settings",
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export async function resetTasteMemory(token: string): Promise<TasteMemorySettings> {
  return apiRequest<TasteMemorySettings>(
    "/recommendations/taste-memory/reset",
    { method: "POST" },
    token,
  );
}

export async function upsertTasteSignalControl(
  token: string,
  input: Pick<TasteSignalControl, "signalType" | "value"> & { action?: ManualTasteSignalAction; source?: string },
): Promise<TasteSignalControl> {
  return apiRequest<TasteSignalControl>(
    "/recommendations/taste-memory/signals",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Proposes taste edits for free text. Never writes anything (#1961). */
export async function previewTasteEdits(
  token: string,
  text: string,
): Promise<TasteEditPreviewResponse> {
  return apiRequest<TasteEditPreviewResponse>(
    "/recommendations/taste-memory/edits/preview",
    { method: "POST", body: JSON.stringify({ text }) },
    token,
  );
}

/** Applies only the edits the listener confirmed; returns the updated taste memory (#1961). */
export async function applyTasteEdits(
  token: string,
  items: ConfirmedTasteEdit[],
): Promise<TasteMemoryResponse & { edits: { appliedCount: number; ignoredCount: number } }> {
  return apiRequest<TasteMemoryResponse & { edits: { appliedCount: number; ignoredCount: number } }>(
    "/recommendations/taste-memory/edits/apply",
    { method: "POST", body: JSON.stringify({ items }) },
    token,
  );
}

export async function removeTasteSignalControl(
  token: string,
  controlId: string,
): Promise<{ status: string; control: TasteSignalControl }> {
  return apiRequest<{ status: string; control: TasteSignalControl }>(
    `/recommendations/taste-memory/signals/${encodeURIComponent(controlId)}`,
    { method: "DELETE" },
    token,
  );
}

export async function getMyCommunityProfile(token: string): Promise<CommunityProfileResponse> {
  return apiRequest<CommunityProfileResponse>("/community/profile/me", {}, token);
}

export async function updateMyCommunityProfile(
  token: string,
  input: {
    displayName?: string;
    bio?: string | null;
    avatarUrl?: string | null;
    profileVisibility?: CommunityProfileVisibility;
    visibility?: Partial<CommunityVisibilitySettings>;
  },
): Promise<CommunityProfileResponse> {
  return apiRequest<CommunityProfileResponse>(
    "/community/profile/me",
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export async function getPublicCommunityProfile(userId: string): Promise<PublicCommunityProfileResponse> {
  return apiRequest<PublicCommunityProfileResponse>(
    `/community/profile/${encodeURIComponent(userId)}`,
    { cache: "no-store", silentErrorCodes: [404] },
  );
}

export async function getCommunityCohortSuggestions(token: string): Promise<CommunityCohortSuggestionsResponse> {
  return apiRequest<CommunityCohortSuggestionsResponse>(
    "/community/cohorts/suggestions",
    { cache: "no-store" },
    token,
  );
}

export async function getCommunityCohortDetail(
  token: string,
  cohortId: string,
): Promise<CommunityCohortDetailResponse> {
  return apiRequest<CommunityCohortDetailResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}`,
    { cache: "no-store" },
    token,
  );
}

export async function joinCommunityCohort(token: string, cohortId: string): Promise<CommunityCohortMembershipResponse> {
  return apiRequest<CommunityCohortMembershipResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}/join`,
    { method: "POST" },
    token,
  );
}

export async function leaveCommunityCohort(token: string, cohortId: string): Promise<CommunityCohortMembershipResponse> {
  return apiRequest<CommunityCohortMembershipResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}/leave`,
    { method: "POST" },
    token,
  );
}

export async function hideCommunityCohort(token: string, cohortId: string): Promise<CommunityCohortMembershipResponse> {
  return apiRequest<CommunityCohortMembershipResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}/hide`,
    { method: "POST" },
    token,
  );
}

export async function getCommunityCohortRoom(
  token: string,
  cohortId: string,
): Promise<CommunityCohortRoomResponse> {
  return apiRequest<CommunityCohortRoomResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}/room`,
    { cache: "no-store", silentErrorCodes: [403, 404] },
    token,
  );
}

export async function joinCommunityCohortRoom(
  token: string,
  cohortId: string,
): Promise<CommunityCohortRoomMembershipResponse> {
  return apiRequest<CommunityCohortRoomMembershipResponse>(
    `/community/cohorts/${encodeURIComponent(cohortId)}/room/join`,
    { method: "POST" },
    token,
  );
}

export async function getCommunityCohortQuality(token: string): Promise<CommunityCohortQualityResponse> {
  return apiRequest<CommunityCohortQualityResponse>(
    "/admin/community/cohorts/quality",
    { cache: "no-store" },
    token,
  );
}

export async function generateCommunityCohorts(
  token: string,
  input: { minimumSize?: number } = {},
): Promise<CommunityCohortGenerationResponse> {
  return apiRequest<CommunityCohortGenerationResponse>(
    "/admin/community/cohorts/generate",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export async function getCommunityModerationQueue(
  token: string,
  input: { status?: "open" | "resolved" | "dismissed"; limit?: number } = {},
): Promise<CommunityModerationQueueResponse> {
  const params = new URLSearchParams();
  if (input.status) params.set("status", input.status);
  if (input.limit) params.set("limit", String(input.limit));
  const query = params.toString();
  return apiRequest<CommunityModerationQueueResponse>(
    `/admin/community/moderation/reports${query ? `?${query}` : ""}`,
    { cache: "no-store" },
    token,
  );
}

export async function resolveCommunityModerationReport(
  token: string,
  reportId: string,
  input: { action: CommunityModerationAction; note?: string },
  stepUpProof?: string,
): Promise<CommunityModerationResolutionResponse> {
  return apiRequest<CommunityModerationResolutionResponse>(
    `/admin/community/moderation/reports/${encodeURIComponent(reportId)}`,
    { method: "PATCH", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

export async function listArtistCommunityRooms(
  artistId: string,
  token?: string | null,
): Promise<CommunityArtistRoomsResponse> {
  const path = token
    ? `/community/artists/${encodeURIComponent(artistId)}/rooms/me`
    : `/community/artists/${encodeURIComponent(artistId)}/rooms`;
  return apiRequest<CommunityArtistRoomsResponse>(path, { cache: "no-store" }, token);
}

export async function enableArtistCommunity(token: string, artistId: string): Promise<CommunityArtistRoomsResponse> {
  return apiRequest<CommunityArtistRoomsResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/rooms/enable`,
    { method: "POST" },
    token,
  );
}

export async function getArtistDiscordBridge(token: string, artistId: string): Promise<CommunityDiscordBridgeResponse> {
  return apiRequest<CommunityDiscordBridgeResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/discord/manage`,
    { cache: "no-store" },
    token,
  );
}

export async function getMyCommunityBenefits(token: string): Promise<CommunityBenefitsResponse> {
  return apiRequest<CommunityBenefitsResponse>(
    "/community/benefits/me",
    { cache: "no-store" },
    token,
  );
}

export async function redeemCommunityBenefit(
  token: string,
  benefitRuleId: string,
): Promise<CommunityBenefitRedemptionResponse> {
  return apiRequest<CommunityBenefitRedemptionResponse>(
    `/community/benefits/${encodeURIComponent(benefitRuleId)}/redeem`,
    { method: "POST" },
    token,
  );
}

export async function listArtistBenefitRules(
  token: string,
  artistId: string,
): Promise<CommunityBenefitRulesResponse> {
  return apiRequest<CommunityBenefitRulesResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/benefit-rules`,
    { cache: "no-store" },
    token,
  );
}

export async function createArtistBenefitRule(
  token: string,
  artistId: string,
  input: CommunityBenefitRuleInput,
): Promise<CommunityBenefitRuleResponse> {
  return apiRequest<CommunityBenefitRuleResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/benefit-rules`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export async function pauseArtistBenefitRule(
  token: string,
  artistId: string,
  ruleId: string,
): Promise<CommunityBenefitRuleResponse> {
  return apiRequest<CommunityBenefitRuleResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/benefit-rules/${encodeURIComponent(ruleId)}/pause`,
    { method: "POST" },
    token,
  );
}

export async function expireArtistBenefitRule(
  token: string,
  artistId: string,
  ruleId: string,
): Promise<CommunityBenefitRuleResponse> {
  return apiRequest<CommunityBenefitRuleResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/benefit-rules/${encodeURIComponent(ruleId)}/expire`,
    { method: "POST" },
    token,
  );
}

export async function connectArtistDiscordBridge(
  token: string,
  artistId: string,
  input: {
    webhookUrl: string;
    inviteUrl?: string;
    serverName?: string;
    channelName?: string;
    publicLinkEnabled?: boolean;
    announcementMirrorEnabled?: boolean;
    roleSyncEnabled?: boolean;
  },
): Promise<CommunityDiscordBridgeResponse> {
  return apiRequest<CommunityDiscordBridgeResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/discord/connect`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export async function disconnectArtistDiscordBridge(token: string, artistId: string): Promise<CommunityDiscordBridgeResponse> {
  return apiRequest<CommunityDiscordBridgeResponse>(
    `/community/artists/${encodeURIComponent(artistId)}/discord/disconnect`,
    { method: "POST" },
    token,
  );
}

export async function testArtistDiscordBridge(token: string, artistId: string) {
  return apiRequest<{ schemaVersion: "community-discord-bridge-test/v1"; ok: boolean; attempt: CommunityDiscordAttempt; bridge: CommunityDiscordBridge | null }>(
    `/community/artists/${encodeURIComponent(artistId)}/discord/test`,
    { method: "POST" },
    token,
  );
}

export async function retryArtistDiscordAttempt(token: string, artistId: string, attemptId: string) {
  return apiRequest<{ schemaVersion: "community-discord-retry/v1"; ok: boolean; attempt: CommunityDiscordAttempt }>(
    `/community/artists/${encodeURIComponent(artistId)}/discord/retry/${encodeURIComponent(attemptId)}`,
    { method: "POST" },
    token,
  );
}

export async function joinCommunityRoom(token: string, roomId: string) {
  return apiRequest<{ schemaVersion: "community-membership/v1"; room: CommunityArtistRoom; membership: CommunityMembership }>(
    `/community/rooms/${encodeURIComponent(roomId)}/join`,
    { method: "POST" },
    token,
  );
}

export async function leaveCommunityRoom(token: string, roomId: string) {
  return apiRequest<{ schemaVersion: "community-membership/v1"; membership: CommunityMembership }>(
    `/community/rooms/${encodeURIComponent(roomId)}/leave`,
    { method: "POST" },
    token,
  );
}

export async function listCommunityRoomMessages(token: string, roomId: string): Promise<CommunityMessagesResponse> {
  return apiRequest<CommunityMessagesResponse>(
    `/community/rooms/${encodeURIComponent(roomId)}/messages`,
    { cache: "no-store" },
    token,
  );
}

export async function createCommunityRoomMessage(
  token: string,
  roomId: string,
  input: { body: string; messageType?: CommunityMessageType },
) {
  return apiRequest<{ schemaVersion: "community-message/v1"; message: CommunityMessage }>(
    `/community/rooms/${encodeURIComponent(roomId)}/messages`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export async function reportCommunityMessage(token: string, messageId: string, reason: string) {
  return apiRequest<{ schemaVersion: "community-moderation-report/v1"; report: { id: string; status: string } }>(
    `/community/messages/${encodeURIComponent(messageId)}/report`,
    { method: "POST", body: JSON.stringify({ reason }) },
    token,
  );
}

export async function deleteCommunityMessage(token: string, messageId: string) {
  return apiRequest<{ schemaVersion: "community-message/v1"; message: CommunityMessage }>(
    `/community/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
    token,
  );
}

export async function moderateCommunityRoomMember(
  token: string,
  roomId: string,
  userId: string,
  action: "remove" | "ban",
) {
  return apiRequest<{ schemaVersion: "community-membership/v1"; membership: CommunityMembership }>(
    `/community/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}/moderate`,
    { method: "POST", body: JSON.stringify({ action }) },
    token,
  );
}

export async function uploadStems(
  token: string,
  formData: FormData
) {
  return apiRequest<{ releaseId: string; status: string }>(
    "/ingestion/upload",
    { method: "POST", body: formData },
    token
  );
}

export async function replaceTrackAudio(
  token: string,
  releaseId: string,
  trackId: string,
  file: File,
) {
  const validationError = getTrackAudioFileValidationError(file);
  if (validationError) throw new Error(validationError);

  const formData = new FormData();
  formData.append("file", file);
  return apiRequest<{
    releaseId: string;
    trackId: string;
    audioRevision: string;
    status: "processing" | "complete";
  }>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/audio`,
    { method: "POST", body: formData },
    token,
  );
}

/** Stem types an official package may carry (#1976); one file field per type. */
export const OFFICIAL_STEM_TYPES = ["vocals", "drums", "bass", "guitar", "piano", "other"] as const;
export type OfficialStemType = (typeof OFFICIAL_STEM_TYPES)[number];

/** A readable reason when `file` cannot be an official stem (WAV or FLAC only), else null. */
export function getOfficialStemFileValidationError(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "wav" && extension !== "flac") {
    return `${file.name} must be a WAV or FLAC file. Official stems are lossless.`;
  }
  if (file.size <= 0) return `${file.name} is empty.`;
  return null;
}

/**
 * Uploads an official stem package (lossless WAV or FLAC) for one track of a
 * release (#1976). The server checks the files against the published mix and
 * answers 400 with a readable reason when they do not line up.
 */
export async function uploadOfficialStems(
  token: string,
  releaseId: string,
  trackId: string,
  files: Partial<Record<OfficialStemType, File>>,
) {
  const formData = new FormData();
  let count = 0;
  for (const type of OFFICIAL_STEM_TYPES) {
    const file = files[type];
    if (!file) continue;
    const validationError = getOfficialStemFileValidationError(file);
    if (validationError) throw new Error(validationError);
    formData.append(type, file);
    count += 1;
  }
  if (count === 0) throw new Error("Choose at least one stem file (WAV or FLAC).");
  return apiRequest<OfficialStemUploadResponse>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/official-stems`,
    { method: "POST", body: formData },
    token,
  );
}

/**
 * Withdraws one unminted official part of a track (#2379): it comes off sale
 * and the separated stem of the same type, if any, stays. The server answers
 * 409 `official_stems_already_minted` once the part has been minted.
 */
export async function withdrawOfficialStem(
  token: string,
  releaseId: string,
  trackId: string,
  stemType: OfficialStemType,
) {
  return apiRequest<OfficialStemWithdrawResponse>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/official-stems/${encodeURIComponent(stemType)}`,
    { method: "DELETE" },
    token,
  );
}

export async function updateReleaseArtwork(
  token: string,
  releaseId: string,
  formData: FormData
) {
  return apiRequest<{
    success: boolean;
    artworkUrl?: string;
    artworkRevision?: number | null;
  }>(
    `/catalog/releases/${releaseId}/artwork`,
    { method: "PATCH", body: formData },
    token
  );
}

export async function retryRelease(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean; releaseId: string }>(
    `/ingestion/retry/${releaseId}`,
    { method: "POST" },
    token
  );
}

export async function cancelProcessing(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean; message: string }>(
    `/ingestion/cancel/${releaseId}`,
    { method: "POST" },
    token
  );
}

/**
 * Owner-scoped release update (PATCH /catalog/releases/:id). Supports the
 * post-hoc credited-artist correction (#1492): `primaryArtist` is the artist
 * the release is credited to, not the managing account's name.
 */
export async function updateRelease(
  token: string,
  releaseId: string,
  input: { title?: string; status?: string; primaryArtist?: string }
) {
  return apiRequest<Release>(
    `/catalog/releases/${releaseId}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token
  );
}

/** Edit display metadata for one track in a managed release. */
export async function updateTrackMetadata(
  token: string,
  releaseId: string,
  trackId: string,
  input: { title?: string; explicit?: boolean },
) {
  return apiRequest<Track>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/metadata`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export async function getTrackDescriptorVocabulary() {
  return apiRequest<TrackDescriptorVocabulary>("/catalog/descriptor-vocabulary");
}

/**
 * Correct a track's genre families and sub-genres (#2292): the complete new
 * set, from the vocabulary only. Owner or a manager with track-metadata rights.
 */
export async function updateTrackDescriptor(
  token: string,
  releaseId: string,
  trackId: string,
  input: { families: string[]; subGenres: string[] },
) {
  return apiRequest<TrackDescriptor>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/descriptor`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/**
 * Take a release out of streaming (#1793).
 *
 * Reversible with {@link restoreRelease}. It stops new streams; it does not
 * touch anything a listener already bought, and the release keeps its place in
 * the libraries and playlists that hold it, marked unavailable.
 */
export async function withdrawRelease(
  token: string,
  releaseId: string,
  reason?: string,
) {
  const trimmed = reason?.trim();
  return apiRequest<ReleaseWithdrawalState>(
    `/catalog/me/releases/${releaseId}/withdraw`,
    { method: "POST", body: JSON.stringify(trimmed ? { reason: trimmed } : {}) },
    token,
  );
}

/** Put a withdrawn release back into streaming (#1793). */
export async function restoreRelease(token: string, releaseId: string) {
  return apiRequest<ReleaseWithdrawalState>(
    `/catalog/me/releases/${releaseId}/restore`,
    { method: "POST", body: JSON.stringify({}) },
    token,
  );
}

export async function deleteRelease(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean }>(
    `/catalog/releases/${releaseId}`,
    { method: "DELETE" },
    token
  );
}

// ========== Playlist API ==========

export async function createPlaylistAPI(
  token: string,
  input: { name: string; folderId?: string; trackIds?: string[]; queueContext?: { origin: "player_queue"; sourceKind: "ad_hoc" | "modified_playlist"; queueCount: number; omittedCount: number } }
) {
  return apiRequest<APIPlaylist>(
    "/playlists",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function listPlaylistsAPI(token: string, folderId?: string) {
  const query = folderId ? `?folderId=${encodeURIComponent(folderId)}` : "";
  return apiRequest<APIPlaylist[]>(`/playlists${query}`, {}, token);
}

export async function getPlaylistAPI(id: string, token: string) {
  return apiRequest<APIPlaylist>(`/playlists/${id}`, {}, token);
}

export async function updatePlaylistAPI(
  id: string,
  token: string,
  input: { name?: string; folderId?: string | null; trackIds?: string[]; visibility?: PlaylistVisibility }
) {
  return apiRequest<APIPlaylist>(
    `/playlists/${id}`,
    { method: "PUT", body: JSON.stringify(input) },
    token
  );
}

export async function setPlaylistVisibilityAPI(
  id: string,
  token: string,
  visibility: PlaylistVisibility
) {
  return apiRequest<APIPlaylist>(
    `/playlists/${id}`,
    { method: "PUT", body: JSON.stringify({ visibility }) },
    token
  );
}

export async function deletePlaylistAPI(id: string, token: string) {
  return apiRequest<void>(`/playlists/${id}`, { method: "DELETE" }, token);
}

// ========== Public & saved playlists ==========

/**
 * Fetch a public playlist for viewing/playback. Works unauthenticated; passing
 * a token lets the backend report `isOwner`/`isSaved` for the current user.
 */
export async function getPublicPlaylistAPI(id: string, token?: string) {
  return apiRequest<PublicPlaylistView>(
    `/playlists/public/${id}`,
    { silentErrorCodes: [404] },
    token
  );
}

export async function savePlaylistAPI(token: string, sourcePlaylistId: string) {
  return apiRequest<SavedPlaylistView>(
    "/playlists/saved",
    { method: "POST", body: JSON.stringify({ sourcePlaylistId }) },
    token
  );
}

export async function listSavedPlaylistsAPI(token: string) {
  return apiRequest<SavedPlaylistView[]>("/playlists/saved", {}, token);
}

export async function removeSavedPlaylistAPI(savedPlaylistId: string, token: string) {
  return apiRequest<{ removed: boolean }>(
    `/playlists/saved/${savedPlaylistId}`,
    { method: "DELETE" },
    token
  );
}

export async function createFolderAPI(token: string, name: string) {
  return apiRequest<APIFolder>(
    "/playlists/folders",
    { method: "POST", body: JSON.stringify({ name }) },
    token
  );
}

export async function listFoldersAPI(token: string) {
  return apiRequest<APIFolder[]>("/playlists/folders", {}, token);
}

export async function updateFolderAPI(id: string, token: string, name: string) {
  return apiRequest<APIFolder>(
    `/playlists/folders/${id}`,
    { method: "PUT", body: JSON.stringify({ name }) },
    token
  );
}

export async function deleteFolderAPI(id: string, token: string) {
  return apiRequest<void>(`/playlists/folders/${id}`, { method: "DELETE" }, token);
}

export async function getListings(limit = 20, offset = 0) {
  return apiRequest<{ listings: APIListing[]; total: number }>(
    `/metadata/listings?limit=${limit}&offset=${offset}`,
    {}
  );
}

export async function getListingsByStem(stemId: string) {
  const result = await apiRequest<{ listings: APIListing[]; total: number }>(
    `/metadata/listings?status=active&stemId=${encodeURIComponent(stemId)}&limit=20&offset=0`,
    {}
  );
  return result.listings;
}

export async function getStemNftInfo(stemId: string) {
  return apiRequest<{
    tokenId: string;
    chainId: number;
    contractAddress: string;
    creator: string;
    transactionHash: string;
    mintedAt: string;
  }>(`/metadata/stem/${stemId}`, { silentErrorCodes: [404] });
}

export async function createStemMintAuthorization(
  token: string,
  input: {
    stemId: string;
    chainId: number;
    minterAddress: string;
    to?: string;
    amount?: string;
    royaltyReceiver?: string;
    royaltyBps?: number;
    remixable?: boolean;
    parentIds?: string[];
    protectionId?: string;
  }
) {
  return apiRequest<StemMintAuthorization>(
    "/contracts/mint-authorizations",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function createAttestationVoucher(
  token: string,
  input: {
    releaseId: string;
    attester: string;
    /** keccak256 of the audio content — lets the backend re-derive releaseId. */
    contentHash: string;
    /** Release metadata URI — part of the releaseId derivation. */
    metadataURI: string;
    chainId?: number;
  }
) {
  return apiRequest<AttestationVoucher>(
    "/contracts/attestation-vouchers",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function createBatchStemMintAuthorizations(
  token: string,
  input: {
    authorizations: Array<{
      stemId: string;
      chainId: number;
      minterAddress: string;
      to?: string;
      amount?: string;
      royaltyReceiver?: string;
      royaltyBps?: number;
      remixable?: boolean;
      parentIds?: string[];
      protectionId?: string;
    }>;
  }
) {
  return apiRequest<{ authorizations: StemMintAuthorization[] }>(
    "/contracts/mint-authorizations/batch",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

/**
 * Self-serve payout eligibility for the signed-in caller's artist profile.
 * Never 404s: a user with no artist profile returns `eligible:false` with an
 * `artist_profile_required` reason. The backend gate remains authoritative —
 * this is for showing an honest "why + how to fix" before a paid action.
 */
export async function fetchPayoutEligibility(token: string) {
  return apiRequest<PayoutEligibility>(
    "/api/trust/me/payout-eligibility",
    {},
    token,
  );
}

export async function getAgentConfig(token: string): Promise<AgentConfig | null> {
  return apiRequest<AgentConfig | null>("/agents/config", { silentErrorCodes: [404] }, token);
}

export async function createAgentConfig(
  token: string,
  input: { name: string; vibes: string[]; monthlyCapUsd: number }
): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function updateAgentConfig(
  token: string,
  input: { name?: string; vibes?: string[]; stemTypes?: string[]; sessionMode?: "curate" | "buy"; monthlyCapUsd?: number; isActive?: boolean; allowExplicit?: boolean }
): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config",
    { method: "PATCH", body: JSON.stringify(input) },
    token
  );
}

export async function mintAgentIdentity(token: string): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config/identity/mint",
    { method: "POST" },
    token
  );
}

export async function attestAgentReputation(token: string): Promise<AgentConfig> {
  return apiRequest<AgentConfig>(
    "/agents/config/identity/attest",
    { method: "POST" },
    token
  );
}

export async function recordAgentSignal(
  token: string,
  input: {
    trackId: string;
    action: "accept" | "skip" | "complete" | "save" | "replay" | "add_to_playlist" | "purchase";
    sessionId?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ status: string; profile?: AgentConfig["learnedTasteProfile"]; config?: AgentConfig | null }> {
  return apiRequest<{ status: string; profile?: AgentConfig["learnedTasteProfile"]; config?: AgentConfig | null }>(
    "/agents/config/signals",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function startAgentSession(
  token: string,
  input?: { preferences?: AgentNextPreferences },
): Promise<{ status: string; sessionId?: string }> {
  return apiRequest<{ status: string; sessionId?: string }>(
    "/agents/config/session",
    { method: "POST", body: JSON.stringify(input ?? {}) },
    token
  );
}

/** Owner-only initial coverage for a session's first My Mix batch (#2065). */
export async function getAgentMixCoverage(
  token: string,
  sessionId: string,
): Promise<{ mixCoverage?: AgentMixCoverage }> {
  return apiRequest<{ mixCoverage?: AgentMixCoverage }>(
    `/agents/config/session/${encodeURIComponent(sessionId)}/mix-coverage`,
    {},
    token,
  );
}

/** Canonical catalog choices for session-only My Mix additions (#2065). */
/**
 * "Right now" (#2245): what a session with no filters follows at this coarse
 * time of day, and why. Only the bucket is sent; the server reads the listener's
 * own habits and stores nothing about the bucket.
 */
export async function getAgentRightNow(
  token: string,
  context: ListeningLaneContextKey,
): Promise<AgentRightNow> {
  return apiRequest<AgentRightNow>(
    `/agents/config/session/right-now?context=${encodeURIComponent(context)}`,
    {},
    token,
  );
}

export async function getAgentMixVocabulary(token: string): Promise<AgentMixVocabulary> {
  return apiRequest<AgentMixVocabulary>("/agents/config/session/mix-vocabulary", {}, token);
}

/**
 * The Sounds row (#2249): genre families with playable-track counts for this
 * listener, ordered by their taste. `allowExplicit` previews the explicit
 * choice before it is saved; omitted, the saved choice applies.
 */
export async function getAgentSounds(token: string, allowExplicit?: boolean): Promise<AgentSounds> {
  const query = allowExplicit === undefined ? "" : `?allowExplicit=${allowExplicit ? "true" : "false"}`;
  return apiRequest<AgentSounds>(`/agents/config/session/sounds${query}`, {}, token);
}

export async function stopAgentSession(token: string): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(
    "/agents/config/session/stop",
    { method: "POST" },
    token
  );
}

export async function getAgentHistory(token: string): Promise<AgentSession[]> {
  const sessions = await apiRequest<AgentSession[]>("/agents/config/history", {}, token);
  // Compute artworkUrl from release id, same pattern as getRelease/getTrack
  for (const session of sessions) {
    for (const lic of session.licenses) {
      if (lic.track.release?.artworkMimeType) {
        lic.track.release.artworkUrl = getReleaseArtworkUrl(lic.track.release.id, {
          artworkRevision: lic.track.release.artworkRevision,
        });
      }
    }
  }
  return sessions;
}

export async function getAgentHistorySummary(token: string): Promise<AgentHistorySummary> {
  return apiRequest<AgentHistorySummary>("/agents/config/history/summary", {}, token);
}

/**
 * The listener's resonant tracks (played to 90%+, then replayed or saved), plus
 * `pending`: tracks played through recently that are not yet replayed or saved.
 */
export async function getDiscoveryJournal(
  token: string,
  options: { windowDays?: number; limit?: number } = {},
): Promise<DiscoveryJournal> {
  const search = new URLSearchParams();
  if (options.windowDays !== undefined) search.set("windowDays", String(options.windowDays));
  if (options.limit !== undefined) search.set("limit", String(options.limit));
  const query = search.toString();
  const journal = await apiRequest<DiscoveryJournal>(
    `/agents/discoveries${query ? `?${query}` : ""}`,
    { cache: "no-store" },
    token,
  );
  // Resolve artwork the same way getAgentHistory does.
  for (const group of journal.groups) {
    for (const item of group.items) {
      if (!item.artworkUrl && item.hasUploadedArtwork) {
        item.artworkUrl = getReleaseArtworkUrl(item.releaseId, {
          artworkRevision: item.artworkRevision,
        });
      }
    }
  }
  for (const item of [...(journal.pending ?? []), ...(journal.newFromDiscovered ?? [])]) {
    if (!item.artworkUrl && item.hasUploadedArtwork) {
      item.artworkUrl = getReleaseArtworkUrl(item.releaseId, {
        artworkRevision: item.artworkRevision,
      });
    }
  }
  return journal;
}

/**
 * #2037: turn a sentence into editable session filters. The text travels only
 * in this request body; the server neither stores nor logs it.
 */
export async function parseAgentSessionRequest(
  token: string,
  text: string,
): Promise<AgentSessionRequestParse> {
  return apiRequest<AgentSessionRequestParse>(
    "/agents/config/session/parse",
    { method: "POST", body: JSON.stringify({ text }), silentErrorCodes: [400, 429] },
    token,
  );
}

export async function getAgentNextPick(
  token: string,
  input: { sessionId: string; preferences?: AgentNextPreferences },
): Promise<AgentNextPickResponse> {
  const request = input.preferences
    ? { ...input, preferences: withCurrentMyMixContext(input.preferences) }
    : input;
  const pick = await apiRequest<AgentNextPickResponse>(
    "/sessions/agent/next",
    { method: "POST", body: JSON.stringify(request) },
    token,
  );
  // #2005: remember the variant so this pick's play, skip and save are
  // attributed to the AI DJ surface and the listener's ranker variant.
  if (pick.status === "ok" && pick.track?.id) {
    rememberDjAttribution(pick.track.id, {
      rankerVariant: pick.rankerVariant,
      experimentKey: pick.experimentKey,
    });
  }
  return pick;
}

export async function enableAgentWallet(
  token: string,
  input?: {
    permissions?: SessionKeyPermissions;
    validityHours?: number;
  },
): Promise<EnableAgentWalletResponse> {
  return apiRequest<EnableAgentWalletResponse>(
    "/wallet/agent/enable",
    {
      method: "POST",
      ...(input
        ? {
            body: JSON.stringify(input),
            headers: { "Content-Type": "application/json" },
          }
        : {}),
    },
    token
  );
}

export async function activateAgentSessionKey(
  token: string,
  input: {
    approvalData: string;
    txHash?: string;
  },
): Promise<{ id: string; userId: string; agentAddress: string }> {
  return apiRequest<{ id: string; userId: string; agentAddress: string }>(
    "/wallet/agent/session-key/activate",
    {
      method: "POST",
      body: JSON.stringify(input),
      headers: { "Content-Type": "application/json" },
    },
    token
  );
}

export async function rotateAgentKey(
  token: string,
  input?: {
    permissions?: Record<string, unknown>;
    validityHours?: number;
  },
): Promise<{ agentAddress: string; oldAgentAddress: string | null }> {
  return apiRequest<{ agentAddress: string; oldAgentAddress: string | null }>(
    "/wallet/agent/rotate",
    {
      method: "POST",
      ...(input
        ? {
            body: JSON.stringify(input),
            headers: { "Content-Type": "application/json" },
          }
        : {}),
    },
    token
  );
}

export async function disableAgentWallet(
  token: string,
  revokeTxHash?: string,
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(
    "/wallet/agent/session-key",
    {
      method: "DELETE",
      ...(revokeTxHash
        ? {
            body: JSON.stringify({ revokeTxHash }),
            headers: { "Content-Type": "application/json" },
          }
        : {}),
    },
    token
  );
}

export async function getAgentWalletStatus(token: string): Promise<AgentWalletStatus> {
  return apiRequest<AgentWalletStatus>(
    "/wallet/agent/status",
    {},
    token
  );
}

export async function getAgentTransactions(token: string): Promise<AgentTransaction[]> {
  return apiRequest<AgentTransaction[]>(
    "/wallet/agent/transactions",
    {},
    token
  );
}

export async function saveLibraryTrackAPI(
  token: string,
  track: Omit<APILibraryTrack, "userId" | "createdAt" | "updatedAt" | "releaseId" | "creditedArtistId" | "creditedArtistName">
) {
  return apiRequest<APILibraryTrack>(
    "/library/tracks",
    { method: "POST", body: JSON.stringify(track) },
    token
  );
}

export async function saveLibraryTracksAPI(
  token: string,
  tracks: Omit<APILibraryTrack, "userId" | "createdAt" | "updatedAt" | "releaseId" | "creditedArtistId" | "creditedArtistName">[]
) {
  return apiRequest<APILibraryTrack[]>(
    "/library/tracks/batch",
    { method: "POST", body: JSON.stringify({ tracks }) },
    token
  );
}

export async function listLibraryTracksAPI(token: string, source?: string) {
  const query = source ? `?source=${encodeURIComponent(source)}` : "";
  return apiRequest<APILibraryTrack[]>(`/library/tracks${query}`, {}, token);
}

export async function getLibraryTrackAPI(id: string, token: string) {
  return apiRequest<APILibraryTrack>(`/library/tracks/${id}`, { silentErrorCodes: [404] }, token);
}

export async function deleteLibraryTrackAPI(id: string, token: string) {
  return apiRequest<void>(`/library/tracks/${id}`, { method: "DELETE" }, token);
}

export async function deleteLibraryTracksAPI(ids: string[], token: string) {
  return apiRequest<{ count: number }>(
    "/library/tracks/batch",
    { method: "DELETE", body: JSON.stringify({ ids }) },
    token
  );
}

export async function clearLocalLibraryAPI(token: string) {
  return apiRequest<void>("/library/tracks/local", { method: "DELETE" }, token);
}

/**
 * Searches MusicBrainz, through the backend, for an album of the listener's
 * own files. Sends only the album artist, album title and track count.
 */
export async function lookupAlbumReleasesAPI(
  token: string,
  query: { artist: string; album: string; trackCount: number },
) {
  const params = new URLSearchParams({ album: query.album, tracks: String(query.trackCount) });
  if (query.artist) params.set("artist", query.artist);
  return apiRequest<{ matches: AlbumLookupMatch[] }>(`/library/lookup/releases?${params}`, {}, token);
}

export async function lookupAlbumReleaseDetailsAPI(token: string, releaseId: string) {
  return apiRequest<AlbumLookupDetails>(`/library/lookup/releases/${encodeURIComponent(releaseId)}`, {}, token);
}

export function isGenerationStatusComplete(status: GenerationStatusResponse["status"]) {
  return status === "complete" || status === "completed";
}

export async function createGeneration(
  token: string,
  input: {
    prompt: string;
    artistId: string;
    negativePrompt?: string;
    seed?: number;
    durationSeconds?: 30 | 60 | 120 | 180;
  }
) {
  return apiRequest<{ jobId: string }>(
    "/generation/create",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function getGenerationStatus(token: string, jobId: string) {
  return apiRequest<GenerationStatusResponse>(
    `/generation/${jobId}/status`,
    {},
    token
  );
}

/**
 * Ask an operator to top up your generation credits (#1334). Used from the
 * out-of-credits state; fans out to operator in-app notifications.
 */
export async function requestGenerationCredits(token: string, note?: string) {
  return apiRequest<{ status: string }>(
    "/credits/request",
    {
      method: "POST",
      body: JSON.stringify(note?.trim() ? { note: note.trim() } : {}),
    },
    token
  );
}

/**
 * The caller's remaining generation-credit balance + recent usage ledger
 * (#1334). Reading it also provisions the free signup starter on first touch.
 */
export async function getCreditsBalance(token: string) {
  return apiRequest<GenerationCreditBalance>("/credits/balance", {}, token);
}

/** Operator/admin: list credit requests (#1885). Defaults to pending. */
export function getCreditRequests(token: string, status: CreditRequestStatusFilter = "pending") {
  return apiRequest<CreditRequest[]>(
    `/credits/requests?status=${encodeURIComponent(status)}`,
    { cache: "no-store" },
    token,
  );
}

/**
 * Operator/admin: grant generation credits for a pending request (#1885).
 * The grant is recorded in the credit ledger. Throws an `ApiRequestError`
 * with status 409 when the request is no longer pending.
 */
export function grantCreditRequest(
  token: string,
  requestId: string,
  input: { amountCents: number; reason?: string },
  stepUpProof?: string,
) {
  const reason = input.reason?.trim();
  return apiRequest<CreditRequest>(
    `/credits/requests/${encodeURIComponent(requestId)}/grant`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { amountCents: input.amountCents, reason } : { amountCents: input.amountCents }),
      headers: stepUpHeaders(stepUpProof),
    },
    token,
  );
}

/**
 * Operator/admin: dismiss a pending credit request without granting (#1885).
 * Throws an `ApiRequestError` with status 409 when it is no longer pending.
 */
export function dismissCreditRequest(token: string, requestId: string, input: { note?: string } = {}) {
  const note = input.note?.trim();
  return apiRequest<CreditRequest>(
    `/credits/requests/${encodeURIComponent(requestId)}/dismiss`,
    { method: "POST", body: JSON.stringify(note ? { note } : {}) },
    token,
  );
}

/**
 * The caller's unified Usage & Billing summary (#1422) — credits, usage limits,
 * and plan tier in one read. Backs the Settings → Usage & Billing panel.
 */
export async function getUsageSummary(token: string) {
  return apiRequest<UsageSummary>("/usage/summary", {}, token);
}

export async function getMyGenerations(token: string) {
  return apiRequest<GenerationListItem[]>(
    "/generation/mine",
    { cache: "no-store" },
    token
  );
}

export async function getGenerationAnalytics(token: string) {
  return apiRequest<GenerationAnalytics>(
    "/generation/analytics",
    { cache: "no-store" },
    token
  );
}

export async function publishAiGeneration(
  token: string,
  trackId: string,
  formData: FormData
) {
  return apiRequest<{
    success: boolean;
    releaseId: string;
    artworkRevision?: number | null;
    artworkUrl?: string | null;
  }>(
    `/generation/${trackId}/publish`,
    { method: "PATCH", body: formData },
    token
  );
}

export async function generateArtwork(
  token: string,
  prompt: string
): Promise<{ imageData: string; mimeType: string }> {
  return apiRequest<{ imageData: string; mimeType: string }>(
    "/generation/artwork",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    },
    token
  );
}

export async function analyzeTrackStems(token: string, trackId: string) {
  return apiRequest<StemAnalysisResult>(
    `/generation/analyze/${trackId}`,
    {},
    token
  );
}

export async function generateComplementaryStem(
  token: string,
  trackId: string,
  stemType: string
) {
  return apiRequest<{ jobId: string }>(
    "/generation/complementary",
    { method: "POST", body: JSON.stringify({ trackId, stemType }) },
    token
  );
}

export const REMIX_APPROVAL_TEXT_MAX = 500;

export function getRemixProjectApproval(token: string, projectId: string) {
  return apiRequest<RemixProjectApprovalState>(
    `/remix/projects/${encodeURIComponent(projectId)}/approval`,
    {},
    token,
  );
}

export function requestRemixApproval(token: string, projectId: string, message?: string) {
  return apiRequest<RemixProjectApprovalState>(
    `/remix/projects/${encodeURIComponent(projectId)}/approval`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message?.trim() ? { message: message.trim() } : {}),
    },
    token,
  );
}

export function listRemixApprovals(token: string, status?: RemixApprovalStatus) {
  return apiRequest<IncomingRemixApproval[]>(
    `/remix/approvals${status ? `?status=${status}` : ""}`,
    {},
    token,
  );
}

export function decideRemixApproval(
  token: string,
  requestId: string,
  decision: "approve" | "decline",
  reason?: string,
) {
  return apiRequest<RemixApproval>(
    `/remix/approvals/${encodeURIComponent(requestId)}/decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, ...(reason?.trim() ? { reason: reason.trim() } : {}) }),
    },
    token,
  );
}

export async function getRemixApprovalAudioBlob(token: string, requestId: string) {
  const response = await fetch(
    `${API_BASE}/remix/approvals/${encodeURIComponent(requestId)}/audio`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(formatApiErrorMessage(response.status, response.statusText, detail));
  }
  return response.blob();
}

/**
 * One generated AI part take (#1901): a conformed FLAC of exactly `bars`
 * bars at the song's tempo. Audio streams through the owner-only
 * `fetchRemixPartTakeAudio`; every take is AI-generated.
 */
export type RemixPartTake = {
  id: string;
  batchId: string;
  role: RemixPartRole | string;
  bars: number;
  style: string | null;
  seed: number;
  status: RemixPartTakeStatus | string;
  promptVersion: string;
  provider: string | null;
  model: string | null;
  grounding: string;
  aiGenerated: true;
  costCents: number;
  mimeType: string | null;
  durationSec: number | null;
  conform: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type RemixProject = {
  id: string;
  creatorUserId: string;
  sourceTrackId: string;
  title: string;
  status: string;
  mode: string;
  licenseType: string;
  licenseId: string | null;
  prompt: string | null;
  generationProvider: string | null;
  generationJobId: string | null;
  generationMetadata: RemixGenerationMetadata | null;
  attribution: string | null;
  exportPolicy: unknown;
  policyVersion: string;
  /** Set once the draft is published as a catalog remix release (#1196). */
  publishedReleaseId: string | null;
  /** Sell-eligibility for the remix master stem (#1413); null/absent when unpublished. */
  commerce?: RemixCommerce | null;
  createdAt: string;
  updatedAt: string;
  source: RemixProjectSource;
  /** Mashups (#2558, Pro): the second source track B; null = one source. */
  secondarySource?: RemixProjectSource | null;
  /** Mashup recipe `remix-mashup/v1` (#2558): how B is conformed to A. */
  mashup?: RemixMashup | null;
  stems: RemixProjectStem[];
  /** Present on draft-project reads only (#1312). */
  availableStems?: RemixProjectAvailableStem[];
  /** Derived section grid (#1314); null when the source has no measured duration. */
  sectionGrid?: RemixSectionGrid | null;
  eligibility?: RemixEligibilityResponse;
  /** Saved Studio AI intent (#1882); null/absent = whole track. */
  aiTarget?: RemixAiTarget | null;
  /**
   * Effects recipe `remix-fx/v4` (#1897, #1898, #1903; stored v1–v3 read as
   * v4); null/absent = untouched.
   */
  effects?: RemixFxRecipe | null;
  /**
   * Server-decided entitlements (#1903): `pro` offers the studio's Pro mode
   * (free for everyone for now). Absent = not offered.
   */
  entitlements?: RemixProjectEntitlements;
  /** Structure recipe `remix-structure/v1`, or v2 with build-ups (#1899, #1908); null/absent = original order. */
  structure?: RemixStructure | null;
  /**
   * Server-derived output timeline segments (#1899): the grid's sections in
   * order without a structure; null/absent without a section grid. See
   * `timelineFromSegments` for duration and master fades.
   */
  timeline?: RemixStructureSegment[] | null;
  /** Beat recipe `remix-beat/v1` (#1902); null/absent = no beat. */
  beat?: RemixBeatRecipe | null;
  /**
   * AI part lanes `remix-parts/v1` (#1901), read tolerantly by the server
   * (a part whose take is not a completed take of this project is dropped);
   * null/absent = no parts.
   */
  parts?: RemixParts | null;
  /** Generated AI part takes (#1901), newest first (at most 24). */
  partTakes?: RemixPartTake[];
  /** Cue and loop points `remix-cues/v1` (#2540, Pro); null = none. */
  cues?: RemixCues | null;
  /**
   * Whether the current draft can be exported as a DJ extended version
   * (#2540); `reason` says why not.
   */
  djExport?: { available: boolean; reason: RemixDjExportReason | null };
  /** Whether the current draft has stems to export (#2550). */
  stemsExport?: { available: boolean; reason: RemixStemsExportReason | null };
  /** Per-stem automation lanes `remix-automation/v1` (#2541, Pro); null = none. */
  automation?: RemixAutomation | null;
};

/** Shape returned by POST /remix/projects/:id/publish (#1196). */
export type RemixPublishResult = RemixProject & {
  publishedRelease: { releaseId: string; trackId: string };
};

export type RemixProjectPatch = {
  title?: string;
  prompt?: string | null;
  status?: string;
  mode?: string;
  stems?: Array<{
    stemId: string;
    role?: string | null;
    gainDb?: number | null;
    muted?: boolean;
    arrangement?: unknown;
  }>;
  /** Eligibility-checked stem additions to the session (#1312). */
  addStemIds?: string[];
  /** Saved Studio AI intent (#1882); null (or kind "whole") clears it. */
  aiTarget?: { kind: RemixAiTargetKind; stemId?: string | null } | null;
  /**
   * Effects recipe `remix-fx/v4` (#1897, #1898, #1903; v1–v3 accepted); null
   * clears it. Setting a Pro field (EQ, pan, punch) needs the `pro` entitlement.
   */
  effects?: RemixFxRecipe | null;
  /**
   * Structure recipe `remix-structure/v1`, or v2 with build-ups (#1899, #1908); null = original order.
   * Send the remapped per-block stem masks in the same PATCH.
   */
  structure?: RemixStructure | null;
  /**
   * Beat recipe `remix-beat/v1` (#1902), always the whole normalized
   * recipe; null removes the beat.
   */
  beat?: RemixBeatRecipe | null;
  /**
   * AI part lanes `remix-parts/v1` (#1901), the whole normalized recipe;
   * every takeId must be a completed take of this project with the part's
   * role. null (or no parts) removes every part.
   */
  parts?: RemixParts | null;
  /**
   * Grid correction `remix-grid-override/v1` (#2539, Pro): the artist's
   * tempo and first downbeat; null returns to the measured grid.
   */
  gridOverride?: RemixGridOverride | null;
  /** Cue and loop points `remix-cues/v1` (#2540, Pro); null clears them. */
  cues?: RemixCues | null;
  /** Automation lanes `remix-automation/v1` (#2541, Pro), the whole recipe; null clears them. */
  automation?: RemixAutomation | null;
  /**
   * Mashups (#2558, Pro): the second source track; null removes it, with
   * its stems and recipe. Must differ from the first track.
   */
  secondarySourceTrackId?: string | null;
  /** Mashup recipe `remix-mashup/v1` (#2558, Pro); null clears it. */
  mashup?: RemixMashup | null;
};

/** Tracks the owner may pair with this draft as the second source (#2560). */
export async function listRemixMashupCandidates(
  token: string,
  projectId: string,
  query: string,
) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  const suffix = params.toString() ? `?${params}` : "";
  return apiRequest<{ items: RemixMashupCandidate[] }>(
    `/remix/projects/${projectId}/mashup-candidates${suffix}`,
    {},
    token
  );
}

export async function updateRemixProject(
  token: string,
  projectId: string,
  patch: RemixProjectPatch
) {
  return apiRequest<RemixProject>(
    `/remix/projects/${projectId}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    token
  );
}

export async function generateRemixDraft(
  token: string,
  projectId: string,
  options: {
    force?: boolean;
    retry?: boolean;
    /** Targeted per-stem operation (#1316); validated server-side. */
    stemTransform?: { kind: "replace_stem" | "add_layer"; stemId?: string };
    /** #2550: also render pre-master stems (Mix stems, Pro). */
    renderStems?: boolean;
  } = {}
) {
  return apiRequest<RemixProject>(
    `/remix/projects/${projectId}/generate`,
    { method: "POST", body: JSON.stringify(options) },
    token
  );
}

/** Shape returned by POST /remix/projects/:id/parts/generate (#1901). */
export type RemixPartsGenerateResult = {
  batchId: string;
  /** takes × the canonical per-30 s generation price, in cents. */
  quoteCents: number;
  perTakeCents: number;
  takes: RemixPartTake[];
};

/**
 * Starts a batch of AI part takes (#1901): one role, 4 or 8 bars, optional
 * style words, 1–4 takes (default 3). Each take is one 30 s generation at
 * the canonical price; 402 when the balance can't cover the quote.
 */
export async function generateRemixParts(
  token: string,
  projectId: string,
  body: {
    role: RemixPartRole;
    bars: 4 | 8;
    style?: string | null;
    takes?: number;
  }
) {
  return apiRequest<RemixPartsGenerateResult>(
    `/remix/projects/${projectId}/parts/generate`,
    { method: "POST", body: JSON.stringify(body) },
    token
  );
}

/**
 * Deletes an unused AI part take and its audio (#1901); returns the updated
 * project. 409 when a part still uses it or it is still generating.
 */
export async function deleteRemixPartTake(
  token: string,
  projectId: string,
  takeId: string
) {
  return apiRequest<RemixProject>(
    `/remix/projects/${projectId}/parts/takes/${encodeURIComponent(takeId)}`,
    { method: "DELETE" },
    token
  );
}

/**
 * A completed take's conformed audio (#1901), owner-only, as raw bytes for
 * the preview engine to decode.
 */
export async function fetchRemixPartTakeAudio(
  token: string,
  projectId: string,
  takeId: string,
): Promise<ArrayBuffer> {
  const response = await fetch(
    `${API_BASE}/remix/projects/${projectId}/parts/takes/${encodeURIComponent(
      takeId,
    )}/audio`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      formatApiErrorMessage(response.status, response.statusText, detail),
    );
  }

  return response.arrayBuffer();
}

export async function getRemixDraftAudioBlob(
  token: string,
  projectId: string,
  /** Archived version key (#1320); absent = the current draft. */
  jobId?: string,
) {
  const response = await fetch(
    `${API_BASE}/remix/projects/${projectId}/draft-audio${
      jobId ? `?jobId=${encodeURIComponent(jobId)}` : ""
    }`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      formatApiErrorMessage(response.status, response.statusText, detail),
    );
  }

  return response.blob();
}

/**
 * Downloads the remix draft as an exported file (#1323). Commercial-license
 * gated server-side: 403 when the source stems are not export-licensed. Returns
 * the blob plus the sanitized download filename from Content-Disposition (with
 * an honest fallback when the header is absent).
 */
export async function exportRemixDraftBlob(
  token: string,
  projectId: string,
  variant: "draft" | "dj_extended" | "stems" = "draft",
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(
    `${API_BASE}/remix/projects/${projectId}/export`,
    variant === "draft"
      ? {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      : {
          // #2540: a zip with the DJ extended audio and its cues sidecar;
          // #2550: a zip with the draft's stems and their manifest.
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ variant }),
        },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      formatApiErrorMessage(response.status, response.statusText, detail),
    );
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1]?.trim() || "remix-export.mp3";
  return { blob: await response.blob(), filename };
}

/**
 * #2682: eligibility of the caller's own project, using its saved stems,
 * sources and current draft version, so an artist's approval of that version
 * counts.
 */
export async function getRemixProjectEligibility(token: string, projectId: string) {
  return apiRequest<RemixEligibilityResponse>(
    `/remix/eligibility?${new URLSearchParams({ projectId }).toString()}`,
    {},
    token,
  );
}

export async function getRemixEligibility(
  token: string,
  trackId: string,
  stemIds?: string[],
  /** Mashups (#2560): the second source, so its stems are checked against it. */
  secondaryTrackId?: string | null
) {
  const params = new URLSearchParams({ trackId });
  if (stemIds?.length) {
    params.set("stemIds", stemIds.join(","));
  }
  if (secondaryTrackId) {
    params.set("secondaryTrackId", secondaryTrackId);
  }
  return apiRequest<RemixEligibilityResponse>(
    `/remix/eligibility?${params.toString()}`,
    {},
    token
  );
}

export async function createRemixProject(
  token: string,
  input: {
    sourceTrackId: string;
    stemIds: string[];
    title: string;
    mode?: string;
    prompt?: string | null;
  }
) {
  return apiRequest<RemixProject>(
    "/remix/projects",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function publishRemixProject(token: string, projectId: string) {
  return apiRequest<RemixPublishResult>(
    `/remix/projects/${projectId}/publish`,
    { method: "POST" },
    token
  );
}

/**
 * Deletes a PREVIOUS draft version (#1910) and its stored audio; returns
 * the updated project (GET shape). The current draft is not deletable, and
 * published projects are locked (409).
 */
export async function deleteRemixDraftVersion(
  token: string,
  projectId: string,
  jobId: string
) {
  return apiRequest<RemixProject>(
    `/remix/projects/${projectId}/drafts/${encodeURIComponent(jobId)}`,
    { method: "DELETE" },
    token
  );
}

export async function getRemixProject(token: string, projectId: string) {
  return apiRequest<RemixProject>(
    `/remix/projects/${projectId}`,
    {},
    token
  );
}

export async function listRemixProjects(token: string) {
  return apiRequest<RemixProject[]>("/remix/projects", {}, token);
}

export function canRequestManagementTransferRecovery(transfer: ManagementTransferRecovery) {
  return transfer.eligible
    && transfer.recovery?.status !== "pending"
    && transfer.recovery?.status !== "approved";
}

export function getMyManagement(token: string) {
  return apiRequest<MyManagement>("/management/me", {}, token);
}

export function getPendingManagementInvitations(token: string) {
  return apiRequest<PendingManagementInvitations>(
    "/management/invitations/pending",
    { cache: "no-store" },
    token,
  );
}

export function getMyManagementRecoveries(token: string) {
  return apiRequest<MyManagementRecoveriesResponse>("/management/recoveries/me", { cache: "no-store" }, token);
}

export function requestManagementTransferRecovery(token: string, transferId: string, evidence: string) {
  return apiRequest<unknown>(
    `/management/transfers/${encodeURIComponent(transferId)}/recovery-requests`,
    { method: "POST", body: JSON.stringify({ evidence }) },
    token,
  ).then(() => undefined);
}

export function getPendingManagementRecoveries(token: string) {
  return apiRequest<PendingManagementRecoveriesResponse>("/management/recoveries/pending", { cache: "no-store" }, token);
}

export function reviewManagementRecovery(
  token: string,
  recoveryId: string,
  input: { decision: ManagementRecoveryDecision; note: string },
  stepUpProof?: string,
) {
  return apiRequest<unknown>(
    `/management/recoveries/${encodeURIComponent(recoveryId)}`,
    { method: "PATCH", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  ).then(() => undefined);
}

// A visitor who does not manage the artist or release gets 403. That is an
// answer, not an error worth logging on every public page view.
export function getArtistManagementAccess(token: string, artistId: string) {
  return apiRequest<ResourceManagementAccess>(
    `/management/artists/${encodeURIComponent(artistId)}/access`, { silentErrorCodes: [403] }, token,
  );
}

export function getReleaseManagementAccess(token: string, releaseId: string) {
  return apiRequest<ResourceManagementAccess>(
    `/management/releases/${encodeURIComponent(releaseId)}/access`, { silentErrorCodes: [403] }, token,
  );
}

export function inviteManager(
  token: string,
  input: {
    recipientEmail: string;
    artistId?: string;
    releaseId?: string;
    scopes: ManagementScope[];
    expiresAt?: string;
  },
) {
  return apiRequest<ManagementGrant>(
    "/management/grants", { method: "POST", body: JSON.stringify(input) }, token,
  );
}

/** Narrow an accepted grant immediately; broader access requires a new invitation. */
export function narrowManagementGrant(
  token: string,
  grantId: string,
  input: { scopes?: ManagementScope[]; expiresAt?: string },
) {
  return apiRequest<ManagementGrant>(
    `/management/grants/${encodeURIComponent(grantId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export function respondToManagementGrant(
  token: string,
  grantId: string,
  action: "accept" | "decline" | "revoke",
) {
  return apiRequest<ManagementGrant>(
    `/management/grants/${encodeURIComponent(grantId)}/${action}`,
    { method: "POST" }, token,
  );
}

export function inviteManagementTransfer(
  token: string,
  input: {
    recipientEmail: string;
    artistId?: string;
    releaseIds?: string[];
    allManagedReleases?: boolean;
    expiresAt?: string;
  },
) {
  return apiRequest<ManagementTransfer>(
    "/management/transfers", { method: "POST", body: JSON.stringify(input) }, token,
  );
}

export function respondToManagementTransfer(
  token: string,
  transferId: string,
  action: "accept" | "decline" | "cancel",
) {
  return apiRequest<ManagementTransfer>(
    `/management/transfers/${encodeURIComponent(transferId)}/${action}`,
    { method: "POST" }, token,
  );
}

export function getPlatformNotices(token: string) {
  return apiRequest<PlatformNoticeList>("/notices", { cache: "no-store" }, token);
}

export function markPlatformNoticeRead(token: string, noticeId: string) {
  return apiRequest<{ id: string; readAt: string }>(
    `/notices/${encodeURIComponent(noticeId)}/read`,
    { method: "POST" },
    token,
  );
}

export function sendBroadcastNotice(token: string, input: BroadcastNoticeInput, stepUpProof?: string) {
  return apiRequest<SentBroadcastNotice>(
    "/notices/broadcast",
    { method: "POST", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

export function getSentBroadcastNotices(token: string) {
  return apiRequest<{ notices: SentBroadcastNotice[] }>("/notices/sent", { cache: "no-store" }, token);
}

/** End a broadcast now (#2667): its banner and the public status line clear. */
export function endBroadcastNotice(token: string, noticeId: string) {
  return apiRequest<{ id: string; expiresAt: string }>(
    `/notices/${encodeURIComponent(noticeId)}/end`,
    { method: "POST" },
    token,
  );
}

export function getServiceStatus() {
  return apiRequest<{ status: ServiceStatus | null }>("/notices/status", { cache: "no-store", silentErrorCodes: [404, 500, 502, 503] });
}

/** Send a support request; the session, when there is one, links it to the person. */
export function sendSupportRequest(input: SupportRequestInput, token?: string | null) {
  return apiRequest<SupportRequestReceipt>(
    "/support/requests",
    { method: "POST", body: JSON.stringify(input), silentErrorCodes: [400, 429] },
    token,
  );
}

export function listAdminSupportRequests(token: string, status?: SupportRequestStatus) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return apiRequest<{ requests: AdminSupportRequest[]; counts: Record<SupportRequestStatus, number> }>(
    `/admin/support/requests${query}`,
    { cache: "no-store" },
    token,
  );
}

export function setSupportRequestStatus(token: string, id: string, status: SupportRequestStatus) {
  return apiRequest<{ id: string; status: SupportRequestStatus; statusChangedAt: string | null }>(
    `/admin/support/requests/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ status }) },
    token,
  );
}

export function getContactEmail(token: string) {
  return apiRequest<ContactEmailState>("/me/contact-email", { cache: "no-store" }, token);
}

/**
 * Sets or changes the address and sends the confirmation email. Fails with
 * code `email_unavailable` (503) when email is off or our mail service is
 * failing (the address is kept pending, so Resend works later), or
 * `email_send_failed` (502) when the mail server refused the address.
 */
export function setContactEmail(token: string, address: string) {
  return apiRequest<ContactEmailState>(
    "/me/contact-email",
    { method: "PUT", body: JSON.stringify({ address }) },
    token,
  );
}

/** Sends a fresh confirmation link for a pending address (409 if not pending). */
export function resendContactEmailConfirmation(token: string) {
  return apiRequest<ContactEmailState | null>("/me/contact-email/resend", { method: "POST" }, token);
}

export function removeContactEmail(token: string) {
  return apiRequest<null>("/me/contact-email", { method: "DELETE" }, token);
}

/** `optOuts` lists the categories to turn OFF; required ones are rejected (400). */
export function setContactEmailPreferences(token: string, optOuts: PlatformNoticeCategory[]) {
  return apiRequest<ContactEmailState>(
    "/me/contact-email/preferences",
    { method: "PUT", body: JSON.stringify({ optOuts }) },
    token,
  );
}

/** Public: the token comes from the confirmation email. 400 `invalid_or_expired` otherwise. */
export function confirmContactEmail(token: string) {
  return apiRequest<{ status: "confirmed" }>("/email/confirm", {
    method: "POST",
    body: JSON.stringify({ token }),
    silentErrorCodes: [400],
  });
}

/** Public and idempotent: the token comes from an unsubscribe link. 400 `invalid` otherwise. */
export function unsubscribeEmail(token: string) {
  return apiRequest<{ category: PlatformNoticeCategory; status: "unsubscribed" }>("/email/unsubscribe", {
    method: "POST",
    body: JSON.stringify({ token }),
    silentErrorCodes: [400],
  });
}

export function getOwnAccountStatus(token: string) {
  return apiRequest<OwnAccountStatus>("/account/status", { cache: "no-store" }, token);
}

export function getAdminAccountStatus(token: string, idOrAddress: string) {
  return apiRequest<AdminAccountStatus>(
    `/admin/accounts/${encodeURIComponent(idOrAddress)}/status`,
    { cache: "no-store" },
    token,
  );
}

export function suspendAccount(
  token: string,
  idOrAddress: string,
  input: { reason: AccountStatusReason; until?: string; note?: string },
  stepUpProof?: string,
) {
  return apiRequest<AdminAccountStatus>(
    `/admin/accounts/${encodeURIComponent(idOrAddress)}/suspend`,
    { method: "POST", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

export function unsuspendAccount(token: string, idOrAddress: string, input: { note?: string } = {}) {
  return apiRequest<AdminAccountStatus>(
    `/admin/accounts/${encodeURIComponent(idOrAddress)}/unsuspend`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function closeAccount(
  token: string,
  idOrAddress: string,
  input: { reason: AccountStatusReason; note?: string; scheduleErasure?: boolean; seriousBreach: boolean },
  stepUpProof?: string,
) {
  return apiRequest<AdminAccountStatus>(
    `/admin/accounts/${encodeURIComponent(idOrAddress)}/close`,
    { method: "POST", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

// ============ Admin step-up and audit log (#2173) ============

/** The header a destructive admin request carries its step-up proof in. */
export const ADMIN_STEP_UP_HEADER = "X-Admin-Step-Up";

function stepUpHeaders(proof: string | undefined): HeadersInit | undefined {
  return proof ? { [ADMIN_STEP_UP_HEADER]: proof } : undefined;
}

export function requestAdminStepUpChallenge(token: string) {
  return apiRequest<AdminStepUpChallenge>("/admin/step-up/challenge", { method: "POST" }, token);
}

export function verifyAdminStepUp(
  token: string,
  input: { address: string; signature: string; challengeToken: string },
) {
  return apiRequest<AdminStepUpProof>(
    "/admin/step-up/verify",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function buildAdminAuditQueryString(query: AdminAuditEventsQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function listAdminAuditEvents(token: string, query: AdminAuditEventsQuery = {}) {
  return apiRequest<AdminAuditEventsPage>(
    `/admin/audit-events${buildAdminAuditQueryString(query)}`,
    { cache: "no-store" },
    token,
  );
}

export function listRemixWatermarkDetections(token: string) {
  return apiRequest<RemixWatermarkDetectionList>(
    "/admin/remix-watermark/detections",
    { cache: "no-store" },
    token,
  );
}

export function startRemixWatermarkDetection(token: string, clip: File) {
  const body = new FormData();
  body.append("clip", clip);
  return apiRequest<RemixWatermarkDetection>(
    "/admin/remix-watermark/detections",
    { method: "POST", body },
    token,
  );
}

export function getRemixWatermarkDetection(token: string, id: string) {
  return apiRequest<RemixWatermarkDetection>(
    `/admin/remix-watermark/detections/${encodeURIComponent(id)}`,
    { cache: "no-store" },
    token,
  );
}

export function attachRemixWatermarkEvidence(
  token: string,
  id: string,
  subject: { subjectType: RemixWatermarkEvidenceSubjectType; subjectId: string },
) {
  return apiRequest<{ detection: RemixWatermarkDetection; bundleId: string; evidenceId: string }>(
    `/admin/remix-watermark/detections/${encodeURIComponent(id)}/evidence`,
    { method: "POST", body: JSON.stringify(subject) },
    token,
  );
}

// ============ Billing reconciliation report (#2497) ============

export const BILLING_RECONCILIATION_SECTIONS = [
  "purchases",
  "refunds",
  "disputes",
  "needs_review",
  "held_purchases",
  "credit_balance",
  "allowance",
  "subscription_invoices",
  "control_totals",
] as const;
export type BillingReconciliationSection = (typeof BILLING_RECONCILIATION_SECTIONS)[number];

/** Operator/admin: the whole report for one UTC month (`YYYY-MM`). Opening it is audit-logged. */
export function getBillingReconciliation(token: string, month: string) {
  return apiRequest<BillingReconciliationReport>(
    `/admin/billing/reconciliation/${encodeURIComponent(month)}`,
    { cache: "no-store" },
    token,
  );
}

/**
 * Operator/admin: one section of the report as CSV, fetched with the bearer
 * token (a plain link cannot send it) and returned as a Blob to download.
 */
export async function downloadBillingReconciliationCsv(
  token: string,
  month: string,
  section: BillingReconciliationSection,
): Promise<Blob> {
  const query = `format=csv&section=${encodeURIComponent(section)}`;
  const response = await fetch(
    `${API_BASE}/admin/billing/reconciliation/${encodeURIComponent(month)}?${query}`,
    { cache: "no-store", headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    let errorDetail = "";
    try {
      errorDetail = await response.text();
    } catch {
      // ignore
    }
    if (response.status === 401) invalidateStoredAuthSession();
    let details: unknown;
    try { details = JSON.parse(errorDetail); } catch { details = undefined; }
    throw new ApiRequestError(
      formatApiErrorMessage(response.status, response.statusText, errorDetail),
      response.status,
      details,
    );
  }
  return response.blob();
}

export function listEntitlementGrants(token: string, userId: string) {
  return apiRequest<EntitlementGrant[]>(
    `/admin/entitlements/grants?userId=${encodeURIComponent(userId)}`,
    { cache: "no-store" },
    token,
  );
}

/** Admins only, with a step-up proof (#2173): `403 step_up_required` without one. */
export function createEntitlementGrant(
  token: string,
  input: { userId: string; validUntil?: string | null; source?: EntitlementGrantSource; reason: string },
  stepUpProof?: string,
) {
  return apiRequest<EntitlementGrant>(
    "/admin/entitlements/grants",
    { method: "POST", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

/** Admins only, with a step-up proof. The grant is kept, marked revoked. */
export function revokeEntitlementGrant(token: string, grantId: string, stepUpProof?: string) {
  return apiRequest<EntitlementGrant>(
    `/admin/entitlements/grants/${encodeURIComponent(grantId)}`,
    { method: "DELETE", headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

// ============ Artist Pro subscription (#2407, Stripe test mode) ============

export type { BillingCurrency } from "./billingCurrency";

export type BillingState = {
  /** Whether subscribing works on this server. */
  available: boolean;
  /** The currencies checkout offers: `["usd"]` until the server enables EUR (#2496). */
  currencies: BillingCurrency[];
  /** Artist Pro prices in cents, per interval and currency. Display only. */
  prices: Record<BillingInterval, Record<BillingCurrency, number>>;
  /** True while only Stripe test keys are accepted: no real card is charged. */
  testMode: boolean;
  contactEmailConfirmed: boolean;
  /** A billing account exists, so Manage billing can open. */
  hasBillingAccount: boolean;
  plan: { plan: "free" | "pro"; source?: UsagePlan["source"]; validUntil?: string };
  subscription: {
    status: BillingSubscriptionStatus;
    interval: BillingInterval;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    pastDueSince: string | null;
    graceEndsAt: string | null;
    /** #2596: a card dispute pauses Pro until then; null when none. */
    disputeHoldUntil?: string | null;
  } | null;
  consent: SubscriptionConsentWording;
};

export function getBillingState(token: string) {
  return apiRequest<BillingState>("/billing/subscription", { cache: "no-store" }, token);
}

/**
 * Start a Stripe Checkout for Artist Pro. The server records the immediate-start
 * consent before it creates the session; the app then redirects to `url`.
 * 409 `contact_email_required` without a confirmed contact email; 503
 * `billing_unavailable` when subscriptions are not set up on this server.
 */
export function startSubscriptionCheckout(
  token: string,
  input: {
    interval: BillingInterval;
    acknowledgedImmediateStart: true;
    textVersion: string;
    /** The currency the person was shown. 409 `currency_unavailable` if the server does not offer it. */
    currency?: BillingCurrency;
  },
) {
  return apiRequest<{ url: string }>(
    "/billing/subscription/checkout",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** The Stripe Customer Portal: card, cancellation and invoices. */
export function openBillingPortal(token: string) {
  return apiRequest<{ url: string }>("/billing/portal", { method: "POST" }, token);
}

export function getWithdrawalState(token: string) {
  return apiRequest<WithdrawalState>("/billing/withdrawals", { cache: "no-store" }, token);
}

export function submitWithdrawal(
  token: string,
  input: { contract: WithdrawableContract["contract"]; subjectId: string; name: string },
) {
  return apiRequest<ContractWithdrawalView>(
    "/billing/withdrawals",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export type CreditPack = {
  id: CreditPackId;
  /** The price in cents, per currency. EUR prices include VAT; USD prices are before tax. */
  prices: Record<BillingCurrency, number>;
  /** Generation credits the pack buys, in USD cents. */
  creditsCents: number;
  isDefault: boolean;
};

export type CreditTopUpState = {
  /** Whether buying credits works on this server. */
  available: boolean;
  /** True while only Stripe test keys are accepted: no real card is charged. */
  testMode: boolean;
  contactEmailConfirmed: boolean;
  /** The currencies checkout offers: `["usd"]` until the server enables EUR (#2496). */
  currencies: BillingCurrency[];
  packs: CreditPack[];
  defaultPackId: CreditPackId;
  /** Credits bought and held for the 14-day withdrawal period. */
  heldCents: number;
  purchases: CreditPurchase[];
  /** The delivery wording (#1776), served by the backend. */
  consent: PurchaseConsentWording;
};

export function getCreditTopUpState(token: string) {
  return apiRequest<CreditTopUpState>("/billing/credits", { cache: "no-store" }, token);
}

/**
 * Start a Stripe Checkout for a credit pack. The server records the delivery
 * choice before it creates the session and takes the price from its own
 * catalogue; the app then redirects to `url`. 409 `contact_email_required`
 * without a confirmed contact email; 503 `billing_unavailable` when buying
 * credits is not set up on this server.
 */
export function startCreditCheckout(
  token: string,
  input: {
    packId: CreditPackId;
    /** The currency the person was shown. 409 `currency_unavailable` if the server does not offer it. */
    currency?: BillingCurrency;
    consent: { choice: "deliver_now" | "wait"; acknowledgedWaiver: boolean; textVersion: string };
  },
) {
  return apiRequest<{ url: string }>(
    "/billing/credits/checkout",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Ask for held credits now, which ends the right to withdraw from that purchase. */
export function deliverHeldCreditsNow(
  token: string,
  purchaseId: string,
  input: { acknowledgedWaiver: true; textVersion: string },
) {
  return apiRequest<CreditTopUpState>(
    `/billing/credits/purchases/${encodeURIComponent(purchaseId)}/deliver-now`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** The query string for `GET /admin/users`; empty values are left out. */
export function buildAdminUsersQueryString(params: AdminUsersQuery = {}): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) search.set("q", q);
  if (params.status) search.set("status", params.status);
  if (params.role) search.set("role", params.role);
  if (params.activeWithinDays) search.set("activeWithinDays", String(params.activeWithinDays));
  if (params.inactiveForDays) search.set("inactiveForDays", String(params.inactiveForDays));
  if (params.sort) search.set("sort", params.sort);
  if (params.order) search.set("order", params.order);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function getAdminUsersOverview(token: string) {
  return apiRequest<AdminUsersOverview>("/admin/users/overview", { cache: "no-store" }, token);
}

export function listAdminUsers(token: string, params: AdminUsersQuery = {}) {
  return apiRequest<AdminUsersPage>(`/admin/users${buildAdminUsersQueryString(params)}`, { cache: "no-store" }, token);
}

export function getAdminUser(token: string, id: string) {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`, { cache: "no-store" }, token);
}

export function getAdminAgentSessionEvents(token: string, sessionId: string) {
  return apiRequest<AdminAgentSessionEvents>(
    `/admin/agent-sessions/${encodeURIComponent(sessionId)}/events`,
    { cache: "no-store" },
    token,
  );
}

export function getPurchaseConsentWording() {
  return apiRequest<PurchaseConsentWording>("/purchase-consents/wording");
}

/** Record the buyer's choice BEFORE the purchase or mint is initiated. */
export function recordPurchaseConsent(
  token: string,
  input: {
    surface: PurchaseConsentSurface;
    subjectId: string;
    consented: boolean;
    acknowledgedWaiver: boolean;
    textVersion: string;
    licenseType?: string;
    subjectLabel?: string;
  },
) {
  return apiRequest<PurchaseConsentRecord>(
    "/purchase-consents",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Attach the payment to a consent once it is known. Best effort: delivery does not depend on it. */
export function linkPurchaseConsent(
  token: string,
  id: string,
  input: { transactionHash?: string; purchaseRef?: string },
) {
  return apiRequest<PurchaseConsentRecord>(
    `/purchase-consents/${encodeURIComponent(id)}/link`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function listPurchaseConsents(token: string) {
  return apiRequest<{ items: PurchaseConsentRecord[] }>("/purchase-consents", {}, token);
}

export async function getRegistrationStatus() {
  return apiRequest<RegistrationStatus>("/auth/registration");
}

export async function checkInvitationCode(code: string) {
  return apiRequest<InvitationCheck>("/auth/invitations/check", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function joinWaitlist(input: { email: string; kind: InvitationRole; consent: boolean }, token?: string | null) {
  return apiRequest<{ status: "joined" }>("/waitlist", { method: "POST", body: JSON.stringify(input) }, token);
}

export async function redeemInvitation(token: string, code: string) {
  return apiRequest<
    | { status: "redeemed"; role: InvitationRole }
    | { status: "already_member" }
    | { status: "invalid" | "expired" | "used" | "artist_cap_reached" }
  >("/invitations/redeem", { method: "POST", body: JSON.stringify({ code }) }, token);
}

export async function getMyInvitations(token: string) {
  return apiRequest<{
    foundingArtist: boolean;
    eligible: boolean;
    allowance: number;
    remaining: number;
    invitations: InvitationSummary[];
  }>(
    "/invitations/mine",
    {},
    token,
  );
}

export async function createMyInvitation(token: string) {
  return apiRequest<CreatedInvitation>("/invitations/mine", { method: "POST" }, token);
}

export async function listAdminInvitations(token: string) {
  return apiRequest<{
    mode: "open" | "invite";
    foundingArtists: { used: number; cap: number | null };
    invitations: InvitationSummary[];
  }>("/admin/invitations", {}, token);
}

export async function createAdminInvitation(
  token: string,
  input: { role: InvitationRole; maxUses?: number; expiresInDays?: number },
) {
  return apiRequest<CreatedInvitation>("/admin/invitations", { method: "POST", body: JSON.stringify(input) }, token);
}

export async function revokeAdminInvitation(token: string, id: string) {
  return apiRequest<InvitationSummary>(`/admin/invitations/${encodeURIComponent(id)}/revoke`, { method: "POST" }, token);
}

export async function listWaitlist(token: string) {
  return apiRequest<WaitlistEntry[]>("/admin/waitlist", {}, token);
}

export async function inviteWaitlistEntry(token: string, id: string) {
  return apiRequest<CreatedInvitation & { email: string }>(
    `/admin/waitlist/${encodeURIComponent(id)}/invite`,
    { method: "POST" },
    token,
  );
}

export async function deleteWaitlistEntry(token: string, id: string) {
  return apiRequest<{ deleted: true }>(`/admin/waitlist/${encodeURIComponent(id)}`, { method: "DELETE" }, token);
}

export function fileTakedownNotice(input: TakedownNoticeInput) {
  return apiRequest<TakedownNoticeReceipt>("/api/dmca/report", {
    method: "POST",
    body: JSON.stringify(input),
    silentErrorCodes: [400, 404, 429],
  });
}

export function getMyTakedownNotices(token: string) {
  return apiRequest<CreatorTakedownNotice[]>("/api/dmca/mine", {}, token);
}

export function fileTakedownCounterNotice(token: string, reportId: string, counterNotice: string) {
  return apiRequest<{ id: string; status: TakedownStatus }>(
    "/api/dmca/counter",
    { method: "POST", body: JSON.stringify({ reportId, counterNotice }) },
    token,
  );
}

export function listAdminTakedownNotices(token: string, status?: TakedownStatus) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return apiRequest<AdminTakedownNotice[]>(`/api/dmca${query}`, {}, token);
}

export function resolveTakedownNotice(
  token: string,
  reportId: string,
  input: { outcome: "upheld" | "rejected"; statementOfReasons?: string },
  stepUpProof?: string,
) {
  return apiRequest<{ outcome: "upheld" | "rejected"; trackId: string }>(
    `/api/dmca/${encodeURIComponent(reportId)}/resolve`,
    { method: "PATCH", body: JSON.stringify(input), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

// ---------------------------------------------------------------------------
// Your listening: the signed-in listener's own stats, from the plays they let
// Resonate remember. Local files send no play events, so they never count.
// ---------------------------------------------------------------------------

export const LISTENING_STATS_WINDOWS = [7, 30, 90, 365] as const;
export type ListeningStatsWindow = (typeof LISTENING_STATS_WINDOWS)[number];

interface ListeningStatsArtwork {
  releaseId: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
}

export interface ListeningStatsArtist extends ListeningStatsArtwork {
  artistId: string | null;
  name: string;
  plays: number;
  minutes: number;
  tracks: number;
}

export interface ListeningStatsTrack extends ListeningStatsArtwork {
  trackId: string;
  title: string;
  artistId: string | null;
  artistName: string;
  releaseTitle: string;
  plays: number;
  minutes: number;
  available: boolean;
}

export interface ListeningStats {
  schemaVersion: "listening-stats/v1";
  windowDays: ListeningStatsWindow;
  from: string;
  to: string;
  recording: boolean;
  truncated: boolean;
  summary: {
    plays: number;
    minutes: number;
    tracks: number;
    artists: number;
    newArtists: number;
    playedThroughRate: number | null;
    saves: number;
    previous: { plays: number; minutes: number };
  };
  /**
   * Plays in 15-minute UTC slots, oldest first: [slot since the epoch, plays,
   * listened seconds]. The browser groups them into local days, so the server
   * never needs the listener's time zone.
   */
  activity: Array<[slot: number, plays: number, seconds: number]>;
  topArtists: ListeningStatsArtist[];
  topTracks: ListeningStatsTrack[];
  genres: ListeningStatsTag[];
  moods: ListeningStatsTag[];
  moments: Record<ListeningMoment, number>;
  weekdayPlays: number;
  weekendPlays: number;
}

function resolveStatsArtwork<T extends ListeningStatsArtwork>(item: T): T {
  if (!item.artworkUrl && item.hasUploadedArtwork) {
    return { ...item, artworkUrl: getReleaseArtworkUrl(item.releaseId, { artworkRevision: item.artworkRevision }) };
  }
  return item;
}

export async function getListeningStats(
  token: string,
  options: { days: ListeningStatsWindow },
): Promise<ListeningStats> {
  const stats = await apiRequest<ListeningStats>(`/listening/stats?days=${options.days}`, { cache: "no-store" }, token);
  return {
    ...stats,
    topArtists: stats.topArtists.map(resolveStatsArtwork),
    topTracks: stats.topTracks.map(resolveStatsArtwork),
  };
}

/** A recent item's cover URL: the explicit artwork, else the canonical artwork endpoint. */
export function recentArtworkUrl(art: RecentArtwork): string | null {
  if (art.artworkUrl) return art.artworkUrl;
  return art.hasUploadedArtwork ? getReleaseArtworkUrl(art.releaseId, { artworkRevision: art.artworkRevision }) : null;
}

/** The releases and playlists the signed-in listener played most recently (newest first). */
export async function getRecentListening(token: string, options: { limit?: number } = {}): Promise<ListeningRecent> {
  const query = options.limit ? `?limit=${options.limit}` : "";
  return apiRequest<ListeningRecent>(`/listening/recent${query}`, { cache: "no-store" }, token);
}
