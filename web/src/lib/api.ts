import type { TrackLoudness } from "./loudness";
import {
  ApiRequestError,
  createApiRequest,
  formatApiErrorMessage,
  isApiStatusError,
} from "../shared/api/request";
import { createResonateApi } from "../shared/api/client";
import { isClientTelemetryRefused } from "../shared/api/playback";
import { invalidateStoredAuthSession, TOKEN_KEY } from "./authSession";
import { postFormWithProgress } from "./uploadWithProgress";
import { rememberDjAttribution } from "./discoveryAttribution";
import { withCurrentMyMixContext } from "./agentMyMix";
import type { BillingCurrency } from "./billingCurrency";
import type { RemixPartRole } from "./remixParts";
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

import type {
  APIFolder,
  APIListing,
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
  AdminSupportList,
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
  AgentSessionSteer,
  AgentSteerResponse,
  AskDjResponse,
  AgentSounds,
  AiDisclosure,
  AiDisclosureValidationIssue,
  AnalyticsConsentResponse,
  AnalyticsConsentUpdateResult,
  ArtistAnalyticsDashboard,
  ArtistClaim,
  ArtistClaimDecision,
  ArtistEnrichmentCandidate,
  ArtistEnrichmentSuggestions,
  ArtistParticipationStatus,
  ArtistProfile,
  ArtistRemixConsent,
  ArtistUploadsFor,
  ArtistSearchResult,
  ArtistSettingsResponse,
  ArtistSocialLinks,
  AttestationVoucher,
  BillingInterval,
  BillingReconciliationReport,
  BroadcastNoticeInput,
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
  CreditRequest,
  CreditRequestStatusFilter,
  CuratorProfile,
  CuratorReportingPolicy,
  DiscoveryJournal,
  DropsBrowseOptions,
  DropsBrowseResponse,
  EntitlementGrant,
  EntitlementGrantSource,
  FeaturedDrop,
  GenerationAnalytics,
  GenerationCreditBalance,
  GenerationListItem,
  GenerationQuoteResponse,
  GenerationStatusResponse,
  GenerationVersionRecord,
  SupportedGenerationDuration,
  HomeFeedResponse,
  HumanVerificationStatus,
  IncomingRemixApproval,
  InvitationCheck,
  InvitationRole,
  InvitationSummary,
  ListeningLaneContextKey,
  ListeningRecent,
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
  PlaybackConfirmationMode,
  PlaybackDevice,
  PlaybackIntentCommand,
  PlaybackIntentOutcome,
  PlaybackIntentResolveResponse,
  ProductAnalyticsInput,
  PublicCommunityProfileResponse,
  PunchlineClaimStatus,
  PunchlineCollectResult,
  PunchlineCollectibleItem,
  PunchlineDrop,
  PunchlineDropHolders,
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
  ReleaseRightsUpgradeRequestStatus,
  ReleaseRightsUpgradeRequestedRoute,
  ReleaseWithdrawalState,
  RemixApproval,
  RemixApprovalStatus,
  RemixEligibilityResponse,
  RemixMashupCandidate,
  RemixProjectApprovalState,
  RemixWatermarkDetection,
  RemixWatermarkDetectionList,
  RemixWatermarkEvidenceSubjectType,
  ResourceManagementAccess,
  RightsEvidenceBundleInput,
  RightsEvidenceBundleRecord,
  RightsEvidenceInput,
  RightsRouteReassessmentRecord,
  RightsRouteReassessmentTrigger,
  SentBroadcastNotice,
  ServiceStatus,
  SongRecommendationsResponse,
  StemAnalysisResult,
  StemMintAuthorization,
  SuggestedMomentRange,
  SupportRequestInput,
  SupportRequestReceipt,
  FeedbackInput,
  SupportKind,
  SupportRequestStatus,
  TakedownNoticeInput,
  TakedownNoticeReceipt,
  TakedownStatus,
  TasteEditPreviewResponse,
  TasteMemoryResponse,
  TasteMemorySettings,
  TasteSignalControl,
  Track,
  TrackArtistNote,
  TrackArtistIntro,
  TrackDescriptor,
  TrackDescriptorVocabulary,
  TrustedSourceArtistLinkRecord,
  TrustedSourceLinkRequestRecord,
  TrustedSourceTrustLevel,
  TrustedSourceType,
  UploadAllowance,
  UploadRightsRoute,
  UsageSummary,
  WaitlistEntry,
  WalletRecord,
  WelcomeFundsClaim,
  WelcomeFundsStatus,
  WithdrawableContract,
  WithdrawalState,
  BillingReconciliationSection,
  BillingState,
  CreditTopUpState,
  DescriptorCoverageReport,
  ListeningStats,
  ListeningStatsArtwork,
  ListeningStatsWindow,
  ArtistYearRecap,
  YearRecap,
  OfficialStemType,
  PayeeVerificationState,
  ReleaseContentProtectionData,
  ReleaseRightsUpgradeRequestRecord,
  RemixPartsGenerateResult,
  RemixProject,
  RemixProjectPatch,
  RemixPublishResult,
  TrustTier,
} from "../shared/api/types";
import { OFFICIAL_STEM_TYPES } from "../shared/api/constants";

export type * from "../shared/api/types";
export type { AuthVerifyInput, AuthVerifyResponse } from "../shared/api/auth";
export type { CreatePlaylistInput, UpdatePlaylistInput } from "../shared/api/playlists";
export type { LibraryTrackInput } from "../shared/api/library";
export { BILLING_RECONCILIATION_SECTIONS, LISTENING_STATS_WINDOWS, OFFICIAL_STEM_TYPES } from "../shared/api/constants";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export { ApiRequestError };

const PUBLIC_RELEASE_ROUTES = new Set([
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
]);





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
  // #2836: public catalog calls answer for the signed-in viewer.
  ambientToken: () => viewerSessionToken(),
});

/**
 * The signed-in viewer's session token, or null (server render, signed out,
 * storage blocked). Public reads send it so restricted catalog content (#2836)
 * — releases, shows, search results — is shown to the accounts allowed to see
 * it; the server treats a missing or expired token as signed out.
 */
