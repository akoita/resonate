import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";

/**
 * Storage for the OAuth authorization server (#2807), in the shape
 * oidc-provider's adapter interface expects. One table holds every model the
 * library keeps (clients, grants, codes, tokens, sessions, interactions),
 * keyed by `(kind, id)`.
 *
 * Expired rows are never returned; `pruneExpired` removes them.
 */
type AdapterPayload = Record<string, unknown> & {
  accountId?: string;
  grantId?: string;
  userCode?: string;
  uid?: string;
  consumed?: number;
};

const GRANTABLE_KINDS = new Set([
  "AccessToken",
  "AuthorizationCode",
  "RefreshToken",
  "DeviceCode",
  "ClientCredentials",
  "BackchannelAuthenticationRequest",
]);

export class AssistantOAuthAdapter {
  constructor(private readonly kind: string) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn?: number): Promise<void> {
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null;
    const data = {
      payload: payload as Prisma.InputJsonValue,
      accountId: typeof payload.accountId === "string" ? payload.accountId : null,
      grantId: payload.grantId ?? null,
      userCode: payload.userCode ?? null,
      uid: payload.uid ?? null,
      expiresAt,
    };
    await prisma.assistantOAuthRecord.upsert({
      where: { kind_id: { kind: this.kind, id } },
      create: { kind: this.kind, id, ...data },
      update: data,
    });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.assistantOAuthRecord.findUnique({
      where: { kind_id: { kind: this.kind, id } },
    });
    return this.toPayload(row);
  }

  async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.assistantOAuthRecord.findFirst({
      where: { kind: this.kind, userCode },
    });
    return this.toPayload(row);
  }

  async findByUid(uid: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.assistantOAuthRecord.findFirst({
      where: { kind: this.kind, uid },
    });
    return this.toPayload(row);
  }

  async consume(id: string): Promise<void> {
    await prisma.assistantOAuthRecord.updateMany({
      where: { kind: this.kind, id },
      data: { consumedAt: new Date() },
    });
  }

  async destroy(id: string): Promise<void> {
    await prisma.assistantOAuthRecord.deleteMany({ where: { kind: this.kind, id } });
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    await prisma.assistantOAuthRecord.deleteMany({
      where: { kind: this.kind, grantId },
    });
  }

  /** Every token and code a grant issued, of every kind, plus the grant itself. */
  static async revokeEverythingForGrant(grantId: string): Promise<number> {
    const result = await prisma.assistantOAuthRecord.deleteMany({
      where: {
        OR: [
          { grantId, kind: { in: [...GRANTABLE_KINDS] } },
          { kind: "Grant", id: grantId },
        ],
      },
    });
    return result.count;
  }

  static async pruneExpired(now = new Date()): Promise<number> {
    const result = await prisma.assistantOAuthRecord.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return result.count;
  }

  private toPayload(
    row: { payload: Prisma.JsonValue; expiresAt: Date | null; consumedAt: Date | null } | null,
  ): AdapterPayload | undefined {
    if (!row) return undefined;
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return undefined;
    const payload = { ...(row.payload as AdapterPayload) };
    if (row.consumedAt) payload.consumed = Math.floor(row.consumedAt.getTime() / 1000);
    return payload;
  }
}
