import { ApiRequestError, formatApiErrorMessage } from "../../shared/api/request";
import { invalidateStoredAuthSession } from "../authSession";
import type {
  AccountClosureChallenge,
  AccountClosureRequest,
  AccountClosureRequestResult,
  AccountStatusReason,
  AdminAccountStatus,
  AdminSupportList,
  AnalyticsConsentResponse,
  AnalyticsConsentUpdateResult,
  BroadcastNoticeInput,
  ContactEmailState,
  OwnAccountStatus,
  PersonalDataExportResult,
  PlatformNoticeCategory,
  PlatformNoticeList,
  SentBroadcastNotice,
  ServiceStatus,
  SupportRequestInput,
  SupportRequestReceipt,
  FeedbackInput,
  SupportKind,
  SupportRequestStatus,
  WalletRecord,
  WelcomeFundsClaim,
  WelcomeFundsStatus,
  PayeeVerificationState,
} from "../../shared/api/types";
import { API_BASE, apiRequest } from "./core";
import { stepUpHeaders } from "./admin";

export async function fetchWallet(userId: string, token: string) {
  return apiRequest<WalletRecord>(`/wallet/${userId}`, {}, token);
}

export async function enableSmartAccount(token: string) {
  return apiRequest<WalletRecord>("/wallet/aa/enable", { method: "POST" }, token);
}

export async function refreshSmartAccount(token: string) {
  return apiRequest<WalletRecord>("/wallet/aa/refresh", { method: "POST" }, token);
}

export async function getWelcomeFunds(token: string) {
  return apiRequest<WelcomeFundsStatus>("/welcome-funds", {}, token);
}

export async function claimWelcomeFunds(token: string) {
  return apiRequest<WelcomeFundsClaim>("/welcome-funds", { method: "POST" }, token);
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
