import { prisma } from "../db/prisma";
import { ANALYTICS_CONSENT_POLICY_VERSION } from "../modules/analytics/analytics_consent.service";
import { ListeningRecentPagesService } from "../modules/listening_stats/listening_recent_pages.service";

const TEST_PREFIX = `lrpages_${Date.now()}_`;
const NOW = new Date("2026-06-15T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const LISTENER = `${TEST_PREFIX}listener`;
const OTHER = `${TEST_PREFIX}other`;
const PRIVATE = `${TEST_PREFIX}private`;
const USERS = [LISTENER, OTHER, PRIVATE];

const page = (id: string, at: Date) => ({
  kind: "release",
  id,
  title: id,
  href: `/release/${id}`,
  viewedAt: at.getTime(),
});

describe("ListeningRecentPagesService (integration)", () => {
  const service = new ListeningRecentPagesService();
  const ids = async (userId: string) => (await service.read(userId, NOW)).pages.map(({ id }) => id);
  const consent = (userId: string, productAnalytics: boolean) =>
    prisma.analyticsConsent.upsert({
      where: { userId },
      create: { userId, productAnalytics, decidedAt: ago(1000), policyVersion: ANALYTICS_CONSENT_POLICY_VERSION },
      update: { productAnalytics },
    });

  beforeAll(async () => {
    for (const id of USERS) await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    await consent(LISTENER, true);
    await consent(OTHER, true);
  });

  beforeEach(async () => {
    await prisma.listenerRecentPages.deleteMany({ where: { userId: { in: USERS } } });
  });

  afterAll(async () => {
    await prisma.listenerTasteMemorySettings.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.analyticsConsent.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.user.deleteMany({ where: { id: { in: USERS } } });
  });

  it("keeps every page when several devices save at once", async () => {
    const names = Array.from({ length: 8 }, (_, index) => `r${index}`);
    await Promise.all(names.map((name, index) => service.save(LISTENER, [page(name, ago(index + 1))], NOW)));
    expect(await ids(LISTENER)).toEqual(names);
    expect(await ids(OTHER)).toEqual([]);
  });

  it("clears for every device, also a page sent late from before the Clear", async () => {
    await service.save(LISTENER, [page("a", ago(500))], NOW);
    await service.clear(LISTENER, ago(100));
    await service.save(LISTENER, [page("late", ago(200)), page("new", ago(50))], NOW);
    expect(await service.read(LISTENER, NOW)).toMatchObject({ pages: [{ id: "new" }], clearedAt: ago(100).toISOString() });
  });

  it("stores nothing without permission, and forgets the list when it is withdrawn", async () => {
    expect(await service.save(PRIVATE, [page("a", ago(1))], NOW)).toEqual({ saved: false });
    expect(await prisma.listenerRecentPages.findUnique({ where: { userId: PRIVATE } })).toBeNull();

    await service.save(OTHER, [page("a", ago(1))], NOW);
    await consent(OTHER, false);
    expect(await ids(OTHER)).toEqual([]);
    expect(await prisma.listenerRecentPages.findUnique({ where: { userId: OTHER } })).toMatchObject({ pages: [] });
    await consent(OTHER, true);
  });

  it("forgets pages opened before a taste reset", async () => {
    await service.save(LISTENER, [page("before", ago(500)), page("after", ago(100))], NOW);
    await prisma.listenerTasteMemorySettings.create({ data: { userId: LISTENER, resetAt: ago(300) } });
    expect(await service.read(LISTENER, NOW)).toMatchObject({ pages: [{ id: "after" }], clearedAt: ago(300).toISOString() });
  });
});
