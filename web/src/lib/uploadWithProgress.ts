import { ApiRequestError, formatApiErrorMessage } from "../shared/api/request";

type UploadOptions = {
  token: string;
  /** Called with the share of the request body already sent, from 0 to 1. */
  onProgress?: (sent: number) => void;
  onUnauthorized?: () => void;
  /** Stops the request; it then fails like a lost connection. */
  signal?: AbortSignal;
  /** Give up when nothing was sent or received for this long. */
  stallMs?: number;
};

/**
 * Send a body and report how much of it has been sent (#3032). `fetch` cannot
 * report upload progress, so this uses XMLHttpRequest; errors have the same
 * type and wording as every other API call.
 */
function sendWithProgress<T>(method: "POST" | "PUT", url: string, body: FormData | Blob, options: UploadOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stalled: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      clearTimeout(stalled);
      if (options.stallMs) stalled = setTimeout(() => request.abort(), options.stallMs);
    };
    const abort = () => request.abort();
    const settled = () => {
      clearTimeout(stalled);
      options.signal?.removeEventListener("abort", abort);
    };
    request.open(method, url);
    request.setRequestHeader("Authorization", `Bearer ${options.token}`);
    if (body instanceof Blob) request.setRequestHeader("Content-Type", body.type || "application/octet-stream");
    request.upload.onprogress = (event) => {
      heard();
      if (event.lengthComputable && event.total > 0) options.onProgress?.(event.loaded / event.total);
    };
    request.upload.onload = () => {
      heard();
      options.onProgress?.(1);
    };
    const unreachable = () => {
      settled();
      reject(new TypeError("Failed to fetch"));
    };
    request.onerror = unreachable;
    request.onabort = unreachable;
    request.onload = () => {
      settled();
      const text = request.responseText;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (request.status >= 200 && request.status < 300) {
        resolve((parsed ?? null) as T);
        return;
      }
      if (request.status === 401) options.onUnauthorized?.();
      reject(new ApiRequestError(formatApiErrorMessage(request.status, request.statusText, text), request.status, parsed));
    };
    if (options.signal?.aborted) {
      unreachable();
      return;
    }
    options.signal?.addEventListener("abort", abort);
    heard();
    request.send(body);
  });
}

/** POST a form and report how much of it has been sent. */
export function postFormWithProgress<T>(url: string, body: FormData, options: UploadOptions): Promise<T> {
  return sendWithProgress<T>("POST", url, body, options);
}

/** PUT raw bytes and report how much of them has been sent. The blob's type is sent as the content type. */
export function putBlobWithProgress<T>(url: string, body: Blob, options: UploadOptions): Promise<T> {
  return sendWithProgress<T>("PUT", url, body, options);
}
