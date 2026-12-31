/**
 * Similar-audio matching and stay-down (#3010) with real Postgres: a lightly
 * changed copy uploaded by another artist is held, a copy of a work removed
 * after an upheld notice is held whoever uploads it, and different audio passes.
 */
import { prisma } from "../db/prisma";
import { FingerprintService } from "../modules/fingerprint/fingerprint.service";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";

const P = `fpsim_${Date.now()}_`;

function frames(count: number, seed: number): number[] {
  let state = seed >>> 0 || 1;
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out.push(state | 0);
  }
  return out;
}

/** Flips one low bit in every fourth frame: about 1% of bits, a different hash. */
function lightlyChanged(values: number[]): number[] {
  return values.map((value, i) => (i % 4 === 0 ? value ^ 1 : value));
}

describe("similar-audio matching (#3010)", () => {
  const service = new FingerprintService(new UploadRightsRoutingService());
  const users = [`${P}u1`, `${P}u2`];
  const artists = [`${P}a1`, `${P}a2`];
  const releases = [`${P}r1`, `${P}r2`];
  const tracks = {
    original: `${P}original`,
    copy: `${P}copy`,
    other: `${P}other`,
    removed: `${P}removed`,
    reupload: `${P}reupload`,
  };
  const song = frames(1500, 1234);
  const removedSong = frames(1500, 4321);

  beforeAll(async () => {
    for (const [i, id] of users.entries()) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
      await prisma.artist.create({ data: { id: artists[i], userId: id, displayName: `Artist ${i + 1}` } });
      await prisma.release.create({
        data: { id: releases[i], artistId: artists[i], title: `Release ${i + 1}`, rightsRoute: "LIMITED_MONITORING", rightsSourceType: "direct_upload" },
      });
    }
    await prisma.track.createMany({
      data: [
        { id: tracks.original, title: "Original", releaseId: releases[0] },
        { id: tracks.removed, title: "Removed", releaseId: releases[0], contentStatus: "dmca_removed" },
        { id: tracks.reupload, title: "Re-upload", releaseId: releases[0] },
        { id: tracks.copy, title: "Copy", releaseId: releases[1] },
        { id: tracks.other, title: "Other", releaseId: releases[1] },
      ],
    });
    await prisma.audioFingerprint.create({
      data: { trackId: tracks.removed, fingerprint: removedSong.join(","), fingerprintHash: `${P}removed`, duration: 187 },
    });
  });

  afterAll(async () => {
    const ids = Object.values(tracks);
    await prisma.audioFingerprint.deleteMany({ where: { trackId: { in: ids } } });
    await prisma.track.deleteMany({ where: { id: { in: ids } } });
    await prisma.release.deleteMany({ where: { id: { in: releases } } });
    await prisma.artist.deleteMany({ where: { id: { in: artists } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("passes the first upload of a recording", async () => {
    const result = await service.registerFingerprint({
      trackId: tracks.original, releaseId: releases[0], fingerprint: song.join(","), fingerprintHash: `${P}original`, duration: 190,
    });
    expect(result.quarantined).toBe(false);
  });

  it("holds a lightly changed copy from another artist, although its hash differs", async () => {
    const result = await service.registerFingerprint({
      trackId: tracks.copy, releaseId: releases[1], fingerprint: lightlyChanged(song).join(","), fingerprintHash: `${P}copy`, duration: 189,
    });
    expect(result).toMatchObject({ quarantined: true, sameWallet: false });
    await expect(prisma.track.findUnique({ where: { id: tracks.copy } })).resolves.toMatchObject({ contentStatus: "quarantined" });
  });

  it("passes different audio of a similar length", async () => {
    const result = await service.registerFingerprint({
      trackId: tracks.other, releaseId: releases[1], fingerprint: frames(1500, 999).join(","), fingerprintHash: `${P}other`, duration: 191,
    });
    expect(result.quarantined).toBe(false);
  });

  it("keeps a removed work down, even when its own artist uploads it again", async () => {
    const result = await service.registerFingerprint({
      trackId: tracks.reupload, releaseId: releases[0], fingerprint: lightlyChanged(removedSong).join(","), fingerprintHash: `${P}reupload`, duration: 186,
    });
    expect(result).toMatchObject({ quarantined: true, reason: expect.stringContaining("removed") });
  });
});
