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

/**
 * How long a spent refresh token is still accepted (#3170). Refresh tokens
 * rotate, and presenting a spent one ends the whole connection, which is how a
 * stolen token is noticed. An assistant that refreshes from two requests at
 * the same moment presents the same token twice without any theft, and lost
 * its connection each time.
 *
 * Within this window a repeat is not treated as theft, and it does not start a
 * second chain of tokens either: it is handed the refresh token that already
 * replaced the spent one (`successorId`). Everyone who presented the spent
 * token then holds the same successor, so if one of them is a thief, the next
 * use of that successor by the other, outside a window, ends the connection as
 * before. After the window, reuse ends the connection at once.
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

  /**
   * For the refresh grant (#3170). Spends this refresh token if nobody has
   * yet: exactly one of several simultaneous requests wins and goes on to
   * issue the replacement. The others get the replacement the winner stored,
   * waiting briefly for it.
   */
  static async claimRefreshToken(id: string, waitMs = 2_000): Promise<{ won: boolean; successorId: string | null }> {
    const claimed = await prisma.assistantOAuthRecord.updateMany({
      where: { kind: REFRESH_TOKEN_KIND, id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 1) return { won: true, successorId: null };
    const deadline = Date.now() + waitMs;
    for (;;) {
      const row = await prisma.assistantOAuthRecord.findUnique({
        where: { kind_id: { kind: REFRESH_TOKEN_KIND, id } },
        select: { successorId: true },
      });
      if (row?.successorId || Date.now() >= deadline) return { won: false, successorId: row?.successorId ?? null };
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  /** Records on a spent refresh token the one that replaced it. */
  static async linkRefreshSuccessor(spentId: string, successorId: string): Promise<void> {
    await prisma.assistantOAuthRecord.updateMany({
      where: { kind: REFRESH_TOKEN_KIND, id: spentId, successorId: null },
      data: { successorId },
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
    // Inside the window the refresh grant decides (it hands out the replacement
    // already issued); see `claimRefreshToken`.
    if (this.kind === REFRESH_TOKEN_KIND && Math.abs(spentForMs) < REFRESH_REUSE_WINDOW_SECONDS * 1000) return payload;
    payload.consumed = Math.floor(row.consumedAt.getTime() / 1000);
    return payload;
  }
}
