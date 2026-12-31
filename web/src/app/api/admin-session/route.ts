import { NextResponse, type NextRequest } from "next/server";
import { checkStaffAccess } from "../../../lib/staffAccess";
import { STAFF_SESSION_COOKIE } from "../../../lib/staffPages";

/** As long as a sign-in lasts. An expired token is refused by the API anyway. */
const MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

const cookieOptions = {
  httpOnly: true,
  // Lax, so a link to a staff page from an email or chat still opens.
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

/**
 * POST /api/admin-session: a signed-in admin or operator sends their session
 * token in the Authorization header and gets the cookie `src/proxy.ts` reads.
 */
export async function POST(request: NextRequest) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const access = await checkStaffAccess(token);
  // No answer from the API says nothing about the person: keep the cookie they have.
  if (access === "unavailable") return new NextResponse(null, { status: 503 });
  const response = new NextResponse(null, { status: access === "allowed" ? 204 : 403 });
  if (access === "allowed" && token) {
    response.cookies.set(STAFF_SESSION_COOKIE, token, { ...cookieOptions, maxAge: MAX_AGE_SECONDS });
  } else {
    response.cookies.set(STAFF_SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  }
  return response;
}

/** DELETE /api/admin-session: sign-out. */
export function DELETE() {
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(STAFF_SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