export function viewerSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** `Authorization` header for a public read made with plain `fetch`. */
export function viewerAuthHeaders(): Record<string, string> {
  const token = viewerSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Endpoints shared with other clients (src/shared/api), bound to this app's origin and session.
const sharedApi = createResonateApi({ baseUrl: API_BASE, request: apiRequest });

export const {
  fetchNonce,
  verifySignature,
} = sharedApi.auth;

export const {
  getReleaseArtworkUrl,
  getReleaseTrackStreamUrl,
  getStemPreviewUrl,
  resolveApiAssetUrl,
  mapTopArtistItem,
  mapPublicPlaylistSummary,
  getTrack,
  getPlayerTrackActions,
  getTrackAbout,
  listArtistReleases,
  listMyReleases,
  listPublishedReleases,
  fetchTrendingTracks,
  fetchTopArtists,
  listPublicPlaylists,
  getArtistPublic,
} = sharedApi.catalog;

export const {
  recordPlaybackCompleted,
  recordPlaybackEvent,
  startCountedPlay,
  finishCountedPlay,
} = sharedApi.playback;
export { isClientTelemetryRefused };

export const {
  createPlaylistAPI,
  listPlaylistsAPI,
  getPlaylistAPI,
  updatePlaylistAPI,
  setPlaylistVisibilityAPI,
  deletePlaylistAPI,
  getPublicPlaylistAPI,
  savePlaylistAPI,
  listSavedPlaylistsAPI,
  removeSavedPlaylistAPI,
} = sharedApi.playlists;

export const {
  saveLibraryTrackAPI,
  saveLibraryTracksAPI,
  listLibraryTracksAPI,
  getLibraryTrackAPI,
  deleteLibraryTrackAPI,
  deleteLibraryTracksAPI,
  clearLocalLibraryAPI,
  lookupAlbumReleasesAPI,
  lookupAlbumReleaseDetailsAPI,
  listCatalogMatchesAPI,
  listCatalogSwapsAPI,
  swapForCatalogAPI,
  restoreOwnFilesAPI,
  declineCatalogMatchesAPI,
  getPersonalUploadsAPI,
  getAdminPersonalUploadsAPI,
  setPersonalUploadsBlockedAPI,
  removePersonalUploadsOfAPI,
  startPersonalUploadAPI,
  completePersonalUploadAPI,
  deletePersonalUploadAPI,
  getPersonalUploadLinkAPI,
} = sharedApi.library;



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

/** An uploaded artist picture comes back as a path on the API (#3031). */
function withArtistImage<T extends { imageUrl?: string | null }>(artist: T): T {
  return artist.imageUrl ? { ...artist, imageUrl: resolveApiAssetUrl(artist.imageUrl) } : artist;
}

export async function getArtistMe(token: string) {
  const isMockAuth = (typeof window !== "undefined" && localStorage.getItem("resonate.mock_auth") === "true") || process.env.NEXT_PUBLIC_MOCK_AUTH === "true";

  if (isMockAuth) {
    // Artist setup tests need an account that has no profile yet.
    if (typeof window !== "undefined" && localStorage.getItem("resonate.mock_artist") === "none") return null;
    return {
      id: "test-artist-id",
      userId: "test-user",
      displayName: "Test Artist",
      payoutAddress: "0x742d35Cc6634C0532925a3b844Bc17e7595f1ea2c",
      remixConsent: "allowed" as const,
    };
  }
  const artist = await apiRequest<ArtistProfile | null>("/artists/me", { silentErrorCodes: [401] }, token);
  return artist ? withArtistImage(artist) : artist;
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
    return Array.isArray(results) ? results.map(withArtistImage) : [];
  } catch {
    return [];
  }
}

/** Claim requests surface search failures so an outage cannot look like no matching artist. */
export async function searchArtistsForClaim(token: string, query: string, limit = 10): Promise<ArtistSearchResult[]> {
  const params = new URLSearchParams({ q: query.trim(), limit: String(limit) });
  const results = await apiRequest<ArtistSearchResult[]>(`/artists/search?${params}`, { cache: "no-store" }, token);
  return Array.isArray(results) ? results.map(withArtistImage) : [];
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
  input: { remixConsent?: ArtistRemixConsent; uploadsFor?: ArtistUploadsFor },
) {
  return apiRequest<ArtistSettingsResponse>(
    `/artists/${encodeURIComponent(artistId)}/settings`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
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

/** A focus session an assistant started (#2824), as the player banner shows it. */
export interface AssistantFocusSession {
  id: string;
  state: "waiting_for_listener" | "playing" | "declined" | "ended";
  minutes: number;
  energy: "low" | "medium" | "high" | null;
  vocals: boolean;
  trackCount: number;
  startedAt: string;
  endsAt: string;
  minutesLeft: number;
  endReason: string | null;
  artists: Array<{ artistId: string | null; name: string; trackCount: number; url: string | null }>;
}

export async function getCurrentFocusSession(token: string) {
  return apiRequest<{ session: AssistantFocusSession | null }>("/assistant-focus/current", { cache: "no-store" }, token);
}

export async function stopFocusSession(token: string, sessionId: string) {
  return apiRequest<{ session: AssistantFocusSession }>(
    `/assistant-focus/${encodeURIComponent(sessionId)}/stop`,
    { method: "POST" },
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


export const { getArtistFollowStatus, followArtist, unfollowArtist } = sharedApi.follows;

export async function createArtist(
  token: string,
  input: { displayName: string; payoutAddress?: string; uploadsFor?: ArtistUploadsFor }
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
  return withArtistImage(await apiRequest<ArtistProfile>(
    `/artists/${artistId}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token
  ));
}

/** #3031: upload the artist's own picture. The answer is the updated profile. */
export async function uploadArtistImage(token: string, artistId: string, image: File) {
  const body = new FormData();
  body.append("image", image);
  return withArtistImage(await apiRequest<ArtistProfile>(
    `/artists/${encodeURIComponent(artistId)}/image`,
    { method: "POST", body },
    token
  ));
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
  token: string,
) {
  return apiRequest<CuratorProfile>(`/metadata/curators/${address.toLowerCase()}/verification`, {
    method: "POST",
    body: JSON.stringify(input),
  }, token);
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
/** Whether the signed-in fan has earned a reserved free moment (#3144). */
export async function fetchPunchlineClaimStatus(momentId: string, token: string) {
  return apiRequest<PunchlineClaimStatus>(
    `/punchline/moments/${encodeURIComponent(momentId)}/claim-status`,
    {},
    token,
  );
}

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

/** Owner-only: who holds a drop's moments (#3146). */
export async function getPunchlineDropHolders(dropId: string, token: string) {
  return apiRequest<PunchlineDropHolders>(
    `/punchline/me/drops/${encodeURIComponent(dropId)}/holders`,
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

/** #3033: how loud a track is over time, or null while it isn't measured or can't be streamed. */
export async function getTrackLoudness(trackId: string, token?: string | null): Promise<TrackLoudness | null> {
  try {
    return await apiRequest<TrackLoudness>(`/catalog/tracks/${encodeURIComponent(trackId)}/loudness`, { silentErrorCodes: [404] }, token);
  } catch (error) {
    if (isApiStatusError(error, [404])) return null;
    throw error;
  }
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

/** Catalog genre coverage for the AI DJ (#2777). Admin only. */
export async function getDescriptorCoverage(token: string): Promise<DescriptorCoverageReport> {
  return apiRequest<DescriptorCoverageReport>("/admin/descriptors/coverage", { cache: "no-store" }, token);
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

export function uploadStems(
  token: string,
  formData: FormData,
  onProgress?: (sent: number) => void,
) {
  return postFormWithProgress<{ releaseId: string; status: string }>(`${API_BASE}/ingestion/upload`, formData, {
    token,
    onProgress,
    onUnauthorized: () => invalidateStoredAuthSession(),
  });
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
  input: { title?: string; status?: string; primaryArtist?: string; moods?: string[] }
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

/** Longest artist note, in characters (mirrors the backend, #2794). */
export const TRACK_ARTIST_NOTE_MAX_LENGTH = 280;

/**
 * Write or replace the artist's note on a track (#2794). Owner or a manager
 * with track-metadata rights. `assisted` marks a draft from the assistant.
 */
export async function setTrackArtistNote(
  token: string,
  releaseId: string,
  trackId: string,
  input: { text: string; assisted?: boolean },
) {
  return apiRequest<TrackArtistNote>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/** A suggested note and mood tags from stored facts (#2798). Nothing is saved. */
export type TrackNoteDraft = {
  note: string;
  moods: string[];
  basis: Array<"release" | "credits" | "measurement" | "descriptor">;
  thin: boolean;
  draftedBy: "rules" | "model";
};

export async function draftTrackArtistNote(token: string, releaseId: string, trackId: string) {
  return apiRequest<TrackNoteDraft>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note/draft`,
    { method: "POST" },
    token,
  );
}

/** The artist removes their note on a track (#2794). */
export async function deleteTrackArtistNote(token: string, releaseId: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "DELETE" },
    token,
  );
}

/** An operator takes an artist's note down after a report (#2794). */
export async function removeTrackArtistNoteAsOperator(token: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/admin/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "DELETE" },
    token,
  );
}

/** The intro a listener hears for a track (#2795); 404 unless an active intro of a playable track. */
export function getTrackIntroAudioUrl(trackId: string): string {
  return `${API_BASE}/catalog/tracks/${encodeURIComponent(trackId)}/intro/audio`;
}

/**
 * Save or replace a track's intro (#2795): the recording or file, and the
 * artist's confirmation that it is their own voice.
 */
export async function uploadTrackIntro(
  token: string,
  releaseId: string,
  trackId: string,
  audio: Blob,
  filename: string,
) {
  const form = new FormData();
  form.append("ownVoice", "true");
  form.append("intro", audio, filename);
  return apiRequest<TrackArtistIntro>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "PUT", body: form },
    token,
  );
}

