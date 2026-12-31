import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { AccountStatus, AccountStatusReason } from "@prisma/client";
import { parseEnvList } from "../../config/env";
import { prisma } from "../../db/prisma";
import { AuditService } from "../audit/audit.service";
import { writeStructuredLog } from "../shared/structured_logging";
import {
  SubscriptionCancellationPendingError,
  SubscriptionLifecycleService,
} from "../billing/subscription_lifecycle.service";
import { NoticeService } from "../notifications/notice.service";
import { AccountClosureService } from "../privacy/account_closure.service";
import { AccountStandingService, type EffectiveAccountStatus } from "./account_standing.service";
import { type AdminAuditAction, writeAdminAuditEvent } from "../admin_audit/admin_audit_event";

export { ACCOUNT_STATUS_CACHE_TTL_MS } from "./account_standing.service";
export type { EffectiveAccountStatus } from "./account_standing.service";

export const ACCOUNT_STATUS_REASONS = [
  "terms_violation",
  "fraud",
  "abuse",
  "rights_infringement",
  "other",
] as const satisfies readonly AccountStatusReason[];

export const ACCOUNT_NOTE_MAX = 1000;
/** A suspension may not be set further out than this; longer is a closure. */
export const SUSPENSION_MAX_DAYS = 365 * 2;

/** The article a restricted person is pointed to; it explains how to reach support. */
export const ACCOUNT_STATUS_HELP_PATH = "/help/account-suspension";

export interface AccountActor {
  userId: string;
  role?: string;
}

const REASON_LABELS: Record<AccountStatusReason, string> = {
  terms_violation: "a violation of the terms of service",
  fraud: "suspected fraud",
  abuse: "abusive behaviour",
  rights_infringement: "a rights infringement",
  other: "another reason covered by the terms of service",
};

/** #2595: told to the person when an operator closure refunds them. */
export const CLOSURE_REFUND_NOTE =
  "Because this closure is not for a breach of our terms by you, we are refunding the unused part of your current " +
  "Artist Pro period, in proportion to the days left, and the credits you bought and did not use, to the card you paid with.";
const STILL_WORKS =
  "You can still sign in, claim any refund you are owed, read your notices, and export or request erasure of your data.";
const APPEAL =
  "To appeal, contact Resonate support using the contact details in the Help section (there is no in-app appeal yet).";

function isPrivilegedAccount(userId: string): boolean {
  const id = userId.toLowerCase();
  return (
    parseEnvList(process.env.ADMIN_ADDRESSES, { lowercase: true }).includes(id)
    || parseEnvList(process.env.OPERATOR_ADDRESSES, { lowercase: true }).includes(id)
  );
}

/**
 * Operator account state (#2147): the one place that reads it for enforcement
 * and the only place that changes it.
 *
 * - `getEffective` is what `AccountStatusInterceptor` calls on every mutating
 *   request. Reads are cached per user for ACCOUNT_STATUS_CACHE_TTL_MS and the
 *   cache entry is dropped the moment this process changes the status, so a
 *   suspension takes effect immediately on the instance that applied it and
 *   within the TTL on any other instance.
 * - A suspension past `accountStatusUntil` counts as active on read (lazy
 *   expiry); the stored row is flipped back opportunistically.
 * - Every change is audited with who, target, action and reason category; the
 *   operator's free-text note goes into the audit record only, never into the
 *   notice the person receives.
 */
@Injectable()
export class AccountStatusService {
  constructor(
    private readonly audit: AuditService,
    private readonly notices: NoticeService,
    private readonly closures: AccountClosureService,
    private readonly standing: AccountStandingService,
    // #2430: suspension pauses Stripe collection, lifting it resumes, and a
    // closure cancels the subscription. Absent in tests that do not bill.
    @Optional() private readonly billing?: SubscriptionLifecycleService,
  ) {}

  // ============ Enforcement read ============

  getEffective(userId: string, now: Date = new Date()): Promise<EffectiveAccountStatus> {
    return this.standing.getEffective(userId, now);
  }

  /** The signed-in person's own state: what restricts them, until when, and any erasure an operator scheduled. */
  async getOwnStatus(userId: string) {
    const [state, pending] = await Promise.all([this.getEffective(userId), this.closures.findPending(userId)]);
    return {
      ...state,
      erasureScheduledFor: state.status === "closed" ? (pending?.dueAt.toISOString() ?? null) : null,
    };
  }

  /** Drop a cached read; called on every change made by this process. */
  invalidate(userId: string) {
    this.standing.invalidate(userId);
  }

  /** Forget every cached read (tests, and a hard reset after a bulk change). */
  clearCache() {
    this.standing.clearCache();
  }

  // ============ Operator reads and changes ============

  /** The account behind an id or wallet address; 404 when neither matches. */
  async resolveTarget(idOrAddress: string): Promise<string> {
    const key = (idOrAddress ?? "").trim();
    if (!key) throw new BadRequestException("userId is required");
    const byId = await prisma.user.findUnique({ where: { id: key }, select: { id: true } });
    if (byId) return byId.id;
    const wallet = await prisma.wallet.findFirst({
      where: { address: { equals: key, mode: "insensitive" } },
      select: { userId: true },
    });
    if (wallet) return wallet.userId;
    throw new NotFoundException("Account not found");
  }

