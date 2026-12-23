/** Loudness curves (#3033) against Postgres: which stems are measured, once, and who may read them. */
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { LOUDNESS_MAX_FAILURES, StemLoudnessService } from "../modules/catalog/stem_loudness.service";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";

const P = `loud_${Date.now()}_`;
const trackId = `${P}track`;

/** The "audio" is already PCM here; decoding is ffmpeg's job. */
class TestLoudness extends StemLoudnessService {
  protected async decode(data: Buffer): Promise<Buffer> {
    if (data.toString() === "broken") throw new Error("cannot decode");
    return data;
  }
}

const loud = Buffer.alloc(16_000);
for (let index = 0; index < loud.length / 2; index += 1) loud.writeInt16LE(index % 2 ? 20_000 : -20_000, index * 2);
const files: Record<string, Buffer> = { mix: loud, vocals: Buffer.alloc(16_000), drums: Buffer.from("broken") };
const storage = { download: async (uri: string) => files[uri.replace("mem://", "")] ?? null };

let service: TestLoudness;
const measureAll = async () => {
  for (const type of ["original", "vocals", "drums"]) await service.measure(`${P}${type}`);
};

beforeAll(async () => {
  const catalog = new CatalogService(new EventBus(), {} as any, storage as any, new UploadRightsRoutingService());
  service = new TestLoudness(catalog, storage as any);
  await prisma.user.create({ data: { id: `${P}user`, email: `${P}user@test.resonate` } });
  await prisma.artist.create({ data: { id: `${P}artist`, userId: `${P}user`, displayName: "A" } });
  await prisma.release.create({
    data: { id: `${P}release`, artistId: `${P}artist`, title: "R", status: "published", rightsRoute: "STANDARD_ESCROW" },
  });
  await prisma.track.create({ data: { id: trackId, releaseId: `${P}release`, title: "T" } });
  await prisma.stem.createMany({
    data: [["original", "mix"], ["vocals", "vocals"], ["drums", "drums"]].map(([type, file]) => ({
      id: `${P}${type}`, trackId, type, uri: `mem://archive-${type}`, streamUri: `mem://${file}`,
    })),
  });
});

afterAll(async () => {
  await prisma.stem.deleteMany({ where: { trackId } });
  await prisma.track.deleteMany({ where: { id: trackId } });
  await prisma.release.deleteMany({ where: { id: `${P}release` } });
  await prisma.artist.deleteMany({ where: { id: `${P}artist` } });
  await prisma.user.deleteMany({ where: { id: `${P}user` } });
});

it("measures each stem, tells silence from sound, and gives up on a broken file", async () => {
  expect(await service.forTrack(trackId)).toBeNull();
  await measureAll();
  const loudness = await service.forTrack(trackId);
  expect(Object.keys(loudness!.parts).sort()).toEqual(["original", "vocals"]);
  expect(Math.max(...Buffer.from(loudness!.parts.vocals, "base64"))).toBe(0);
  expect(Math.min(...Buffer.from(loudness!.parts.original, "base64"))).toBeGreaterThan(200);

  for (let index = 1; index < LOUDNESS_MAX_FAILURES; index += 1) await service.measure(`${P}drums`);
  expect((await prisma.stemLoudness.findUnique({ where: { stemId: `${P}drums` } }))?.failureCount).toBe(LOUDNESS_MAX_FAILURES);
  const measure = jest.spyOn(service, "measure").mockResolvedValue(true);
  await service.runSweep(500);
  expect(measure.mock.calls.flat().filter((id) => id.startsWith(P))).toEqual([]);
  measure.mockRestore();
});

it("shows nothing for a withdrawn or restricted release", async () => {
  const release = { where: { id: `${P}release` } };
  await prisma.release.update({ ...release, data: { status: "withdrawn" } });
  expect(await service.forTrack(trackId)).toBeNull();
  await prisma.release.update({ ...release, data: { status: "published", rightsRoute: "BLOCKED" } });
  expect(await service.forTrack(trackId)).toBeNull();
  await prisma.release.update({ ...release, data: { rightsRoute: "STANDARD_ESCROW" } });
  expect(await service.forTrack(trackId)).not.toBeNull();
});

it("goes with its stem", async () => {
  await prisma.stem.delete({ where: { id: `${P}vocals` } });
  expect(await prisma.stemLoudness.count({ where: { stemId: `${P}vocals` } })).toBe(0);
});
