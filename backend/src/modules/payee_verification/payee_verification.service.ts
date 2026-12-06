import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { prisma } from "../../db/prisma";
import type { StripeConnectGateway } from "../billing/stripe_gateway";
import { writeStructuredLog } from "../shared/structured_logging";
import { PayeeVerificationConfig } from "./payee_verification_config";
import {
  deriveStripeConnectStatus,
  type PayeeVerificationStatus,
} from "./payee_verification_status";

/** Nest injection token for the Connect gateway (null when unavailable). */
export const STRIPE_CONNECT_GATEWAY = Symbol("STRIPE_CONNECT_GATEWAY");

export const PAYEE_PROVIDER_STRIPE_CONNECT = "stripe_connect";

/** What the payout gate reads (#2895). */
export type PayeeVerificationState = "verified" | "not_verified" | "not_required";

/** What the person sees on Settings → Get paid. */
export interface PayeeVerificationView {
  /** Whether a verified identity is a payout rule on this deployment. */
  required: boolean;
  /** Whether onboarding can be started here (provider configured). */
  available: boolean;
  status: PayeeVerificationStatus | "not_started";
  country: string | null;
  verifiedAt: string | null;
}

const COUNTRY = /^[A-Z]{2}$/;

function log(level: "info" | "warn" | "error", event: string, message: string, fields: Record<string, unknown>) {
  writeStructuredLog({ level, event, message, ...fields });
}

/**
 * Reads the stored state for the payout gate. Kept as a plain function so the
 * gate (built with `new` in several places) needs no injected dependency.
 */
export async function resolvePayeeVerificationState(
  userId: string | null | undefined,
  config: Pick<PayeeVerificationConfig, "mode"> = new PayeeVerificationConfig(),
): Promise<PayeeVerificationState> {
  if (config.mode !== "required") return "not_required";
  if (!userId) return "not_verified";
  const row = await prisma.payeeVerification.findUnique({ where: { userId }, select: { status: true } });
  return row?.status === "verified" ? "verified" : "not_verified";
}

@Injectable()
export class PayeeVerificationService {
  constructor(
    private readonly config: PayeeVerificationConfig,
    @Optional() @Inject(STRIPE_CONNECT_GATEWAY) private readonly gateway?: StripeConnectGateway,
  ) {}

  isAvailable(): boolean {
    return Boolean(this.gateway) && this.config.isAvailable();
  }

  /**
   * The caller's status. A pending or needs-more account is refreshed from the
   * provider first, so the page is right when someone comes back from
   * onboarding even if no webhook is configured.
   */
  async getForUser(userId: string): Promise<PayeeVerificationView> {
    let row = await prisma.payeeVerification.findUnique({ where: { userId } });
    if (row && row.status !== "verified" && row.status !== "refused" && this.isAvailable()) {
      row = (await this.syncAccount(row.providerAccountId)) ?? row;
    }
    return {
      required: this.config.mode === "required",
      available: this.isAvailable(),
      status: (row?.status as PayeeVerificationStatus | undefined) ?? "not_started",
      country: row?.country ?? null,
      verifiedAt: row?.verifiedAt?.toISOString() ?? null,
    };
  }

  /**
   * Start or resume onboarding and return the provider's link. The country is
   * fixed by the provider once the account exists, so a later call ignores a
   * different country and resumes the existing account.
   */
  async startOnboarding(userId: string, rawCountry: string): Promise<{ url: string }> {
    if (!this.gateway || !this.config.isAvailable()) {
      throw new ServiceUnavailableException({
        code: "payee_verification_unavailable",
        message: "Identity checks are not available on this deployment yet.",
      });
    }
    let row = await prisma.payeeVerification.findUnique({ where: { userId } });
    if (row?.status === "refused") {
      throw new BadRequestException({
        code: "payee_verification_refused",
        message: "The payment provider could not verify this account. Contact support to review it.",
      });
    }
    if (!row) {
      const country = (rawCountry ?? "").trim().toUpperCase();
      if (!COUNTRY.test(country)) {
        throw new BadRequestException({ code: "invalid_country", message: "Choose the country you live in." });
      }
      let accountId: string;
      try {
        const account = await this.gateway.createAccount(
          { country, metadata: { resonateUserId: userId } },
          // The country is part of the key: a retry after "country not
          // supported" with another country must not replay the refusal.
          `payee-account-${userId}-${country}`,
        );
        accountId = account.id;
      } catch (error) {
        log("warn", "payee_verification.create_failed", "Payment provider refused to create a payee account", { reason: (error as { code?: string })?.code ?? "unknown" });
        throw new BadRequestException({
          code: "country_not_supported",
          message: "The payment provider can't verify accounts from this country yet.",
        });
      }
      row = await prisma.payeeVerification.upsert({
        where: { userId },
        create: { userId, provider: PAYEE_PROVIDER_STRIPE_CONNECT, providerAccountId: accountId, country },
        update: {},
      });
    }
    const link = await this.gateway.createOnboardingLink({
      account: row.providerAccountId,
      refreshUrl: this.config.returnUrl("refresh"),
      returnUrl: this.config.returnUrl("return"),
    });
    return { url: link.url };
  }

  /** Re-reads the account at the provider and stores the derived status. */
  async syncAccount(providerAccountId: string, now: Date = new Date()) {
    if (!this.gateway) return null;
    const row = await prisma.payeeVerification.findUnique({ where: { providerAccountId } });
    if (!row) return null;
    const account = await this.gateway.retrieveAccount(providerAccountId);
    const status = deriveStripeConnectStatus(account);
    const updated = await prisma.payeeVerification.update({
      where: { providerAccountId },
      data: {
        status,
        lastSyncedAt: now,
        verifiedAt: status === "verified" ? row.verifiedAt ?? now : row.verifiedAt,
      },
    });
    if (updated.status !== row.status) {
      log("info", "payee_verification.status_changed", "Payee verification status changed", { from: row.status, to: updated.status });
    }
    return updated;
  }

  /** Connected-account webhook: verify, then refresh the named account. */
  async handleWebhook(rawBody: Buffer | undefined, signature: unknown): Promise<{ received: true; outcome: string }> {
    if (!this.gateway || !this.config.connectWebhookSecret) {
      throw new ServiceUnavailableException({
        code: "payee_verification_unavailable",
        message: "Identity checks are not available on this deployment yet.",
      });
    }
    if (!rawBody || typeof signature !== "string" || !signature) {
      throw new BadRequestException({ code: "invalid_signature", message: "Invalid signature" });
    }
    let event;
    try {
      event = this.gateway.constructEvent(rawBody, signature, this.config.connectWebhookSecret);
    } catch {
      throw new BadRequestException({ code: "invalid_signature", message: "Invalid signature" });
    }
    if (event.livemode && this.config.testMode) return { received: true, outcome: "ignored_livemode" };
    if (event.type !== "account.updated") return { received: true, outcome: "ignored" };
    const accountId = event.account ?? (event.data.object as { id?: string }).id;
    if (!accountId) return { received: true, outcome: "ignored" };
    const updated = await this.syncAccount(accountId);
    return { received: true, outcome: updated ? "synced" : "unknown_account" };
  }
}
