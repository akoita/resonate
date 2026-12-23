/**
 * Fully AI-generated music in the browsing list behind Home and the catalog:
 * left out by default, listed for a listener who opted in, and always present
 * on its own artist's page.
 */
import { runInCatalogScope } from "../db/catalog_scope";
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { TasteMemoryService } from "../modules/recommendations/taste_memory.service";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";

const P = `aibrowse_${Date.now()}_`;
const LISTENER = `${P}listener`;
const ARTIST_NAME = `${P}Artist`;
const LEVELS = {
  human: ["NONE"],
  assisted: ["PARTLY"],
  legacy: ["UNDECLARED"],
  mixed: ["ALL", "NONE"],
  generated: ["ALL", "ALL"],
} as const;
// A legacy stem-separation copy of a generated release: undeclared tracks, generated source.
const COPY = "legacycopy";
const releaseId = (key: string) => `${P}${key}`;
const ALL_KEYS = [...Object.keys(LEVELS), COPY].sort();
const DEFAULT_KEYS = ALL_KEYS.filter((key) => key !== "generated" && key !== COPY);

describe("AI-generated music in browsing lists (integration)", () => {
  const catalog = new CatalogService(
    new EventBus(),
    { encrypt: jest.fn(), decrypt: jest.fn(), isReady: true } as any,
    { download: jest.fn(), upload: jest.fn(), delete: jest.fn() } as any,
    new UploadRightsRoutingService(),
  );
  const tasteMemory = new TasteMemoryService({ publish: jest.fn() } as any);

  beforeAll(async () => {
    await prisma.user.create({ data: { id: LISTENER, email: `${LISTENER}@test.resonate` } });
    await prisma.artist.create({ data: { id: `${P}artist`, displayName: ARTIST_NAME } });
    for (const [key, levels] of Object.entries({ ...LEVELS, [COPY]: ["UNDECLARED"] as const })) {
      await prisma.release.create({
        data: {
          id: releaseId(key),
          artistId: `${P}artist`,
          title: releaseId(key),
          primaryArtist: ARTIST_NAME,
          status: "published",
          rightsSourceType: key === COPY ? "ai_generated" : null,
          tracks: { create: levels.map((level, i) => ({ title: `${key} ${i}`, position: i + 1, aiDisclosureLevel: level })) },
        },
      });
    }
  });

  afterAll(async () => {
    await prisma.track.deleteMany({ where: { releaseId: { startsWith: P } } });
    await prisma.release.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.artist.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.listenerTasteMemorySettings.deleteMany({ where: { userId: LISTENER } });
    await prisma.user.deleteMany({ where: { id: LISTENER } });
  });

  const listed = (viewerUserId: string | null, artist?: string, includeAiGenerated = false) =>
    runInCatalogScope({ viewerUserId, restricted: false }, async () =>
      (await catalog.listPublished(500, artist, { includeAiGenerated }))
        .map((release) => release.id as string)
        .filter((id) => id.startsWith(P))
        .map((id) => id.slice(P.length))
        .sort(),
    );

  it("hides only fully AI-generated releases from visitors and listeners by default", async () => {
    expect(await listed(null)).toEqual(DEFAULT_KEYS);
    expect(await listed(LISTENER)).toEqual(DEFAULT_KEYS);
  });

  it("keeps an artist's own list complete", async () => {
    expect(await listed(null, ARTIST_NAME)).toEqual(ALL_KEYS);
  });

  it("returns everything when a management form asks for it", async () => {
    expect(await listed(null, undefined, true)).toEqual(ALL_KEYS);
  });

  it("lists them for a listener who opted in, until they opt out", async () => {
    expect((await tasteMemory.updateSettings(LISTENER, { showAiGeneratedMusic: true })).showAiGeneratedMusic).toBe(true);
    expect(await listed(LISTENER)).toEqual(ALL_KEYS);
    expect(await listed(null)).toEqual(DEFAULT_KEYS);

    // Another setting's save, and a taste reset, leave the choice alone.
    await tasteMemory.updateSettings(LISTENER, { socialMatchingEnabled: true });
    await tasteMemory.resetTasteMemory(LISTENER);
    expect(await listed(LISTENER)).toEqual(ALL_KEYS);

    await tasteMemory.updateSettings(LISTENER, { showAiGeneratedMusic: false });
    expect(await listed(LISTENER)).toEqual(DEFAULT_KEYS);
  });
});
