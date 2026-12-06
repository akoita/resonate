/**
 * How payee verification is configured on this deployment (#2895,
 * `docs/features/payee_verification.md`). Every value comes from the
 * environment; none has a source-code default except the documented localhost
 * web address for development.
 *
 * - `PAYEE_VERIFICATION_MODE`: `required` makes a provider-verified identity a
 *   payout eligibility rule; `off` (the default) leaves the rule out. Real
 *   money (`BILLING_LIVE_MODE=true`) always means `required`, whatever the
 *   variable says.
 * - `STRIPE_SECRET_KEY`: the same key billing uses. A live key is refused
 *   unless `BILLING_LIVE_MODE=true`.
 * - `STRIPE_CONNECT_WEBHOOK_SECRET`: signing secret of the webhook endpoint
 *   that listens to connected-account events. Optional: without it the status
 *   is still refreshed whenever the person opens the page.
 * - `FRONTEND_URL`: where the provider's onboarding sends the person back.
 */

import { Injectable } from "@nestjs/common";
import { parseEnvList } from "../../config/env";

export type PayeeVerificationMode = "off" | "required";

const LOCAL_FRONTEND_URL = "http://localhost:3001";
const LIVE_KEY = /^(sk|rk)_live_/;

function read(env: NodeJS.ProcessEnv, name: string): string {
  return (env[name] ?? "").trim();
}

export type PayeeVerificationUnavailableReason = "not_configured" | "live_key_refused" | "no_frontend_url";

@Injectable()
export class PayeeVerificationConfig {
  readonly mode: PayeeVerificationMode;
  readonly secretKey: string;
  readonly connectWebhookSecret: string;
  readonly liveMode: boolean;
  readonly frontendUrl: string;
  readonly unavailableReason: PayeeVerificationUnavailableReason | null;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.liveMode = read(env, "BILLING_LIVE_MODE").toLowerCase() === "true";
    this.mode = this.liveMode || read(env, "PAYEE_VERIFICATION_MODE").toLowerCase() === "required" ? "required" : "off";
    this.secretKey = read(env, "STRIPE_SECRET_KEY");
    this.connectWebhookSecret = read(env, "STRIPE_CONNECT_WEBHOOK_SECRET");
    const production = read(env, "NODE_ENV") === "production";
    const frontend = parseEnvList(env.FRONTEND_URL)[0] ?? (production ? "" : LOCAL_FRONTEND_URL);
    this.frontendUrl = frontend.replace(/\/+$/, "");

    if (!this.secretKey) this.unavailableReason = "not_configured";
    else if (LIVE_KEY.test(this.secretKey) && !this.liveMode) this.unavailableReason = "live_key_refused";
    else if (!this.frontendUrl) this.unavailableReason = "no_frontend_url";
    else this.unavailableReason = null;
  }

  /** Whether a person can start or resume the provider's onboarding. */
  isAvailable(): boolean {
    return this.unavailableReason === null;
  }

  /** True unless the key is a live key. */
  get testMode(): boolean {
    return !LIVE_KEY.test(this.secretKey);
  }

  /** Where onboarding returns: Settings → Get paid. */
  returnUrl(result: "return" | "refresh"): string {
    return `${this.frontendUrl}/settings?section=get-paid&payee=${result}`;
  }
}
