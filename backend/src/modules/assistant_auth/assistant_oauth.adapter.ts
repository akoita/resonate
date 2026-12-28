import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { writeStructuredLog } from "../shared/structured_logging";

/**
 * Storage for the OAuth authorization server (#2807), in the shape
 * oidc-provider's adapter interface expects. One table holds every model the
 * library keeps (clients, grants, codes, tokens, sessions, interactions),
 * keyed by `(kind, id)`.
 *
 * Expired rows are never returned; `pruneExpired` removes them.
 */

/**
 * How long a spent refresh token is still accepted (#3170). Refresh tokens
 * rotate, and presenting a spent one ends the whole connection, which is how a
 * stolen token is noticed. An assistant that refreshes from two requests at
 * the same moment presents the same token twice without any theft, and lost
 * its connection each time. Within this window the second request is answered
 * like the first; after it, reuse ends the connection as before.
 *
 * The cost: a copy of a refresh token replayed within the window of its real
 * use is not noticed by reuse alone. Keep the window short.
 */
export const REFRESH_REUSE_WINDOW_SECONDS = 30;
const REFRESH_TOKEN_KIND = "RefreshToken";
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

  /**
   * Marks a record spent, once: a second use inside the refresh window must
   * not move the time, or repeated use would keep a spent token alive.
   */
  async consume(id: string): Promise<void> {
    await prisma.assistantOAuthRecord.updateMany({
      where: { kind: this.kind, id, consumedAt: null },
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
    const now = Date.now();
    if (row.expiresAt && row.expiresAt.getTime() <= now) return undefined;
    const payload = { ...(row.payload as AdapterPayload) };
    if (!row.consumedAt) return payload;
    // Only refresh tokens get the window; codes and every other kind stay single use.
    // Absolute, so a small clock difference between two instances cannot make a
    // just-spent token look like one spent in the future and end the connection.
    const spentForMs = now - row.consumedAt.getTime();
    if (this.kind === REFRESH_TOKEN_KIND && Math.abs(spentForMs) < REFRESH_REUSE_WINDOW_SECONDS * 1000) {
      writeStructuredLog({
        level: "info",
        event: "assistant_auth.refresh_reused_in_window",
        message: "A spent refresh token was read again inside the reuse window",
        grantId: payload.grantId ?? null,
        spentForMs,
      });
      return payload;
    }
    payload.consumed = Math.floor(row.consumedAt.getTime() / 1000);
    return payload;
  }
}