/** The artist removes their intro (#2795). */
export async function deleteTrackIntro(token: string, releaseId: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "DELETE" },
    token,
  );
}

/** An operator takes an intro down after a report (#2795). */
export async function removeTrackIntroAsOperator(token: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/admin/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "DELETE" },
    token,
  );
}

/** The saved intro as an object URL for the people who manage the release (#2795). */
export async function getOwnerTrackIntroObjectUrl(
  token: string,
  releaseId: string,
  trackId: string,
): Promise<string | undefined> {
  if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return undefined;
  const response = await fetch(
    `${API_BASE}/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro/audio`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) return undefined;
  return URL.createObjectURL(await response.blob());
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







// ========== Public & saved playlists ==========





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

/**
 * A session start (#2749). `firstTrackIds` are picks already recorded for the session, so playback
 * can begin at once; `refining` says more picks follow as live session events.
 */
export interface AgentSessionStartResult {
  status: string;
  sessionId?: string;
  firstTrackIds?: string[];
  refining?: boolean;
  /** The run failed (unlike a run that found nothing to play). */
  failed?: boolean;
}

export async function startAgentSession(
  token: string,
  input?: { preferences?: AgentNextPreferences },
): Promise<AgentSessionStartResult> {
  return apiRequest<AgentSessionStartResult>(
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
  return withHistoryArtwork(await apiRequest<AgentSession[]>("/agents/config/history", {}, token));
}

/** Everything the AI DJ page shows at load, in one request (#2752); see `lib/agentPage`. */
export type AgentPageData = {
  config: AgentConfig | null;
  history: AgentSession[] | null;
  historySummary: AgentHistorySummary | null;
  sounds: AgentSounds | null;
  /** The explicit choice the Sounds counts were read with. */
  soundsAllowExplicit: boolean | null;
  rightNow: AgentRightNow | null;
  mixVocabulary: AgentMixVocabulary;
  tasteMemory: TasteMemoryResponse | null;
  discoveries: DiscoveryJournal | null;
  /** Parts that failed (null above); the page asks for each of them on its own. */
  failed: string[];
};

export async function getAgentPage(token: string, context: ListeningLaneContextKey): Promise<AgentPageData> {
  const page = await apiRequest<AgentPageData>(
    `/agents/config/page?context=${encodeURIComponent(context)}`,
    { cache: "no-store" },
    token,
  );
  if (page.history) withHistoryArtwork(page.history);
  if (page.discoveries) withJournalArtwork(page.discoveries);
  return page;
}

function withHistoryArtwork(sessions: AgentSession[]): AgentSession[] {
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
  return withJournalArtwork(journal);
}

function withJournalArtwork(journal: DiscoveryJournal): DiscoveryJournal {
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

/**
 * "Ask the DJ" (#2773): routes one sentence and, for a question, answers from
 * the playing track's grounded facts. Changes nothing; the sentence is not kept.
 */
export async function askDj(
  token: string,
  input: { text: string; sessionId?: string | null; currentTrackId?: string | null },
): Promise<AskDjResponse> {
  return apiRequest<AskDjResponse>(
    "/sessions/agent/ask",
    {
      method: "POST",
      body: JSON.stringify({
        text: input.text,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.currentTrackId ? { currentTrackId: input.currentTrackId } : {}),
      }),
      silentErrorCodes: [400, 429],
    },
    token,
  );
}

/**
 * #2772: steer the live session in a sentence ("a bit slower", "no more drill").
 * The text travels only in this request body; the server reads it once and
 * neither stores nor logs it. The answer is the steer to send with each pick.
 */
export async function steerAgentSession(
  token: string,
  input: { sessionId: string; text: string; currentTrackId?: string; steer?: AgentSessionSteer | null },
): Promise<AgentSteerResponse> {
  const { steer, ...rest } = input;
  return apiRequest<AgentSteerResponse>(
    "/sessions/agent/steer",
    {
      method: "POST",
      body: JSON.stringify({ ...rest, ...(steer ? { steer } : {}) }),
      silentErrorCodes: [400, 429],
    },
    token,
  );
}

export async function getAgentNextPick(
  token: string,
  /** `count`: how many picks to serve; a full batch when absent. */
  input: { sessionId: string; preferences?: AgentNextPreferences; count?: number },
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










export function isGenerationStatusComplete(status: GenerationStatusResponse["status"]) {
  return status === "complete" || status === "completed";
}

export async function quoteGeneration(
  token: string,
  input: {
    durationSeconds?: SupportedGenerationDuration;
    parentTrackId?: string;
    targetSection?: string;
    editInstruction?: string;
  }
) {
  return apiRequest<GenerationQuoteResponse>(
    "/generation/quote",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

/** When this account confirmed being 18 or older, or null (#3000). */
export async function getAdultConfirmation(token: string) {
  return apiRequest<{ confirmedAt: string | null }>("/generation/adult-confirmation", { cache: "no-store" }, token);
}

export async function confirmAdult(token: string) {
  return apiRequest<{ confirmedAt: string | null }>(
    "/generation/adult-confirmation",
    { method: "POST", body: JSON.stringify({ confirmed: true }) },
    token
  );
}

export async function createGeneration(
  token: string,
  input: {
    prompt: string;
    /** Left out for a listener: the server keeps the track on their account. */
    artistId?: string;
    negativePrompt?: string;
    seed?: number;
    durationSeconds?: SupportedGenerationDuration;
    parentTrackId?: string;
    editInstruction?: string;
    targetSection?: string;
  }
) {
  return apiRequest<{ jobId: string }>(
    "/generation/create",
    { method: "POST", body: JSON.stringify(input) },
    token
  );
}

export async function getGenerationVersions(token: string, trackId: string) {
  return apiRequest<GenerationVersionRecord[]>(
    `/generation/tracks/${encodeURIComponent(trackId)}/versions`,
    { cache: "no-store" },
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

/* ------------------------------------------------------------------ */
/* "Ask the artist" (#3133): uses with no fixed price                   */
/* ------------------------------------------------------------------ */

export const LICENSE_REQUEST_NAME_MAX = 120;
export const LICENSE_REQUEST_PROJECT_MAX = 1000;
export const LICENSE_REQUEST_MEDIA_MAX = 300;
export const LICENSE_REQUEST_CONTACT_MAX = 200;
export const LICENSE_REQUEST_REPLY_MAX = 1000;

/** What is asked for: business use of a song, or releasing a remix outside Resonate. */
export type LicenseRequestKind = "business_use" | "release_outside";
export type LicenseRequestStatus = "pending" | "open" | "declined";

export interface LicenseUseRequest {
  id: string;
  kind: LicenseRequestKind;
  status: LicenseRequestStatus;
  requesterName: string;
  project: string;
  media: string | null;
  reply: string | null;
  createdAt: string;
  decidedAt: string | null;
  track: { id: string; title: string; releaseId: string | null };
  artist: { id: string; displayName: string };
}

/** A request as the artist sees it: with how to reach the person who asked. */
export interface IncomingLicenseUseRequest extends LicenseUseRequest {
  contact: string | null;
}

export interface LicenseRequestInput {
  trackId: string;
  kind: LicenseRequestKind;
  requesterName: string;
  project: string;
  media?: string;
  contact?: string;
}

/** Send a request to the artist of a track. It is a message: nothing is bought or granted. */
export function createLicenseRequest(token: string, input: LicenseRequestInput) {
  const media = input.media?.trim();
  const contact = input.contact?.trim();
  return apiRequest<LicenseUseRequest>(
    "/license-requests",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trackId: input.trackId,
        kind: input.kind,
        requesterName: input.requesterName.trim(),
        project: input.project.trim(),
        ...(media ? { media } : {}),
        ...(contact ? { contact } : {}),
      }),
      // Expected refusals (own track, already asked, daily limit) are shown in the form.
      silentErrorCodes: [403, 409, 429],
    },
    token,
  );
}

export function listSentLicenseRequests(token: string) {
  return apiRequest<LicenseUseRequest[]>("/license-requests/sent", {}, token);
}

export function listIncomingLicenseRequests(token: string) {
  return apiRequest<IncomingLicenseUseRequest[]>("/license-requests/incoming", {}, token);
}

export function countIncomingLicenseRequests(token: string) {
  return apiRequest<{ pending: number }>("/license-requests/incoming/count", {}, token);
}

export function answerLicenseRequest(
  token: string,
  requestId: string,
  answer: "open" | "decline",
  reply?: string,
) {
  return apiRequest<IncomingLicenseUseRequest>(
    `/license-requests/${encodeURIComponent(requestId)}/answer`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer, ...(reply?.trim() ? { reply: reply.trim() } : {}) }),
    },
    token,
  );
}

/** The server's reason code for a refused request, when it sent one. */
export function licenseRequestErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiRequestError)) return null;
  const details = error.details as { code?: unknown; message?: { code?: unknown } } | undefined;
  const code = details?.code ?? details?.message?.code;
  if (typeof code === "string") return code;
  return error.status === 429 ? "daily_limit" : null;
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

