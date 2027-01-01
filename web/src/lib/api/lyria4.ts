import { formatApiErrorMessage } from "../../shared/api/request";
import { API_BASE, apiRequest } from "./core";

export type Lyria4JobDecision = "undecided" | "kept" | "discarded";

export type Lyria4QuoteRequest = {
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
  inputBytes?: number;
};

export type Lyria4QuoteResponse = {
  quoteId: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  grantSnapshot?: {
    grantId: string;
    sourceTrackId: string;
    sourceVersion: string;
    rightsCleared: boolean;
    creatorConsented: boolean;
    instrumentalOnly: boolean;
  };
  expiresAt: string;
  quoteSignature: string;
};

export type Lyria4EnqueueJobRequest = {
  quoteId: string;
  quoteSignature: string;
  expiresAt: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  userApprovedQuote: boolean;
  idempotencyKey: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  prompt: string;
  stemIds?: string[];
};

export type Lyria4AccompanimentJobView = {
  id: string;
  remixProjectId: string;
  sourceTrackId: string;
  sourceVersion: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  provider: string;
  operation: string;
  transportMode: string;
  quoteId: string;
  quotedCostCents: number;
  policyVersion: string;
  grantId: string;
  status: string;
  attemptCount: number;
  creditStatus: string;
  creditDebitedCents: number;
  creditRefundedCents: number;
  audioAvailable: boolean;
  outputMimeType: string | null;
  outputBytes: number | null;
  outputSha256: string | null;
  outputDurationSeconds: number | null;
  outputIsolationStatus: string | null;
  quarantineReason: string | null;
  lineageEvidence: Record<string, unknown> | null;
  markingEvidence: Record<string, unknown> | null;
  failureCode: string | null;
  failureMessage: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  reconciledAt: string | null;
  decisionState: Lyria4JobDecision | string;
  decidedAt: string | null;
  canMixOverSource: boolean;
  privatePilotOnly: true;
  createdAt: string;
  updatedAt: string;
};

export type Lyria4PreservationVerification = {
  jobId: string;
  sourceOrigin: "stored_stem" | "simulated_fixture";
  levelMatchGainDb: number;
  fadeSeconds: number;
  report: {
    intact: boolean;
    checkedSamples: number;
    mismatchedSamples: number;
    firstMismatchSampleIndex: number | null;
    editStartFrame: number;
    editEndFrame: number;
    fadeFrames: number;
    sourceSha256: string;
    compositeSha256: string;
  };
};

export async function createLyria4Quote(
  token: string,
  projectId: string,
  body: Lyria4QuoteRequest,
): Promise<Lyria4QuoteResponse> {
  return apiRequest<Lyria4QuoteResponse>(
    `/remix/projects/${projectId}/lyria4/quote`,
    { method: "POST", body: JSON.stringify(body) },
    token,
  );
}

export async function enqueueLyria4Job(
  token: string,
  projectId: string,
  body: Lyria4EnqueueJobRequest,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs`,
    { method: "POST", body: JSON.stringify(body) },
    token,
  );
}

export async function listLyria4Jobs(
  token: string,
  projectId: string,
): Promise<Lyria4AccompanimentJobView[]> {
  return apiRequest<Lyria4AccompanimentJobView[]>(
    `/remix/projects/${projectId}/lyria4/jobs`,
    undefined,
    token,
  );
}

export async function getLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}`,
    undefined,
    token,
  );
}

export async function cancelLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
    token,
  );
}

export async function reconcileLyria4Job(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/reconcile`,
    { method: "POST" },
    token,
  );
}

export async function updateLyria4JobDecision(
  token: string,
  projectId: string,
  jobId: string,
  decision: Lyria4JobDecision,
): Promise<Lyria4AccompanimentJobView> {
  return apiRequest<Lyria4AccompanimentJobView>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/decision`,
    { method: "PATCH", body: JSON.stringify({ decision }) },
    token,
  );
}

export async function verifyLyria4JobPreservation(
  token: string,
  projectId: string,
  jobId: string,
  fadeSeconds?: number,
): Promise<Lyria4PreservationVerification> {
  return apiRequest<Lyria4PreservationVerification>(
    `/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/verify-preservation`,
    {
      method: "POST",
      body: JSON.stringify(
        typeof fadeSeconds === "number" ? { fadeSeconds } : {},
      ),
    },
    token,
  );
}

export async function fetchLyria4JobAudio(
  token: string,
  projectId: string,
  jobId: string,
): Promise<ArrayBuffer> {
  const response = await fetch(
    `${API_BASE}/remix/projects/${projectId}/lyria4/jobs/${encodeURIComponent(jobId)}/audio`,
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
