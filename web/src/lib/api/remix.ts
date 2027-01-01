import { formatApiErrorMessage } from "../../shared/api/request";
import type { RemixPartRole } from "../remixParts";
import type {
  IncomingRemixApproval,
  RemixApproval,
  RemixApprovalStatus,
  RemixEligibilityResponse,
  RemixMashupCandidate,
  RemixProjectApprovalState,
  RemixPartsGenerateResult,
  RemixProject,
  RemixProjectPatch,
  RemixPublishResult,
} from "../../shared/api/types";
import { API_BASE, apiRequest } from "./core";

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