export type Lyria4JobDecision = "undecided" | "kept" | "discarded";

export type Lyria4QuoteRequest = {
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
  inputBytes?: number;
};

export type Lyria4QuoteResponse = {
  quoteId: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  grantSnapshot?: {
    grantId: string;
    sourceTrackId: string;
    sourceVersion: string;
    rightsCleared: boolean;
    creatorConsented: boolean;
    instrumentalOnly: boolean;
  };
  expiresAt: string;
  quoteSignature: string;
};

export type Lyria4EnqueueJobRequest = {
  quoteId: string;
  quoteSignature: string;
  expiresAt: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  userApprovedQuote: boolean;
  idempotencyKey: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
};

export type Lyria4AccompanimentJobView = {
  id: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quoteId: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  status: string;
  attemptCount: number;
  creditStatus: string;
  creditDebitedCents: number;
  creditRefundedCents: number;
  audioAvailable: boolean;
  outputMimeType: string | null;
  outputBytes: number | null;
  outputSha256: string | null;
  outputDurationSeconds: number | null;
  outputIsolationStatus: string | null;
  quarantineReason: string | null;
  lineageEvidence: Record<string, unknown> | null;
  markingEvidence: Record<string, unknown> | null;
  failureCode: string | null;
  failureMessage: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  reconciledAt: string | null;
  decisionState: Lyria4JobDecision | string;
  decidedAt: string | null;
  canMixOverSource: boolean;
  privatePilotOnly: true;
  createdAt: string;
  updatedAt: string;
};

