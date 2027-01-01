import type {
  CreatedInvitation,
  InvitationCheck,
  InvitationRole,
  InvitationSummary,
  RegistrationStatus,
  WaitlistEntry,
} from "../../shared/api/types";
import { apiRequest } from "./core";

export async function getRegistrationStatus() {
  return apiRequest<RegistrationStatus>("/auth/registration");
}

export async function checkInvitationCode(code: string) {
  return apiRequest<InvitationCheck>("/auth/invitations/check", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function joinWaitlist(input: { email: string; kind: InvitationRole; consent: boolean }, token?: string | null) {
  return apiRequest<{ status: "joined"; confirmationEmail?: boolean }>("/waitlist", { method: "POST", body: JSON.stringify(input) }, token);
}

export async function redeemInvitation(token: string, code: string) {
  return apiRequest<
    | { status: "redeemed"; role: InvitationRole }
    | { status: "already_member" }
    | { status: "invalid" | "expired" | "used" | "artist_cap_reached" }
  >("/invitations/redeem", { method: "POST", body: JSON.stringify({ code }) }, token);
}

export async function getMyInvitations(token: string) {
  return apiRequest<{
    foundingArtist: boolean;
    eligible: boolean;
    allowance: number;
    remaining: number;
    invitations: InvitationSummary[];
  }>(
    "/invitations/mine",
    {},
    token,
  );
}

export async function createMyInvitation(token: string) {
  return apiRequest<CreatedInvitation>("/invitations/mine", { method: "POST" }, token);
}

export async function listAdminInvitations(token: string) {
  return apiRequest<{
    mode: "open" | "invite";
    foundingArtists: { used: number; cap: number | null };
    invitations: InvitationSummary[];
  }>("/admin/invitations", {}, token);
}

export async function createAdminInvitation(
  token: string,
  input: { role: InvitationRole; maxUses?: number; expiresInDays?: number },
) {
  return apiRequest<CreatedInvitation>("/admin/invitations", { method: "POST", body: JSON.stringify(input) }, token);
}

export async function revokeAdminInvitation(token: string, id: string) {
  return apiRequest<InvitationSummary>(`/admin/invitations/${encodeURIComponent(id)}/revoke`, { method: "POST" }, token);
}

export async function listWaitlist(token: string) {
  return apiRequest<WaitlistEntry[]>("/admin/waitlist", {}, token);
}

export async function inviteWaitlistEntry(token: string, id: string) {
  return apiRequest<CreatedInvitation & { email: string; emailed?: boolean; existingAccount?: boolean }>(
    `/admin/waitlist/${encodeURIComponent(id)}/invite`,
    { method: "POST" },
    token,
  );
}

export async function deleteWaitlistEntry(token: string, id: string) {
  return apiRequest<{ deleted: true }>(`/admin/waitlist/${encodeURIComponent(id)}`, { method: "DELETE" }, token);
}

// ---------------------------------------------------------------------------
// Full catalog access (#2836)
// ---------------------------------------------------------------------------

export type CatalogAccessStatus = "none" | "requested" | "approved" | "declined" | "revoked";

export interface CatalogAccessView {
  /** Whether any artist is restricted right now; when false nothing is hidden. */
  restrictedContent: boolean;
  /** Whether this viewer sees restricted content. */
  fullAccess: boolean;
  status: CatalogAccessStatus;
  requestedAt: string | null;
  decidedAt: string | null;
}

export interface AdminCatalogAccessRequest {
  userId: string;
  status: CatalogAccessStatus;
  requestedAt: string | null;
  decidedAt: string | null;
  displayName: string | null;
  email: string | null;
  accountCreatedAt: string;
}

export type CatalogVisibility = "public" | "restricted";

export interface AdminCatalogArtist {
  artistId: string;
  displayName: string;
  visibility: CatalogVisibility;
  releases: number;
}

export function getCatalogAccess(token?: string | null) {
  return apiRequest<CatalogAccessView>("/catalog-access/me", {}, token);
}

export function requestCatalogAccess(token: string) {
  return apiRequest<CatalogAccessView>("/catalog-access/request", { method: "POST" }, token);
}

export function listCatalogAccessRequests(token: string) {
  return apiRequest<AdminCatalogAccessRequest[]>("/admin/catalog-access/requests", {}, token);
}

export function decideCatalogAccess(token: string, userId: string, decision: "approve" | "decline" | "revoke") {
  return apiRequest<{ userId: string; status: CatalogAccessStatus }>(
    `/admin/catalog-access/requests/${encodeURIComponent(userId)}`,
    { method: "POST", body: JSON.stringify({ decision }) },
    token,
  );
}

export function listCatalogVisibilityArtists(token: string) {
  return apiRequest<AdminCatalogArtist[]>("/admin/catalog-access/artists", {}, token);
}

export function setArtistCatalogVisibility(token: string, artistId: string, visibility: CatalogVisibility) {
  return apiRequest<{ artistId: string; visibility: CatalogVisibility }>(
    `/admin/catalog-access/artists/${encodeURIComponent(artistId)}`,
    { method: "PATCH", body: JSON.stringify({ visibility }) },
    token,
  );
}

export function setAllArtistsCatalogVisibility(token: string, visibility: CatalogVisibility) {
  return apiRequest<{ visibility: CatalogVisibility; updated: number }>(
    "/admin/catalog-access/artists/all",
    { method: "POST", body: JSON.stringify({ visibility }) },
    token,
  );
}