  async getStatus(idOrAddress: string) {
    const userId = await this.resolveTarget(idOrAddress);
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        accountStatus: true,
        accountStatusReason: true,
        accountStatusUntil: true,
        accountStatusChangedAt: true,
        accountStatusChangedBy: true,
        wallet: { select: { address: true } },
      },
    });
    const effective = await this.getEffective(userId);
    const pendingClosure = await this.closures.findPending(userId);
    return {
      userId: row.id,
      walletAddress: row.wallet?.address ?? null,
      status: row.accountStatus,
      effectiveStatus: effective.status,
      reason: row.accountStatusReason,
      until: row.accountStatusUntil?.toISOString() ?? null,
      changedAt: row.accountStatusChangedAt?.toISOString() ?? null,
      changedBy: row.accountStatusChangedBy,
      erasureScheduledFor: pendingClosure?.dueAt.toISOString() ?? null,
    };
  }

  async suspend(
    actor: AccountActor,
    idOrAddress: string,
    input: { reason: unknown; until?: unknown; note?: unknown },
  ) {
    const reason = parseReason(input.reason);
    const until = parseUntil(input.until);
    const note = parseNote(input.note);
    const userId = await this.resolveTarget(idOrAddress);
    this.assertCanRestrict(actor, userId);

    const current = await this.currentStatus(userId);
    if (current === "closed") throw new ConflictException("Account is closed");

    const changedAt = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: {
        accountStatus: "suspended",
        accountStatusReason: reason,
        accountStatusUntil: until,
        accountStatusChangedAt: changedAt,
        accountStatusChangedBy: actor.userId,
      },
    });
    this.invalidate(userId);
    const billingCollection = await this.billingStep(() => this.billing?.pauseForSuspension(userId, until));

    await this.record(actor, userId, "account.suspended", reason, changedAt, {
      until: until?.toISOString() ?? null,
      note,
      billingCollection,
    });
    await this.tell(userId, changedAt, {
      title: "Your account has been suspended",
      body: [
        `Your account has been suspended because of ${REASON_LABELS[reason]}.`,
        until
          ? `The suspension ends on ${until.toISOString().slice(0, 10)}.`
          : "The suspension has no end date yet.",
        STILL_WORKS,
        APPEAL,
      ].join(" "),
    });
    return this.getStatus(userId);
  }

  async unsuspend(actor: AccountActor, idOrAddress: string, input: { note?: unknown } = {}) {
    const note = parseNote(input.note);
    const userId = await this.resolveTarget(idOrAddress);
    this.assertCanRestrict(actor, userId);

    const current = await this.currentStatus(userId);
    if (current !== "suspended") throw new ConflictException("Account is not suspended");

    const changedAt = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: {
        accountStatus: "active",
        accountStatusReason: null,
        accountStatusUntil: null,
        accountStatusChangedAt: changedAt,
        accountStatusChangedBy: actor.userId,
      },
    });
    this.invalidate(userId);
    const billingCollection = await this.billingStep(() => this.billing?.resumeAfterSuspension(userId));

    await this.record(actor, userId, "account.unsuspended", null, changedAt, { note, billingCollection });
    await this.tell(userId, changedAt, {
      title: "Your account is active again",
      body: "The suspension on your account has been lifted. You can use Resonate normally again.",
    });
    return this.getStatus(userId);
  }

  async close(
    actor: AccountActor,
    idOrAddress: string,
    input: { reason: unknown; note?: unknown; scheduleErasure?: unknown; seriousBreach?: unknown },
  ) {
    const reason = parseReason(input.reason);
    if (typeof input.seriousBreach !== "boolean") {
      throw new BadRequestException("seriousBreach must be true or false");
    }
    const seriousBreach = input.seriousBreach;
    const note = parseNote(input.note);
    if (input.scheduleErasure !== undefined && typeof input.scheduleErasure !== "boolean") {
      throw new BadRequestException("scheduleErasure must be a boolean");
    }
    const scheduleErasure = input.scheduleErasure === true;
    const userId = await this.resolveTarget(idOrAddress);
    this.assertCanRestrict(actor, userId);

    const current = await this.currentStatus(userId);
    if (current === "closed") throw new ConflictException("Account is already closed");

    const changedAt = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: {
        accountStatus: "closed",
        accountStatusReason: reason,
        accountStatusUntil: null,
        accountStatusChangedAt: changedAt,
        accountStatusChangedBy: actor.userId,
      },
    });
    this.invalidate(userId);

    // The same request path a self-service closure uses, with its normal grace
    // period; the existing due-erasure job then runs it.
    const closure = scheduleErasure
      ? await this.closures.request(userId, `operator closure: ${reason}`)
      : null;

    // #2430: a closed account cannot use Pro, so its subscription is cancelled
    // now. A Stripe failure does not undo the closure: the request is recorded
    // on the subscription row and the retention job retries it.
    const subscription = await this.billingStep(() => this.billing?.endForAccount(userId, "account_closure"));

    // #2595: a closure that is not for a serious or repeated breach refunds the
    // unused days and the unspent bought credits. Recorded and retried like the
    // cancellation; a failure never undoes the closure.
    const refunds = seriousBreach ? null : await this.closureRefunds(userId, changedAt);

    await this.record(actor, userId, "account.closed", reason, changedAt, {
      note,
      seriousBreach,
      refunds,
      scheduleErasure,
      erasureDueAt: closure?.dueAt.toISOString() ?? null,
      subscription,
    });
    await this.tell(userId, changedAt, {
      title: "Your account has been closed",
      body: [
        `Your account has been closed because of ${REASON_LABELS[reason]}.`,
        closure
          ? `Your personal data is scheduled to be erased on ${closure.dueAt.toISOString().slice(0, 10)}. Export what you need before then.`
          : "",
        typeof refunds === "object" && refunds !== null && refunds.planned > 0 ? CLOSURE_REFUND_NOTE : "",
        STILL_WORKS,
        APPEAL,
      ]
        .filter(Boolean)
        .join(" "),
    });
    return this.getStatus(userId);
  }

  // ============ Internals ============

  /** The closure refunds, as counts for the audit trail; "plan_failed" when they could not be planned now. */
  private async closureRefunds(userId: string, at: Date): Promise<{ planned: number; refunded: number; pending: number } | "plan_failed" | "none"> {
    if (!this.billing) return "none";
    try {
      return await this.billing.refundForOperatorClosure(userId, at);
    } catch (error) {
      writeStructuredLog({
        level: "error",
        event: "billing.closure_refund_plan_failed",
        message: "Could not plan the refunds of an operator closure",
        error: error instanceof Error ? error.name : "error",
      });
      return "plan_failed";
    }
  }

  /** The billing outcome recorded in the audit trail; a Stripe failure is "pending", retried later. */
  private async billingStep(step: () => Promise<string> | undefined): Promise<string> {
    try {
      return (await step()) ?? "none";
    } catch (error) {
      if (error instanceof SubscriptionCancellationPendingError) return "pending";
      writeStructuredLog({
        level: "error",
        event: "billing.account_status_step_failed",
        message: "Could not apply an account status change to the subscription; the retention job retries it",
        error: error instanceof Error ? error.name : "error",
      });
      return "pending";
    }
  }

  /** Stored status straight from the database: transitions must not use a cached read. */
  private async currentStatus(userId: string): Promise<AccountStatus> {
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { accountStatus: true },
    });
    return row.accountStatus;
  }

  private assertCanRestrict(actor: AccountActor, targetUserId: string) {
    if (actor.userId === targetUserId) {
      throw new ForbiddenException("Operators cannot change the status of their own account");
    }
    if (isPrivilegedAccount(targetUserId)) {
      throw new ForbiddenException("Admin and operator accounts cannot be suspended or closed");
    }
  }

  private async record(
    actor: AccountActor,
    userId: string,
    action: AdminAuditAction,
    reason: AccountStatusReason | null,
    changedAt: Date,
    extra: Record<string, unknown>,
  ) {
    this.audit.log({
      action,
      actorId: actor.userId,
      resource: `account:${userId}`,
      metadata: { targetUserId: userId, reason, changedAt: changedAt.toISOString(), ...extra },
    });
    // #2166: the durable operator trail. The free-text note is never stored here.
    const { note: _note, ...detail } = extra;
    await writeAdminAuditEvent({
      actorUserId: actor.userId,
      action,
      targetUserId: userId,
      detail: JSON.parse(JSON.stringify({ reason, ...detail })),
    });
  }

  /** One notice per change; the key makes a replay a no-op. Never carries the operator note. */
  private async tell(userId: string, changedAt: Date, message: { title: string; body: string }) {
    await this.notices.sendTargeted(
      {
        userIds: [userId],
        category: "account",
        title: message.title,
        body: message.body,
        link: ACCOUNT_STATUS_HELP_PATH,
      },
      { userId: "system:account-status" },
      { dedupeKey: `account_status:${userId}:${changedAt.toISOString()}` },
    );
  }
}

function parseReason(value: unknown): AccountStatusReason {
  if (typeof value !== "string" || !(ACCOUNT_STATUS_REASONS as readonly string[]).includes(value)) {
    throw new BadRequestException(`reason must be one of: ${ACCOUNT_STATUS_REASONS.join(", ")}`);
  }
  return value as AccountStatusReason;
}

function parseUntil(value: unknown): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new BadRequestException("until must be an ISO date");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException("until must be an ISO date");
  const now = Date.now();
  if (date.getTime() <= now) throw new BadRequestException("until must be in the future");
  if (date.getTime() > now + SUSPENSION_MAX_DAYS * 86_400_000) {
    throw new BadRequestException(`until must be within ${SUSPENSION_MAX_DAYS} days; use a closure instead`);
  }
  return date;
}

function parseNote(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > ACCOUNT_NOTE_MAX) {
    throw new BadRequestException(`note must be a string of at most ${ACCOUNT_NOTE_MAX} characters`);
  }
  return value.trim() || null;
}
