import { NextResponse, type NextRequest } from "next/server";
import { checkStaffAccess } from "./lib/staffAccess";
import { STAFF_SESSION_COOKIE } from "./lib/staffPages";

/** Matches no page, so Next.js answers its normal 404. */
const NO_SUCH_PAGE = "/no-such-page";

/** The Accounts page folded into Users: suspend, lift and close live on a person's record. */
function staffPage(request: NextRequest) {
  if (request.nextUrl.pathname !== "/admin/accounts") return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/admin/users";
  return NextResponse.redirect(url);
}

/**
 * Staff pages do not exist for anyone but admins and operators. The role is
 * checked with the API on every request, before any of the page is sent.
 */
export async function proxy(request: NextRequest) {
  const access = await checkStaffAccess(request.cookies.get(STAFF_SESSION_COOKIE)?.value);
  const response = access === "allowed" ? staffPage(request) : NextResponse.rewrite(new URL(NO_SUCH_PAGE, request.url));
  // The same address answers differently per person, so nothing may keep a copy.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

// Next.js needs literals here. Same paths as STAFF_PAGE_ROOTS.
export const config = {
  matcher: ["/admin/:path*", "/disputes/admin/:path*", "/analytics/agent-quality/:path*"],
};
