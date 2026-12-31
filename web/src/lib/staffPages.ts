/**
 * Staff pages: the ones only admins and operators may open. For everyone else
 * they answer the normal "Page not found". `src/proxy.ts` enforces it on the
 * server, and its `matcher` must list the same paths (`staffPages.test.ts`).
 */
export const STAFF_PAGE_ROOTS = ["/admin", "/disputes/admin", "/analytics/agent-quality"] as const;

/**
 * HttpOnly cookie holding a staff member's session token, so the web server can
 * check the role before it sends a staff page. Other accounts never get one,
 * and no API accepts it.
 */
export const STAFF_SESSION_COOKIE = "resonate_staff";

export function isStaffPage(pathname: string | null | undefined): boolean {
  return Boolean(pathname) && STAFF_PAGE_ROOTS.some((root) => pathname === root || pathname!.startsWith(`${root}/`));
}

export function isStaffRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "operator";
}
