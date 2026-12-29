/**
 * The three kinds of music in a listener's library, on the server:
 * Testcontainers Integration Test.
 *
 *   1. Resonate's catalog: an artist's release. Streams everywhere, its plays
 *      count for the artist.
 *   2. The listener's own file on one device. Private, never counted.
 *   3. The listener's own file with a private online copy. Plays on all their
 *      devices. Private, never counted.
 *
 * One listener holds one song of each kind, made the way the app makes them
 * (the real controllers, database, storage on disk and ffmpeg). Every server
 * decision that depends on the kind is then asked about all three, so no rule
 * can take one for another. The moves between 2 and 3 are checked to change
 * where the song plays and nothing about what it is.
 *
 * The web half is `web/src/lib/libraryTrackKinds.test.ts`.
 *
 * Run: npm run test:integration -- library_track_kinds
 */
import { type INestApplication } from "@nestjs/common";
import { execFileSync } from "child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import request from "supertest";
import { prisma } from "../db/prisma";
import { AlbumLookupService } from "../modules/library/album_lookup.service";
import { CatalogMatchesService } from "../modules/library/catalog_matches.service";
import { LibraryController } from "../modules/library/library.controller";
import { LibraryService } from "../modules/library/library.service";
import { PERSONAL_UPLOAD_PART_BYTES } from "../modules/library/personal_upload.config";
import { PersonalUploadController } from "../modules/library/personal_upload.controller";
import { PersonalUploadLinkService } from "../modules/library/personal_upload_link.service";
import { PersonalUploadService } from "../modules/library/personal_upload.service";
import { playlistEntries } from "../modules/mcp/mcp_playlist_tracks";
import { PlaylistService } from "../modules/playlist/playlist.service";
import { PlaysController } from "../modules/plays/plays.controller";
import { PlaysService } from "../modules/plays/plays.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";
import { StorageProvider } from "../modules/storage/storage_provider";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const TEST_PREFIX = `kinds_${Date.now()}_`;
const LISTENER = `${TEST_PREFIX}listener`;
const OTHER = `${TEST_PREFIX}other`;
const ARTIST_USER = `${TEST_PREFIX}artist_user`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const CATALOG_TRACK = `${TEST_PREFIX}track`;
const STREAM_URL = `/catalog/releases/${RELEASE}/tracks/${CATALOG_TRACK}/stream`;

/** The fields that make a row Resonate's. An own file never has any of them. */
const CATALOG_FIELDS = ["catalogTrackId", "remoteUrl", "remoteArtworkUrl", "previewUrl", "stemType", "tokenId", "listingId"] as const;
/** The fields that make a row a listener's file. A catalog row never has any of them. */
const OWN_FILE_FIELDS = ["sourcePath", "fileSize", "sourceFolder", "isrc", "trackNumber"] as const;

