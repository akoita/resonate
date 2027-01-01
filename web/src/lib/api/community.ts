import type {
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
  PublicCommunityProfileResponse,
  DescriptorCoverageReport,
} from "../../shared/api/types";
import { apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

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