export type Lyria4PreservationVerification = {
  jobId: string;
  sourceOrigin: "stored_stem" | "simulated_fixture";
  levelMatchGainDb: number;
  fadeSeconds: number;
  report: {
    intact: boolean;
    checkedSamples: number;
    mismatchedSamples: number;
    firstMismatchSampleIndex: number | null;
    editStartFrame: number;
    editEndFrame: number;
    fadeFrames: number;
    sourceSha256: string;
    compositeSha256: string;
  };
};

export async function createLyria4Quote(
  token: string,
  projectId: string,
  body: Lyria4QuoteRequest,
): Promise<Lyria4QuoteResponse> {
  return apiRequest<Lyria4QuoteResponse>(
    `/remix/projects/${projectId}/lyria4/quote`,
    { method: "POST", body: JSON.stringify(body) },
    token,
  );
}

export async function enqueueLyria4Job(
  token: string,
  projectId: string,
  body: Lyria4EnqueueJobRequest,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs`,
    { method: "POST", body: JSON.stringify(body) },
    token,
  );
}

export async function listLyria4Jobs(
  token: string,
  projectId: string,
): Promise<Lyria4AccompanimentJobView[]> {
  return apiRequest<Lyria4AccompanimentJobView[]>(
    `/remix/projects/${projectId}/lyria4/jobs`,
    undefined,
    token,
  );
}

export async function getLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}`,
    undefined,
    token,
  );
}

export async function cancelLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
    token,
  );
}

export async function reconcileLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/reconcile`,
    { method: "POST" },
    token,
  );
}

export async function updateLyria4JobDecision(
  token: string,
  projectId: string,
  jobId: string,
  decision: Lyria4JobDecision,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/decision`,
    { method: "PATCH", body: JSON.stringify({ decision }) },
    token,
  );
}

export async function verifyLyria4JobPreservation(
  token: string,
  projectId: string,
  jobId: string,
  fadeSeconds?: number,
): Promise<Lyria4PreservationVerification> {
  return apiRequest<Lyria4PreservationVerification>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/verify-preservation`,
    {
      method: "POST",
      body: JSON.stringify(
        typeof fadeSeconds === "number" ? { fadeSeconds } : {},
      ),
    },
    token,
  );
}

export async function fetchLyria4JobAudio(
  token: string,
  projectId: string,
  jobId: string,
): Promise<ArrayBuffer> {
  const response = await fetch(
    `${API_BASE}/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/audio`,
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

/** Who reads "Describe it" words: the device only, or the device then a model. */
export type RemixDescribeReaderResponse = { reader: "device" | "assisted" };

/** Whether the server's optional model reader for "Describe it" is on. */
export async function getRemixDescribeReader(token: string) {
  return apiRequest<RemixDescribeReaderResponse>(
    "/remix/describe",
    { silentErrorCodes: [401, 403, 404, 429, 500, 503] },
    token
  );
}

/**
 * Asks the model reader to read a description the device left partly
 * unread. The answer is untrusted: check it with `sanitizeAssistedDirectives`.
 */
export async function readRemixDescription(token: string, text: string) {
  return apiRequest<RemixDescribeReaderResponse & { directives: unknown[] }>(
    "/remix/describe",
    {
      method: "POST",
      body: JSON.stringify({ text }),
      silentErrorCodes: [400, 401, 403, 404, 429, 500, 503],
    },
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

/** "Tell us" (#3034): how a page feels, with words and a picture when the person adds them. */
export function sendFeedback(token: string, input: FeedbackInput) {
  const body = new FormData();
  body.append("feeling", input.feeling);
  body.append("page", input.page);
  body.append("appVersion", input.appVersion);
  if (input.message) body.append("message", input.message);
  if (input.moment) body.append("moment", input.moment);
  if (input.screenshot) body.append("screenshot", input.screenshot);
  return apiRequest<{ id: string; createdAt: string }>(
    "/support/feedback",
    { method: "POST", body, silentErrorCodes: [400, 429] },
    token,
  );
}

export function listAdminSupportRequests(
  token: string,
  filter: { status?: SupportRequestStatus; kind?: SupportKind; page?: string } = {},
) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter)) if (value) query.set(name, value);
  return apiRequest<AdminSupportList>(
    `/admin/support/requests${query.size ? `?${query}` : ""}`,
    { cache: "no-store" },
    token,
  );
}

/** The picture someone added to their feedback. Opening it is recorded. */
export async function getFeedbackScreenshot(token: string, id: string): Promise<Blob> {
  const response = await fetch(`${API_BASE}/admin/support/requests/${encodeURIComponent(id)}/screenshot`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("The picture could not be loaded.");
  return response.blob();
}

export function setSupportRequestStatus(token: string, id: string, status: SupportRequestStatus) {
  return apiRequest<{ id: string; status: SupportRequestStatus; statusChangedAt: string | null }>(
    `/admin/support/requests/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ status }) },
    token,
  );
}

/** #2895: the caller's identity check with the payment provider. */
export function getPayeeVerification(token: string) {
  return apiRequest<PayeeVerificationState>("/payee-verification/me", { cache: "no-store" }, token);
}

/**
 * #2895: start or resume the payment provider's identity check. Returns the
 * provider's link; the browser goes there and comes back to Settings → Get paid.
 */
export function startPayeeOnboarding(token: string, country: string) {
  return apiRequest<{ url: string }>(
    "/payee-verification/onboarding",
    { method: "POST", body: JSON.stringify({ country }) },
    token,
  );
}

/** How the signed-in person can sign in (#2877). */
export type SignInMethodsState = {
  passkeys: Array<{ id: string; addedAt: string; lastUsedAt: string }>;
  /** Email sign-ins added next to a passkey (#2877). */
  emails?: Array<{ id: string; addedAt: string }>;
  /** A passkey added to an account whose main key is an email sign-in (#2877). */
  addedPasskeys?: Array<{ id: string; addedAt: string }>;
};

