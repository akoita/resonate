import { Injectable, NotFoundException } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { ASSISTANT_SCOPES, ASSISTANT_SCOPE_DETAILS } from "./assistant_scopes";
import { AssistantOAuthService } from "./assistant_oauth.service";

/** Windows the admin page offers for tool calls, in days. */
export const ADMIN_ASSISTANT_WINDOWS = [7, 30, 90] as const;
export type AdminAssistantWindow = (typeof ADMIN_ASSISTANT_WINDOWS)[number];

/** At most this many registrations are read; the page is an overview, not an export. */
const MAX_CLIENTS = 500;

export type AdminAssistantToolRow = { tool: string; calls: number; errors: number; refused: number };

export type AdminAssistantRow = {
  clientId: string;
  name: string;
  /** Where the assistant sends listeners back after sign-in (host only). */
  redirectHosts: string[];
  /** When the assistant registered itself; null when its registration is gone. */
  registeredAt: string | null;
  /** Listeners who allow it today (one live connection per listener). */
  listeners: number;
  /** Connections that ended: disconnected, replaced, expired or revoked by an admin. */
  endedConnections: number;
  /** For each permission, how many of its listeners allowed it. */
  scopes: Array<{ scope: string; label: string; listeners: number }>;
  connectedAt: { first: string | null; last: string | null };
  lastUsedAt: string | null;
  totals: { calls: number; errors: number; refused: number };
  tools: AdminAssistantToolRow[];
};

export type AdminAssistantsOverview = {
  windowDays: AdminAssistantWindow;
  generatedAt: string;
  totals: {
    registered: number;
    withListeners: number;
    /** Distinct listeners with at least one connected assistant. */
    listeners: number;
    connections: number;
    calls: number;
    errors: number;
    refused: number;
  };
  /** True when more than MAX_CLIENTS registrations exist and only the newest are shown. */
  truncated: boolean;
  assistants: AdminAssistantRow[];
};

type ClientPayload = { client_name?: unknown; redirect_uris?: unknown };

function hostOf(uri: unknown): string | null {
  if (typeof uri !== "string") return null;
  try {
    const url = new URL(uri);
    return url.host || url.protocol.replace(/:$/, "");
  } catch {
    return null;
  }
}

function nameOf(payload: ClientPayload | null, fallback: string | undefined): string {
  const raw = typeof payload?.client_name === "string" ? payload.client_name : (fallback ?? "");
  const name = raw.trim().slice(0, 80);
  return name || "An unnamed assistant";
}

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);
const earlier = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a < b ? a : b);

/**
 * Admin view of outside assistants (#2863): which assistants registered, how
 * many listeners allow each one and with which permissions, how their tool
 * calls went, and a way to take one assistant's access away from everyone.
 *
 * Counts only: no listener id, name or content leaves this service.
 */
@Injectable()
export class AdminAssistantsService {
  constructor(private readonly oauth: AssistantOAuthService) {}

