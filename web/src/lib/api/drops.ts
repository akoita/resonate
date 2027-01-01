import type {
  DropsBrowseOptions,
  DropsBrowseResponse,
  FeaturedDrop,
  PunchlineClaimStatus,
  PunchlineCollectResult,
  PunchlineCollectibleItem,
  PunchlineDrop,
  PunchlineDropHolders,
  PunchlineDropListResult,
  PunchlineDropMetrics,
  PunchlineEligibility,
  PunchlineMomentInput,
  PunchlineMomentQuote,
  PunchlineUnlockGrantItem,
  PunchlineUnlockReward,
  SuggestedMomentRange,
} from "../../shared/api/types";
import { apiRequest } from "./core";

/**
 * Explainable allow/deny for creating a Punchline Drop from a track. JWT
 * required; the create/publish APIs re-run the same gate server-side.
 */
export async function checkPunchlineEligibility(
  trackId: string,
  token: string,
) {
  return apiRequest<PunchlineEligibility>(
    `/punchline/eligibility?trackId=${encodeURIComponent(trackId)}`,
    {},
    token,
  );
}

/** Public, server-renderable Drops gallery feed. */
export async function fetchDropsBrowse(
  options: DropsBrowseOptions = {},
): Promise<DropsBrowseResponse> {
  const query = new URLSearchParams();
  if (options.page !== undefined) query.set("page", String(options.page));
  if (options.limit !== undefined) query.set("limit", String(options.limit));
  if (options.kind) query.set("kind", options.kind);
  if (options.genre) query.set("genre", options.genre);
  if (options.price) query.set("price", options.price);
  if (options.availability) query.set("availability", options.availability);

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return apiRequest<DropsBrowseResponse>(`/punchline/drops${suffix}`, {
    cache: "no-store",
  });
}

/** Momentum-ranked published drops for the Home shelf (#1479). Public. */
export async function fetchFeaturedDrops(limit = 6): Promise<{ items: FeaturedDrop[] }> {
  return apiRequest<{ items: FeaturedDrop[] }>(
    `/punchline/featured?limit=${encodeURIComponent(String(limit))}`,
    {},
  );
}

/** Create a draft drop on an owned, eligible track. */
export async function createPunchlineDraft(
  input: { trackId: string; title?: string | null; description?: string | null },
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    "/punchline/drops",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Update a draft drop's title/description. */
export async function updatePunchlineDraft(
  dropId: string,
  input: { title?: string | null; description?: string | null },
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Add a collectible moment to a draft drop. Returns the full updated drop. */
export async function addPunchlineMoment(
  dropId: string,
  input: PunchlineMomentInput,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments`,
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Edit a moment on a draft drop. Omitted fields keep their stored value. */
export async function updatePunchlineMoment(
  dropId: string,
  momentId: string,
  input: Partial<PunchlineMomentInput>,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments/${encodeURIComponent(momentId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

/** Remove a moment from a draft drop. Returns the full updated drop. */
export async function removePunchlineMoment(
  dropId: string,
  momentId: string,
  token: string,
) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/moments/${encodeURIComponent(momentId)}`,
    { method: "DELETE" },
    token,
  );
}

/** Publish a draft: re-gate, extract each clip, persist, emit the event. */
export async function publishPunchlineDrop(dropId: string, token: string) {
  return apiRequest<PunchlineDrop>(
    `/punchline/drops/${encodeURIComponent(dropId)}/publish`,
    { method: "POST" },
    token,
  );
}

/** The caller's own drops (any status) on a track — the builder resume feed. */
export async function listMyPunchlineTrackDrops(trackId: string, token: string) {
  return apiRequest<PunchlineDropListResult>(
    `/punchline/me/track-drops?trackId=${encodeURIComponent(trackId)}`,
    {},
    token,
  );
}

/** Public list of published drops for a track. */
export async function listTrackPunchlineDrops(trackId: string) {
  return apiRequest<PunchlineDropListResult>(
    `/punchline/tracks/${encodeURIComponent(trackId)}/drops`,
  );
}

/**
 * Collect one edition of a published moment. Free moments grant immediately;
 * paid moments currently return the `payment_rail_pending` denial (#1462).
 */
/** Whether the signed-in fan has earned a reserved free moment (#3144). */
export async function fetchPunchlineClaimStatus(momentId: string, token: string) {
  return apiRequest<PunchlineClaimStatus>(
    `/punchline/moments/${encodeURIComponent(momentId)}/claim-status`,
    {},
    token,
  );
}

export async function collectPunchlineMoment(
  momentId: string,
  token: string,
  collectorWallet?: string | null,
) {
  return apiRequest<PunchlineCollectResult>(
    `/punchline/moments/${encodeURIComponent(momentId)}/collect`,
    {
      method: "POST",
      body: JSON.stringify({ collectorWallet: collectorWallet ?? null }),
    },
    token,
  );
}

/**
 * Fetch the x402 quote for a priced moment. Public (no auth). Throws an
 * ApiError carrying the backend `{ code }` for free / sold-out / not-published.
 */
export async function fetchPunchlineMomentQuote(momentId: string) {
  return apiRequest<PunchlineMomentQuote>(
    `/punchline/moments/${encodeURIComponent(momentId)}/collect/quote`,
  );
}

/** The caller's owned collectibles — the inventory read (#485/#487). */
export async function listMyPunchlineCollectibles(token: string) {
  return apiRequest<{
    items: PunchlineCollectibleItem[];
    meta: { count: number };
  }>(`/punchline/me/collectibles`, {}, token);
}

/** Suggested ranges for a new moment on an owned drop, per source layer (#1476 slice 3). */
export async function getPunchlineSuggestedRanges(dropId: string, sourceLayer: string, token: string) {
  const query = new URLSearchParams({ sourceLayer });
  return apiRequest<{ sourceLayer: string; tempoBpm: number | null; ranges: SuggestedMomentRange[] }>(
    `/punchline/drops/${encodeURIComponent(dropId)}/suggested-ranges?${query.toString()}`,
    {},
    token,
  );
}

/** Configure (create/replace) a draft drop's complete-set bonus (#488). */
export async function setPunchlineDropUnlock(
  dropId: string,
  input: { startMs: number; endMs: number; message?: string | null },
  token: string,
) {
  return apiRequest<{
    id: string;
    unlockType: string;
    reward: PunchlineUnlockReward | null;
    grantedCount: number;
  } | null>(
    `/punchline/drops/${encodeURIComponent(dropId)}/unlock`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/** Remove a draft drop's complete-set bonus. */
export async function removePunchlineDropUnlock(dropId: string, token: string) {
  return apiRequest<{ removed: boolean }>(
    `/punchline/drops/${encodeURIComponent(dropId)}/unlock`,
    { method: "DELETE" },
    token,
  );
}

/** Owner-only funnel metrics for a drop (#489). */
export async function getPunchlineDropMetrics(dropId: string, token: string) {
  return apiRequest<PunchlineDropMetrics>(
    `/punchline/me/drops/${encodeURIComponent(dropId)}/metrics`,
    {},
    token,
  );
}

/** Owner-only: who holds a drop's moments (#3146). */
export async function getPunchlineDropHolders(dropId: string, token: string) {
  return apiRequest<PunchlineDropHolders>(
    `/punchline/me/drops/${encodeURIComponent(dropId)}/holders`,
    {},
    token,
  );
}

/** The caller's granted set rewards, revealed (#488). */
export async function listMyPunchlineUnlocks(token: string) {
  return apiRequest<{
    items: PunchlineUnlockGrantItem[];
    meta: { count: number };
  }>(`/punchline/me/unlocks`, {}, token);
}
