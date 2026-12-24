import { prisma } from "../db/prisma";
import { CatalogMatchesService, normalizeIsrc } from "../modules/library/catalog_matches.service";

/** #3081: pointing listeners to the artist's own release of a song they brought. */
const P = `matches_${Date.now()}_`;
const LISTENER = `${P}listener`;
const OTHER = `${P}other`;
const ARTIST = `${P}artist`;
/** Titles are searched across the whole catalog, so these belong to this suite alone. */
const title = (name: string) => `${name} ${P}`;

describe("songs also on Resonate", () => {
  const service = new CatalogMatchesService();
  const trackIds = async (userId = LISTENER) =>
    (await service.list(userId)).matches.map((match) => `${match.trackId}>${match.catalogTrackId}`).sort();

  async function release(id: string, track: Record<string, unknown>, over: Record<string, unknown> = {}) {
    await prisma.release.create({
      data: {
        id: `${P}r_${id}`, artistId: ARTIST, title: `Album ${id}`, status: "ready",
        primaryArtist: "Zoé Lune", rightsRoute: "STANDARD_ESCROW", ...over,
        tracks: { create: { id: `${P}t_${id}`, position: 1, title: title(id), ...track } as never },
      },
    });
  }
  const own = (id: string, data: Record<string, unknown>, userId = LISTENER) =>
    prisma.libraryTrack.create({ data: { userId, source: "local", clientKey: `${P}${id}`, title: "x", ...data } });

  beforeAll(async () => {
    for (const id of [LISTENER, OTHER, ARTIST]) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    await prisma.artist.create({ data: { id: ARTIST, userId: ARTIST, displayName: "Label account", payoutAddress: `0x${"A".repeat(40)}` } });
  });
  afterEach(async () => {
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: [LISTENER, OTHER] } } });
    await prisma.track.deleteMany({ where: { release: { artistId: ARTIST } } });
    await prisma.release.deleteMany({ where: { artistId: ARTIST } });
  });
  afterAll(async () => {
    await prisma.artist.delete({ where: { id: ARTIST } });
    await prisma.user.deleteMany({ where: { id: { in: [LISTENER, OTHER, ARTIST] } } });
  });

  it("finds a song by its recording code, or by artist and title", async () => {
    const digits = String(Date.now()).slice(-7);
    await release("code", { isrc: `FR-ABC-${digits.slice(0, 2)}-${digits.slice(2)}` });
    await release("name", {});
    await own("a", { title: "Named otherwise", artist: "Someone", isrc: `frabc${digits}` });
    await own("b", { title: title("NAME"), artist: "zoe lune" });
    await own("c", { title: title("name"), artist: "Another artist" });
    await own("d", { title: `${title("name")} (Live)`, artist: "Zoé Lune" });
    await own("e", { title: title("name"), artist: null });
    expect(await trackIds()).toEqual([`${P}a>${P}t_code`, `${P}b>${P}t_name`]);
    expect((await service.list(LISTENER)).matches.find((match) => match.trackId === `${P}b`))
      .toMatchObject({ artist: "Zoé Lune", releaseId: `${P}r_name`, releaseTitle: "Album name" });
    expect(await trackIds(OTHER)).toEqual([]);
  });

  it("suggests only music that plays, from an uploader known well enough, and not AI-made", async () => {
    await release("unknown", {}, { rightsRoute: "LIMITED_MONITORING" });
    await release("legacy", {}, { rightsRoute: null });
    await release("draft", {}, { status: "draft" });
    await release("withdrawn", {}, { status: "withdrawn" });
    await release("removed", { contentStatus: "dmca_removed" });
    await release("ai", { aiDisclosureLevel: "ALL" });
    for (const id of ["unknown", "legacy", "draft", "withdrawn", "removed", "ai"]) {
      await own(id, { title: title(id), artist: "Zoé Lune" });
    }
    expect(await trackIds()).toEqual([]);
  });

  it("reads codes, apostrophes and shared credits however they were typed", async () => {
    const digits = String(Date.now() + 1).slice(-7);
    await release("spaced", { isrc: `us rc1 ${digits.slice(0, 2)} ${digits.slice(2)}` });
    await release("curly", { title: `Don’t Stop ${P}` });
    await release("duo", {}, {
      artistCredits: { create: [
        { displayName: "Zoé Lune", role: "main", sortOrder: 0, artistId: ARTIST },
        { displayName: "Max Roy", role: "main", sortOrder: 1, artistId: ARTIST },
      ] },
    });
    await own("a", { title: "y", isrc: `USRC1${digits}` });
    await own("b", { title: `Don't Stop ${P}`, artist: "Zoé Lune" });
    await own("c", { title: title("duo"), artist: "Zoé Lune, Max Roy" });
    expect(await trackIds()).toEqual([`${P}a>${P}t_spaced`, `${P}b>${P}t_curly`, `${P}c>${P}t_duo`]);
  });

  it("does not take a remix for the artist's release, nor offer a single when the album is saved", async () => {
    await release("remix", {}, { type: "remix" });
    await own("r", { title: title("remix"), artist: "Zoé Lune" });
    await release("tool", {}, { rightsSourceType: "remix_publish" });
    await own("u", { title: title("tool"), artist: "Zoé Lune" });
    await release("single", { title: title("twice") });
    await release("album", { title: title("twice") });
    await own("t", { title: title("twice"), artist: "Zoé Lune" });
    expect(await trackIds()).toEqual([`${P}t>${P}t_single`]);
    await prisma.libraryTrack.create({
      data: { userId: LISTENER, source: "remote", title: "x", catalogTrackId: `${P}t_album` },
    });
    expect(await trackIds()).toEqual([]);
  });

  it("says nothing about a song the listener already saved", async () => {
    await release("saved", {});
    await own("mine", { title: title("saved"), artist: "Zoé Lune" });
    expect(await trackIds()).toHaveLength(1);
    await prisma.libraryTrack.create({
      data: { userId: LISTENER, source: "remote", title: "saved", catalogTrackId: `${P}t_saved` },
    });
    expect(await trackIds()).toEqual([]);
  });

  it("reads recording codes however they are written", () => {
    expect(normalizeIsrc("us-rc1-76-07839")).toBe("USRC17607839");
    expect(normalizeIsrc("USRC17607839")).toBe("USRC17607839");
    expect(normalizeIsrc("0000")).toBeNull();
    expect(normalizeIsrc(null)).toBeNull();
  });
});
