import type {
  AdminAgentSessionEvents,
  AdminAuditEventsPage,
  AdminAuditEventsQuery,
  AdminStepUpChallenge,
  AdminStepUpProof,
  AdminUserDetail,
  AdminUsersOverview,
  AdminUsersPage,
  AdminUsersQuery,
  RemixWatermarkDetection,
  RemixWatermarkDetectionList,
  RemixWatermarkEvidenceSubjectType,
} from "../../shared/api/types";
import { apiRequest } from "./core";

// ============ Admin step-up and audit log (#2173) ============

/** The header a destructive admin request carries its step-up proof in. */
export const ADMIN_STEP_UP_HEADER = "X-Admin-Step-Up";

export function stepUpHeaders(proof: string | undefined): HeadersInit | undefined {
  return proof ? { [ADMIN_STEP_UP_HEADER]: proof } : undefined;
}

export function requestAdminStepUpChallenge(token: string) {
  return apiRequest<AdminStepUpChallenge>("/admin/step-up/challenge", { method: "POST" }, token);
}

export function verifyAdminStepUp(
  token: string,
  input: { address: string; signature: string; challengeToken: string },
) {
  return apiRequest<AdminStepUpProof>(
    "/admin/step-up/verify",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function buildAdminAuditQueryString(query: AdminAuditEventsQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function listAdminAuditEvents(token: string, query: AdminAuditEventsQuery = {}) {
  return apiRequest<AdminAuditEventsPage>(
    `/admin/audit-events${buildAdminAuditQueryString(query)}`,
    { cache: "no-store" },
    token,
  );
}

export function listRemixWatermarkDetections(token: string) {
  return apiRequest<RemixWatermarkDetectionList>(
    "/admin/remix-watermark/detections",
    { cache: "no-store" },
    token,
  );
}

export function startRemixWatermarkDetection(token: string, clip: File) {
  const body = new FormData();
  body.append("clip", clip);
  return apiRequest<RemixWatermarkDetection>(
    "/admin/remix-watermark/detections",
    { method: "POST", body },
    token,
  );
}

export function getRemixWatermarkDetection(token: string, id: string) {
  return apiRequest<RemixWatermarkDetection>(
    `/admin/remix-watermark/detections/${encodeURIComponent(id)}`,
    { cache: "no-store" },
    token,
  );
}

export function attachRemixWatermarkEvidence(
  token: string,
  id: string,
  subject: { subjectType: RemixWatermarkEvidenceSubjectType; subjectId: string },
) {
  return apiRequest<{ detection: RemixWatermarkDetection; bundleId: string; evidenceId: string }>(
    `/admin/remix-watermark/detections/${encodeURIComponent(id)}/evidence`,
    { method: "POST", body: JSON.stringify(subject) },
    token,
  );
}

/** The query string for `GET /admin/users`; empty values are left out. */
export function buildAdminUsersQueryString(params: AdminUsersQuery = {}): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) search.set("q", q);
  if (params.status) search.set("status", params.status);
  if (params.role) search.set("role", params.role);
  if (params.activeWithinDays) search.set("activeWithinDays", String(params.activeWithinDays));
  if (params.inactiveForDays) search.set("inactiveForDays", String(params.inactiveForDays));
  if (params.sort) search.set("sort", params.sort);
  if (params.order) search.set("order", params.order);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function getAdminUsersOverview(token: string) {
  return apiRequest<AdminUsersOverview>("/admin/users/overview", { cache: "no-store" }, token);
}

export function listAdminUsers(token: string, params: AdminUsersQuery = {}) {
  return apiRequest<AdminUsersPage>(`/admin/users${buildAdminUsersQueryString(params)}`, { cache: "no-store" }, token);
}

export function getAdminUser(token: string, id: string) {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`, { cache: "no-store" }, token);
}

export function getAdminAgentSessionEvents(token: string, sessionId: string) {
  return apiRequest<AdminAgentSessionEvents>(
    `/admin/agent-sessions/${encodeURIComponent(sessionId)}/events`,
    { cache: "no-store" },
    token,
  );
}

export interface AdminRestrictedRelease {
  releaseId: string;
  title: string;
  creditedArtist: string | null;
  account: string;
  status: string;
  open: boolean;
}

/** #3163: the releases of restricted artists, each with its own switch. */
export function listRestrictedReleases(token: string) {
  return apiRequest<AdminRestrictedRelease[]>("/admin/catalog-access/releases", {}, token);
}

export function setReleaseOpenToEveryone(token: string, releaseId: string, open: boolean) {
  return apiRequest<{ releaseId: string; open: boolean }>(
    `/admin/catalog-access/releases/${encodeURIComponent(releaseId)}`,
    { method: "PATCH", body: JSON.stringify({ open }) },
    token,
  );
}

// ============ Connected assistants (#2863) ============

export type AdminAssistantWindow = 7 | 30 | 90;

export interface AdminAssistantToolRow {
  tool: string;
  calls: number;
  errors: number;
  refused: number;
}

/** One outside assistant (an MCP client) listeners can connect. Counts only. */
export interface AdminAssistantRow {
  clientId: string;
  name: string;
  redirectHosts: string[];
  registeredAt: string | null;
  listeners: number;
  endedConnections: number;
  scopes: Array<{ scope: string; label: string; listeners: number }>;
  connectedAt: { first: string | null; last: string | null };
  lastUsedAt: string | null;
  totals: { calls: number; errors: number; refused: number };
  tools: AdminAssistantToolRow[];
}

export interface AdminAssistantsOverview {
  windowDays: AdminAssistantWindow;
  generatedAt: string;
  totals: {
    registered: number;
    withListeners: number;
    listeners: number;
    connections: number;
    calls: number;
    errors: number;
    refused: number;
  };
  truncated: boolean;
  assistants: AdminAssistantRow[];
}

/** Admins and operators. */
export function getAdminAssistants(token: string, days: AdminAssistantWindow = 30) {
  return apiRequest<AdminAssistantsOverview>(`/admin/assistants?days=${days}`, { cache: "no-store" }, token);
}

/** Admins only, with a step-up proof: takes the assistant's access away from every listener. */
export function revokeAdminAssistant(token: string, clientId: string, stepUpProof?: string) {
  return apiRequest<{ clientId: string; revoked: number }>(
    `/admin/assistants/${encodeURIComponent(clientId)}/revoke`,
    { method: "POST", headers: stepUpHeaders(stepUpProof) },
    token,
  );
}
