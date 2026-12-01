import { prisma } from "../db/prisma";
import { DescriptorCoverageService } from "../modules/descriptors/descriptor_coverage.service";

const P = `descov_${Date.now()}_`;
const USER_ID = `${P}user`;
const ARTIST_ID = `${P}artist`;
const SOURCE = `${P}source`;

type Seed = { key: string; families: string[] | null; status?: string; contentStatus?: string; rightsRoute?: string };
const SEEDS: Seed[] = [
  { key: "rap", families: ["hip-hop"] },
  { key: "world", families: ["world", "african"] },
  { key: "blank", families: [] },
  { key: "new", families: null },
  // Not playable: never counted.
  { key: "processing", families: [], status: "processing" },
  { key: "quarantined", families: [], contentStatus: "quarantined" },
  { key: "withdrawn", families: [], status: "withdrawn" },
];

describe("DescriptorCoverageService (#2777)", () => {
  beforeAll(async () => {
    await prisma.user.create({ data: { id: USER_ID, email: `${P}@test.resonate` } });
    await prisma.artist.create({
      data: { id: ARTIST_ID, userId: USER_ID, displayName: "Fixture", payoutAddress: `0x${"c".repeat(40)}` },
    });
    await prisma.release.createMany({
      data: SEEDS.map((seed) => ({
        id: `${P}rel_${seed.key}`,
        artistId: ARTIST_ID,
        title: "Fixture",
        primaryArtist: "Fixture",
        status: seed.status ?? "published",
        rightsSourceType: SOURCE,
      })),
    });
    await prisma.track.createMany({
      data: SEEDS.map((seed) => ({
        id: `${P}${seed.key}`,
        releaseId: `${P}rel_${seed.key}`,
        title: "Fixture",
        artist: "Fixture",
        position: 1,
        ...(seed.contentStatus ? { contentStatus: seed.contentStatus } : {}),
      })),
    });
    await prisma.trackDescriptor.createMany({
      data: SEEDS.filter((seed) => seed.families !== null).map((seed) => ({
        trackId: `${P}${seed.key}`,
        version: 1,
        families: seed.families ?? [],
        subGenres: [],
        source: "deterministic",
        contentHash: seed.key,
      })),
    });
  });

  afterAll(async () => {
    await prisma.trackDescriptor.deleteMany({ where: { trackId: { startsWith: P } } }).catch(() => {});
    await prisma.track.deleteMany({ where: { id: { startsWith: P } } }).catch(() => {});
    await prisma.release.deleteMany({ where: { id: { startsWith: P } } }).catch(() => {});
    await prisma.artist.deleteMany({ where: { id: ARTIST_ID } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: USER_ID } }).catch(() => {});
  });

  it("counts playable tracks only, by release source", async () => {
    const report = await new DescriptorCoverageService().report({ id: { startsWith: P } });
    expect(report.total).toMatchObject({ tracks: 4, untagged: 1, noFamily: 1, genericOnly: 1, knownFamily: 1 });
    expect(report.bySource).toEqual([expect.objectContaining({ source: SOURCE, tracks: 4 })]);
    expect(report.total.noFamilyShare).toBeCloseTo(1 / 3);
  });

  it("reads the whole playable catalog without a scope", async () => {
    const report = await new DescriptorCoverageService().report();
    const ours = report.bySource.find((row) => row.source === SOURCE);
    expect(ours).toMatchObject({ tracks: 4, untagged: 1, noFamily: 1, genericOnly: 1, knownFamily: 1 });
  });
});
