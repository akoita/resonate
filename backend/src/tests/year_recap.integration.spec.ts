import { runInCatalogScope } from "../db/catalog_scope";
import { prisma } from "../db/prisma";
import { ANALYTICS_CONSENT_POLICY_VERSION } from "../modules/analytics/analytics_consent.service";
import { YearRecapService } from "../modules/listening_stats/year_recap.service";
import { PlaylistService } from "../modules/playlist/playlist.service";

const TEST_PREFIX = `yrecap_${Date.now()}_`;
const NOW = new Date("2026-12-02T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const LISTENER = `${TEST_PREFIX}listener`;
const OTHER = `${TEST_PREFIX}other`;
const ARTIST_USER = `${TEST_PREFIX}artist_user`;
const EMPTY = `${TEST_PREFIX}empty`;
const USERS = [LISTENER, OTHER, ARTIST_USER, EMPTY];

const ARTIST = `${TEST_PREFIX}artist`;
const SECOND = `${TEST_PREFIX}second`;

async function seedTrack(name: string, artistId: string, createdAt = ago(30 * DAY)) {
  const releaseId = `${TEST_PREFIX}release_${name}`;
  await prisma.release.create({
    data: { id: releaseId, artistId, title: `Release ${name}`, status: "published", genre: "Afrobeats", createdAt },
  });
  const trackId = `${TEST_PREFIX}track_${name}`;
  await prisma.track.create({ data: { id: trackId, releaseId, title: `Song ${name}`, position: 1 } });
  return { releaseId, trackId };
}

async function play(userId: string, trackId: string, at: Date, sessionId?: string, agentSessionId?: string) {
  await prisma.agentSignal.create({
    data: {
      userId,
      trackId,
      action: "complete",
      weight: 1,
      createdAt: at,
      sessionId,
      metadata: { localHourBucket: "evening", ...(agentSessionId ? { agentSessionId } : {}), outcome: { durationMs: 180_000, completionRatio: 1, playedThrough: true } },
    },
  });
}

describe("YearRecapService (integration)", () => {
  const service = new YearRecapService();
  let main: { releaseId: string; trackId: string };
  let second: { releaseId: string; trackId: string };

  beforeAll(async () => {
    for (const id of USERS) await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    for (const userId of [LISTENER, OTHER]) {
      await prisma.analyticsConsent.create({
        data: { userId, productAnalytics: true, decidedAt: ago(300 * DAY), policyVersion: ANALYTICS_CONSENT_POLICY_VERSION },
      });
    }
    await prisma.artist.create({ data: { id: ARTIST, userId: ARTIST_USER, displayName: "Nia Sol" } });
    await prisma.artist.create({ data: { id: SECOND, displayName: "Kofi Wave" } });
    main = await seedTrack("main", ARTIST);
    second = await seedTrack("second", SECOND, new Date("2025-06-01T00:00:00Z"));
    for (const [index, type] of ["vocals", "drums", "bass", "other", "original"].entries()) {
      await prisma.stem.create({ data: { id: `${TEST_PREFIX}stem_${index}`, trackId: main.trackId, type, uri: "memory://stem" } });
    }

    const session = await prisma.session.create({ data: { userId: LISTENER, budgetCapUsd: 0, startedAt: ago(5 * DAY) } });
    await play(LISTENER, main.trackId, ago(20 * DAY));
    await play(LISTENER, main.trackId, ago(10 * DAY), session.id);
    // Browser playback carries the DJ set in its metadata, never in sessionId.
    await play(LISTENER, main.trackId, ago(5 * DAY), undefined, session.id);
    await play(LISTENER, second.trackId, ago(2 * DAY));
    // Last year: neither in this recap nor new this year.
    await play(LISTENER, second.trackId, new Date("2025-07-01T00:00:00Z"));
    await play(OTHER, main.trackId, ago(DAY));
    // The artist's own plays are not listeners.
    await play(ARTIST_USER, main.trackId, ago(DAY));

    await prisma.artistFollow.create({ data: { userId: LISTENER, artistId: ARTIST, createdAt: ago(9 * DAY) } });
    await prisma.artistFollow.create({ data: { userId: OTHER, artistId: ARTIST, createdAt: new Date("2025-03-01T00:00:00Z") } });
    await prisma.remixProject.create({
      data: { id: `${TEST_PREFIX}remix`, creatorUserId: LISTENER, sourceTrackId: main.trackId, title: "Flip", policyVersion: "test", createdAt: ago(4 * DAY) },
    });
    await prisma.firstListenerExposure.create({ data: { userId: LISTENER, releaseId: main.releaseId, placedAt: ago(25 * DAY) } });
  });

  afterAll(async () => {
    await prisma.playlist.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.resonanceShare.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.firstListenerExposure.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.remixProject.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.artistFollow.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.agentSignal.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.session.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.stem.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.release.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.artist.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.analyticsConsent.deleteMany({ where: { userId: { in: USERS } } });
    await prisma.user.deleteMany({ where: { id: { in: USERS } } });
  });

  it("tells the listener's own year", async () => {
    const recap = await service.getRecap(LISTENER, { year: 2026, now: NOW });
    expect(recap.schemaVersion).toBe("year-recap/v1");
    expect(recap.years).toEqual([2026, 2025]);
    expect(recap.listening.plays).toBe(4);
    expect(recap.listening.minutes).toBe(12);
    expect(recap.listening.artists).toBe(2);
    // Kofi Wave was already played last year.
    expect(recap.listening.newArtists).toBe(1);
    expect(recap.listening.topArtists[0]).toMatchObject({ name: "Nia Sol", plays: 3, share: 0.75 });
    expect(recap.firstPlay?.trackId).toBe(main.trackId);
    expect(recap.firstPlay).toMatchObject({ artworkUrl: null, hasUploadedArtwork: false });
    expect(recap.soundtrack?.trackId).toBe(main.trackId);
    expect(recap.soundtrack?.stems.map((stem) => stem.type)).toEqual(["drums", "bass", "other", "vocals"]);
    expect(recap.support).toMatchObject({ followed: 1, followedArtists: ["Nia Sol"], stemsBought: 0, showsBacked: 0 });
    expect(recap.making).toEqual({ remixesStarted: 1, remixesPublished: 0, remixedArtists: ["Nia Sol"] });
    expect(recap.earlyEar.releases).toBe(1);
    expect(recap.earlyEar.picks[0]).toMatchObject({ releaseId: main.releaseId, artistName: "Nia Sol" });
    expect(recap.dj).toEqual({ sessions: 1, plays: 2 });
    expect(recap.hasArtistProfile).toBe(false);
  });

  it("tells the artist account it has a recap of its own", async () => {
    const recap = await service.getRecap(ARTIST_USER, { year: 2026, now: NOW });
    expect(recap.hasArtistProfile).toBe(true);
  });

  it("keeps last year apart", async () => {
    const recap = await service.getRecap(LISTENER, { year: 2025, now: NOW });
    expect(recap.listening.plays).toBe(1);
    expect(recap.to).toBe("2026-01-01T00:00:00.000Z");
    expect(recap.making.remixesStarted).toBe(0);
  });

  it("tells an empty year without failing", async () => {
    const recap = await service.getRecap(EMPTY, { year: 2026, now: NOW });
    expect(recap.recording).toBe(false);
    expect(recap.listening.plays).toBe(0);
    expect(recap.soundtrack).toBeNull();
    expect(recap.firstPlay).toBeNull();
  });

  it("gives an artist counts across listeners, never their own plays", async () => {
    const recap = await service.getArtistRecap(ARTIST_USER, { year: 2026, now: NOW });
    expect(recap.artist).toMatchObject({ id: ARTIST, name: "Nia Sol" });
    expect(recap.plays).toBe(4);
    // Two listeners is under the floor of five, so the count is held back.
    expect(recap.listeners).toBeNull();
    expect(recap.topTracks[0]).toMatchObject({ trackId: main.trackId, plays: 4, listeners: null });
    expect(recap.followers).toEqual({ gained: 1, total: 2 });
    expect(recap.remixes).toEqual({ started: 1, published: 0 });
    expect(recap.firstListeners).toBeNull();
    expect(recap.moments).toEqual({ morning: 0, afternoon: 0, evening: 0, night: 0 });
    expect(recap.releases).toBe(1);
    expect(JSON.stringify(recap)).not.toContain(LISTENER);
  });

  it("refuses an account without an artist profile, and another account's profile", async () => {
    await expect(service.getArtistRecap(LISTENER, { year: 2026, now: NOW })).rejects.toThrow("No artist profile");
    await expect(service.getArtistRecap(ARTIST_USER, { year: 2026, artistId: SECOND, now: NOW })).rejects.toThrow(
      "No artist profile",
    );
  });

  it("reads a public link as the listener lived it, even when the visitor's catalog is restricted", async () => {
    const own = await service.getRecap(LISTENER, { year: 2026, now: NOW });
    const link = await service.createShare(LISTENER, 2026);
    await prisma.artist.update({ where: { id: ARTIST }, data: { catalogVisibility: "restricted" } });
    try {
      // A signed-out visitor without catalog access, as the interceptor scopes them.
      const shared = await runInCatalogScope({ viewerUserId: null, restricted: true }, () =>
        service.getPublicShare(link.token, new Date(NOW.getTime() + 1)),
      );
      expect(shared.listening.artists).toBe(own.listening.artists);
      expect(shared.listening.topArtists.map((artist) => artist.name)).toEqual(own.listening.topArtists.map((artist) => artist.name));
      expect(shared.listening.topTracks).toHaveLength(own.listening.topTracks.length);
    } finally {
      await prisma.artist.update({ where: { id: ARTIST }, data: { catalogVisibility: "public" } });
      await service.revokeShare(LISTENER, 2026);
    }
  });

  it("makes one public link per year, shows a reduced year, and stops when revoked", async () => {
    const link = await service.createShare(LISTENER, 2026);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await service.createShare(LISTENER, 2026)).toEqual(link);
    expect(await service.getShare(LISTENER, 2026)).toEqual(link);
    expect(await service.getShare(OTHER, 2026)).toBeNull();

    const shared = await service.getPublicShare(link.token, NOW);
    expect(shared.listening.plays).toBe(4);
    expect(shared.listening.topArtists[0]).toMatchObject({ name: "Nia Sol", artworkUrl: null });
    expect(shared.soundtrack).toBeNull();
    expect(shared.firstPlay?.artworkUrl ?? null).toBeNull();
    expect(shared.support.followedArtists).toEqual([]);
    expect(shared.making.remixedArtists).toEqual([]);
    expect(shared.earlyEar).toEqual({ releases: 1, picks: [] });
    expect(shared.years).toEqual([2026]);
    expect(JSON.stringify(shared)).not.toContain(LISTENER);

    expect(await service.revokeShare(LISTENER, 2026)).toEqual({ revoked: true });
    await expect(service.getPublicShare(link.token, NOW)).rejects.toThrow("doesn't exist");
    expect(await service.revokeShare(LISTENER, 2026)).toEqual({ revoked: false });
    const fresh = await service.createShare(LISTENER, 2026);
    expect(fresh.token).not.toBe(link.token);
  });

  it("refuses a malformed or unknown token", async () => {
    await expect(service.getPublicShare("short", NOW)).rejects.toThrow("doesn't exist");
    await expect(service.getPublicShare("A".repeat(22), NOW)).rejects.toThrow("doesn't exist");
  });

  it("saves the year's top songs as a Resonance playlist the listener can't edit", async () => {
    const saved = await service.saveYearPlaylist(LISTENER, 2026, NOW);
    expect(saved).toMatchObject({ name: "Resonance 2026" });
    expect(saved.trackCount).toBeGreaterThan(0);
    const row = await prisma.playlist.findUniqueOrThrow({ where: { id: saved.playlistId } });
    expect(row).toMatchObject({ userId: LISTENER, kind: "resonance", recapYear: 2026 });
    expect(row.trackIds[0]).toBe(main.trackId);

    // Saving again refreshes the same playlist.
    expect((await service.saveYearPlaylist(LISTENER, 2026, NOW)).playlistId).toBe(saved.playlistId);
    expect(await service.getYearPlaylist(LISTENER, 2026)).toMatchObject({ playlistId: saved.playlistId });

    const playlists = new PlaylistService();
    await expect(playlists.updatePlaylist(LISTENER, saved.playlistId, { name: "Mine" })).rejects.toThrow("can't be changed");
    await expect(playlists.updatePlaylist(LISTENER, saved.playlistId, { trackIds: [] })).rejects.toThrow("can't be changed");
    await expect(playlists.updatePlaylist(LISTENER, saved.playlistId, { visibility: "public" })).resolves.toMatchObject({
      visibility: "public",
    });
  });

  it("has nothing to save for an empty year", async () => {
    await expect(service.saveYearPlaylist(EMPTY, 2026, NOW)).rejects.toThrow("No songs");
  });
});
