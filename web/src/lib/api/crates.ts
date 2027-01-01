import { ApiRequestError, formatApiErrorMessage } from "../../shared/api/request";
import { invalidateStoredAuthSession } from "../authSession";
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
} from "../crates";
import { API_BASE, apiRequest } from "./core";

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
