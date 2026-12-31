/**
 * Server-side play records (#3012) with real Postgres: tokens are issued only
 * for publicly playable tracks, the artist comes from the catalog, a play
 * counts after 30 seconds on the server's clock, the daily cap holds, a token
 * belongs to its listener, and finishing twice changes nothing.
 */
import { prisma } from "../db/prisma";
import { PlaysService } from "../modules/plays/plays.service";

const P = `plays_${Date.now()}_`;
const listener = `${P}listener`;
const other = `${P}other`;
const artistUser = `${P}artistuser`;
const artistId = `${P}artist`;
const releaseId = `${P}rel`;
const heldReleaseId = `${P}held`;
const trackId = `${P}track`;
const shortTrackId = `${P}short`;
const heldTrackId = `${P}heldtrack`;

describe("server-side play records (#3012)", () => {
  const service = new PlaysService();
  const previousCap = process.env.PLAY_COUNT_DAILY_REPEAT_CAP;

  beforeAll(async () => {
    process.env.PLAY_COUNT_DAILY_REPEAT_CAP = "2";
    for (const id of [listener, other, artistUser]) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    await prisma.artist.create({ data: { id: artistId, userId: artistUser, displayName: `${P}Artist` } });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: "Public",
        status: "published",
        rightsRoute: "STANDARD_ESCROW",
        tracks: {
          create: [
            { id: trackId, title: "Long", position: 1 },
            { id: shortTrackId, title: "Short", position: 2 },
            { id: `${P}trk_measured`, title: "Measured", position: 3 },
          ],
        },
      },
    });
    await prisma.release.create({
      data: {
        id: heldReleaseId,
        artistId,
        title: "Held",
        status: "ready",
        rightsRoute: "QUARANTINED_REVIEW",
        tracks: { create: [{ id: heldTrackId, title: "Held", position: 1 }] },
      },
    });
    await prisma.stem.create({
      data: { id: `${P}stem_long`, trackId, type: "original", uri: "mock://long", mimeType: "audio/mpeg", durationSeconds: 200, isCurrent: true },
    });
    await prisma.stem.create({
      data: { id: `${P}stem_short`, trackId: shortTrackId, type: "original", uri: "mock://short", mimeType: "audio/mpeg", durationSeconds: 12, isCurrent: true },
    });
    // A stem with no duration: the audio check's measurement is used instead.
    await prisma.stem.create({
      data: { id: `${P}stem_measured`, trackId: `${P}trk_measured`, type: "original", uri: "mock://measured", mimeType: "audio/mpeg", isCurrent: true },
    });
    await prisma.audioFingerprint.create({
      data: { trackId: `${P}trk_measured`, fingerprint: "1,2,3", fingerprintHash: `${P}hash_measured`, duration: 15.4 },
    });
  });

  afterAll(async () => {
    if (previousCap === undefined) delete process.env.PLAY_COUNT_DAILY_REPEAT_CAP;
    else process.env.PLAY_COUNT_DAILY_REPEAT_CAP = previousCap;
    await prisma.playRecord.deleteMany({ where: { trackId: { startsWith: P } } });
    await prisma.stem.deleteMany({ where: { trackId: { startsWith: P } } });
    await prisma.audioFingerprint.deleteMany({ where: { trackId: { startsWith: P } } });
    await prisma.track.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.release.deleteMany({ where: { id: { in: [releaseId, heldReleaseId] } } });
    await prisma.artist.deleteMany({ where: { id: artistId } });
    await prisma.user.deleteMany({ where: { id: { in: [listener, other, artistUser] } } });
  });

  async function startedSecondsAgo(seconds: number, id = trackId, who = listener) {
    const started = await service.start(who, { trackId: id });
    if (!started.playToken) throw new Error("expected a token");
    await prisma.playRecord.update({
      where: { token: started.playToken },
      data: { issuedAt: new Date(Date.now() - seconds * 1000) },
    });
    return started.playToken;
  }

  it("issues no token for a track that is not publicly playable", async () => {
    await expect(service.start(listener, { trackId: heldTrackId })).resolves.toEqual({ playToken: null, reason: "not_countable" });
  });

  it("takes the artist and release from the catalog", async () => {
    const started = await service.start(listener, { trackId });
    const record = await prisma.playRecord.findUnique({ where: { token: started.playToken! } });
    expect(record).toMatchObject({ artistId, releaseId, requiredSeconds: 30, counted: false });
  });

  it("needs only the whole of a short track", async () => {
    await expect(service.start(listener, { trackId: shortTrackId })).resolves.toMatchObject({ requiredSeconds: 12 });
  });

  it("uses the measured length of a track whose stems carry none", async () => {
    await expect(service.start(listener, { trackId: `${P}trk_measured` })).resolves.toMatchObject({ requiredSeconds: 15 });
  });

  it("does not count a finish before 30 seconds have passed on the server", async () => {
    const token = await startedSecondsAgo(5);
    await expect(service.finish(listener, { playToken: token, listenedSeconds: 31 })).resolves.toEqual({ counted: false, reason: "too_short" });
  });

  it("counts a play after 30 seconds, once", async () => {
    const token = await startedSecondsAgo(40);
    await expect(service.finish(listener, { playToken: token, listenedSeconds: 31 })).resolves.toEqual({ counted: true });
    await expect(service.finish(listener, { playToken: token, listenedSeconds: 200 })).resolves.toEqual({ counted: true });
    expect(await prisma.playRecord.count({ where: { token, counted: true } })).toBe(1);
  });

  it("refuses another listener's token", async () => {
    const token = await startedSecondsAgo(40);
    await expect(service.finish(other, { playToken: token, listenedSeconds: 31 })).rejects.toThrow("Play not found");
  });

  it("stops counting at the daily cap for that listener and track", async () => {
    // The cap is 2 here; one play already counted above.
    const second = await startedSecondsAgo(40);
    await expect(service.finish(listener, { playToken: second, listenedSeconds: 31 })).resolves.toEqual({ counted: true });
    const third = await startedSecondsAgo(40);
    await expect(service.finish(listener, { playToken: third, listenedSeconds: 31 })).resolves.toEqual({ counted: false, reason: "repeat_cap" });
    // Another listener is not affected.
    const theirs = await startedSecondsAgo(40, trackId, other);
    await expect(service.finish(other, { playToken: theirs, listenedSeconds: 31 })).resolves.toEqual({ counted: true });
  });
});
