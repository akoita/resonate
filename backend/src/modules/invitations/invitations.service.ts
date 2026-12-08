import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { EmailConfig } from "../email/email_config";
import {
  renderWaitlistAlreadyMemberEmail,
  renderWaitlistInvitationEmail,
  renderWaitlistReceiptEmail,
} from "../email/email_templates";
import { EMAIL_TRANSPORT, emailErrorCode, type EmailTransport } from "../email/email_transport";
import { NotificationService } from "../notifications/notification.service";
import { writeStructuredLog } from "../shared/structured_logging";
import {
  generateInvitationCode,
  hashInvitationCode,
  invitationCodeHint,
  normalizeInvitationCode,
} from "./invitation_code";
import {
  resolveArtistListenerInvites,
  resolveFoundingArtistCap,
  resolveRegistrationMode,
  WAITLIST_CONSENT_VERSION,
  type RegistrationMode,
} from "./registration_config";

export type InvitationRole = "listener" | "artist";
export const INVITATION_ROLES: readonly InvitationRole[] = ["listener", "artist"];

/**
 * Why a code cannot be used. `invalid` covers an unknown and a revoked code
 * alike, so a check never tells a guesser that a code once existed.
 */
export type InvitationRefusal = "invalid" | "expired" | "used" | "artist_cap_reached" | "existing_account";

export type InvitationCheck =
  | { status: "valid"; role: InvitationRole }
  | { status: InvitationRefusal };

/** A use of a code that is counted but not yet tied to an account. See {@link InvitationsService.reserve}. */
export interface InvitationReservation {
  invitationId: string;
  role: InvitationRole;
}

const ARTIST_LISTENER_INVITE_DAYS = 30;
const MAX_ADMIN_USES = 500;
const MAX_EXPIRY_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Serializes artist reservations, so two people cannot both take the last founding-artist place. */
// Lock key (2662, 1) in `reserve`, written inline so Postgres types both arguments as int4.
/** One waiting-list confirmation per address per day, however often the form is sent. */
const WAITLIST_RECEIPT_INTERVAL_MS = DAY_MS;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Tx = Prisma.TransactionClient;

/** #2881: whether a confirmed contact address already ties this email to an account. */
async function emailHasAccount(tx: Tx | typeof prisma, emailNormalized: string): Promise<boolean> {
  const holder = await tx.contactEmail.findFirst({
    where: { addressNormalized: emailNormalized, status: "confirmed" },
    select: { id: true },
  });
  return holder !== null;
}

type InvitationRow = {
  id: string;
  role: string;
  maxUses: number;
  useCount: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  waitlistEntryId?: string | null;
};

function asRole(value: string): InvitationRole {
  return value === "artist" ? "artist" : "listener";
}

function refusalFor(row: InvitationRow | null, now: Date): InvitationRefusal | null {
  if (!row || row.revokedAt) return "invalid";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return "expired";
  if (row.useCount >= row.maxUses) return "used";
  return null;
}

export class InvitationRefusedError extends Error {
  constructor(readonly status: InvitationRefusal) {
    super(`Invitation refused: ${status}`);
  }
}

/**
 * Invitation-only registration, the founding-artist cap and the waiting list (#2662).
 *
 * A code is consumed in two steps so that a failure in between cannot leave an
 * account without its invitation: {@link reserve} counts the use (and, for an
 * artist code, takes a founding-artist place under a lock), the caller creates
 * the account, then {@link complete} records which account used it, or
 * {@link release} gives the use back.
 */
