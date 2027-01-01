import { ApiRequestError } from "../../shared/api/request";
import type {
  APIListing,
  AttestationVoucher,
  PayoutEligibility,
  PurchaseConsentRecord,
  PurchaseConsentSurface,
  PurchaseConsentWording,
  StemMintAuthorization,
} from "../../shared/api/types";
import { apiRequest } from "./core";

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
