import type { ApiRequestFn } from "./request";

/** What every endpoint group needs: the API origin and a request function from `createApiRequest`. */
export interface ApiContext {
  /** API origin (and optional base path), without a trailing slash. */
  baseUrl: string;
  request: ApiRequestFn;
}
