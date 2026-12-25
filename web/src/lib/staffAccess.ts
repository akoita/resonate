import { API_BASE } from "./api";

const CHECK_TIMEOUT_MS = 5000;

export type StaffAccess = "allowed" | "refused" | "unavailable";

/**
 * Server side: asks the API whether this session token belongs to staff. Only
 * "allowed" opens a page; "unavailable" means the API gave no answer.
 */
export async function checkStaffAccess(token: string | null | undefined): Promise<StaffAccess> {
  if (!token) return "refused";
  try {
    const { ok, status } = await fetch(`${API_BASE}/admin/access`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (ok) return "allowed";
    return status === 401 || status === 403 ? "refused" : "unavailable";
  } catch {
    return "unavailable";
  }
}
