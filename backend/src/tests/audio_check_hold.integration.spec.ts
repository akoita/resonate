/**
 * Releases from unverified uploaders wait for their audio check (#3011), with
 * real Postgres: the first decision keeps them out of public listening, a
 * passed check for every track makes them public, a held track keeps them
 * waiting, verified uploaders never wait, and a reviewer's decision ends it.
 */
import { prisma } from "../db/prisma";
import { FingerprintService } from "../modules/fingerprint/fingerprint.service";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";

const P = `achk_${Date.now()}_`;

describe("audio check before public listening (#3011)", () => {
  const routing = new UploadRightsRoutingService();
  const fingerprints = new FingerprintService(routing);
  const previous = process.env.PUBLIC_STREAMING_REQUIRES_CHECK;
  const newUser = `${P}newuser`;
  const verifiedUser = `${P}verifieduser`;
  const newArtist = `${P}newartist`;
  const verifiedArtist = `${P}verifiedartist`;
  const twoTrackRelease = `${P}two`;
  const verifiedRelease = `${P}verified`;
  const tracks = [`${P}t1`, `${P}t2`];
  const verifiedTrack = `${P}vt`;
  const lateRelease = `${P}late`;
  const lateTrack = `${P}lt`;

  beforeAll(async () => {
    process.env.PUBLIC_STREAMING_REQUIRES_CHECK = "true";
    for (const [user, artist] of [[newUser, newArtist], [verifiedUser, verifiedArtist]]) {
      await prisma.user.create({ data: { id: user, email: `${user}@test.resonate` } });
      await prisma.artist.create({ data: { id: artist, userId: user, displayName: artist } });
    }
    await prisma.creatorTrust.create({ data: { artistId: verifiedArtist, tier: "verified" } as never });
    await prisma.release.create({
      data: {
        id: twoTrackRelease,
        artistId: newArtist,
        title: `${P} Two Songs`,
        tracks: { create: tracks.map((id, i) => ({ id, title: `Song ${i + 1}`, position: i + 1 })) },
      },
    });
    await prisma.release.create({
      data: {
        id: verifiedRelease,
        artistId: verifiedArtist,
        title: `${P} Verified`,
        tracks: { create: [{ id: verifiedTrack, title: "Song", position: 1 }] },
      },
    });
    await prisma.release.create({
      data: {
        id: lateRelease,
        artistId: newArtist,
        title: `${P} Late Decision`,
        tracks: { create: [{ id: lateTrack, title: "Song", position: 1 }] },
      },
    });
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.PUBLIC_STREAMING_REQUIRES_CHECK;
    else process.env.PUBLIC_STREAMING_REQUIRES_CHECK = previous;
    const trackIds = [...tracks, verifiedTrack, lateTrack];
    await prisma.audioFingerprint.deleteMany({ where: { trackId: { in: trackIds } } });
    await prisma.track.deleteMany({ where: { id: { in: trackIds } } });
    await prisma.release.deleteMany({ where: { id: { in: [twoTrackRelease, verifiedRelease, lateRelease] } } });
    await prisma.creatorTrust.deleteMany({ where: { artistId: { in: [newArtist, verifiedArtist] } } });
    await prisma.artist.deleteMany({ where: { id: { in: [newArtist, verifiedArtist] } } });
    await prisma.user.deleteMany({ where: { id: { in: [newUser, verifiedUser] } } });
  });

  async function route(releaseId: string) {
    return prisma.release.findUnique({ where: { id: releaseId }, select: { rightsRoute: true, rightsFlags: true } });
  }

  it("keeps a new uploader's release out of public listening at upload", async () => {
    const decision = await routing.evaluateAndPersistInitialDecision({ releaseId: twoTrackRelease, artistId: newArtist });
    expect(decision.route).toBe("QUARANTINED_REVIEW");
    expect(decision.flags).toContain("AWAITING_AUDIO_CHECK");
  });

  it("does not wait for a verified uploader", async () => {
    const decision = await routing.evaluateAndPersistInitialDecision({ releaseId: verifiedRelease, artistId: verifiedArtist });
    expect(decision.route).toBe("STANDARD_ESCROW");
    expect(decision.flags).not.toContain("AWAITING_AUDIO_CHECK");
  });

  it("keeps waiting until every track was checked", async () => {
    await fingerprints.registerFingerprint({
      trackId: tracks[0], releaseId: twoTrackRelease, fingerprint: "1,2,3", fingerprintHash: `${P}h1`, duration: 120,
    });
    await expect(route(twoTrackRelease)).resolves.toMatchObject({ rightsRoute: "QUARANTINED_REVIEW" });
  });

  it("becomes public once the last track passed its check", async () => {
    await fingerprints.registerFingerprint({
      trackId: tracks[1], releaseId: twoTrackRelease, fingerprint: "4,5,6", fingerprintHash: `${P}h2`, duration: 150,
    });
    const after = await route(twoTrackRelease);
    expect(after?.rightsRoute).toBe("LIMITED_MONITORING");
    expect(after?.rightsFlags).not.toContain("AWAITING_AUDIO_CHECK");
    await expect(prisma.track.findUnique({ where: { id: tracks[1] } })).resolves.toMatchObject({ rightsRoute: "LIMITED_MONITORING" });
  });

  it("does not count a stored fingerprint that has not been checked yet", async () => {
    await routing.evaluateAndPersistInitialDecision({ releaseId: lateRelease, artistId: newArtist });
    await prisma.audioFingerprint.create({
      data: { trackId: lateTrack, fingerprint: "7,8,9", fingerprintHash: `${P}h3`, duration: 90 },
    });
    await expect(routing.releaseAfterAudioCheck(lateRelease)).resolves.toBeNull();
  });

  it("goes public at once when the check finished before the decision was saved", async () => {
    await prisma.audioFingerprint.update({ where: { trackId: lateTrack }, data: { matchCheckedAt: new Date() } });
    const decision = await routing.evaluateAndPersistInitialDecision({ releaseId: lateRelease, artistId: newArtist });
    expect(decision.route).toBe("LIMITED_MONITORING");
    await expect(route(lateRelease)).resolves.toMatchObject({ rightsRoute: "LIMITED_MONITORING" });
  });

  it("does not loosen a release a reviewer or a match already decided", async () => {
    await prisma.release.update({ where: { id: twoTrackRelease }, data: { rightsRoute: "QUARANTINED_REVIEW", rightsFlags: ["NEEDS_HUMAN_REVIEW"] } });
    await expect(routing.releaseAfterAudioCheck(twoTrackRelease)).resolves.toBeNull();
    await expect(route(twoTrackRelease)).resolves.toMatchObject({ rightsRoute: "QUARANTINED_REVIEW" });
  });
});