export type EmailSignerRecord = {
  signerAddress: string;
  passkeyPubX: string;
  passkeyPubY: string;
  passkeyIdHash: string;
  ownAccountAddress?: string;
};

/**
 * Records an email sign-in the passkey has just approved on the account.
 * Fails with a `code`: `not_installed` (the approval is not on the account
 * yet), `email_has_account` or `email_in_use` (one email, one account),
 * `passkey_mismatch`.
 */
export function addEmailSignInMethod(token: string, record: EmailSignerRecord) {
  return apiRequest<{ id: string; addedAt: string }>(
    "/me/sign-in-methods/email",
    { method: "POST", body: JSON.stringify(record) },
    token,
  );
}

/** Same refusals as `addEmailSignInMethod`, except `not_installed`: asked before the passkey approves. */
export function checkEmailSignInMethod(token: string, record: EmailSignerRecord) {
  return apiRequest<{ ok: true }>(
    "/me/sign-in-methods/email/check",
    { method: "POST", body: JSON.stringify(record) },
    token,
  );
}

/**
 * Forgets the email sign-in once the passkey has removed it from the account.
 * Fails with code `still_installed`.
 */
export function removeEmailSignInMethod(token: string) {
  return apiRequest<{ removed: boolean }>("/me/sign-in-methods/email", { method: "DELETE" }, token);
}

/** The passkey account an email signer was added to, or null. Public; grants nothing. */
export async function lookupEmailSigner(signerAddress: string) {
  const result = await apiRequest<{
    account: { accountAddress: string; chainId: number; passkey: { pubX: string; pubY: string; idHash: string } } | null;
  }>("/auth/email-signer/lookup", { method: "POST", body: JSON.stringify({ signerAddress }) });
  return result.account;
}

export type AddedPasskeyRecord = { pubX: string; pubY: string; idHash: string; issuedAt: string; signature: string };

/**
 * Whether this account can take a passkey as a second method. Asked before the
 * device creates one. Fails with code `passkey_account`.
 */
export function checkPasskeySignInMethod(token: string) {
  return apiRequest<{ ok: true }>("/me/sign-in-methods/passkey/check", { method: "POST" }, token);
}

/**
 * Records a passkey the account's main key has just installed. Fails with a
 * `code`: `not_installed`, `passkey_not_proven`, `passkey_has_account`,
 * `passkey_in_use`, `passkey_account`.
 */
export function addPasskeySignInMethod(token: string, record: AddedPasskeyRecord) {
  return apiRequest<{ id: string; addedAt: string }>(
    "/me/sign-in-methods/passkey",
    { method: "POST", body: JSON.stringify(record) },
    token,
  );
}

/** Forgets the added passkey once the account has removed it. Fails with code `still_installed`. */
export function removePasskeySignInMethod(token: string) {
  return apiRequest<{ removed: boolean }>("/me/sign-in-methods/passkey", { method: "DELETE" }, token);
}

/** The email account a passkey was added to, or null. Public; grants nothing. */
export async function lookupPasskeySigner(key: { pubKeyX: string; pubKeyY: string }) {
  const result = await apiRequest<{
    account: { accountAddress: string; chainId: number; ownerAddress: string } | null;
  }>("/auth/passkey-signer/lookup", { method: "POST", body: JSON.stringify(key) });
  return result.account;
}

export function getSignInMethods(token: string) {
  return apiRequest<SignInMethodsState>("/me/sign-in-methods", { cache: "no-store" }, token);
}

export function getContactEmail(token: string) {
  return apiRequest<ContactEmailState>("/me/contact-email", { cache: "no-store" }, token);
}

/**
 * #2876: after an email sign-in, lets the server ask the sign-in provider
 * which address the session belongs to and keep it as the notice address.
 * `saved` is false when the account already has an address.
 */
