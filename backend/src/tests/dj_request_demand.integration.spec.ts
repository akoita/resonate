import { prisma } from "../db/prisma";
import { ANALYTICS_CONSENT_POLICY_VERSION } from "../modules/analytics/analytics_consent.service";
import { DjRequestDemandService } from "../modules/scene_scout/dj_request_demand.service";
import { djRequestCombination } from "../modules/scene_scout/dj_request_demand";

const TEST_PREFIX = `djreq_${Date.now()}_`;
const USERS = ["a", "b", "c", "d", "noconsent", "notraining"].map((name) => `${TEST_PREFIX}${name}`);
const [A, B, C, D, NO_CONSENT, NO_TRAINING] = USERS;
const DECIDED = new Date("2026-11-01T00:00:00.000Z");
const NOW = new Date("2026-12-01T12:00:00.000Z");
const allowAll = { canRead: async () => true } as never;

let service: DjRequestDemandService;

beforeAll(async () => {
  process.env.DISCOVERY_MIN_AUDIENCE = "3";
  service = new DjRequestDemandService(allowAll);
  await prisma.user.createMany({ data: USERS.map((id) => ({ id, email: `${id}@test.resonate` })) });
  await prisma.analyticsConsent.createMany({
    data: USERS.filter((id) => id !== NO_CONSENT).map((userId) => ({
      userId, productAnalytics: true, decidedAt: DECIDED, policyVersion: ANALYTICS_CONSENT_POLICY_VERSION,
    })),
  });
  await prisma.listenerTasteMemorySettings.create({ data: { userId: NO_TRAINING, agentPlaybackTrainingEnabled: false } });
});

afterAll(async () => {
  delete process.env.DISCOVERY_MIN_AUDIENCE;
  await prisma.djRequestObservation.deleteMany({ where: { userId: { startsWith: TEST_PREFIX } } });
  await prisma.listenerTasteMemorySettings.deleteMany({ where: { userId: { startsWith: TEST_PREFIX } } });
  await prisma.analyticsConsent.deleteMany({ where: { userId: { startsWith: TEST_PREFIX } } });
  await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
});

const slowZen = djRequestCombination({ request: { moods: ["Zen"] }, energy: "low", tempoBpm: { min: 70, max: 85 } });
const mine = (rows: Awaited<ReturnType<DjRequestDemandService["getDjRequestDemand"]>>["rows"]) =>
  rows.filter((row) => row.mood === "Zen" && row.energy === "low" && row.tempoBand === "slow");

describe("What listeners asked the DJ for (#2797)", () => {
  it("records only consenting listeners whose taste memory may learn, one row per session and combination", async () => {
    const observedAt = new Date(NOW.getTime() - 60_000);
    expect(await service.record({ userId: A, sessionId: "s1", combination: slowZen, nothingFits: false, observedAt })).toBe(true);
    // A refill of the same steer in the same session is the same request; nothing fits sticks once seen.
    await service.record({ userId: A, sessionId: "s1", combination: slowZen, nothingFits: true, observedAt });
    await service.record({ userId: A, sessionId: "s1", combination: slowZen, nothingFits: false, observedAt });
    expect(await service.record({ userId: NO_CONSENT, sessionId: "s2", combination: slowZen, nothingFits: true, observedAt })).toBe(false);
    expect(await service.record({ userId: NO_TRAINING, sessionId: "s3", combination: slowZen, nothingFits: true, observedAt })).toBe(false);
    expect(await service.record({ userId: B, sessionId: "s4", combination: null, nothingFits: true, observedAt })).toBe(false);

    const rows = await prisma.djRequestObservation.findMany({ where: { userId: { startsWith: TEST_PREFIX } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: A, nothingFits: true, mood: "Zen", energy: "low", tempoBand: "slow" });
    // Only vocabulary values and a digest are stored: no session id, no text.
    expect(JSON.stringify(rows[0])).not.toContain("s1");
  });

  it("shows a combination only once enough distinct listeners asked for it", async () => {
    const observedAt = new Date(NOW.getTime() - 60_000);
    await service.record({ userId: B, sessionId: "s5", combination: slowZen, nothingFits: false, observedAt });
    let result = await service.getDjRequestDemand({ now: NOW });
    expect(mine(result.rows)).toEqual([]);

    await service.record({ userId: C, sessionId: "s6", combination: slowZen, nothingFits: true, observedAt });
    result = await service.getDjRequestDemand({ now: NOW });
    expect(result.minimumListeners).toBe(3);
    expect(mine(result.rows)).toEqual([expect.objectContaining({ listeners: 3, requests: 3, nothingFits: 2, vocals: false })]);
    expect(JSON.stringify(result)).not.toContain(TEST_PREFIX);
  });

  it("stops counting a listener who withdrew consent", async () => {
    await prisma.analyticsConsent.update({ where: { userId: C }, data: { productAnalytics: false, decidedAt: NOW } });
    const result = await service.getDjRequestDemand({ now: NOW });
    expect(mine(result.rows)).toEqual([]);
    await prisma.analyticsConsent.update({ where: { userId: C }, data: { productAnalytics: true, decidedAt: DECIDED } });
  });

  it("forgets requests older than the window and purges expired rows", async () => {
    const old = new Date(NOW.getTime() - 29 * 24 * 60 * 60 * 1000);
    await service.record({ userId: D, sessionId: "s7", combination: djRequestCombination({ vocals: true }), nothingFits: true, observedAt: old });
    expect(await prisma.djRequestObservation.count({ where: { userId: D } })).toBe(1);
    const result = await service.getDjRequestDemand({ now: NOW });
    expect(result.rows.some((row) => row.vocals)).toBe(false);
    await service.purgeExpired(NOW);
    expect(await prisma.djRequestObservation.count({ where: { userId: D } })).toBe(0);
  });

  it("says unavailable to an artist whose access does not include Scene Scout", async () => {
    const gated = new DjRequestDemandService({ canRead: async () => false } as never);
    expect(await gated.getArtistDjRequestDemand("any-artist", { now: NOW })).toMatchObject({ status: "unavailable", rows: [] });
  });
});
