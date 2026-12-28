/**
 * Restricted catalog visibility (#2836) against a real database: the scoped
 * client narrows catalog reads inside a request scope only, and the access
 * service decides who is scoped.
 */
import { prisma } from "../db/prisma";
import { runInCatalogScope } from "../db/catalog_scope";
import { CatalogAccessService } from "../modules/catalog_access/catalog_access.service";
import { PlaylistService } from "../modules/playlist/playlist.service";

const P = `catscope_${Date.now()}_`;
const ids = {
  owner: `${P}owner`,
  viewer: `${P}viewer`,
  granted: `${P}granted`,
  notified: `${P}notified`,
  hiddenArtist: `${P}artist_hidden`,
  openArtist: `${P}artist_open`,
  hiddenRelease: `${P}rel_hidden`,
  openRelease: `${P}rel_open`,
  hiddenTrack: `${P}trk_hidden`,
  openTrack: `${P}trk_open`,
  hiddenStem: `${P}stem_hidden`,
  openStem: `${P}stem_open`,
};
const restrictedVisitor = { viewerUserId: null, restricted: true };
const restrictedViewer = (viewerUserId: string) => ({ viewerUserId, restricted: true });

describe("catalog scope (integration)", () => {
  beforeAll(async () => {
    for (const id of [ids.owner, ids.viewer, ids.granted, ids.notified]) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    await prisma.artist.create({
      data: { id: ids.hiddenArtist, userId: ids.owner, displayName: `${P}Hidden`, catalogVisibility: "restricted" },
    });
    await prisma.artist.create({ data: { id: ids.openArtist, displayName: `${P}Open` } });
    for (const [release, track, stem, artist] of [
      [ids.hiddenRelease, ids.hiddenTrack, ids.hiddenStem, ids.hiddenArtist],
      [ids.openRelease, ids.openTrack, ids.openStem, ids.openArtist],
    ]) {
      await prisma.release.create({ data: { id: release, artistId: artist, title: `${P}${release}`, status: "published" } });
      await prisma.track.create({ data: { id: track, releaseId: release, title: `${P}${track}` } });
      await prisma.stem.create({ data: { id: stem, trackId: track, type: "original", uri: `local://${stem}` } });
    }
  });

  afterAll(async () => {
    await prisma.stem.deleteMany({ where: { id: { in: [ids.hiddenStem, ids.openStem] } } });
    await prisma.track.deleteMany({ where: { id: { in: [ids.hiddenTrack, ids.openTrack] } } });
    await prisma.release.deleteMany({ where: { id: { in: [ids.hiddenRelease, ids.openRelease] } } });
    await prisma.artist.deleteMany({ where: { id: { in: [ids.hiddenArtist, ids.openArtist] } } });
    await prisma.catalogAccess.deleteMany({ where: { userId: { startsWith: P } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: P } } });
  });

  const titles = () =>
    prisma.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } }).then((rows) => rows.map((r) => r.id).sort());

  it("reads the whole catalog outside a request scope", async () => {
    expect(await titles()).toEqual([ids.hiddenRelease, ids.openRelease].sort());
    expect(await prisma.track.count({ where: { id: { in: [ids.hiddenTrack, ids.openTrack] } } })).toBe(2);
  });

  it("drops restricted artists, releases, tracks and stems for a visitor", async () => {
    await runInCatalogScope(restrictedVisitor, async () => {
      expect(await titles()).toEqual([ids.openRelease]);
      expect(await prisma.artist.findUnique({ where: { id: ids.hiddenArtist } })).toBeNull();
      expect(await prisma.release.findUnique({ where: { id: ids.hiddenRelease } })).toBeNull();
      expect(await prisma.track.findFirst({ where: { id: ids.hiddenTrack } })).toBeNull();
      expect(await prisma.stem.findUnique({ where: { id: ids.hiddenStem } })).toBeNull();
      expect(await prisma.track.count({ where: { id: { in: [ids.hiddenTrack, ids.openTrack] } } })).toBe(1);
      // An existing AND is kept, not replaced.
      expect(
        await prisma.track.findMany({ where: { AND: [{ id: { in: [ids.hiddenTrack, ids.openTrack] } }] }, select: { id: true } }),
      ).toEqual([{ id: ids.openTrack }]);
      await expect(prisma.release.findUniqueOrThrow({ where: { id: ids.hiddenRelease } })).rejects.toThrow();
      // Interactive transactions carry the scope too.
      const inTx = await prisma.$transaction((tx) => tx.release.findUnique({ where: { id: ids.hiddenRelease } }));
      expect(inTx).toBeNull();
    });
  });

  it("never narrows a write", async () => {
    await runInCatalogScope(restrictedVisitor, async () => {
      const updated = await prisma.release.update({ where: { id: ids.hiddenRelease }, data: { genre: "test" } });
      expect(updated.id).toBe(ids.hiddenRelease);
    });
  });

  it("shows an artist's own restricted catalog to its account", async () => {
    await runInCatalogScope(restrictedViewer(ids.owner), async () => {
      expect(await titles()).toEqual([ids.hiddenRelease, ids.openRelease].sort());
    });
    await runInCatalogScope(restrictedViewer(ids.viewer), async () => {
      expect(await titles()).toEqual([ids.openRelease]);
    });
  });

  it("opens one release of a restricted artist to everyone, and nothing else of theirs", async () => {
    const service = new CatalogAccessService();
    const secondRelease = `${P}rel_hidden_two`;
    await prisma.release.create({ data: { id: secondRelease, artistId: ids.hiddenArtist, title: `${P}${secondRelease}`, status: "published" } });
    try {
      expect((await service.listRestrictedReleases()).find((row) => row.releaseId === ids.hiddenRelease)).toMatchObject({ open: false });
      expect(await service.setReleaseOpenToEveryone(ids.hiddenRelease, true)).toEqual({ releaseId: ids.hiddenRelease, open: true });
      expect((await service.listRestrictedReleases()).find((row) => row.releaseId === ids.hiddenRelease)).toMatchObject({ open: true });
      await runInCatalogScope(restrictedVisitor, async () => {
        expect(await titles()).toEqual([ids.hiddenRelease, ids.openRelease].sort());
        expect(await prisma.track.findFirst({ where: { id: ids.hiddenTrack } })).not.toBeNull();
        expect(await prisma.stem.findUnique({ where: { id: ids.hiddenStem } })).not.toBeNull();
        // The account itself and its other release stay hidden.
        expect(await prisma.artist.findUnique({ where: { id: ids.hiddenArtist } })).toBeNull();
        expect(await prisma.release.findUnique({ where: { id: secondRelease } })).toBeNull();
      });
      await service.setReleaseOpenToEveryone(ids.hiddenRelease, false);
      await runInCatalogScope(restrictedVisitor, async () => {
        expect(await titles()).toEqual([ids.openRelease]);
        expect(await prisma.track.findFirst({ where: { id: ids.hiddenTrack } })).toBeNull();
      });
      await expect(service.setReleaseOpenToEveryone(`${P}missing`, true)).rejects.toThrow("not found");
    } finally {
      await prisma.release.updateMany({ where: { id: ids.hiddenRelease }, data: { openToEveryone: false } });
      await prisma.release.deleteMany({ where: { id: secondRelease } });
    }
  });

  it("leaves restricted tracks out of a public playlist for a viewer without access", async () => {
    const playlist = await prisma.playlist.create({
      data: { userId: ids.owner, name: `${P}mix`, visibility: "public", trackIds: [ids.hiddenTrack, ids.openTrack] },
    });
    await prisma.libraryTrack.createMany({
      data: [
        { id: `${P}lt_hidden`, userId: ids.owner, title: "Hidden title", catalogTrackId: ids.hiddenTrack, source: "remote" },
        { id: `${P}lt_open`, userId: ids.owner, title: "Open title", catalogTrackId: ids.openTrack, source: "remote" },
      ],
    });
    try {
      const service = new PlaylistService();
      const full = await service.getPublicPlaylist(playlist.id);
      expect(full.tracks.map((t) => t.title)).toEqual(["Hidden title", "Open title"]);
      expect(full.restrictedTrackCount).toBe(0);
      await runInCatalogScope(restrictedVisitor, async () => {
        const view = await service.getPublicPlaylist(playlist.id);
        expect(view.tracks.map((t) => t.title)).toEqual(["Open title"]);
        // The page says how many are held back, without naming them.
        expect(view.restrictedTrackCount).toBe(1);
        expect(JSON.stringify(view)).not.toContain("Hidden title");
        const listed = (await service.listPublicPlaylists({ limit: 50 })).find((p) => p.id === playlist.id);
        expect(listed?.trackCount ?? 1).toBe(1);
      });
    } finally {
      await prisma.libraryTrack.deleteMany({ where: { id: { startsWith: P } } });
      await prisma.playlist.deleteMany({ where: { id: playlist.id } });
    }
  });

  it("does not count a deleted track as held back", async () => {
    const playlist = await prisma.playlist.create({
      data: { userId: ids.owner, name: `${P}gone`, visibility: "public", trackIds: [`${P}deleted_track`, ids.openTrack] },
    });
    await prisma.libraryTrack.createMany({
      data: [
        { id: `${P}lt_deleted`, userId: ids.owner, title: "Deleted title", catalogTrackId: `${P}deleted_track`, source: "remote" },
        { id: `${P}lt_open2`, userId: ids.owner, title: "Open title", catalogTrackId: ids.openTrack, source: "remote" },
      ],
    });
    try {
      await runInCatalogScope(restrictedVisitor, async () => {
        const view = await new PlaylistService().getPublicPlaylist(playlist.id);
        expect(view.tracks.map((t) => t.title)).toEqual(["Open title"]);
        expect(view.restrictedTrackCount).toBe(0);
      });
    } finally {
      await prisma.libraryTrack.deleteMany({ where: { id: { startsWith: P } } });
      await prisma.playlist.deleteMany({ where: { id: playlist.id } });
    }
  });

  it("scopes by access: request, approve, revoke", async () => {
    const service = new CatalogAccessService();
    expect(await service.restrictedContentExists()).toBe(true);
    expect(await service.scopeFor(null)).toEqual({ viewerUserId: null, restricted: true });
    expect(await service.scopeFor("someone", "admin")).toEqual({ viewerUserId: "someone", restricted: false });

    expect((await service.request(ids.granted, "listener")).status).toBe("requested");
    expect((await service.scopeFor(ids.granted, "listener")).restricted).toBe(true);
    expect((await service.listRequests()).some((row) => row.userId === ids.granted && row.status === "requested")).toBe(true);

    await service.decide(ids.granted, "approve", ids.owner);
    expect(await service.scopeFor(ids.granted, "listener")).toEqual({ viewerUserId: ids.granted, restricted: false });
    expect((await service.getMine(ids.granted, "listener")).fullAccess).toBe(true);
    // Asking again while approved changes nothing.
    expect((await service.request(ids.granted, "listener")).status).toBe("approved");

    await service.decide(ids.granted, "revoke", ids.owner);
    expect((await service.scopeFor(ids.granted, "listener")).restricted).toBe(true);
    await expect(service.decide(ids.granted, "decline", ids.owner)).rejects.toThrow("open request");
    await expect(service.decide(`${P}missing`, "approve", ids.owner)).rejects.toThrow("not found");
  });

  it("tells admins about a new request, once", async () => {
    const notifyAdminsOfCatalogAccessRequest = jest.fn().mockResolvedValue(1);
    const service = new CatalogAccessService({ notifyAdminsOfCatalogAccessRequest } as any);
    await service.request(ids.viewer, "listener");
    await service.request(ids.viewer, "listener");
    expect(notifyAdminsOfCatalogAccessRequest).toHaveBeenCalledTimes(1);

    notifyAdminsOfCatalogAccessRequest.mockRejectedValueOnce(new Error("down"));
    await service.decide(ids.viewer, "decline", ids.owner);
    await expect(service.request(ids.viewer, "listener")).resolves.toMatchObject({ status: "requested" });
    expect(notifyAdminsOfCatalogAccessRequest).toHaveBeenCalledTimes(2);
  });

  it("tells the account about each decision that changes its access, and a failed notice never fails it", async () => {
    const notifyCatalogAccessDecision = jest.fn().mockResolvedValue(null);
    const service = new CatalogAccessService({
      notifyAdminsOfCatalogAccessRequest: jest.fn().mockResolvedValue(1),
      notifyCatalogAccessDecision,
    } as any);
    await service.request(ids.notified, "listener");
    await service.decide(ids.notified, "approve", ids.owner);
    // Approving again changes nothing, so nothing new is sent.
    await service.decide(ids.notified, "approve", ids.owner);
    notifyCatalogAccessDecision.mockRejectedValueOnce(new Error("down"));
    await expect(service.decide(ids.notified, "revoke", ids.owner)).resolves.toMatchObject({ status: "revoked" });
    await service.request(ids.notified, "listener");
    await service.decide(ids.notified, "decline", ids.owner);
    expect(notifyCatalogAccessDecision.mock.calls).toEqual([
      [ids.notified, "approved"],
      [ids.notified, "revoked"],
      [ids.notified, "declined"],
    ]);
  });

  it("sets an artist's visibility, and nothing is scoped once nothing is restricted", async () => {
    const service = new CatalogAccessService();
    const before = await prisma.artist.count({ where: { catalogVisibility: "restricted" } });
    await service.setArtistVisibility(ids.hiddenArtist, "public");
    if (before === 1) {
      expect(await service.scopeFor(null)).toEqual({ viewerUserId: null, restricted: false });
    }
    await service.setArtistVisibility(ids.hiddenArtist, "restricted");
    expect(await service.scopeFor(null)).toEqual({ viewerUserId: null, restricted: true });
    const artists = await service.listArtists();
    expect(artists.find((a) => a.artistId === ids.hiddenArtist)).toMatchObject({ visibility: "restricted", releases: 1 });
  });
});