export function saveSignInEmailAsContact(token: string, proof: { authorization: string; stamp: string; timestamp: string }) {
  return apiRequest<{ saved: boolean }>(
    "/me/contact-email/from-sign-in",
    { method: "POST", body: JSON.stringify(proof) },
    token,
  );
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
  return apiRequest<{ status: "joined"; confirmationEmail?: boolean }>("/waitlist", { method: "POST", body: JSON.stringify(input) }, token);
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
  return apiRequest<CreatedInvitation & { email: string; emailed?: boolean; existingAccount?: boolean }>(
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

/** Votes on a dispute as the signed-in juror. */
export function castDisputeJuryVote(token: string, id: string, input: { jurorAddr: string; vote: "reporter" | "creator" }) {
  return apiRequest<unknown>(
    `/metadata/disputes/${encodeURIComponent(id)}/jury-vote`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Admin: open disputes, oldest first. */
export function listPendingDisputes<T>(token: string, limit = 50) {
  return apiRequest<T[]>(`/metadata/disputes/pending?limit=${limit}`, {}, token);
}

export function markDisputeUnderReview(token: string, id: string) {
  return apiRequest<unknown>(`/metadata/disputes/${encodeURIComponent(id)}/review`, { method: "PATCH" }, token);
}

export function resolveDispute(token: string, id: string, outcome: string, stepUpProof?: string) {
  return apiRequest<unknown>(
    `/metadata/disputes/${encodeURIComponent(id)}/resolve`,
    { method: "PATCH", body: JSON.stringify({ outcome }), headers: stepUpHeaders(stepUpProof) },
    token,
  );
}

// ---------------------------------------------------------------------------
// Your listening: the signed-in listener's own stats, from the plays they let
// Resonate remember. Local files send no play events, so they never count.
// ---------------------------------------------------------------------------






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

/** Resonance: the signed-in listener's year in review. */
export async function getYearRecap(token: string, options: { year?: number } = {}): Promise<YearRecap> {
  const query = options.year ? `?year=${options.year}` : "";
  const recap = await apiRequest<YearRecap>(`/listening/recap${query}`, { cache: "no-store" }, token);
  return {
    ...recap,
    listening: {
      ...recap.listening,
      topArtists: recap.listening.topArtists.map(resolveStatsArtwork),
      topTracks: recap.listening.topTracks.map(resolveStatsArtwork),
    },
    soundtrack: recap.soundtrack ? resolveStatsArtwork(recap.soundtrack) : null,
    firstPlay: recap.firstPlay
      ? resolveStatsArtwork({
          ...recap.firstPlay,
          artworkUrl: recap.firstPlay.artworkUrl ?? null,
          hasUploadedArtwork: recap.firstPlay.hasUploadedArtwork ?? false,
          artworkRevision: recap.firstPlay.artworkRevision ?? 0,
        })
      : null,
    earlyEar: { ...recap.earlyEar, picks: recap.earlyEar.picks.map(resolveStatsArtwork) },
  };
}

/** A listener's public link to one year of Resonance. */
export interface ResonanceShareLink {
  token: string;
  year: number;
  createdAt: string;
}

/** Makes (or returns) the public link to this listener's year. */
export function createResonanceShare(token: string, year: number): Promise<ResonanceShareLink> {
  return apiRequest<ResonanceShareLink>(`/listening/recap/share?year=${year}`, { method: "POST" }, token);
}

export async function getResonanceShare(token: string, year: number): Promise<ResonanceShareLink | null> {
  const result = await apiRequest<{ share: ResonanceShareLink | null }>(
    `/listening/recap/share?year=${year}`,
    { cache: "no-store" },
    token,
  );
  return result.share;
}

/** Stops sharing: the link stops working. */
export function revokeResonanceShare(token: string, year: number): Promise<{ revoked: boolean }> {
  return apiRequest<{ revoked: boolean }>(`/listening/recap/share?year=${year}`, { method: "DELETE" }, token);
}

/** The "Resonance <year>" playlist: the year's top songs, kept by Resonance. */
export interface ResonancePlaylistLink {
  playlistId: string;
  name: string;
  trackCount: number;
}

export async function getResonancePlaylist(token: string, year: number): Promise<ResonancePlaylistLink | null> {
  const result = await apiRequest<{ playlist: ResonancePlaylistLink | null }>(
    `/listening/recap/playlist?year=${year}`,
    { cache: "no-store" },
    token,
  );
  return result.playlist;
}

/** Saves (or refreshes) the year's top songs as a playlist the listener can't rename or edit. */
export function saveResonancePlaylist(token: string, year: number): Promise<ResonancePlaylistLink> {
  return apiRequest<ResonancePlaylistLink>(`/listening/recap/playlist?year=${year}`, { method: "POST" }, token);
}

/** Resonance for artists: how listeners met an artist profile this account runs. */
export async function getArtistYearRecap(
  token: string,
  options: { year?: number; artistId?: string } = {},
): Promise<ArtistYearRecap> {
  const params = new URLSearchParams();
  if (options.year) params.set("year", String(options.year));
  if (options.artistId) params.set("artistId", options.artistId);
  const query = params.toString() ? `?${params}` : "";
  const recap = await apiRequest<ArtistYearRecap>(`/listening/recap/artist${query}`, { cache: "no-store", silentErrorCodes: [404] }, token);
  return { ...recap, topTracks: recap.topTracks.map(resolveStatsArtwork) };
}

/** A recent item's cover URL: the explicit artwork, else the canonical artwork endpoint. */
export function recentArtworkUrl(art: RecentArtwork): string | null {
  if (art.artworkUrl) return art.artworkUrl;
  return art.hasUploadedArtwork ? getReleaseArtworkUrl(art.releaseId, { artworkRevision: art.artworkRevision }) : null;
}

/** What the signed-in listener played and opened most recently, on any device (newest first). */
export async function getRecentListening(token: string, options: { limit?: number } = {}): Promise<ListeningRecent> {
  const query = options.limit ? `?limit=${options.limit}` : "";
  return apiRequest<ListeningRecent>(`/listening/recent${query}`, { cache: "no-store" }, token);
}

/** Adds opened pages to the account's "Jump back in". `saved` is false when plays are not remembered. */
export async function saveRecentPages(token: string, pages: readonly object[]): Promise<{ saved: boolean }> {
  return apiRequest<{ saved: boolean }>("/listening/recent/pages", { method: "PUT", body: JSON.stringify({ pages }) }, token);
}

/** Empties "Jump back in" on every device. Play history is not touched. */
export async function clearRecentListening(token: string): Promise<{ clearedAt: string }> {
  return apiRequest<{ clearedAt: string }>("/listening/recent", { method: "DELETE" }, token);
}

// ---------------------------------------------------------------------------
// Assistant sign-in (#2807, ADR-TE-9): consent and Connected assistants.

export type AssistantScopeDetail = { scope: string; label: string; description: string };

export type AssistantSignInRequest = {
  uid: string;
  client: { id: string; name: string; redirectHost: string | null; verified: boolean };
  scopes: AssistantScopeDetail[];
  staysConnected: boolean;
  expiresAt: string;
};

/**
 * #3004: who the person is after "Continue with Claude". `linked`: their
 * Claude account signs them in; `email`: an account has their Claude email and
 * they sign in to it to link; `new`: they create a Resonate account to finish.
 */
export type ClaudeSignInMatch = "linked" | "email" | "new";

export type AssistantSignInRequestWithClaude = AssistantSignInRequest & {
  claude: { match: ClaudeSignInMatch; email: string | null; name: string | null };
};

export type ConnectedAssistant = {
  id: string;
  clientName: string;
  redirectHost: string | null;
  scopes: AssistantScopeDetail[];
  connectedAt: string;
  lastUsedAt: string | null;
  /** #2810: present when the assistant may read the taste summary. */
  taste?: { sharing: boolean; lastReadAt: string | null } | null;
};

/** #2810: exactly what an assistant with taste summary access receives. */
export type AssistantTasteSummary = {
  schemaVersion: string;
  summary: string;
  genres: string[];
  moods: string[];
  energy: "low" | "medium" | "high" | null;
  recentDiscoveries: number;
  tasteMemory: "on" | "off";
};

export async function getAssistantTastePreview(token: string): Promise<AssistantTasteSummary> {
  return apiRequest<AssistantTasteSummary>("/assistant-auth/taste-preview", {}, token);
}

export async function setAssistantTasteSharing(token: string, id: string, enabled: boolean): Promise<{ sharing: boolean }> {
  return apiRequest<{ sharing: boolean }>(
    `/assistant-auth/connections/${encodeURIComponent(id)}/taste`,
    { method: "PATCH", body: JSON.stringify({ enabled }) },
    token,
  );
}

export async function getAssistantSignInRequest(token: string, uid: string): Promise<AssistantSignInRequest> {
  return apiRequest<AssistantSignInRequest>(`/assistant-auth/interactions/${encodeURIComponent(uid)}`, {}, token);
}

export async function answerAssistantSignInRequest(
  token: string,
  uid: string,
  answer: "allow" | "cancel",
  /** #3004: links the Claude account the person continued with, when it is theirs. */
  claudeTicket?: string | null,
): Promise<{ redirectTo: string }> {
  return apiRequest<{ redirectTo: string }>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/${answer}`,
    {
      method: "POST",
      ...(answer === "allow" && claudeTicket ? { body: JSON.stringify({ claudeTicket }) } : {}),
    },
    token,
  );
}

/** #3004: the request after "Continue with Claude"; the one-time ticket stands in for a Resonate session. */
export async function getAssistantSignInRequestWithClaude(
  uid: string,
  ticket: string,
): Promise<AssistantSignInRequestWithClaude> {
  return apiRequest<AssistantSignInRequestWithClaude>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/claude?ticket=${encodeURIComponent(ticket)}`,
    {},
    null,
  );
}

/** #3004: Allow or Cancel for a person whose linked Claude account signed them in. */
export async function answerAssistantSignInRequestWithClaude(
  uid: string,
  ticket: string,
  answer: "allow" | "cancel",
): Promise<{ redirectTo: string }> {
  return apiRequest<{ redirectTo: string }>(
    `/assistant-auth/interactions/${encodeURIComponent(uid)}/claude/${answer}`,
    { method: "POST", body: JSON.stringify({ ticket }) },
    null,
  );
}

export async function listConnectedAssistants(
  token: string,
): Promise<{ available: boolean; connections: ConnectedAssistant[] }> {
  return apiRequest<{ available: boolean; connections: ConnectedAssistant[] }>("/assistant-auth/connections", {}, token);
}

export async function disconnectAssistant(token: string, id: string): Promise<{ disconnected: boolean }> {
  return apiRequest<{ disconnected: boolean }>(
    `/assistant-auth/connections/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    token,
  );
}

// ---------------------------------------------------------------------------
// Full catalog access (#2836)
// ---------------------------------------------------------------------------

export type CatalogAccessStatus = "none" | "requested" | "approved" | "declined" | "revoked";

export interface CatalogAccessView {
  /** Whether any artist is restricted right now; when false nothing is hidden. */
  restrictedContent: boolean;
  /** Whether this viewer sees restricted content. */
  fullAccess: boolean;
  status: CatalogAccessStatus;
  requestedAt: string | null;
  decidedAt: string | null;
}

export interface AdminCatalogAccessRequest {
  userId: string;
  status: CatalogAccessStatus;
  requestedAt: string | null;
  decidedAt: string | null;
  displayName: string | null;
  email: string | null;
  accountCreatedAt: string;
}

export type CatalogVisibility = "public" | "restricted";

export interface AdminCatalogArtist {
  artistId: string;
  displayName: string;
  visibility: CatalogVisibility;
  releases: number;
}

export function getCatalogAccess(token?: string | null) {
  return apiRequest<CatalogAccessView>("/catalog-access/me", {}, token);
}

export function requestCatalogAccess(token: string) {
  return apiRequest<CatalogAccessView>("/catalog-access/request", { method: "POST" }, token);
}

export function listCatalogAccessRequests(token: string) {
  return apiRequest<AdminCatalogAccessRequest[]>("/admin/catalog-access/requests", {}, token);
}

export function decideCatalogAccess(token: string, userId: string, decision: "approve" | "decline" | "revoke") {
  return apiRequest<{ userId: string; status: CatalogAccessStatus }>(
    `/admin/catalog-access/requests/${encodeURIComponent(userId)}`,
    { method: "POST", body: JSON.stringify({ decision }) },
    token,
  );
}

export function listCatalogVisibilityArtists(token: string) {
  return apiRequest<AdminCatalogArtist[]>("/admin/catalog-access/artists", {}, token);
}

export function setArtistCatalogVisibility(token: string, artistId: string, visibility: CatalogVisibility) {
  return apiRequest<{ artistId: string; visibility: CatalogVisibility }>(
    `/admin/catalog-access/artists/${encodeURIComponent(artistId)}`,
    { method: "PATCH", body: JSON.stringify({ visibility }) },
    token,
  );
}

export function setAllArtistsCatalogVisibility(token: string, visibility: CatalogVisibility) {
  return apiRequest<{ visibility: CatalogVisibility; updated: number }>(
    "/admin/catalog-access/artists/all",
    { method: "POST", body: JSON.stringify({ visibility }) },
    token,
  );
}

export interface AdminRestrictedRelease {
  releaseId: string;
  title: string;
  creditedArtist: string | null;
  account: string;
  status: string;
  open: boolean;
}

/** #3163: the releases of restricted artists, each with its own switch. */
export function listRestrictedReleases(token: string) {
  return apiRequest<AdminRestrictedRelease[]>("/admin/catalog-access/releases", {}, token);
}

export function setReleaseOpenToEveryone(token: string, releaseId: string, open: boolean) {
  return apiRequest<{ releaseId: string; open: boolean }>(
    `/admin/catalog-access/releases/${encodeURIComponent(releaseId)}`,
    { method: "PATCH", body: JSON.stringify({ open }) },
    token,
  );
}

// ============ Connected assistants (#2863) ============

export type AdminAssistantWindow = 7 | 30 | 90;

export interface AdminAssistantToolRow {
  tool: string;
  calls: number;
  errors: number;
  refused: number;
}

/** One outside assistant (an MCP client) listeners can connect. Counts only. */
export interface AdminAssistantRow {
  clientId: string;
  name: string;
  redirectHosts: string[];
  registeredAt: string | null;
  listeners: number;
  endedConnections: number;
  scopes: Array<{ scope: string; label: string; listeners: number }>;
  connectedAt: { first: string | null; last: string | null };
  lastUsedAt: string | null;
  totals: { calls: number; errors: number; refused: number };
  tools: AdminAssistantToolRow[];
}

export interface AdminAssistantsOverview {
  windowDays: AdminAssistantWindow;
  generatedAt: string;
  totals: {
    registered: number;
    withListeners: number;
    listeners: number;
    connections: number;
    calls: number;
    errors: number;
    refused: number;
  };
  truncated: boolean;
  assistants: AdminAssistantRow[];
}

/** Admins and operators. */
export function getAdminAssistants(token: string, days: AdminAssistantWindow = 30) {
  return apiRequest<AdminAssistantsOverview>(`/admin/assistants?days=${days}`, { cache: "no-store" }, token);
}

/** Admins only, with a step-up proof: takes the assistant's access away from every listener. */
export function revokeAdminAssistant(token: string, clientId: string, stepUpProof?: string) {
  return apiRequest<{ clientId: string; revoked: number }>(
    `/admin/assistants/${encodeURIComponent(clientId)}/revoke`,
    { method: "POST", headers: stepUpHeaders(stepUpProof) },
    token,
  );
}
