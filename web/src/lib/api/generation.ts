import type {
  CreditRequest,
  CreditRequestStatusFilter,
  GenerationAnalytics,
  GenerationCreditBalance,
  GenerationListItem,
  GenerationQuoteResponse,
  GenerationStatusResponse,
  GenerationVersionRecord,
  SupportedGenerationDuration,
  UsageSummary,
} from "../../shared/api/types";
import { apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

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
