/**
 * Connected assistants admin view (#2863) against the real database: counts
 * per assistant, permissions, tool calls in the window, expired grants left
 * out, and revoking one assistant for every listener.
 */
import { prisma } from "../db/prisma";
import { AdminAssistantsService } from "../modules/assistant_auth/admin_assistants.service";
import { AssistantOAuthService } from "../modules/assistant_auth/assistant_oauth.service";

const P = `admin_assistants_${Date.now()}_`;
const CLIENT_A = `${P}client_a`;
const CLIENT_B = `${P}client_b`;
const CLIENT_IDLE = `${P}client_idle`;
const USERS = [`${P}u1`, `${P}u2`, `${P}u3`];
const NOW = new Date("2026-12-03T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

describe("AdminAssistantsService (integration)", () => {
  const service = new AdminAssistantsService(new AssistantOAuthService());

  beforeAll(async () => {
    for (const id of USERS) await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    await prisma.assistantOAuthRecord.createMany({
      data: [
        { kind: "Client", id: CLIENT_A, payload: { client_id: CLIENT_A, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] } },
        { kind: "Client", id: CLIENT_B, payload: { client_id: CLIENT_B, client_name: "  ", redirect_uris: ["http://127.0.0.1:4000/cb", "not a url"] } },
        { kind: "Client", id: CLIENT_IDLE, payload: { client_id: CLIENT_IDLE, client_name: "Idle" } },
        { kind: "Grant", id: `${P}g1`, payload: {}, expiresAt: new Date(NOW.getTime() + DAY) },
        { kind: "Grant", id: `${P}g2`, payload: {} },
        { kind: "Grant", id: `${P}g3`, payload: {}, expiresAt: new Date(NOW.getTime() - DAY) },
        { kind: "Grant", id: `${P}g4`, payload: {} },
        { kind: "AccessToken", id: `${P}t1`, payload: {}, grantId: `${P}g1` },
      ],
    });
    await prisma.assistantConnection.createMany({
      data: [
        { userId: USERS[0], clientId: CLIENT_A, clientName: "Claude", grantId: `${P}g1`, scopes: ["catalog:read", "playback"], lastUsedAt: new Date(NOW.getTime() - DAY) },
        { userId: USERS[1], clientId: CLIENT_A, clientName: "Claude", grantId: `${P}g2`, scopes: ["catalog:read"] },
        // Expired grant: not live any more.
        { userId: USERS[2], clientId: CLIENT_A, clientName: "Claude", grantId: `${P}g3`, scopes: ["taste:read"] },
        { userId: USERS[0], clientId: CLIENT_B, clientName: "An unnamed assistant", grantId: `${P}g4`, scopes: ["library:read"] },
        { userId: USERS[2], clientId: CLIENT_B, clientName: "An unnamed assistant", grantId: `${P}g5`, scopes: ["library:read"], revokedAt: new Date(NOW.getTime() - 2 * DAY) },
      ],
    });
    await prisma.assistantToolCallCount.createMany({
      data: [
        { day: new Date(NOW.getTime() - DAY), clientId: CLIENT_A, tool: "catalog.search", calls: 10, errors: 1, refused: 0 },
        { day: new Date(NOW.getTime() - 2 * DAY), clientId: CLIENT_A, tool: "playback.play", calls: 4, errors: 0, refused: 2 },
        // Outside a 7-day window.
        { day: new Date(NOW.getTime() - 20 * DAY), clientId: CLIENT_A, tool: "catalog.search", calls: 100, errors: 0, refused: 0 },
      ],
    });
  });

  afterAll(async () => {
    await prisma.assistantToolCallCount.deleteMany({ where: { clientId: { startsWith: P } } });
    await prisma.assistantAuditEvent.deleteMany({ where: { clientId: { startsWith: P } } });
    await prisma.assistantConnection.deleteMany({ where: { clientId: { startsWith: P } } });
    await prisma.assistantOAuthRecord.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: P } } });
  });

  const mine = <T extends { clientId: string }>(rows: T[]) => rows.filter((row) => row.clientId.startsWith(P));

  it("counts listeners, permissions and tool calls per assistant, counts only", async () => {
    const overview = await service.overview(7, NOW);
    const rows = mine(overview.assistants);
    expect(rows.map((row) => row.clientId)).toEqual([CLIENT_A, CLIENT_B, CLIENT_IDLE]);

    const [a, b, idle] = rows;
    expect(a).toMatchObject({
      name: "Claude",
      redirectHosts: ["claude.ai"],
      listeners: 2,
      // The expired grant counts as ended.
      endedConnections: 1,
      totals: { calls: 14, errors: 1, refused: 2 },
      lastUsedAt: new Date(NOW.getTime() - DAY).toISOString(),
    });
    expect(a.scopes).toEqual([
      { scope: "catalog:read", label: "Browse the catalog", listeners: 2 },
      { scope: "playback", label: "Play on your devices", listeners: 1 },
    ]);
    expect(a.tools.map((tool) => [tool.tool, tool.calls])).toEqual([
      ["catalog.search", 10],
      ["playback.play", 4],
    ]);
    expect(b).toMatchObject({ name: "An unnamed assistant", redirectHosts: ["127.0.0.1:4000"], listeners: 1, endedConnections: 1 });
    expect(idle).toMatchObject({ name: "Idle", listeners: 0, tools: [] });

    // No listener id anywhere in the answer.
    const json = JSON.stringify(overview);
    for (const user of USERS) expect(json).not.toContain(user);
  });

  it("widens the tool window on request", async () => {
    const overview = await service.overview(30, NOW);
    expect(mine(overview.assistants)[0].totals.calls).toBe(114);
  });

  it("revokes one assistant for every listener and leaves the others alone", async () => {
    await expect(service.revoke(`${P}nobody`)).rejects.toThrow("No such assistant");

    const result = await service.revoke(CLIENT_A);
    expect(result).toEqual({ clientId: CLIENT_A, revoked: 3 });
    const remaining = await prisma.assistantConnection.count({ where: { clientId: CLIENT_A, revokedAt: null } });
    expect(remaining).toBe(0);
    expect(await prisma.assistantOAuthRecord.count({ where: { id: { in: [`${P}g1`, `${P}t1`] } } })).toBe(0);
    const audit = await prisma.assistantAuditEvent.findMany({ where: { clientId: CLIENT_A, action: "revoked" } });
    expect(audit.map((event) => event.userId).sort()).toEqual([...USERS].sort());

    const after = mine((await service.overview(7, NOW)).assistants);
    expect(after.find((row) => row.clientId === CLIENT_A)).toMatchObject({ listeners: 0, endedConnections: 3 });
    expect(after.find((row) => row.clientId === CLIENT_B)).toMatchObject({ listeners: 1 });
  });
});
