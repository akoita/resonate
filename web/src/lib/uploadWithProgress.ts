import { ApiRequestError, formatApiErrorMessage } from "../shared/api/request";

type UploadOptions = {
  token: string;
  /** Called with the share of the request body already sent, from 0 to 1. */
  onProgress?: (sent: number) => void;
  onUnauthorized?: () => void;
};

/**
 * POST a form and report how much of it has been sent (#3032). `fetch` cannot
 * report upload progress, so this uses XMLHttpRequest; errors have the same
 * type and wording as every other API call.
 */
export function postFormWithProgress<T>(url: string, body: FormData, options: UploadOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.setRequestHeader("Authorization", `Bearer ${options.token}`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) options.onProgress?.(event.loaded / event.total);
    };
    request.upload.onload = () => options.onProgress?.(1);
    const unreachable = () => reject(new TypeError("Failed to fetch"));
    request.onerror = unreachable;
    request.onabort = unreachable;
    request.onload = () => {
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
    request.send(body);
  });
}
