/**
 * Ask the DJ (#2773) against real Postgres: answers come from the track's
 * grounded facts only, the pick note follows the live session, and the
 * listener's sentence is never stored or logged.
 */
import { ConfigService } from "@nestjs/config";
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { EncryptionService } from "../modules/encryption/encryption.service";
import { AesEncryptionProvider } from "../modules/encryption/providers/aes_encryption_provider";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";
import { AskDjService } from "../modules/sessions/ask_dj.service";
import { AskDjRouter } from "../modules/agents/ask_dj_router";

const TEST_PREFIX = `askdj_${Date.now()}_`;
const LISTENER = `${TEST_PREFIX}listener`;
const OWNER = `${TEST_PREFIX}owner`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const TRACK = `${TEST_PREFIX}track`;
const SESSION = `${TEST_PREFIX}session`;
const ENDED = `${TEST_PREFIX}ended`;
const MARKER = "zebracorn";

let service: AskDjService;

beforeAll(async () => {
  const configService = new ConfigService({
    ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET || "test-encryption-secret-for-integration",
  });
  const encryption = new EncryptionService(new AesEncryptionProvider(configService) as any, configService);
  const catalog = new CatalogService(new EventBus(), encryption as any, new LocalStorageProvider(), new UploadRightsRoutingService());
  // The model stays off (rules only), as in every environment by default.
  service = new AskDjService(catalog, new AskDjRouter({ env: {} }));

  await prisma.user.createMany({ data: [LISTENER, OWNER].map((id) => ({ id, email: `${id}@test.resonate` })) });
  await prisma.artist.create({ data: { id: ARTIST, userId: OWNER, displayName: "Ama" } });
  await prisma.release.create({
    data: { id: RELEASE, artistId: ARTIST, title: "Tides", status: "published", primaryArtist: "Ama", genre: "Afrobeat" },
  });
  // No stem analysis: tempo, key and energy are not known.
  await prisma.track.create({ data: { id: TRACK, releaseId: RELEASE, title: "Night Swim" } });
  await prisma.session.create({ data: { id: SESSION, userId: LISTENER, budgetCapUsd: 0 } });
  await prisma.session.create({ data: { id: ENDED, userId: LISTENER, budgetCapUsd: 0, endedAt: new Date() } });
  await prisma.license.create({
    data: { id: `${TEST_PREFIX}lic`, sessionId: SESSION, trackId: TRACK, type: "personal", priceUsd: 0, durationSeconds: 0 },
  });
  await prisma.agentPickNote.create({
    data: { licenseId: `${TEST_PREFIX}lic`, userId: LISTENER, explanation: ["Matches your Afrobeat mix."], curatedBy: "rules" },
  });
});

afterAll(async () => {
  await prisma.agentPickNote.deleteMany({ where: { userId: LISTENER } });
  await prisma.license.deleteMany({ where: { id: `${TEST_PREFIX}lic` } });
  await prisma.session.deleteMany({ where: { id: { in: [SESSION, ENDED] } } });
  await prisma.track.deleteMany({ where: { id: TRACK } });
  await prisma.release.deleteMany({ where: { id: RELEASE } });
  await prisma.artist.deleteMany({ where: { id: ARTIST } });
  await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
});

describe("AskDjService (#2773)", () => {
  it("answers from grounded facts, and says what is not known", async () => {
    const who = await service.ask({ userId: LISTENER, text: "who is this?", sessionId: SESSION, currentTrackId: TRACK });
    expect(who).toMatchObject({ intent: "ask", routedBy: "rules", trackId: TRACK });
    expect(who.answer).toEqual([{ text: "It's by Ama.", source: "credits" }]);

    const key = await service.ask({ userId: LISTENER, text: "what key is this in?", sessionId: SESSION, currentTrackId: TRACK });
    expect(key.answer?.[0]).toMatchObject({ source: "measurement", text: expect.stringMatching(/not known yet/) });
  });

  it("explains the pick only within the live session it was made in", async () => {
    const live = await service.ask({ userId: LISTENER, text: "why did you pick this?", sessionId: SESSION, currentTrackId: TRACK });
    expect(live.answer?.[0].text).toBe("The DJ's rules picked it because: Matches your Afrobeat mix.");
    const stranger = await service.ask({ userId: OWNER, text: "why did you pick this?", sessionId: SESSION, currentTrackId: TRACK });
    expect(stranger.answer?.[0].text).toMatch(/not known/);
  });

  it("routes steers only for a live session the listener owns", async () => {
    expect((await service.ask({ userId: LISTENER, text: "a bit slower", sessionId: SESSION })).intent).toBe("steer");
    expect((await service.ask({ userId: LISTENER, text: "a bit slower", sessionId: ENDED })).intent).toBe("start");
    expect((await service.ask({ userId: OWNER, text: "a bit slower", sessionId: SESSION })).intent).toBe("start");
  });

  it("keeps the sentence out of logs and the database", async () => {
    const logged: string[] = [];
    const capture = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
    const spies = [
      jest.spyOn(console, "log").mockImplementation(capture),
      jest.spyOn(console, "warn").mockImplementation(capture),
      jest.spyOn(console, "error").mockImplementation(capture),
      jest.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => { logged.push(String(chunk)); return true; }) as never),
    ];
    let results: unknown[] = [];
    try {
      results = await Promise.all([
        service.ask({ userId: LISTENER, text: `who sang ${MARKER}?`, sessionId: SESSION, currentTrackId: TRACK }),
        service.ask({ userId: LISTENER, text: `remember that I love ${MARKER}`, sessionId: SESSION }),
        service.ask({ userId: LISTENER, text: `${MARKER} ${MARKER}`, sessionId: SESSION }),
      ]);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(JSON.stringify(results)).not.toContain(MARKER);
    expect(logged.join("\n")).not.toContain(MARKER);
    const rows = await Promise.all([
      prisma.session.findMany({ where: { userId: LISTENER } }),
      prisma.agentPickNote.findMany({ where: { userId: LISTENER } }),
      prisma.agentSignal.findMany({ where: { userId: LISTENER } }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(MARKER);
  });
});