describe("the three kinds of library track", () => {
  let app: INestApplication;
  let uploads: PersonalUploadService;
  let playlists: PlaylistService;
  let eventBus: EventBus;
  let files: string;
  let audio: string;
  let flac: Buffer;
  const saved = { path: process.env.LOCAL_STORAGE_PATH, hours: process.env.PERSONAL_UPLOAD_HOURS };
  let nextKey = 0;

  /** The listener's three songs, by the id the app knows each by. */
  let catalog: string;
  let deviceFile: string;
  let everywhereFile: string;
  let everywhereCopy: string;

  const http = () => request(app.getHttpServer());
  const as = (userId: string) => ({ Authorization: `Bearer ${authToken(userId)}` });
  const stored = () => readdirSync(files);

  async function saveOwnFile(title: string, userId = LISTENER): Promise<string> {
    const id = `local_${TEST_PREFIX}${(nextKey += 1)}`;
    await http().post("/library/tracks").set(as(userId)).send({
      id, source: "local", title, artist: "Furax", sourcePath: `Caravelle/${id}.flac`, fileSize: 1000 + nextKey,
      sourceFolder: "Caravelle", isrc: "FRZ039800212", trackNumber: nextKey,
    }).expect(201);
    return id;
  }

  async function saveCatalogTrack(userId = LISTENER): Promise<string> {
    const { body } = await http().post("/library/tracks").set(as(userId)).send({
      id: CATALOG_TRACK, source: "remote", title: "Released song", artist: "The Artist",
      catalogTrackId: CATALOG_TRACK, remoteUrl: STREAM_URL, duration: 200,
    }).expect(201);
    return body.id;
  }

  /** "Play on all my devices": send the file, then let the server prepare it. */
  async function putOnline(trackId: string): Promise<string> {
    const { body: upload } = await http().post("/library/uploads").set(as(LISTENER))
      .send({ trackId, sizeBytes: flac.length, durationSeconds: 3, rightsConfirmed: true }).expect(201);
    for (let i = 0; i < upload.partCount; i += 1) {
      await http().put(`/library/uploads/${upload.id}/parts/${i}`).set(as(LISTENER))
        .set("Content-Type", "application/octet-stream")
        .send(flac.subarray(i * PERSONAL_UPLOAD_PART_BYTES, (i + 1) * PERSONAL_UPLOAD_PART_BYTES)).expect(200);
    }
    await http().post(`/library/uploads/${upload.id}/complete`).set(as(LISTENER)).expect(200);
    await uploads.runSweep();
    return upload.id;
  }

  const library = async (userId = LISTENER) =>
    new Map<string, any>((await http().get("/library/tracks").set(as(userId)).expect(200)).body.map((t: any) => [t.id, t]));

  /** What must stay the same while a file moves between "this device only" and "all my devices". */
  const identity = (row: any) => ({
    id: row.id, source: row.source, title: row.title, sourcePath: row.sourcePath, fileSize: row.fileSize,
    sourceFolder: row.sourceFolder, availability: row.availability,
    catalog: CATALOG_FIELDS.map((field) => row[field] ?? null),
  });

  beforeAll(async () => {
    files = mkdtempSync(join(tmpdir(), "kinds-files-"));
    audio = mkdtempSync(join(tmpdir(), "kinds-audio-"));
    process.env.LOCAL_STORAGE_PATH = files;
    process.env.PERSONAL_UPLOAD_HOURS = "10";
    eventBus = new EventBus();
    playlists = new PlaylistService(eventBus);
    app = await createControllerTestApp(
      [PersonalUploadController, LibraryController, PlaysController],
      [
        LibraryService,
        PersonalUploadService,
        PersonalUploadLinkService,
        PlaysService,
        { provide: AlbumLookupService, useValue: {} },
        CatalogMatchesService,
        { provide: StorageProvider, useValue: new LocalStorageProvider() },
      ],
    );
    uploads = app.get(PersonalUploadService);
    const path = join(audio, "song.flac");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=3", path]);
    flac = readFileSync(path);

    await prisma.user.createMany({
      data: [LISTENER, OTHER, ARTIST_USER].map((id) => ({ id, email: `${id}@test.resonate` })),
    });
    await prisma.artist.create({
      data: { id: ARTIST, userId: ARTIST_USER, displayName: "The Artist", payoutAddress: "0x" + "D".repeat(40) },
    });
    await prisma.release.create({ data: { id: RELEASE, artistId: ARTIST, title: "The Release", status: "published" } });
    await prisma.track.create({ data: { id: CATALOG_TRACK, releaseId: RELEASE, title: "Released song" } });
  }, 60_000);

  beforeEach(async () => {
    catalog = await saveCatalogTrack();
    deviceFile = await saveOwnFile("Only on my computer");
    everywhereFile = await saveOwnFile("On all my devices");
    everywhereCopy = await putOnline(everywhereFile);
  }, 30_000);

  afterEach(async () => {
    const users = [LISTENER, OTHER];
    await prisma.playRecord.deleteMany({ where: { listenerUserId: { in: users } } });
    await prisma.playlist.deleteMany({ where: { userId: { in: users } } });
    await prisma.personalUpload.updateMany({ where: { userId: { in: users } }, data: { libraryTrackId: null } });
    await uploads.runSweep();
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: users } } });
  });

  afterAll(async () => {
    const users = [LISTENER, OTHER, ARTIST_USER];
    await prisma.personalUpload.deleteMany({ where: { userId: { in: users } } });
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: users } } });
    await prisma.track.deleteMany({ where: { releaseId: RELEASE } });
    await prisma.release.deleteMany({ where: { id: RELEASE } });
    await prisma.artist.deleteMany({ where: { id: ARTIST } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    eventBus.destroy();
    await app.close();
    rmSync(files, { recursive: true, force: true });
    rmSync(audio, { recursive: true, force: true });
    for (const [key, value] of [["LOCAL_STORAGE_PATH", saved.path], ["PERSONAL_UPLOAD_HOURS", saved.hours]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("tells each kind apart in the library, and gives each only the fields of its kind", async () => {
    const rows = await library();
    expect(rows.size).toBe(3);

    // 1. Resonate's catalog.
    const catalogRow = rows.get(catalog);
    expect(catalogRow).toMatchObject({
      source: "remote", catalogTrackId: CATALOG_TRACK, releaseId: RELEASE, remoteUrl: STREAM_URL,
      availability: { state: "available" },
    });
    expect(catalogRow).not.toHaveProperty("onlineCopy");
    for (const field of OWN_FILE_FIELDS) expect(catalogRow[field] ?? null).toBeNull();

    // 2. My file, this device only.
    const deviceRow = rows.get(deviceFile);
    expect(deviceRow).toMatchObject({
      source: "local", sourceFolder: "Caravelle", availability: { state: "unavailable", reason: "local_file" },
    });
    expect(deviceRow).not.toHaveProperty("onlineCopy");

    // 3. My file, all my devices.
    const everywhereRow = rows.get(everywhereFile);
    expect(everywhereRow).toMatchObject({
      source: "local", sourceFolder: "Caravelle", availability: { state: "unavailable", reason: "local_file" },
      onlineCopy: { id: everywhereCopy, trackId: everywhereFile, status: "ready" },
    });

    for (const own of [deviceRow, everywhereRow]) {
      for (const field of CATALOG_FIELDS) expect(own[field] ?? null).toBeNull();
      expect(own.isOwned).toBe(false);
      expect(own).not.toHaveProperty("releaseId");
    }

    // One row asked for by id answers the same as the list.
    for (const id of [catalog, deviceFile, everywhereFile]) {
      const { body: one } = await http().get(`/library/tracks/${id}`).set(as(LISTENER)).expect(200);
      expect(one).toMatchObject({ source: rows.get(id).source, availability: rows.get(id).availability });
      expect(Boolean(one.onlineCopy)).toBe(id === everywhereFile);
    }

    // The "my files" and "Resonate" halves of the library never overlap.
    const ownOnly = (await http().get("/library/tracks?source=local").set(as(LISTENER)).expect(200)).body;
    const catalogOnly = (await http().get("/library/tracks?source=remote").set(as(LISTENER)).expect(200)).body;
    expect(ownOnly.map((t: any) => t.id).sort()).toEqual([deviceFile, everywhereFile].sort());
    expect(catalogOnly.map((t: any) => t.id)).toEqual([catalog]);
  }, 30_000);

  it("refuses any write that would turn one kind into another", async () => {
    const post = (body: object) => http().post("/library/tracks").set(as(LISTENER)).send(body);

    // An own file cannot take a catalog identity, one field at a time.
    const catalogValues: Record<(typeof CATALOG_FIELDS)[number], string> = {
      catalogTrackId: CATALOG_TRACK, remoteUrl: STREAM_URL, remoteArtworkUrl: `/catalog/releases/${RELEASE}/artwork`,
      previewUrl: "/catalog/stems/stem_1/preview", stemType: "vocals", tokenId: "7", listingId: "9",
    };
    for (const field of CATALOG_FIELDS) {
      await post({ id: deviceFile, source: "local", title: "Only on my computer", [field]: catalogValues[field] }).expect(400);
      await post({ id: everywhereFile, source: "local", title: "On all my devices", [field]: catalogValues[field] }).expect(400);
    }
    await post({ id: deviceFile, source: "local", title: "Only on my computer", isOwned: true }).expect(400);

    // An own file cannot be saved again as a catalog track, and a catalog track cannot take a file.
    await post({ id: deviceFile, source: "remote", title: "x", catalogTrackId: CATALOG_TRACK }).expect(400);
    await post({ id: everywhereFile, source: "remote", title: "x", remoteUrl: STREAM_URL }).expect(400);
    const ownValues: Record<(typeof OWN_FILE_FIELDS)[number], string | number> = {
      sourcePath: "Caravelle/song.flac", fileSize: 1234, sourceFolder: "Caravelle", isrc: "FRZ039800212", trackNumber: 3,
    };
    for (const field of OWN_FILE_FIELDS) {
      await post({ id: CATALOG_TRACK, source: "remote", title: "Released song", catalogTrackId: CATALOG_TRACK, [field]: ownValues[field] })
        .expect(400);
    }
    await post({ id: "local_pretend", source: "remote", title: "x", catalogTrackId: CATALOG_TRACK }).expect(400);
    await post({ id: "no_kind", title: "x" }).expect(400);

    // Only an own file can get an online copy: the catalog is already everywhere.
    const start = (trackId: string) => http().post("/library/uploads").set(as(LISTENER))
      .send({ trackId, sizeBytes: flac.length, durationSeconds: 3, rightsConfirmed: true });
    expect((await start(catalog).expect(400)).body.code).toBe("not_a_local_file");
    expect((await start(CATALOG_TRACK).expect(400)).body.code).toBe("not_a_local_file");

    // Nothing above changed what the three songs are.
    const rows = await library();
    expect([rows.get(catalog).source, rows.get(deviceFile).source, rows.get(everywhereFile).source])
      .toEqual(["remote", "local", "local"]);
    expect(rows.get(deviceFile).catalogTrackId ?? null).toBeNull();
    expect(await prisma.personalUpload.count({ where: { userId: LISTENER, libraryTrackId: { not: null } } })).toBe(1);
  }, 30_000);

  it("counts plays for the artist's release only, never for either kind of own file", async () => {
    const start = (trackId: string) => http().post("/plays/start").set(as(LISTENER)).send({ trackId });

    const { body: play } = await start(CATALOG_TRACK).expect(200);
    expect(play.playToken).toEqual(expect.any(String));

    // An own file has no catalog track behind it, so there is nothing to count, by any id it has.
    const rows = await prisma.libraryTrack.findMany({ where: { userId: LISTENER, source: "local" }, select: { id: true } });
    for (const id of [deviceFile, everywhereFile, everywhereCopy, ...rows.map((row) => row.id)]) {
      await start(id).expect(404);
    }

    const records = await prisma.playRecord.findMany({ where: { listenerUserId: LISTENER } });
    expect(records.map((record) => record.trackId)).toEqual([CATALOG_TRACK]);
    expect(records[0]!.artistId).toBe(ARTIST);
  }, 30_000);

  it("keeps both kinds of own file out of everyone else's sight, and lets everyone save the release", async () => {
    // Another listener saves the same release: two rows, one catalog track.
    const theirs = await saveCatalogTrack(OTHER);
    expect((await library(OTHER)).get(theirs)).toMatchObject({ source: "remote", catalogTrackId: CATALOG_TRACK });

    // They can reach neither own file, nor its online copy, by any id.
    for (const id of [deviceFile, everywhereFile]) {
      await http().get(`/library/tracks/${id}`).set(as(OTHER)).expect(404);
      await http().delete(`/library/tracks/${id}`).set(as(OTHER)).expect(404);
    }
    await http().get(`/library/uploads/${everywhereCopy}/link`).set(as(OTHER)).expect(404);
    await http().delete(`/library/uploads/${everywhereCopy}`).set(as(OTHER)).expect(404);
    expect((await http().get("/library/uploads").set(as(OTHER)).expect(200)).body.uploads).toEqual([]);
    expect([...(await library(OTHER)).keys()]).toEqual([theirs]);

    // A public playlist with one song of each kind shows the release and only counts the rest.
    const playlist = await playlists.createPlaylist(LISTENER, { name: "One of each", trackIds: [catalog, deviceFile, everywhereFile] });
    await playlists.updatePlaylist(LISTENER, playlist.id, { visibility: "public" });
    for (const viewer of [undefined, OTHER]) {
      const view = await playlists.getPublicPlaylist(playlist.id, viewer);
      expect(view.tracks.map((track) => track.id)).toEqual([catalog]);
      expect(view.tracks[0]).toMatchObject({ playable: true, streamPath: expect.stringContaining(STREAM_URL) });
      expect(view).toMatchObject({ trackCount: 1, privateTrackCount: 2 });
      const text = JSON.stringify(view);
      for (const secret of [deviceFile, everywhereFile, everywhereCopy, "Only on my computer", "On all my devices", "Caravelle"]) {
        expect(text).not.toContain(secret);
      }
    }

    // The listener sees all three there; their own files are never given a stream of the catalog.
    const mine = await playlists.getPublicPlaylist(playlist.id, LISTENER);
    expect(mine.tracks).toHaveLength(3);
    for (const id of [deviceFile, everywhereFile]) {
      expect(mine.tracks.find((track) => track.id === id)).toMatchObject({ playable: false, streamPath: null, aiDisclosure: null });
    }

    // An assistant acting for the listener gets a catalog track to play for the release only.
    const entries = await playlistEntries(LISTENER, [catalog, deviceFile, everywhereFile]);
    expect(entries.map((entry) => entry.catalogId)).toEqual([CATALOG_TRACK, null, null]);
    expect(await playlistEntries(OTHER, [deviceFile, everywhereFile])).toEqual([
      { catalogId: null, deviceTitle: null }, { catalogId: null, deviceTitle: null },
    ]);
  }, 30_000);

  it("never takes an own file for a release because an old row carries a catalog id", async () => {
    // The server refuses such a row today. One written before it did must still be an own file everywhere.
    const row = await prisma.libraryTrack.findFirstOrThrow({ where: { userId: LISTENER, clientKey: deviceFile } });
    // A different catalog track than the one saved, as (listener, catalog track) is unique.
    const otherTrack = `${CATALOG_TRACK}_b`;
    await prisma.track.create({ data: { id: otherTrack, releaseId: RELEASE, title: "Another released song" } });
    await prisma.libraryTrack.update({
      where: { id: row.id },
      data: { catalogTrackId: otherTrack, remoteUrl: `/catalog/releases/${RELEASE}/tracks/${otherTrack}/stream` },
    });

    const listed = (await library()).get(deviceFile);
    expect(listed).toMatchObject({ source: "local", availability: { state: "unavailable", reason: "local_file" } });
    expect(listed).not.toHaveProperty("releaseId");
    const { body: one } = await http().get(`/library/tracks/${deviceFile}`).set(as(LISTENER)).expect(200);
    expect(one.availability).toEqual({ state: "unavailable", reason: "local_file" });

    const playlist = await playlists.createPlaylist(LISTENER, { name: "Old row", trackIds: [deviceFile] });
    await playlists.updatePlaylist(LISTENER, playlist.id, { visibility: "public" });
    const view = await playlists.getPublicPlaylist(playlist.id);
    expect(view.tracks).toEqual([]);
    expect(JSON.stringify(view)).not.toContain(otherTrack);
    expect(await playlistEntries(LISTENER, [deviceFile])).toEqual([{ catalogId: null, deviceTitle: "Only on my computer" }]);
  }, 30_000);

  it("moves a file to all devices and back, changing where it plays and nothing about what it is", async () => {
    const before = identity((await library()).get(deviceFile));
    const rowId = (await prisma.libraryTrack.findFirstOrThrow({ where: { userId: LISTENER, clientKey: deviceFile } })).id;

    // 2 → 3, step by step: being sent, being prepared, ready.
    const { body: upload } = await http().post("/library/uploads").set(as(LISTENER))
      .send({ trackId: deviceFile, sizeBytes: flac.length, durationSeconds: 3, rightsConfirmed: true }).expect(201);
    let row = (await library()).get(deviceFile);
    expect(row.onlineCopy).toMatchObject({ status: "uploading" });
    expect(identity(row)).toEqual(before);
    await http().get(`/library/uploads/${upload.id}/link`).set(as(LISTENER)).expect(409);

    await http().put(`/library/uploads/${upload.id}/parts/0`).set(as(LISTENER))
      .set("Content-Type", "application/octet-stream").send(flac).expect(200);
    await http().post(`/library/uploads/${upload.id}/complete`).set(as(LISTENER)).expect(200);
    row = (await library()).get(deviceFile);
    expect(row.onlineCopy).toMatchObject({ status: "processing" });
    expect(identity(row)).toEqual(before);

    await uploads.runSweep();
    row = (await library()).get(deviceFile);
    expect(row.onlineCopy).toMatchObject({ status: "ready" });
    expect(identity(row)).toEqual(before);
    const { body: link } = await http().get(`/library/uploads/${upload.id}/link`).set(as(LISTENER)).expect(200);
    expect((await http().get(link.url).buffer(true).expect(200)).headers["content-type"]).toBe("audio/mpeg");
    // Being everywhere does not make it countable.
    await http().post("/plays/start").set(as(LISTENER)).send({ trackId: deviceFile }).expect(404);

    // 3 → 2, "Keep on this device only": the copy and its file go, the song stays.
    const filesBefore = stored().length;
    await http().delete(`/library/uploads/${upload.id}`).set(as(LISTENER)).expect(204);
    await uploads.runSweep();
    row = (await library()).get(deviceFile);
    expect(row).not.toHaveProperty("onlineCopy");
    expect(identity(row)).toEqual(before);
    expect(stored().length).toBe(filesBefore - 1);
    await http().get(`/library/uploads/${upload.id}/link`).set(as(LISTENER)).expect(404);
    await http().get(link.url).expect(404);

    // The same row all along, and the other two songs were not touched.
    expect((await prisma.libraryTrack.findFirstOrThrow({ where: { userId: LISTENER, clientKey: deviceFile } })).id).toBe(rowId);
    const rows = await library();
    expect(rows.get(everywhereFile).onlineCopy).toMatchObject({ id: everywhereCopy, status: "ready" });
    expect(rows.get(catalog)).toMatchObject({ source: "remote", catalogTrackId: CATALOG_TRACK });
  }, 60_000);

  it("removes each kind by its own rule", async () => {
    // "Clear this device's files" forgets the file that is only on a device.
    await http().delete("/library/tracks/local").set(as(LISTENER)).expect(200, { count: 1 });
    let rows = await library();
    expect([...rows.keys()].sort()).toEqual([catalog, everywhereFile].sort());

    // Removing the song that is online deletes its private copy with it, and nothing of the catalog.
    expect(stored()).toHaveLength(1);
    await http().delete(`/library/tracks/${everywhereFile}`).set(as(LISTENER)).expect(200);
    await uploads.runSweep();
    expect(stored()).toHaveLength(0);
    expect(await prisma.personalUpload.count({ where: { userId: LISTENER } })).toBe(0);

    // Removing the saved release removes the listener's row, never the artist's track.
    await http().delete(`/library/tracks/${catalog}`).set(as(LISTENER)).expect(200);
    rows = await library();
    expect(rows.size).toBe(0);
    expect(await prisma.track.count({ where: { id: CATALOG_TRACK } })).toBe(1);
    expect(await prisma.release.count({ where: { id: RELEASE } })).toBe(1);
  }, 30_000);
});