@Injectable()
export class InvitationsService {
  constructor(
    @Optional() @Inject(EMAIL_TRANSPORT) private readonly transport?: EmailTransport | null,
    @Optional() private readonly emailConfig?: EmailConfig,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  mode(): RegistrationMode {
    return resolveRegistrationMode();
  }

  async registrationStatus() {
    const mode = this.mode();
    const cap = resolveFoundingArtistCap();
    const artistCapReached = cap !== null && (await this.foundingArtistCount(prisma)) >= cap;
    return { mode, artistCapReached, waitlist: mode === "invite" };
  }

  /** Founding-artist places taken: every counted use of an artist code, completed or reserved. */
  private async foundingArtistCount(tx: Tx | typeof prisma): Promise<number> {
    const sum = await tx.invitation.aggregate({ where: { role: "artist" }, _sum: { useCount: true } });
    return sum._sum.useCount ?? 0;
  }

  private async findByCode(tx: Tx | typeof prisma, code: unknown) {
    const normalized = normalizeInvitationCode(code);
    if (!normalized) return null;
    return tx.invitation.findUnique({ where: { codeHash: hashInvitationCode(normalized) } });
  }

  /**
   * Read-only check of a code. Consumes nothing. With `newAccount` (the
   * sign-up screen) it also gives the answer {@link reserve} would give for a
   * code emailed to an address that already has an account, so the person
   * learns it before anything is created on their device.
   */
  async check(code: unknown, now = new Date(), options: { newAccount?: boolean } = {}): Promise<InvitationCheck> {
    const row = await this.findByCode(prisma, code);
    const refusal = refusalFor(row, now);
    if (refusal || !row) return { status: refusal ?? "invalid" };
    const role = asRole(row.role);
    if (options.newAccount && row.waitlistEntryId) {
      const entry = await prisma.waitlistEntry.findUnique({
        where: { id: row.waitlistEntryId },
        select: { emailNormalized: true },
      });
      if (entry && (await emailHasAccount(prisma, entry.emailNormalized))) {
        return { status: "existing_account" };
      }
    }
    if (role === "artist") {
      const cap = resolveFoundingArtistCap();
      if (cap !== null && (await this.foundingArtistCount(prisma)) >= cap) {
        return { status: "artist_cap_reached" };
      }
    }
    return { status: "valid", role };
  }

  /**
   * Count one use of a code. Throws {@link InvitationRefusedError} when the
   * code cannot be used. The increment is conditional, so a code with one use
   * left is taken by exactly one of two simultaneous callers.
   */
  async reserve(
    code: unknown,
    now = new Date(),
    options: { newAccount?: boolean } = {},
  ): Promise<InvitationReservation> {
    return prisma.$transaction(async (tx) => {
      const row = await this.findByCode(tx, code);
      const refusal = refusalFor(row, now);
      if (refusal || !row) throw new InvitationRefusedError(refusal ?? "invalid");
      const role = asRole(row.role);

      // #2881: a code emailed to an address that already has an account does
      // not open a second account. That account can still redeem it.
      if (options.newAccount && row.waitlistEntryId) {
        const entry = await tx.waitlistEntry.findUnique({
          where: { id: row.waitlistEntryId },
          select: { emailNormalized: true },
        });
        if (entry && (await emailHasAccount(tx, entry.emailNormalized))) {
          throw new InvitationRefusedError("existing_account");
        }
      }

      if (role === "artist") {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(2662, 1)::text AS locked`;
        const cap = resolveFoundingArtistCap();
        if (cap !== null && (await this.foundingArtistCount(tx)) >= cap) {
          throw new InvitationRefusedError("artist_cap_reached");
        }
      }

      const taken = await tx.invitation.updateMany({
        where: {
          id: row.id,
          revokedAt: null,
          useCount: { lt: row.maxUses },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: { useCount: { increment: 1 } },
      });
      if (taken.count !== 1) throw new InvitationRefusedError("used");
      return { invitationId: row.id, role };
    });
  }

  /** Tie a reserved use to the account that used it. */
  async complete(reservation: InvitationReservation, userId: string) {
    await prisma.$transaction(async (tx) => {
      await tx.invitationRedemption.create({
        data: { invitationId: reservation.invitationId, userId, role: reservation.role },
      });
      const invitation = await tx.invitation.findUnique({
        where: { id: reservation.invitationId },
        select: { waitlistEntryId: true },
      });
      if (invitation?.waitlistEntryId) {
        await tx.waitlistEntry.updateMany({
          where: { id: invitation.waitlistEntryId, userId: null },
          data: { userId },
        });
      }
    });
  }

  /** Give a reserved use back, when the account it was for could not be created. */
  async release(reservation: InvitationReservation) {
    await prisma.invitation.updateMany({
      where: { id: reservation.invitationId, useCount: { gt: 0 } },
      data: { useCount: { decrement: 1 } },
    });
  }

  /** Whether this account redeemed an artist invitation: a founding artist. */
  async isFoundingArtist(userId: string): Promise<boolean> {
    const row = await prisma.invitationRedemption.findFirst({
      where: { userId, role: "artist" },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * In invitation mode, only a founding artist (or an operator) may create an
   * artist profile. Existing profiles are untouched.
   */
  async assertMayBecomeArtist(userId: string, role?: string) {
    if (this.mode() !== "invite") return;
    if (role === "admin" || role === "operator") return;
    if (await this.isFoundingArtist(userId)) return;
    throw new ForbiddenException({
      code: "artist_invitation_required",
      message: "An artist invitation is needed to set up an artist profile during the preview.",
    });
  }

  /**
   * A signed-in account uses a code: how an existing listener becomes a
   * founding artist. A listener code changes nothing for an existing account.
   */
  async redeemForExistingAccount(userId: string, code: unknown) {
    const check = await this.check(code);
    if (check.status !== "valid") return check;
    if (check.role === "listener") return { status: "already_member" as const };
    if (await this.isFoundingArtist(userId)) return { status: "redeemed" as const, role: "artist" as const };
    let reservation: InvitationReservation;
    try {
      reservation = await this.reserve(code);
    } catch (error) {
      if (error instanceof InvitationRefusedError) return { status: error.status };
      throw error;
    }
    try {
      await this.complete(reservation, userId);
    } catch (error) {
      await this.release(reservation);
      throw error;
    }
    return { status: "redeemed" as const, role: reservation.role };
  }

  // ---------------------------------------------------------------------
  // Operators
  // ---------------------------------------------------------------------

  async create(
    createdByUserId: string,
    input: { role: InvitationRole; maxUses?: number; expiresInDays?: number; waitlistEntryId?: string },
    issuedBy: "operator" | "artist" = "operator",
    now = new Date(),
  ) {
    if (!INVITATION_ROLES.includes(input.role)) throw new BadRequestException("role must be listener or artist");
    const maxUses = input.maxUses ?? 1;
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_ADMIN_USES) {
      throw new BadRequestException(`maxUses must be a whole number from 1 to ${MAX_ADMIN_USES}`);
    }
    const days = input.expiresInDays;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS)) {
      throw new BadRequestException(`expiresInDays must be a whole number from 1 to ${MAX_EXPIRY_DAYS}`);
    }
    const code = generateInvitationCode();
    const normalized = normalizeInvitationCode(code)!;
    const row = await prisma.invitation.create({
      data: {
        codeHash: hashInvitationCode(normalized),
        codeHint: invitationCodeHint(normalized),
        role: input.role,
        maxUses,
        expiresAt: days ? new Date(now.getTime() + days * DAY_MS) : null,
        createdByUserId,
        issuedBy,
        waitlistEntryId: input.waitlistEntryId ?? null,
      },
    });
    // The code itself is returned once, here, and never stored.
    return { ...this.summary(row), code };
  }

  private summary(row: {
    id: string;
    codeHint: string;
    role: string;
    maxUses: number;
    useCount: number;
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdByUserId: string;
    issuedBy: string;
    waitlistEntryId: string | null;
    createdAt: Date;
  }, now = new Date()) {
    const refusal = refusalFor(row, now);
    return {
      id: row.id,
      codeHint: row.codeHint,
      role: asRole(row.role),
      maxUses: row.maxUses,
      useCount: row.useCount,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdByUserId: row.createdByUserId,
      issuedBy: row.issuedBy === "artist" ? "artist" : "operator",
      waitlistEntryId: row.waitlistEntryId,
      createdAt: row.createdAt.toISOString(),
      state: row.revokedAt ? "revoked" : refusal === "expired" ? "expired" : refusal === "used" ? "used" : "active",
    };
  }

  async list(limit = 200) {
    const rows = await prisma.invitation.findMany({ orderBy: { createdAt: "desc" }, take: limit });
    const cap = resolveFoundingArtistCap();
    return {
      mode: this.mode(),
      foundingArtists: { used: await this.foundingArtistCount(prisma), cap },
      invitations: rows.map((row) => this.summary(row)),
    };
  }

  async revoke(id: string, now = new Date()) {
    const row = await prisma.invitation.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invitation not found");
    if (row.revokedAt) return this.summary(row);
    const updated = await prisma.invitation.update({ where: { id }, data: { revokedAt: now } });
    return this.summary(updated);
  }

  // ---------------------------------------------------------------------
  // Founding artists' listener codes
  // ---------------------------------------------------------------------

  async listMine(userId: string) {
    const allowance = resolveArtistListenerInvites();
    const founding = await this.isFoundingArtist(userId);
    const rows = await prisma.invitation.findMany({
      where: { createdByUserId: userId, issuedBy: "artist" },
      orderBy: { createdAt: "desc" },
    });
    return {
      foundingArtist: founding,
      eligible: founding && allowance > 0,
      allowance: founding ? allowance : 0,
      remaining: founding ? Math.max(0, allowance - rows.length) : 0,
      invitations: rows.map((row) => this.summary(row)),
    };
  }

  async createMine(userId: string) {
    const allowance = resolveArtistListenerInvites();
    if (!(await this.isFoundingArtist(userId)) || allowance === 0) {
      throw new ForbiddenException({ code: "not_founding_artist", message: "Only founding artists can create invitations." });
    }
    const created = await prisma.invitation.count({ where: { createdByUserId: userId, issuedBy: "artist" } });
    if (created >= allowance) {
      throw new ForbiddenException({ code: "allowance_used", message: "You have used all your invitations." });
    }
    return this.create(userId, { role: "listener", maxUses: 1, expiresInDays: ARTIST_LISTENER_INVITE_DAYS }, "artist");
  }

  // ---------------------------------------------------------------------
  // Waiting list
  // ---------------------------------------------------------------------

  /**
   * Join the waiting list. The answer is the same whether or not the address
   * was already listed, so the form cannot be used to test addresses.
   */
  async joinWaitlist(input: { email: unknown; kind: unknown; consent: unknown }, userId?: string, now = new Date()) {
    const email = typeof input.email === "string" ? input.email.trim() : "";
    if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
      throw new BadRequestException("Enter a valid email address.");
    }
    if (input.kind !== "listener" && input.kind !== "artist") {
      throw new BadRequestException("kind must be listener or artist");
    }
    if (input.consent !== true) {
      throw new BadRequestException("Please agree to be contacted about your invitation.");
    }
    const emailNormalized = email.toLowerCase();
    const existing = await prisma.waitlistEntry.findUnique({
      where: { emailNormalized },
      select: { consentedAt: true },
    });
    await prisma.waitlistEntry.upsert({
      where: { emailNormalized },
      update: {
        kind: input.kind,
        consentVersion: WAITLIST_CONSENT_VERSION,
        consentedAt: now,
        ...(userId ? { userId } : {}),
      },
      create: {
        email,
        emailNormalized,
        kind: input.kind,
        consentVersion: WAITLIST_CONSENT_VERSION,
        consentedAt: now,
        userId: userId ?? null,
      },
    });

    // The confirmation goes out for a new entry, or again after a day: a
    // resend loop cannot flood an inbox. The answer does not say which.
    const receiptDue =
      !existing || now.getTime() - existing.consentedAt.getTime() >= WAITLIST_RECEIPT_INTERVAL_MS;
    if (receiptDue) await this.sendWaitlistReceipt(email, input.kind);
    if (!existing) await this.notifyOperatorsOfWaitlistEntry(input.kind);

    return { status: "joined" as const, confirmationEmail: this.waitlistEmailAvailable() };
  }

  private waitlistEmailAvailable(): boolean {
    return Boolean(this.transport && this.emailConfig?.isAvailable() && this.emailConfig.frontendUrl);
  }

  /** Never fails the request; skipped when email is off on this deployment. */
  private async sendWaitlistReceipt(address: string, kind: InvitationRole): Promise<void> {
    if (!this.transport || !this.emailConfig || !this.waitlistEmailAvailable()) return;
    try {
      await this.transport.send(renderWaitlistReceiptEmail(address, kind, this.emailConfig));
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "waitlist.receipt_send_failed",
        message: "Could not send a waiting-list confirmation",
        errorCode: emailErrorCode(error),
      });
    }
  }

  /** Email the new code to the person. Never fails the invite; the operator still sees the code. */
  private async sendWaitlistInvitation(
    address: string,
    input: { code: string; kind: InvitationRole; expiresAt: Date | null; existingAccount?: boolean },
  ): Promise<boolean> {
    if (!this.transport || !this.emailConfig || !this.waitlistEmailAvailable()) return false;
    try {
      await this.transport.send(renderWaitlistInvitationEmail(address, input, this.emailConfig));
      return true;
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "waitlist.invitation_send_failed",
        message: "Could not email a waiting-list invitation",
        errorCode: emailErrorCode(error),
      });
      return false;
    }
  }

  /** #2881: tell a waiting-list address that it already has an account. Never fails the call. */
  private async sendWaitlistAlreadyMember(address: string): Promise<boolean> {
    if (!this.transport || !this.emailConfig || !this.waitlistEmailAvailable()) return false;
    try {
      await this.transport.send(renderWaitlistAlreadyMemberEmail(address, this.emailConfig));
      return true;
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "waitlist.already_member_send_failed",
        message: "Could not email a waiting-list sign-in reminder",
        errorCode: emailErrorCode(error),
      });
      return false;
    }
  }

  /** In-app notice to operators. Carries the role only, never the address. */
  private async notifyOperatorsOfWaitlistEntry(kind: InvitationRole): Promise<void> {
    if (!this.notifications) return;
    try {
      await this.notifications.notifyOperatorsOfWaitlistEntry(kind);
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "waitlist.operator_notice_failed",
        message: "Could not notify operators of a waiting-list entry",
        errorCode: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  async listWaitlist(limit = 1000) {
    const rows = await prisma.waitlistEntry.findMany({
      orderBy: { createdAt: "asc" },
      take: limit,
      include: { invitation: { select: { id: true, useCount: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      kind: row.kind === "artist" ? "artist" : "listener",
      consentVersion: row.consentVersion,
      consentedAt: row.consentedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      invitedAt: row.invitedAt?.toISOString() ?? null,
      invitationId: row.invitation?.id ?? null,
      joined: row.userId !== null || (row.invitation?.useCount ?? 0) > 0,
    }));
  }

  /**
   * Remove an entry. An unused code sent to it stops working too, so the
   * address can join again and get a fresh invitation instead of a code that
   * outlived the entry it was made for.
   */
  async deleteWaitlistEntry(id: string, now = new Date()) {
    return prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: { waitlistEntryId: id, useCount: 0, revokedAt: null },
        data: { revokedAt: now },
      });
      const result = await tx.waitlistEntry.deleteMany({ where: { id } });
      if (result.count === 0) throw new NotFoundException("Waiting-list entry not found");
      return { deleted: true };
    });
  }

  /**
   * Make a single-use code for a waiting-list entry. Returned once to the
   * operator, who sends it; a new code replaces an earlier unused one.
   */
  async inviteWaitlistEntry(operatorUserId: string, id: string, now = new Date()) {
    const entry = await prisma.waitlistEntry.findUnique({ where: { id }, include: { invitation: true } });
    if (!entry) throw new NotFoundException("Waiting-list entry not found");
    if (entry.invitation) {
      if (entry.invitation.useCount > 0) {
        throw new BadRequestException("This person has already used their invitation.");
      }
      await prisma.invitation.update({
        where: { id: entry.invitation.id },
        data: { revokedAt: entry.invitation.revokedAt ?? now, waitlistEntryId: null },
      });
    }
    // #2881: the address may already belong to an account. A listener then
    // needs no code, only a reminder to sign in; an artist gets the code with
    // a note to redeem it from the account they have.
    const existingAccount = await emailHasAccount(prisma, entry.emailNormalized);
    if (existingAccount && entry.kind !== "artist") {
      const reminded = await this.sendWaitlistAlreadyMember(entry.email);
      await prisma.waitlistEntry.update({ where: { id }, data: { invitedAt: now } });
      throw new ConflictException(
        reminded
          ? "This address already has an account, so no code was made. We emailed them a reminder to sign in."
          : "This address already has an account, so no code was made.",
      );
    }
    const created = await this.create(
      operatorUserId,
      { role: entry.kind === "artist" ? "artist" : "listener", maxUses: 1, expiresInDays: 30, waitlistEntryId: entry.id },
      "operator",
      now,
    );
    await prisma.waitlistEntry.update({ where: { id }, data: { invitedAt: now } });
    const emailed = await this.sendWaitlistInvitation(entry.email, {
      code: created.code,
      kind: entry.kind === "artist" ? "artist" : "listener",
      expiresAt: created.expiresAt ? new Date(created.expiresAt) : null,
      existingAccount,
    });
    return { ...created, email: entry.email, emailed, existingAccount };
  }
}
