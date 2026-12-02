/**
 * Platform-neutral core of the Resonate API client: request, error type and
 * error wording. It reads no environment variables and touches no browser
 * storage; the caller passes the API origin and what to do when a signed-in
 * request comes back 401. `web/src/lib/api.ts` wires it for the web app.
 */
import { accountRestrictionMessage } from "../accountRestriction";

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly details: unknown) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function formatApiErrorMessage(status: number, statusText: string, detail: string) {
  const trimmedDetail = detail.trim();

  // #1790 made the API's rate limits real for the first time — their windows
  // had been a thousand times shorter than they read, so nothing ever hit one.
  // The server's own words for it are "ThrottlerException: Too Many Requests",
  // which is not something to show a person who simply went too fast.
  if (status === 429) {
    return "You are doing that a bit too quickly. Please wait a moment and try again.";
  }

  if (!trimmedDetail) {
    return `API ${status}: ${statusText}`;
  }

  try {
    const payload = JSON.parse(trimmedDetail) as { message?: string | string[]; error?: string };

    // #2147: a suspended or closed account is told what still works, without
    // the "API 403:" prefix, so every mutating screen can show it as is.
    if (status === 403) {
      const restriction = accountRestrictionMessage(payload);
      if (restriction) return restriction;
    }

    const message = Array.isArray(payload.message)
      ? payload.message.join(", ")
      : payload.message || payload.error;

    if (message) {
      return `API ${status}: ${message}`;
    }
  } catch {
    // Fall back to the raw response body when the server returned plain text.
  }

  return `API ${status}: ${trimmedDetail}`;
}

export function isApiStatusError(
  error: unknown,
  allowedStatuses: number[],
): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return allowedStatuses.some((status) =>
    error.message.startsWith(`API ${status}:`),
  );
}

export type ApiRequestOptions = RequestInit & { silentErrorCodes?: number[] };

export type ApiRequestFn = <T>(
  path: string,
  options?: ApiRequestOptions,
  token?: string | null,
) => Promise<T>;

export interface ApiClientConfig {
  /** API origin (and optional base path), without a trailing slash. */
  baseUrl: string;
  /** Called when a request made with a token is answered 401. */
  onUnauthorized?: () => void;
  /**
   * The signed-in session's token, sent on calls made without one (#2836) so
   * public catalog routes answer for the viewer: an account with full catalog
   * access sees content a visitor does not. The server treats an invalid or
   * expired token there as signed out, so it never triggers `onUnauthorized`.
   */
  ambientToken?: () => string | null | undefined;
}

/**
 * JSON request helper: sets the JSON content type (except for FormData), the
 * bearer token, and turns a non-2xx answer into an `ApiRequestError` with a
 * readable message. 204 and empty bodies resolve to null; a body that is not
 * JSON resolves to its text.
 */
export function createApiRequest(config: ApiClientConfig): ApiRequestFn {
  return async function apiRequest<T>(
    path: string,
    options: ApiRequestOptions = {},
    token?: string | null,
  ): Promise<T> {
    console.log(`[API] ${options.method || 'GET'} ${path}`, { hasToken: !!token });
    const headers = new Headers(options.headers);

    // Don't set Content-Type if we're sending FormData (fetch will set it with boundary)
    if (!(typeof FormData !== "undefined" && options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }

    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    } else if (!headers.has("Authorization")) {
      let ambient: string | null | undefined;
      try {
        ambient = config.ambientToken?.();
      } catch {
        ambient = null;
      }
      if (ambient) headers.set("Authorization", `Bearer ${ambient}`);
    }

    const response = await fetch(`${config.baseUrl}${path}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      let errorDetail = "";
      try {
        errorDetail = await response.text();
      } catch {
        // ignore
      }

      const isSilent = options.silentErrorCodes?.includes(response.status);
      if (!isSilent) {
        console.error(`[API] Error ${response.status} ${path}`, errorDetail);
      }
      if (response.status === 401 && token) {
        config.onUnauthorized?.();
      }

      let details: unknown;
      try { details = JSON.parse(errorDetail); } catch { details = undefined; }
      throw new ApiRequestError(formatApiErrorMessage(response.status, response.statusText, errorDetail), response.status, details);
    }

    // Handle No Content (204) or empty body
    if (response.status === 204) {
      return null as T;
    }

    const text = await response.text();
    if (!text) {
      return null as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch (err) {
      console.error(`[API] Failed to parse JSON from ${path}`, { text, err });
      return text as unknown as T; // Fallback to raw text if it's not JSON but was expected
    }
  };
}
