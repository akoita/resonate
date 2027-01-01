/**
 * Resonate API request and response types, shared by every client. Types only
 * (constant lists live in `./constants`): no runtime code, no browser or framework imports. `web/src/lib/api.ts`
 * re-exports them, so existing `from "@/lib/api"` imports keep working.
 */

import type { BillingCurrency } from "../billingCurrency";

export type * from "./types/catalog";
export type * from "./types/account";
export type * from "./types/library";
export type * from "./types/artists";
export type * from "./types/analytics";
export type * from "./types/playback";
export type * from "./types/rights";
export type * from "./types/drops";
export type * from "./types/discovery";
export type * from "./types/community";
export type * from "./types/marketplace";
export type * from "./types/agent";
export type * from "./types/generation";
export type * from "./types/remix";
export type * from "./types/management";
export type * from "./types/notices";
export type * from "./types/admin";
export type * from "./types/billing";
export type * from "./types/access";
export type * from "./types/listening";

export type { BillingCurrency };
