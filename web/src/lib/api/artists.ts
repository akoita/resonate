import type {
  AgentQualityDashboard,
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
  MyArtistClaim,
  ParticipationAgreementText,
  ParticipationConsentChoices,
  PendingArtistClaim,
  UploadAllowance,
  TrustTier,
} from "../../shared/api/types";
import { apiRequest, resolveApiAssetUrl, sharedApi } from "./core";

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
