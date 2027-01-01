import type { Request } from "express";

/** Who is calling, as `JwtStrategy.validate` builds it from the session token. */
export interface RequestUser {
  userId: string;
  role?: string;
}

/** The request of a route behind `AuthGuard("jwt")`: someone is signed in. */
export type SignedInRequest = { user: RequestUser };

/** The request of a route anyone may call, signed in or not. */
export type MaybeSignedInRequest = { user?: RequestUser };

/** Adds the HTTP parts for the few handlers that read headers or the body stream. */
export type WithHttp<T> = T & Request & { rawBody?: Buffer };
