import { prisma } from "../db/prisma";
import type { AccountChangedEvent } from "../events/event_types";
import { EventBus } from "../modules/shared/event_bus";
import { CatalogMatchReader } from "../modules/library/catalog_match_reader";
import { CatalogMatchesService, normalizeIsrc } from "../modules/library/catalog_matches.service";
import { checkUploadSounds } from "../modules/library/catalog_sound_match";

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
    await prisma.stem.deleteMany({ where: { track: { release: { artistId: ARTIST } } } });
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

  it("does not take a remix for the artist's release, and prefers the version already saved", async () => {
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
    // Saving the artist's version does not swap the file: the offer stays, for the saved one.
    expect(await trackIds()).toEqual([`${P}t>${P}t_album`]);
    expect((await service.list(LISTENER)).matches[0]).toMatchObject({ inLibrary: true });
  });

  describe("names written differently (#3180)", () => {
    const found = async () =>
      Object.fromEntries((await service.list(LISTENER)).matches.map((match) => [match.trackId.slice(P.length), match]));

    it("finds a song through a track number, an edition note, a typo or a file name", async () => {
      await release("moonlight", { title: `Moonlight ${P}` });
      await own("numbered", { title: `03 - Moonlight ${P} (Remastered 2011)`, artist: "Zoé Lune" });
      await own("typo", { title: `Moonlihgt ${P}`, artist: "Zoe Lune" });
      await own("file", { title: "Track 3", artist: null, sourcePath: `Music/03 Zoé Lune - Moonlight ${P}.mp3` });
      const matches = await found();
      expect(matches.numbered).toMatchObject({ confidence: "sure", reason: "names", namesDiffer: true, catalogTrackId: `${P}t_moonlight` });
      expect(matches.typo).toMatchObject({ confidence: "likely", reason: "names", namesDiffer: true });
      expect(matches.file).toMatchObject({ confidence: "likely", reason: "names" });
      expect(matches.file.own).toEqual({ title: "Track 3", artist: null, album: null, duration: null });
    });

    it("never takes another version or another artist's song of the same name", async () => {
      await release("sunrise", { title: `Sunrise ${P}` });
      await own("live", { title: `Sunrise ${P} (Live at Olympia)`, artist: "Zoé Lune" });
      await own("edit", { title: `Sunrise ${P} - Radio Edit`, artist: "Zoé Lune" });
      await own("other", { title: `Sunrise ${P}`, artist: "Max Roy" });
      expect(await found()).toEqual({});
    });

    it("still finds a mistyped title among the many releases of one artist", async () => {
      await prisma.release.create({
        data: {
          id: `${P}r_many`, artistId: ARTIST, title: `Collected ${P}`, status: "ready", primaryArtist: "Zoé Lune",
          rightsRoute: "STANDARD_ESCROW",
          tracks: { create: Array.from({ length: 60 }, (_, index) => ({
            id: `${P}t_many${index}`, position: index + 1,
            title: index === 41 ? `Lanterns over water ${P}` : `Piece number ${index} ${P}`,
          })) },
        },
      });
      await own("typo", { title: `Lantenrs over water ${P}`, artist: "Zoé Lune" });
      expect(await trackIds()).toEqual([`${P}typo>${P}t_many41`]);
    });

    it("asks the listener when the length says it may be another cut", async () => {
      await release("long", { title: `Long ${P}`, stems: { create: { type: "original", uri: "x", durationSeconds: 300 } } });
      await own("short", { title: `Long ${P}`, artist: "Zoé Lune", duration: 200 });
      await own("same", { title: `Long ${P}`, artist: "Zoé Lune", duration: 301, sourcePath: "b.mp3", fileSize: 2 });
      const matches = await found();
      expect(matches.short).toMatchObject({ confidence: "check", duration: 300 });
      expect(matches.same).toMatchObject({ confidence: "sure" });
    });

    it("trusts the rest of an album once most of it is found on one release", async () => {
      await prisma.release.create({
        data: {
          id: `${P}r_lp`, artistId: ARTIST, title: `Night LP ${P}`, status: "ready", primaryArtist: "Zoé Lune",
          rightsRoute: "STANDARD_ESCROW",
          tracks: { create: ["One", "Two", "Three", "Four"].map((name, index) => ({
            id: `${P}t_lp${index}`, position: index + 1, title: `${name} song ${P}`,
            stems: { create: { type: "original", uri: "x", durationSeconds: 100 + index } },
          })) },
        },
      });
      for (const [index, name] of ["One", "Two", "Three"].entries()) {
        await own(`lp${index}`, { title: `${name} song ${P}`, artist: "Zoé Lune", album: `Night LP ${P}`, sourcePath: `lp/${index}.mp3`, fileSize: 1 });
      }
      // Same names, but twice as long: a doubt on its own, an album track among its neighbours.
      await own("lp3", { title: `Four song ${P}`, artist: "Zoé Lune", album: `Night LP ${P}`, duration: 250, sourcePath: "lp/3.mp3", fileSize: 1 });
      await own("alone", { title: `Four song ${P}`, artist: "Zoé Lune", album: "A compilation", duration: 250, sourcePath: "c/3.mp3", fileSize: 1 });
      const matches = await found();
      expect(matches.lp3).toMatchObject({ confidence: "likely", position: 4 });
      expect(matches.alone).toMatchObject({ confidence: "check" });
    });
  });

  describe("the same sound (#3180)", () => {
    const sound = (seed: number, flips = 0) => {
      let state = seed;
      const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
      const frames = Array.from({ length: 600 }, () => next() | 0);
      for (let index = 0; index < flips; index += 1) frames[(index * 7) % frames.length]! ^= 1 << (index % 31);
      return frames.join(",");
    };
    async function copy(id: string, fingerprint: string | null, data: Record<string, unknown> = {}) {
      const row = await own(id, { title: `Untitled ${id}`, artist: null, duration: 200, sourcePath: `${id}.mp3`, fileSize: 9, ...data });
      await prisma.personalUpload.create({
        data: {
          userId: LISTENER, libraryTrackId: row.id, status: "ready", sizeBytes: 1, durationSeconds: 200, partCount: 1,
          rightsConfirmedAt: new Date(), fingerprint, fingerprintedAt: new Date(),
        },
      });
    }
    const print = (id: string, fingerprint: string, duration = 201) =>
      prisma.audioFingerprint.create({
        data: { trackId: `${P}t_${id}`, fingerprint, fingerprintHash: `${P}${id}`, duration },
      });
    afterEach(async () => {
      await prisma.personalUpload.deleteMany({ where: { userId: LISTENER } });
      await prisma.audioFingerprint.deleteMany({ where: { trackId: { startsWith: P } } });
    });

    it("finds a song whose names say nothing, and only among releases of its length", async () => {
      await release("heard", {});
      await release("elsewhere", {});
      await release("longer", {});
      await print("heard", sound(1));
      await print("elsewhere", sound(2));
      await print("longer", sound(3), 400);
      await copy("a", sound(1, 300));
      await copy("b", sound(3, 300));
      await copy("c", null);
      expect(await checkUploadSounds(10)).toBe(2);
      expect(await trackIds()).toEqual([`${P}a>${P}t_heard`]);
      expect((await service.list(LISTENER)).matches[0]).toMatchObject({ confidence: "sure", reason: "sound", namesDiffer: true });
      // Compared once: nothing is waiting until newer releases arrive.
      expect(await checkUploadSounds(10)).toBe(0);
    });

    it("looks again only at releases added since, and never suggests what cannot be suggested", async () => {
      await copy("late", sound(4, 300));
      await release("unknown", {}, { rightsRoute: "LIMITED_MONITORING" });
      await print("unknown", sound(4));
      await checkUploadSounds(10);
      expect(await trackIds()).toEqual([]);
      await release("later", {});
      await print("later", sound(4));
      // Not before the next round…
      expect(await checkUploadSounds(10)).toBe(0);
      // …then only the new release is compared.
      expect(await checkUploadSounds(10, new Date(Date.now() + 7 * 60 * 60_000))).toBe(1);
      expect(await trackIds()).toEqual([`${P}late>${P}t_later`]);
    });

    it("is never tied to a release nobody can play: the reissue of the same recording is found", async () => {
      await release("withdrawn", {}, { status: "draft" });
      await print("withdrawn", sound(8));
      await release("reissue", {});
      await print("reissue", sound(8));
      await copy("r", sound(8, 300));
      await checkUploadSounds(10);
      expect(await trackIds()).toEqual([`${P}r>${P}t_reissue`]);
    });

    it("looks again when the release it matched stops playing", async () => {
      await release("first", {});
      await print("first", sound(9));
      await copy("s", sound(9, 300));
      await checkUploadSounds(10);
      expect(await trackIds()).toEqual([`${P}s>${P}t_first`]);
      await prisma.release.update({ where: { id: `${P}r_first` }, data: { status: "draft" } });
      await release("second", {});
      await print("second", sound(9));
      await checkUploadSounds(10);
      expect(await trackIds()).toEqual([`${P}s>${P}t_second`]);
    });

    it("keeps a song that sounds different a doubt, even among its album's songs", async () => {
      await prisma.release.create({
        data: {
          id: `${P}r_live`, artistId: ARTIST, title: `Studio LP ${P}`, status: "ready", primaryArtist: "Zoé Lune",
          rightsRoute: "STANDARD_ESCROW",
          tracks: { create: ["One", "Two", "Three", "Four"].map((name, index) => ({
            id: `${P}t_live${index}`, position: index + 1, title: `${name} tune ${P}`,
            stems: { create: { type: "original", uri: "x", durationSeconds: 200 } },
          })) },
        },
      });
      for (const [index, name] of ["One", "Two", "Three"].entries()) {
        await own(`live${index}`, { title: `${name} tune ${P}`, artist: "Zoé Lune", album: `Studio LP ${P}`, sourcePath: `live/${index}.mp3`, fileSize: 1 });
      }
      await print("live3", sound(10));
      await copy("live3", sound(11), { title: `Four tune ${P}`, artist: "Zoé Lune", album: `Studio LP ${P}` });
      const match = (await service.list(LISTENER)).matches.find((found) => found.trackId === `${P}live3`);
      expect(match).toMatchObject({ confidence: "check", reason: "names" });
    });

    it("settles a doubt about names: the same sound is sure, another sound is another recording", async () => {
      await release("doubt", { title: `Doubt ${P}` });
      await print("doubt", sound(5));
      await copy("same", sound(5, 300), { title: `Doubt ${P}`, artist: "Zoe Lunne" });
      await copy("differs", sound(6), { title: `Doubtt ${P}`, artist: "Zoé Lune" });
      await copy("exact", sound(7), { title: `Doubt ${P}`, artist: "Zoé Lune" });
      const matches = Object.fromEntries((await service.list(LISTENER)).matches.map((match) => [match.trackId.slice(P.length), match]));
      expect(matches.same).toMatchObject({ confidence: "sure", reason: "sound" });
      expect(matches.differs).toBeUndefined();
      // The very same names with another sound: a re-recording, perhaps. The listener decides.
      expect(matches.exact).toMatchObject({ confidence: "check", reason: "names" });
    });
  });

  describe("a model reads the doubts, when the deployment turns it on (#3180)", () => {
    const reader = (answer: string, calls: string[] = []) =>
      new CatalogMatchReader({
        env: { LIBRARY_MATCH_STRATEGY: "model-assisted", GOOGLE_AI_API_KEY: "test-key" } as NodeJS.ProcessEnv,
        logger: { warn: () => undefined },
        createClient: () => ({
          generateJson: async ({ prompt }) => {
            calls.push(prompt);
            return answer;
          },
        }),
      });
    afterEach(() => service.useReader(new CatalogMatchReader({ env: {} as NodeJS.ProcessEnv })));

    async function doubts() {
      await release("kept", { title: `Les nuits blanches de Paris ${P}` });
      await release("gone", { title: `Les jours gris de Lyon ${P}` });
      await release("sure", { title: `Certain ${P}` });
      await own("kept", { title: `Nuits blanches de Paris ${P}`, artist: "Zoé Lune" });
      await own("gone", { title: `Jours gris de Lyon ${P}`, artist: "Zoé Lune" });
      await own("sure", { title: `Certain ${P}`, artist: "Zoé Lune" });
    }
    const confidences = async () =>
      Object.fromEntries((await service.list(LISTENER)).matches.map((match) => [match.trackId.slice(P.length), match.confidence]));

    it("is off by default: doubts stay doubts and nothing is sent", async () => {
      await doubts();
      expect(await confidences()).toEqual({ kept: "check", gone: "check", sure: "sure" });
    });

    it("raises a doubt it calls the same, hides one it calls different, and is never asked about the rest", async () => {
      await doubts();
      const calls: string[] = [];
      service.useReader(reader(JSON.stringify({ verdicts: [{ pair: 1, verdict: "same" }, { pair: 2, verdict: "different" }] }), calls));
      const before = await service.list(LISTENER);
      const order = before.matches.filter((match) => match.confidence !== "sure").map((match) => match.trackId.slice(P.length));
      expect(Object.fromEntries(before.matches.map((match) => [match.trackId.slice(P.length), match.confidence])))
        .toEqual({ [order[0]!]: "likely", sure: "sure" });
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0]!).pairs).toHaveLength(2);
      expect(calls[0]).not.toContain("Certain");
      expect(calls[0]).not.toContain(LISTENER);
      // The answer is remembered: looking again asks nothing.
      await service.list(LISTENER);
      expect(calls).toHaveLength(1);
    });

    it("changes nothing when the answer is not what was asked for", async () => {
      await doubts();
      for (const answer of ["not json", "{}", JSON.stringify({ verdicts: [{ pair: 9, verdict: "same" }, { pair: 1, verdict: "certainly" }] })]) {
        service.useReader(reader(answer));
        expect(await confidences()).toEqual({ kept: "check", gone: "check", sure: "sure" });
      }
    });
  });

  describe("playing the artist's release in place of the file (#3180)", () => {
    const rows = (userId = LISTENER) =>
      prisma.libraryTrack.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, clientKey: true, source: true, catalogTrackId: true } });
    const listed = async (userId = LISTENER) => {
      const all = (await rows(userId)).map((row) => ({ ...row, id: row.clientKey ?? row.id }));
      return Object.fromEntries((await service.annotate(userId, all)).map((row) => [row.id.startsWith(P) ? row.id.slice(P.length) : row.catalogTrackId, row.replacedBy?.catalogTrackId ?? null]));
    };
    const pair = (id: string, track: string) => ({ trackId: `${P}${id}`, catalogTrackId: `${P}t_${track}` });

    beforeEach(async () => {
      await release("one", {});
      await release("two", {});
      await own("a", { title: title("one"), artist: "Zoé Lune" });
      await own("b", { title: title("two"), artist: "Zoé Lune", sourcePath: "b.mp3", fileSize: 3 });
    });

    it("keeps the file, adds the artist's version, and stops suggesting it", async () => {
      expect(await service.swap(LISTENER, [pair("a", "one")])).toEqual({ swapped: [`${P}a`] });
      expect(await listed()).toEqual({ a: `${P}t_one`, b: null, [`${P}t_one`]: null });
      expect(await service.swaps(LISTENER)).toEqual({ swaps: [pair("a", "one")] });
      expect(await trackIds()).toEqual([`${P}b>${P}t_two`]);
      const added = await prisma.libraryTrack.findFirstOrThrow({ where: { userId: LISTENER, catalogTrackId: `${P}t_one` } });
      expect(added).toMatchObject({
        source: "remote", title: title("one"), artist: "Zoé Lune", album: "Album one",
        remoteUrl: `/catalog/releases/${P}r_one/tracks/${P}t_one/stream`,
      });
      // Asking twice changes nothing.
      expect(await service.swap(LISTENER, [pair("a", "one")])).toEqual({ swapped: [`${P}a`] });
      expect(await rows()).toHaveLength(3);
    });

    it("tells the listener's other devices about a swap and its undo, and about nothing else", async () => {
      const bus = new EventBus();
      const told: Array<{ userId: string; area: string }> = [];
      bus.subscribe<AccountChangedEvent>("account.changed", (event) => told.push({ userId: event.userId, area: event.area }));
      const announcing = new CatalogMatchesService(bus);
      const mine = { userId: LISTENER, area: "library" };
      await announcing.list(LISTENER);
      await announcing.swaps(LISTENER);
      // Refused: another listener's file.
      await announcing.swap(OTHER, [pair("a", "one")]);
      expect(told).toEqual([]);
      await announcing.swap(LISTENER, [pair("a", "one")]);
      expect(told).toEqual([mine]);
      await announcing.restore(LISTENER, [`${P}nothing`]);
      expect(told).toEqual([mine]);
      await announcing.restore(LISTENER, [`${P}a`]);
      expect(told).toEqual([mine, mine]);
    });

    it("brings the file back, and takes away only the version the swap added", async () => {
      await prisma.libraryTrack.create({ data: { userId: LISTENER, source: "remote", title: "two", catalogTrackId: `${P}t_two` } });
      await service.swap(LISTENER, [pair("a", "one"), pair("b", "two")]);
      await service.swap(LISTENER, [pair("a", "one")]);
      expect(await service.restore(LISTENER, [`${P}a`, `${P}b`, `${P}nothing`])).toEqual({ restored: [`${P}a`, `${P}b`] });
      // "two" was saved by the listener before the swap: it stays.
      expect(await listed()).toEqual({ a: null, b: null, [`${P}t_two`]: null });
      expect(await service.swaps(LISTENER)).toEqual({ swaps: [] });
      expect(await trackIds()).toEqual([`${P}a>${P}t_one`, `${P}b>${P}t_two`]);
      expect(await service.restore(LISTENER, [`${P}a`])).toEqual({ restored: [] });
    });

    it("keeps the artist's version when a playlist or another swapped file still needs it", async () => {
      await own("a2", { title: title("one"), artist: "Zoé Lune", sourcePath: "a2.mp3", fileSize: 4 });
      await service.swap(LISTENER, [pair("a", "one"), pair("a2", "one"), pair("b", "two")]);
      await service.restore(LISTENER, [`${P}a`]);
      expect(await listed()).toMatchObject({ a: null, a2: `${P}t_one`, [`${P}t_one`]: null });
      const playlist = await prisma.playlist.create({ data: { userId: LISTENER, name: "p", trackIds: [`${P}t_two`] } });
      await service.restore(LISTENER, [`${P}b`]);
      expect(await listed()).toMatchObject({ b: null, [`${P}t_two`]: null });
      await prisma.playlist.delete({ where: { id: playlist.id } });
    });

    it("gives the file back by itself while the release does not play, and swaps again when it returns", async () => {
      await service.swap(LISTENER, [pair("a", "one")]);
      for (const stopped of [{ status: "withdrawn" }, { status: "draft" }]) {
        await prisma.release.update({ where: { id: `${P}r_one` }, data: stopped });
        expect((await listed()).a).toBeNull();
        expect(await service.swaps(LISTENER)).toEqual({ swaps: [] });
        // Still the listener's choice: it is not offered again as if new.
        expect(await trackIds()).toEqual([`${P}b>${P}t_two`]);
      }
      await prisma.release.update({ where: { id: `${P}r_one` }, data: { status: "ready" } });
      await prisma.track.update({ where: { id: `${P}t_one` }, data: { contentStatus: "dmca_removed" } });
      expect((await listed()).a).toBeNull();
      await prisma.track.update({ where: { id: `${P}t_one` }, data: { contentStatus: "clean" } });
      expect((await listed()).a).toBe(`${P}t_one`);
      // The release is deleted for good: the file is simply the listener's again.
      await prisma.libraryCatalogLink.updateMany({ where: { userId: LISTENER }, data: { catalogTrackId: `${P}t_deleted` } });
      expect((await listed()).a).toBeNull();
    });

    it("swaps only the listener's own files, for releases that can be suggested", async () => {
      await own("theirs", { title: title("one"), artist: "Zoé Lune" }, OTHER);
      await release("unknown", {}, { rightsRoute: "LIMITED_MONITORING" });
      await release("ai", { aiDisclosureLevel: "ALL" });
      await release("draft", {}, { status: "draft" });
      await prisma.libraryTrack.create({ data: { userId: LISTENER, source: "remote", clientKey: `${P}stem`, title: "s", catalogTrackId: `${P}t_two` } });
      expect(await service.swap(LISTENER, [
        pair("theirs", "one"), pair("a", "unknown"), pair("a", "ai"), pair("b", "draft"), pair("b", "missing"),
        pair("stem", "one"), pair("nothing", "one"),
      ])).toEqual({ swapped: [] });
      expect(await service.swaps(LISTENER)).toEqual({ swaps: [] });
      expect(await service.swaps(OTHER)).toEqual({ swaps: [] });
      expect(await prisma.libraryCatalogLink.count({ where: { userId: { in: [LISTENER, OTHER] } } })).toBe(0);
      // One listener's swap is never another's.
      await service.swap(LISTENER, [pair("a", "one")]);
      expect(await service.restore(OTHER, [`${P}a`])).toEqual({ restored: [] });
      expect(await listed(OTHER)).toEqual({ theirs: null });
      expect((await listed()).a).toBe(`${P}t_one`);
    });

    it("does not suggest again a pair the listener called another song, but still offers another release", async () => {
      expect(await service.decline(LISTENER, [pair("a", "one"), pair("nothing", "one")])).toEqual({ declined: [`${P}a`] });
      expect(await trackIds()).toEqual([`${P}b>${P}t_two`]);
      expect((await listed()).a).toBeNull();
      await release("again", { title: title("one") });
      expect(await trackIds()).toEqual([`${P}a>${P}t_again`, `${P}b>${P}t_two`]);
      // Declined is not swapped: the listener can still choose it, and a swap is not undone by declining.
      await service.swap(LISTENER, [pair("a", "one")]);
      expect(await service.decline(LISTENER, [pair("a", "one")])).toEqual({ declined: [] });
      expect((await listed()).a).toBe(`${P}t_one`);
    });

    it("remembers every release the listener refused for a song, through a swap and its undo", async () => {
      await release("single", { title: title("one") });
      await service.decline(LISTENER, [pair("a", "one")]);
      expect(await trackIds()).toContain(`${P}a>${P}t_single`);
      await service.decline(LISTENER, [pair("a", "single")]);
      // Neither comes back, in whichever order they were refused.
      expect(await trackIds()).toEqual([`${P}b>${P}t_two`]);
      // Choosing one after all takes back that refusal only.
      await service.swap(LISTENER, [pair("a", "single")]);
      await service.restore(LISTENER, [`${P}a`]);
      expect(await trackIds()).toEqual([`${P}a>${P}t_single`, `${P}b>${P}t_two`]);
    });

    it("ends the swap when the listener removes the artist's version from their library", async () => {
      await service.swap(LISTENER, [pair("a", "one"), pair("b", "two")]);
      await prisma.libraryTrack.deleteMany({ where: { userId: LISTENER, catalogTrackId: `${P}t_one` } });
      expect(await listed()).toEqual({ a: null, b: `${P}t_two`, [`${P}t_two`]: null });
      // Saving it again later is only a save: the file stays the listener's until they swap again.
      await prisma.libraryTrack.create({ data: { userId: LISTENER, source: "remote", title: "one", catalogTrackId: `${P}t_one` } });
      expect((await listed()).a).toBeNull();
      expect(await trackIds()).toEqual([`${P}a>${P}t_one`]);
    });

    it("forgets the choice with the file", async () => {
      await service.swap(LISTENER, [pair("a", "one")]);
      await prisma.libraryTrack.deleteMany({ where: { userId: LISTENER, clientKey: `${P}a` } });
      expect(await prisma.libraryCatalogLink.count({ where: { userId: LISTENER } })).toBe(0);
      expect(await service.swaps(LISTENER)).toEqual({ swaps: [] });
    });
  });

  it("reads recording codes however they are written", () => {
    expect(normalizeIsrc("us-rc1-76-07839")).toBe("USRC17607839");
    expect(normalizeIsrc("USRC17607839")).toBe("USRC17607839");
    expect(normalizeIsrc("0000")).toBeNull();
    expect(normalizeIsrc(null)).toBeNull();
  });
});