  async overview(windowDays: AdminAssistantWindow, now = new Date()): Promise<AdminAssistantsOverview> {
    const sinceDay = new Date(now.getTime() - (windowDays - 1) * 24 * 60 * 60 * 1000);
    sinceDay.setUTCHours(0, 0, 0, 0);

    const [clientCount, clients, live, ended, calls] = await Promise.all([
      prisma.assistantOAuthRecord.count({ where: { kind: "Client" } }),
      prisma.assistantOAuthRecord.findMany({
        where: { kind: "Client" },
        orderBy: { createdAt: "desc" },
        take: MAX_CLIENTS,
        select: { id: true, payload: true, createdAt: true },
      }),
      prisma.assistantConnection.findMany({
        where: { revokedAt: null },
        select: {
          clientId: true,
          clientName: true,
          redirectHost: true,
          userId: true,
          grantId: true,
          scopes: true,
          createdAt: true,
          lastUsedAt: true,
        },
      }),
      prisma.assistantConnection.groupBy({
        by: ["clientId"],
        where: { revokedAt: { not: null } },
        _count: { _all: true },
        _max: { lastUsedAt: true },
      }),
      prisma.assistantToolCallCount.groupBy({
        by: ["clientId", "tool"],
        where: { day: { gte: sinceDay } },
        _sum: { calls: true, errors: true, refused: true },
      }),
    ]);

    // A connection whose grant expired or was deleted is no longer live, even
    // before the listener's settings page notices and marks it.
    const grantIds = live.map((row) => row.grantId);
    const grants = grantIds.length
      ? await prisma.assistantOAuthRecord.findMany({
          where: { kind: "Grant", id: { in: grantIds } },
          select: { id: true, expiresAt: true },
        })
      : [];
    const liveGrants = new Set(
      grants.filter((grant) => !grant.expiresAt || grant.expiresAt > now).map((grant) => grant.id),
    );
    const connections = live.filter((row) => liveGrants.has(row.grantId));

    const rows = new Map<string, AdminAssistantRow & { _first: Date | null; _last: Date | null; _used: Date | null }>();
    const rowFor = (clientId: string, fallbackName?: string) => {
      let row = rows.get(clientId);
      if (!row) {
        row = {
          clientId,
          name: nameOf(null, fallbackName),
          redirectHosts: [],
          registeredAt: null,
          listeners: 0,
          endedConnections: 0,
          scopes: [],
          connectedAt: { first: null, last: null },
          lastUsedAt: null,
          totals: { calls: 0, errors: 0, refused: 0 },
          tools: [],
          _first: null,
          _last: null,
          _used: null,
        };
        rows.set(clientId, row);
      }
      return row;
    };

    for (const client of clients) {
      const payload = (client.payload ?? null) as ClientPayload | null;
      const row = rowFor(client.id);
      row.name = nameOf(payload, undefined);
      row.registeredAt = iso(client.createdAt);
      const uris = Array.isArray(payload?.redirect_uris) ? payload.redirect_uris : [];
      row.redirectHosts = [...new Set(uris.map(hostOf).filter((host): host is string => Boolean(host)))];
    }

    const scopeCounts = new Map<string, Map<string, number>>();
    const listenerIds = new Set<string>();
    for (const connection of connections) {
      const row = rowFor(connection.clientId, connection.clientName);
      if (!row.registeredAt && connection.redirectHost && !row.redirectHosts.includes(connection.redirectHost)) {
        row.redirectHosts.push(connection.redirectHost);
      }
      row.listeners += 1;
      listenerIds.add(connection.userId);
      row._first = earlier(row._first, connection.createdAt);
      row._last = later(row._last, connection.createdAt);
      row._used = later(row._used, connection.lastUsedAt);
      const counts = scopeCounts.get(connection.clientId) ?? new Map<string, number>();
      for (const scope of connection.scopes) counts.set(scope, (counts.get(scope) ?? 0) + 1);
      scopeCounts.set(connection.clientId, counts);
    }

    // Expired or deleted grants count as ended until the listener's settings mark them.
    for (const stale of live.filter((row) => !liveGrants.has(row.grantId))) {
      const row = rowFor(stale.clientId, stale.clientName);
      row.endedConnections += 1;
      row._used = later(row._used, stale.lastUsedAt);
    }

    for (const group of ended) {
      const row = rowFor(group.clientId);
      row.endedConnections += group._count._all;
      row._used = later(row._used, group._max.lastUsedAt ?? null);
    }

    for (const group of calls) {
      const row = rowFor(group.clientId);
      const tool = {
        tool: group.tool,
        calls: group._sum.calls ?? 0,
        errors: group._sum.errors ?? 0,
        refused: group._sum.refused ?? 0,
      };
      row.tools.push(tool);
      row.totals.calls += tool.calls;
      row.totals.errors += tool.errors;
      row.totals.refused += tool.refused;
    }

    const assistants: AdminAssistantRow[] = [...rows.values()].map(({ _first, _last, _used, ...row }) => {
      const counts = scopeCounts.get(row.clientId);
      return {
        ...row,
        scopes: ASSISTANT_SCOPES.filter((scope) => counts?.has(scope)).map((scope) => ({
          scope,
          label: ASSISTANT_SCOPE_DETAILS[scope].label,
          listeners: counts?.get(scope) ?? 0,
        })),
        connectedAt: { first: iso(_first), last: iso(_last) },
        lastUsedAt: iso(_used),
        tools: row.tools.sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool)),
      };
    });
    assistants.sort(
      (a, b) =>
        b.listeners - a.listeners ||
        b.totals.calls - a.totals.calls ||
        (b.lastUsedAt ?? b.registeredAt ?? "").localeCompare(a.lastUsedAt ?? a.registeredAt ?? "") ||
        a.clientId.localeCompare(b.clientId),
    );

    const sum = (key: "calls" | "errors" | "refused") => assistants.reduce((total, row) => total + row.totals[key], 0);
    return {
      windowDays,
      generatedAt: now.toISOString(),
      totals: {
        registered: clientCount,
        withListeners: assistants.filter((row) => row.listeners > 0).length,
        listeners: listenerIds.size,
        connections: connections.length,
        calls: sum("calls"),
        errors: sum("errors"),
        refused: sum("refused"),
      },
      truncated: clientCount > clients.length,
      assistants,
    };
  }

  /** Takes one assistant's access away from every listener who allowed it. */
  async revoke(clientId: string): Promise<{ clientId: string; revoked: number }> {
    const known = await prisma.assistantConnection.findFirst({ where: { clientId }, select: { id: true } });
    const registered = known
      ? true
      : Boolean(await prisma.assistantOAuthRecord.findUnique({ where: { kind_id: { kind: "Client", id: clientId } } }));
    if (!registered) throw new NotFoundException("No such assistant");
    const { revoked } = await this.oauth.revokeClient(clientId);
    return { clientId, revoked };
  }
}
