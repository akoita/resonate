/**
 * Listeners' own music on every device (#3081): Testcontainers Integration Test.
 *
 * The real controller, service, database, storage on disk and ffmpeg:
 * send in parts, prepare, play through a signed link, limits, and what happens
 * to the stored files when a copy, a library row or an account goes.
 *
 * Run: npm run test:integration -- personal_upload
 */
import { type INestApplication } from "@nestjs/common";
import { execFileSync } from "child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import request from "supertest";
import { prisma } from "../db/prisma";
import type { AccountChangedEvent } from "../events/event_types";
import { EventBus } from "../modules/shared/event_bus";
import { AnalyticsGovernanceService } from "../modules/analytics/analytics_governance.service";
import { PersonalDataResolverService } from "../modules/identity/personal_data_resolver.service";
import { AlbumLookupService } from "../modules/library/album_lookup.service";
import { CatalogMatchesService } from "../modules/library/catalog_matches.service";
import { LibraryController } from "../modules/library/library.controller";
import { LibraryService } from "../modules/library/library.service";
import { PERSONAL_UPLOAD_PART_BYTES } from "../modules/library/personal_upload.config";
import { fingerprintAudio } from "../modules/library/personal_upload_audio";
import { PersonalUploadController } from "../modules/library/personal_upload.controller";
import { PersonalUploadLinkService } from "../modules/library/personal_upload_link.service";
import { PersonalUploadAdminController } from "../modules/library/personal_upload_admin.controller";
import { PersonalUploadAdminService } from "../modules/library/personal_upload_admin.service";
import { RolesGuard } from "../modules/auth/roles.guard";
import { LibraryArtistPictureController } from "../modules/library/library_artist_picture.controller";
import { LibraryArtistPictureService } from "../modules/library/library_artist_picture.service";
import { writeAdminAuditEvent } from "../modules/admin_audit/admin_audit_event";
import { PersonalUploadService } from "../modules/library/personal_upload.service";
import { AccountClosureService } from "../modules/privacy/account_closure.service";
import { PersonalDataErasureService } from "../modules/privacy/personal_data_erasure.service";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";
import { StorageProvider } from "../modules/storage/storage_provider";
import { authToken, confirmedBearer, createControllerTestApp, expectStepUpRequired } from "./e2e-helpers";

const TEST_PREFIX = `ownmusic_${Date.now()}_`;
const OWNER = `${TEST_PREFIX}owner`;
const OTHER = `${TEST_PREFIX}other`;
jest.mock("../modules/admin_audit/admin_audit_event", () => ({
  ...jest.requireActual("../modules/admin_audit/admin_audit_event"),
  writeAdminAuditEvent: jest.fn().mockResolvedValue(undefined),
}));
const mockAudit = writeAdminAuditEvent as jest.Mock;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("personal uploads", () => {
  let app: INestApplication;
  let service: PersonalUploadService;
  let storage: LocalStorageProvider;
  let files: string;
  let audio: string;
  let songWav: Buffer; // Longer than one part.
  let shortFlac: Buffer;
  let smallMp3: Buffer;
  let erasedId = "";
  const saved = { path: process.env.LOCAL_STORAGE_PATH, hours: process.env.PERSONAL_UPLOAD_HOURS };
  let nextKey = 0;

  const stored = () => readdirSync(files);
  const as = (userId: string) => ({ Authorization: `Bearer ${authToken(userId)}` });

  function sound(name: string, args: string[]): Buffer {
    const path = join(audio, name);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", ...args, path]);
    return readFileSync(path);
  }

  async function saveRow(userId = OWNER): Promise<string> {
    const id = `local_${TEST_PREFIX}${(nextKey += 1)}`;
    await request(app.getHttpServer())
      .post("/library/tracks").set(as(userId)).send({ id, source: "local", title: "My song" }).expect(201);
    return id;
  }

  const start = (trackId: string, data: Buffer, body: object = {}, userId = OWNER) =>
    request(app.getHttpServer()).post("/library/uploads").set(as(userId))
      .send({ trackId, sizeBytes: data.length, durationSeconds: 2, rightsConfirmed: true, ...body });

  const sendPart = (id: string, index: number, data: Buffer, userId = OWNER) =>
    request(app.getHttpServer()).put(`/library/uploads/${id}/parts/${index}`).set(as(userId))
      .set("Content-Type", "application/octet-stream")
      .send(data.subarray(index * PERSONAL_UPLOAD_PART_BYTES, (index + 1) * PERSONAL_UPLOAD_PART_BYTES));

  async function send(trackId: string, data: Buffer, body: object = {}): Promise<string> {
    const { body: upload } = await start(trackId, data, body).expect(201);
    for (let i = 0; i < upload.partCount; i += 1) await sendPart(upload.id, i, data).expect(200);
    await request(app.getHttpServer()).post(`/library/uploads/${upload.id}/complete`).set(as(OWNER)).expect(200);
    return upload.id;
  }

  const row = (id: string) => prisma.personalUpload.findUnique({ where: { id } });
  /** What the listener's other devices were told, as "user:area". */
  const told: string[] = [];

  beforeAll(async () => {
    files = mkdtempSync(join(tmpdir(), "own-music-files-"));
    audio = mkdtempSync(join(tmpdir(), "own-music-audio-"));
    process.env.LOCAL_STORAGE_PATH = files;
    storage = new LocalStorageProvider();
    app = await createControllerTestApp(
      [PersonalUploadController, LibraryController, PersonalUploadAdminController, LibraryArtistPictureController],
      [
        LibraryArtistPictureService,
        PersonalUploadAdminService,
        RolesGuard,
        LibraryService,
        PersonalUploadService,
        PersonalUploadLinkService,
        { provide: AlbumLookupService, useValue: {} },
        CatalogMatchesService,
        { provide: StorageProvider, useValue: storage },
        EventBus,
      ],
    );
    service = app.get(PersonalUploadService);
    app.get(EventBus).subscribe<AccountChangedEvent>("account.changed", (event) => told.push(`${event.userId}:${event.area}`));
    await prisma.user.createMany({ data: [OWNER, OTHER].map((id) => ({ id, email: `${id}@test.resonate` })) });
    songWav = sound("song.wav", ["sine=frequency=440:duration=55:sample_rate=44100", "-ac", "2", "-metadata", "title=Secret tag"]);
    shortFlac = sound("short.flac", ["sine=frequency=330:duration=3"]);
    smallMp3 = sound("small.mp3", ["sine=frequency=220:duration=3", "-b:a", "128k", "-metadata", "comment=Secret tag"]);
    expect(songWav.length).toBeGreaterThan(PERSONAL_UPLOAD_PART_BYTES);
  }, 60_000);

  afterEach(async () => {
    process.env.PERSONAL_UPLOAD_HOURS = "10";
    await prisma.user.updateMany({ where: { id: { in: [OWNER, OTHER] } }, data: { personalUploadsBlockedAt: null } });
    await prisma.personalUpload.updateMany({ where: { userId: { in: [OWNER, OTHER] } }, data: { libraryTrackId: null } });
    await service.runSweep();
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: [OWNER, OTHER] } } });
  });

  afterAll(async () => {
    const users = [OWNER, OTHER, erasedId].filter(Boolean);
    await prisma.personalUpload.deleteMany({ where: { userId: { in: users } } });
    await prisma.libraryTrack.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
    rmSync(files, { recursive: true, force: true });
    rmSync(audio, { recursive: true, force: true });
    for (const [key, value] of [["LOCAL_STORAGE_PATH", saved.path], ["PERSONAL_UPLOAD_HOURS", saved.hours]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  describe("artist pictures", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
      "base64",
    );
    const owner = { Authorization: `Bearer ${authToken(OWNER, "listener")}` };
    const other = { Authorization: `Bearer ${authToken("someone-else", "listener")}` };
    const put = (name: string, body: Buffer = png) =>
      request(app.getHttpServer())
        .put(`/library/artist-pictures?name=${encodeURIComponent(name)}`)
        .set(owner).set("Content-Type", "image/png").send(body);

    afterEach(async () => {
      await prisma.libraryArtistPicture.deleteMany({ where: { userId: OWNER } });
    });

    it("keeps a picture for one listener only and follows a rename", async () => {
      const { body } = await put("  Jay-Z ").expect(200);
      expect(body.name).toBe("jay-z");
      await request(app.getHttpServer()).get(body.url).expect(200).expect("Content-Type", /image\/png/);
      // Without its signature the file is not served.
      await request(app.getHttpServer()).get(body.url.split("&t=")[0]).expect(404);
      expect((await request(app.getHttpServer()).get("/library/artist-pictures").set(other).expect(200)).body).toEqual([]);

      await request(app.getHttpServer())
        .post("/library/artist-pictures/rename").set(owner).send({ from: "Jay-Z", to: "JAY Z" }).expect(200);
      const list = (await request(app.getHttpServer()).get("/library/artist-pictures").set(owner).expect(200)).body;
      expect(list.map((row: { name: string }) => row.name)).toEqual(["jay z"]);

      await request(app.getHttpServer()).delete("/library/artist-pictures?name=jay%20z").set(owner).expect(204);
      await request(app.getHttpServer()).get(list[0].url).expect(404);
    });

    it("refuses a file that is not a picture, a missing name and a signed-out caller", async () => {
      await put("x", Buffer.from("not an image")).expect(400);
      await put("   ").expect(400);
      await request(app.getHttpServer()).get("/library/artist-pictures").expect(401);
    });
  });

  describe("for the operator", () => {
    const admin = { Authorization: `Bearer ${authToken("admin-1", "admin")}` };
    const report = () => request(app.getHttpServer()).get("/admin/personal-uploads").set(admin).expect(200);

    it("is for admins only", async () => {
      for (const who of [as(OWNER), { Authorization: `Bearer ${authToken("op-1", "operator")}` }]) {
        await request(app.getHttpServer()).get("/admin/personal-uploads").set(who).expect(403);
        await request(app.getHttpServer())
          .put(`/admin/personal-uploads/listeners/${OTHER}/block`).set(who).send({ blocked: true }).expect(403);
        await request(app.getHttpServer()).delete(`/admin/personal-uploads/listeners/${OTHER}/files`).set(who).expect(403);
      }
      await request(app.getHttpServer()).get("/admin/personal-uploads").expect(401);
      expect((await prisma.user.findUnique({ where: { id: OTHER } }))?.personalUploadsBlockedAt).toBeNull();
    });

    it("shows the room each listener uses, and nothing about the music", async () => {
      const id = await send(await saveRow(), shortFlac);
      await service.runSweep();
      const { body } = await report();
      const mine = body.listeners.find((listener: { userId: string }) => listener.userId === OWNER);
      expect(mine).toEqual({
        userId: OWNER, displayName: null, email: `${OWNER}@test.resonate`,
        usedSeconds: (await row(id))?.durationSeconds, files: 1, lastAddedAt: expect.any(String), blockedAt: null,
      });
      expect(body.usedSeconds).toBeGreaterThanOrEqual(mine.usedSeconds);
      expect(body.files.ready).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(body)).not.toContain("My song");
      expect(mockAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: "personal_uploads.viewed" }));
    });

    it("stops a blocked listener from adding more, while their music still plays", async () => {
      const id = await send(await saveRow(), shortFlac);
      await service.runSweep();
      const { body: open } = await start(await saveRow(), shortFlac).expect(201);
      await request(app.getHttpServer())
        .put(`/admin/personal-uploads/listeners/${OWNER}/block`).set(admin).send({ blocked: "yes" }).expect(400);
      const { body: blocked } = await request(app.getHttpServer())
        .put(`/admin/personal-uploads/listeners/${OWNER}/block`).set(admin).send({ blocked: true }).expect(200);
      expect(mockAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: "personal_uploads.block_set", targetUserId: OWNER, detail: { blocked: true } }),
      );
      // Blocking again keeps the first date.
      const { body: again } = await request(app.getHttpServer())
        .put(`/admin/personal-uploads/listeners/${OWNER}/block`).set(admin).send({ blocked: true }).expect(200);
      expect(again.blockedAt).toBe(blocked.blockedAt);

      const refused = await start(await saveRow(), shortFlac).expect(403);
      expect(refused.body.code).toBe("blocked");
      // A file that was on its way stops too.
      expect((await sendPart(open.id, 0, shortFlac).expect(403)).body.code).toBe("blocked");
      const { body: overview } = await request(app.getHttpServer()).get("/library/uploads").set(as(OWNER)).expect(200);
      expect(overview.blocked).toBe(true);
      await request(app.getHttpServer()).get(`/library/uploads/${id}/link`).set(as(OWNER)).expect(200);
      await start(await saveRow(OTHER), shortFlac, {}, OTHER).expect(201);
      expect((await report()).body.listeners.find((l: { userId: string }) => l.userId === OWNER).blockedAt).toBe(blocked.blockedAt);

      await request(app.getHttpServer())
        .put(`/admin/personal-uploads/listeners/${OWNER}/block`).set(admin).send({ blocked: false }).expect(200);
      await start(await saveRow(), shortFlac).expect(201);
      await request(app.getHttpServer())
        .put("/admin/personal-uploads/listeners/nobody/block").set(admin).send({ blocked: true }).expect(404);
    });

    it("takes one listener's copies offline and deletes the files, not anyone else's", async () => {
      const mine = await send(await saveRow(), shortFlac);
      const { body: theirs } = await start(await saveRow(OTHER), shortFlac, {}, OTHER).expect(201);
      await service.runSweep();
      // Deleting someone's copies needs a fresh confirmation, not only an admin session.
      await expectStepUpRequired(app, "delete", `/admin/personal-uploads/listeners/${OWNER}/files`, { userId: "admin-1", role: "admin" });
      const { body } = await request(app.getHttpServer())
        .delete(`/admin/personal-uploads/listeners/${OWNER}/files`).set(confirmedBearer("admin-1", "admin")).expect(200);
      expect(body).toEqual({ userId: OWNER, removed: 1 });
      expect(mockAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: "personal_uploads.files_removed", targetUserId: OWNER, detail: { removed: 1 } }),
      );
      await service.runSweep();
      expect(await row(mine)).toBeNull();
      expect((await row(theirs.id))?.libraryTrackId).not.toBeNull();
      expect(await prisma.libraryTrack.count({ where: { userId: OWNER } })).toBe(1);
    });
  });

  it("tells the listener's other devices when a copy starts being prepared, is ready, and is removed", async () => {
    const trackId = await saveRow();
    told.length = 0;
    const { body: upload } = await start(trackId, shortFlac).expect(201);
    await sendPart(upload.id, 0, shortFlac).expect(200);
    // Parts on their way change nothing another device shows.
    expect(told).toEqual([]);
    await request(app.getHttpServer()).post(`/library/uploads/${upload.id}/complete`).set(as(OWNER)).expect(200);
    expect(told).toEqual([`${OWNER}:library`]);
    await service.runSweep();
    expect((await row(upload.id))?.status).toBe("ready");
    expect(told).toEqual([`${OWNER}:library`, `${OWNER}:library`]);
    await request(app.getHttpServer()).delete(`/library/uploads/${upload.id}`).set(as(OWNER)).expect(204);
    expect(told).toHaveLength(3);
    expect(told.every((entry) => entry === `${OWNER}:library`)).toBe(true);
  });

  it("tells them too when a file turns out not to be music", async () => {
    const trackId = await saveRow();
    const id = await send(trackId, Buffer.from("this is not audio at all, only words".repeat(40)));
    told.length = 0;
    await service.runSweep();
    expect((await row(id))?.status).toBe("failed");
    expect(told).toEqual([`${OWNER}:library`]);
  });

  it("sends a file in parts, prepares it and plays it from a signed link", async () => {
    const trackId = await saveRow();
    const { body: upload } = await start(trackId, songWav, { durationSeconds: 55 }).expect(201);
    expect(upload).toMatchObject({ trackId, status: "uploading", receivedParts: 0, partCount: 2 });

    await sendPart(upload.id, 1, songWav).expect(409);
    await sendPart(upload.id, 0, songWav).expect(200, { receivedParts: 1 });
    // The answer got lost, so the device sends the part again.
    await sendPart(upload.id, 0, songWav).expect(200, { receivedParts: 1 });
    await request(app.getHttpServer()).post(`/library/uploads/${upload.id}/complete`).set(as(OWNER)).expect(409);
    // A device that comes back finds where it stopped.
    expect((await start(trackId, songWav, { durationSeconds: 55 }).expect(201)).body).toMatchObject({
      id: upload.id, receivedParts: 1,
    });
    await sendPart(upload.id, 1, songWav).expect(200, { receivedParts: 2 });
    await request(app.getHttpServer()).put(`/library/uploads/${upload.id}/artwork`).set(as(OWNER))
      .set("Content-Type", "image/png").send(PNG).expect(200);
    await request(app.getHttpServer()).post(`/library/uploads/${upload.id}/complete`).set(as(OWNER)).expect(200);
    await request(app.getHttpServer()).get(`/library/uploads/${upload.id}/link`).set(as(OWNER)).expect(409);

    await service.runSweep();
    const ready = await row(upload.id);
    expect(ready).toMatchObject({ status: "ready", partUris: [] });
    expect(ready!.durationSeconds).toBeCloseTo(55, 0);
    // Only the streaming copy and the cover remain: not the file that was sent.
    expect(stored()).toHaveLength(2);
    expect(stored().join()).not.toContain(OWNER);

    const { body: list } = await request(app.getHttpServer()).get("/library/tracks").set(as(OWNER)).expect(200);
    expect(list[0]).toMatchObject({ id: trackId, source: "local", duration: ready!.durationSeconds, onlineCopy: { status: "ready" } });
    expect(JSON.stringify(list)).not.toContain(ready!.fileUri);

    const { body: link } = await request(app.getHttpServer()).get(`/library/uploads/${upload.id}/link`).set(as(OWNER)).expect(200);
    const whole = await request(app.getHttpServer()).get(link.url).buffer(true).expect(200);
    expect(whole.headers["content-type"]).toBe("audio/mpeg");
    expect(whole.body.length).toBe(ready!.fileBytes);
    expect(whole.body.includes("Secret tag")).toBe(false);
    const part = await request(app.getHttpServer()).get(link.url).set("Range", "bytes=0-99").expect(206);
    expect(part.headers["content-range"]).toBe(`bytes 0-99/${ready!.fileBytes}`);

    const cover = await request(app.getHttpServer()).get(list[0].onlineCopy.artworkUrl).expect(200);
    expect(cover.headers["content-type"]).toBe("image/png");
    expect(cover.body.equals(PNG)).toBe(true);
  }, 60_000);

  it("gives nobody else the file, and no link without its own signature", async () => {
    const id = await send(await saveRow(), shortFlac);
    await service.runSweep();
    const http = () => request(app.getHttpServer());
    await http().get(`/library/uploads/${id}/link`).set(as(OTHER)).expect(404);
    await http().delete(`/library/uploads/${id}`).set(as(OTHER)).expect(404);
    await http().get(`/library/uploads/${id}/link`).expect(401);
    await http().get(`/library/uploads/${id}/audio`).expect(404);
    const { body: link } = await http().get(`/library/uploads/${id}/link`).set(as(OWNER)).expect(200);
    const second = await send(await saveRow(), shortFlac);
    await service.runSweep();
    await http().get(link.url.replace(id, second)).expect(404);
    await http().get(link.url.replace("/audio", "/artwork")).expect(404);
    expect((await http().get("/library/uploads").set(as(OTHER)).expect(200)).body.uploads).toEqual([]);
    await start(await saveRow(OTHER), shortFlac, {}, OWNER).expect(404);
  }, 30_000);

  it("keeps a small MP3's own encoding but drops its tags", async () => {
    const id = await send(await saveRow(), smallMp3);
    await service.runSweep();
    const ready = await row(id);
    expect(ready).toMatchObject({ status: "ready" });
    // 128 kbps kept: re-encoding at the streaming bitrate would be about 72 kB.
    expect(ready!.fileBytes!).toBeLessThan(55_000);
    expect((await storage.download(ready!.fileUri!))!.includes("Secret tag")).toBe(false);
  }, 30_000);

  it("drops tags at the end of an MP3 too, whichever kind", async () => {
    const id3v1 = Buffer.alloc(128);
    id3v1.write("TAGSecret tag");
    const ape = Buffer.concat([Buffer.from("APETAGEX"), Buffer.alloc(24), Buffer.from("Artist\0Secret tag"), Buffer.from("APETAGEX"), Buffer.alloc(24)]);
    for (const tail of [id3v1, Buffer.concat([ape, id3v1])]) {
      const id = await send(await saveRow(), Buffer.concat([smallMp3, tail]));
      await service.runSweep();
      const ready = await row(id);
      expect(ready).toMatchObject({ status: "ready" });
      expect((await storage.download(ready!.fileUri!))!.includes("Secret tag")).toBe(false);
    }
  }, 30_000);

  it("refuses files on storage that would publish them", async () => {
    Object.defineProperty(storage, "keepsFilesPrivate", { value: false, configurable: true, writable: true });
    try {
      expect((await start(await saveRow(), shortFlac).expect(403)).body.code).toBe("surface_disabled");
      expect((await request(app.getHttpServer()).get("/library/uploads").set(as(OWNER)).expect(200)).body.enabled).toBe(false);
    } finally {
      Object.defineProperty(storage, "keepsFilesPrivate", { value: true, configurable: true, writable: true });
    }
  });

  it("keeps music that is online when the listener clears this device's files", async () => {
    const online = await saveRow();
    await send(online, shortFlac);
    await service.runSweep();
    await saveRow();
    await request(app.getHttpServer()).delete("/library/tracks/local").set(as(OWNER)).expect(200, { count: 1 });
    await service.runSweep();
    expect(stored()).toHaveLength(1);
    expect((await prisma.libraryTrack.findMany({ where: { userId: OWNER } })).map((t) => t.clientKey)).toEqual([online]);
  }, 30_000);

  it("loses no file when a copy is removed while it is being prepared and storage is down", async () => {
    const id = await send(await saveRow(), shortFlac);
    const upload = storage.uploadFile.bind(storage);
    const during = jest.spyOn(storage, "uploadFile").mockImplementation(async (...args) => {
      const result = await upload(...args);
      await request(app.getHttpServer()).delete(`/library/uploads/${id}`).set(as(OWNER)).expect(204);
      return result;
    });
    const broken = jest.spyOn(storage, "deleteConfirmed").mockResolvedValue(false);
    await service.runSweep();
    during.mockRestore();
    expect((await row(id))!.discardedUris).toHaveLength(1);
    broken.mockRestore();
    expect(await prisma.libraryArtistPicture.count({ where: { userId: { in: [OWNER, erasedId] } } })).toBe(0);
    await service.runSweep();
    expect(await row(id)).toBeNull();
    expect(stored()).toHaveLength(0);
  }, 30_000);

  it("prepares other files although one cannot be deleted, and reserves the known length", async () => {
    const stuck = await send(await saveRow(), shortFlac);
    await service.runSweep();
    await prisma.personalUpload.update({ where: { id: stuck }, data: { libraryTrackId: null } });
    const broken = jest.spyOn(storage, "deleteConfirmed").mockRejectedValue(new Error("not our address"));
    const trackId = await saveRow();
    await prisma.libraryTrack.updateMany({ where: { userId: OWNER, clientKey: trackId }, data: { duration: 3 } });
    expect((await start(trackId, shortFlac, { durationSeconds: null }).expect(201)).body.durationSeconds).toBe(3);
    const id = await send(trackId, shortFlac);
    await service.runSweep();
    expect(await row(id)).toMatchObject({ status: "ready" });
    broken.mockRestore();
  }, 30_000);

  it("refuses what is not audio, without opening what it points at", async () => {
    writeFileSync(join(audio, "private.wav"), songWav);
    const playlist = Buffer.from(`#EXTM3U\n#EXT-X-TARGETDURATION:9\n#EXTINF:9,\n${join(audio, "private.wav")}\n#EXT-X-ENDLIST\n`);
    const concat = Buffer.from(`ffconcat version 1.0\nfile '${join(audio, "private.wav")}'\n`);
    for (const data of [Buffer.from("hello, not music at all"), playlist, concat, PNG]) {
      const id = await send(await saveRow(), data);
      await service.runSweep();
      expect(await row(id)).toMatchObject({ status: "failed", failureCode: "not_audio", fileUri: null, partUris: [] });
    }
    expect(stored()).toHaveLength(0);
    const { body } = await request(app.getHttpServer()).get("/library/uploads").set(as(OWNER)).expect(200);
    expect(body.usedSeconds).toBe(0);
  }, 30_000);

  it("needs the listener's confirmation and a file of their own", async () => {
    const trackId = await saveRow();
    expect((await start(trackId, shortFlac, { rightsConfirmed: false }).expect(400)).body.code).toBe("rights_not_confirmed");
    expect((await start(trackId, shortFlac, { sizeBytes: 0 }).expect(400)).body.code).toBe("file_empty");
    expect((await start(trackId, shortFlac, { sizeBytes: 201 * 1024 * 1024 }).expect(413)).body.code).toBe("file_too_large");
    expect((await start(trackId, shortFlac, { durationSeconds: 4 * 3600 }).expect(400)).body.code).toBe("too_long");
    await prisma.libraryTrack.create({
      data: { userId: OWNER, source: "remote", clientKey: `${TEST_PREFIX}remote`, title: "Catalog", remoteUrl: "/x" },
    });
    expect((await start(`${TEST_PREFIX}remote`, shortFlac).expect(400)).body.code).toBe("not_a_local_file");
  });

  it("holds the allowance: two devices at once, and a file longer than it said", async () => {
    process.env.PERSONAL_UPLOAD_HOURS = String(60 / 3600);
    const [a, b] = [await saveRow(), await saveRow()];
    const answers = await Promise.all([a, b].map((id) => start(id, shortFlac, { durationSeconds: 40 })));
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    const refused = answers.find((res) => res.status === 409)!;
    expect(refused.body).toMatchObject({ code: "over_limit", usedSeconds: 40, limitSeconds: 60 });

    const taken = answers.find((res) => res.status === 201)!.body.id;
    await request(app.getHttpServer()).delete(`/library/uploads/${taken}`).set(as(OWNER)).expect(204);
    // Says 2 seconds, is 55: fits in 60 alone, not beside the 40 below.
    await start(await saveRow(), shortFlac, { durationSeconds: 40 }).expect(201);
    const lying = await send(await saveRow(), songWav, { durationSeconds: 2 });
    await service.runSweep();
    expect(await row(lying)).toMatchObject({ status: "failed", failureCode: "over_limit", fileUri: null });
  }, 30_000);

  it("deletes the stored files when the copy or the library row is removed", async () => {
    const kept = await saveRow();
    const first = await send(kept, shortFlac);
    const gone = await saveRow();
    const second = await send(gone, shortFlac);
    await service.runSweep();
    expect(stored()).toHaveLength(2);

    await request(app.getHttpServer()).delete(`/library/uploads/${first}`).set(as(OWNER)).expect(204);
    await request(app.getHttpServer()).delete("/library/tracks/batch").set(as(OWNER)).send({ ids: [gone] }).expect(200);
    await service.runSweep();
    expect(stored()).toHaveLength(0);
    expect([await row(first), await row(second)]).toEqual([null, null]);
    expect(await prisma.libraryTrack.count({ where: { userId: OWNER, clientKey: kept } })).toBe(1);
  }, 30_000);

  it("keeps the row until storage really deleted the file, and drops abandoned uploads", async () => {
    const { body: upload } = await start(await saveRow(), shortFlac).expect(201);
    await sendPart(upload.id, 0, shortFlac).expect(200);
    await prisma.$executeRaw`UPDATE "PersonalUpload" SET "updatedAt" = now() - interval '25 hours' WHERE "id" = ${upload.id}`;
    const broken = jest.spyOn(storage, "deleteConfirmed").mockResolvedValue(false);
    await service.runSweep();
    expect(await row(upload.id)).toMatchObject({ libraryTrackId: null });
    broken.mockRestore();
    await service.runSweep();
    expect(await row(upload.id)).toBeNull();
    expect(stored()).toHaveLength(0);
  });

  it("takes back a song made for an upload that was never finished, and no other", async () => {
    const [made, older, found] = [await saveRow(), await saveRow(), await saveRow()];
    await start(made, shortFlac, { newTrack: true }).expect(201);
    await start(older, shortFlac).expect(201);
    await start(found, shortFlac, { newTrack: true }).expect(201);
    await prisma.libraryTrack.updateMany({ where: { userId: OWNER, clientKey: found }, data: { sourceFolder: "Music" } });
    await service.runSweep();
    expect(await prisma.libraryTrack.count({ where: { userId: OWNER, clientKey: made } })).toBe(1);

    await prisma.$executeRaw`UPDATE "PersonalUpload" SET "updatedAt" = now() - interval '25 hours' WHERE "userId" = ${OWNER}`;
    await service.runSweep();
    const left = await prisma.libraryTrack.findMany({
      where: { userId: OWNER, clientKey: { in: [made, older, found] } }, select: { clientKey: true },
    });
    expect(left.map((track) => track.clientKey).sort()).toEqual([older, found].sort());
    expect(await prisma.personalUpload.count({ where: { userId: OWNER } })).toBe(0);
  });

  it("tries again after a storage failure, then gives up and says so", async () => {
    const id = await send(await saveRow(), shortFlac);
    const broken = jest.spyOn(storage, "uploadFile").mockRejectedValue(new Error("storage is down"));
    await service.runSweep();
    expect(await row(id)).toMatchObject({ status: "processing", attempts: 1 });
    for (let i = 0; i < 2; i += 1) {
      await prisma.personalUpload.update({ where: { id }, data: { leaseUntil: null } });
      await service.runSweep();
    }
    broken.mockRestore();
    expect(await row(id)).toMatchObject({ status: "failed", failureCode: "processing_failed", partUris: [] });
  }, 30_000);

  describe("the artist's release of the same recording (#3180)", () => {
    const ARTIST = `${TEST_PREFIX}artist`;
    const TRACK = `${TEST_PREFIX}trk`;
    const MUSIC = "aevalsrc='0.3*sin(2*PI*(220+110*sin(0.7*t))*t)+0.2*sin(2*PI*(440+200*sin(1.3*t))*t)':d=40:s=44100";
    let music: Buffer;
    let releasedSound: string;

    beforeAll(async () => {
      music = sound("music.flac", [MUSIC]);
      // The artist's upload is another encoding of the same recording, a little quieter.
      sound("released.mp3", [MUSIC, "-filter:a", "volume=0.8", "-b:a", "128k"]);
      releasedSound = (await fingerprintAudio(join(audio, "released.mp3")))!;
      await prisma.user.create({ data: { id: ARTIST, email: `${ARTIST}@test.resonate` } });
      await prisma.artist.create({ data: { id: ARTIST, userId: ARTIST, displayName: "Zoé Lune", payoutAddress: `0x${"B".repeat(40)}` } });
      await prisma.release.create({
        data: {
          id: `${TEST_PREFIX}rel`, artistId: ARTIST, title: "Night LP", status: "ready", primaryArtist: "Zoé Lune",
          rightsRoute: "STANDARD_ESCROW",
          tracks: { create: { id: TRACK, position: 1, title: "Moonlight" } },
        },
      });
    }, 60_000);
    afterAll(async () => {
      await prisma.audioFingerprint.deleteMany({ where: { trackId: TRACK } });
      await prisma.track.deleteMany({ where: { id: TRACK } });
      await prisma.release.deleteMany({ where: { artistId: ARTIST } });
      await prisma.artist.deleteMany({ where: { id: ARTIST } });
      await prisma.user.deleteMany({ where: { id: ARTIST } });
    });
    afterEach(() => prisma.audioFingerprint.deleteMany({ where: { trackId: TRACK } }));

    const get = (path: string, userId = OWNER) => request(app.getHttpServer()).get(path).set(as(userId)).expect(200);
    const post = (path: string, body: object, userId = OWNER) =>
      request(app.getHttpServer()).post(path).set(as(userId)).send(body).expect(200);

    it("reads how a copy sounds with the same tool as the catalog", async () => {
      // This ffmpeg must be built with Chromaprint, as the backend image checks.
      expect(releasedSound.split(",").length).toBeGreaterThan(200);
      expect(await fingerprintAudio(join(audio, "nothing.mp3"))).toBeNull();
    });

    it("finds a file whose name says nothing, swaps it and gives it back, end to end", async () => {
      await prisma.audioFingerprint.create({
        data: { trackId: TRACK, fingerprint: releasedSound, fingerprintHash: TEST_PREFIX, duration: 40 },
      });
      const trackId = await saveRow();
      const id = await send(trackId, music, { durationSeconds: 40 });
      // One sweep prepares the copy and compares it.
      await service.runSweep();
      const ready = await row(id);
      expect(ready).toMatchObject({ status: "ready", soundMatchTrackId: TRACK });
      expect(ready!.fingerprint!.split(",").length).toBeGreaterThan(200);

      const { body: found } = await get("/library/tracks/catalog-matches");
      expect(found.matches).toMatchObject([{
        trackId, catalogTrackId: TRACK, confidence: "sure", reason: "sound", namesDiffer: true,
        title: "Moonlight", artist: "Zoé Lune", releaseTitle: "Night LP", own: { title: "My song" },
      }]);
      // Nobody else is told.
      expect((await get("/library/tracks/catalog-matches", OTHER)).body.matches).toEqual([]);

      await post("/library/tracks/catalog-swaps", { pairs: [{ trackId, catalogTrackId: TRACK }] });
      const { body: swapped } = await get("/library/tracks");
      // The file is still the listener's file, with its online copy: only marked.
      expect(swapped.find((track: { id: string }) => track.id === trackId)).toMatchObject({
        source: "local", onlineCopy: { status: "ready" }, replacedBy: { catalogTrackId: TRACK },
      });
      expect(swapped.find((track: { catalogTrackId: string }) => track.catalogTrackId === TRACK))
        .toMatchObject({ source: "remote", title: "Moonlight" });
      expect((await get(`/library/tracks/${trackId}`)).body).toMatchObject({ replacedBy: { catalogTrackId: TRACK } });
      expect((await get("/library/tracks/catalog-swaps")).body).toEqual({ swaps: [{ trackId, catalogTrackId: TRACK }] });
      expect((await get("/library/tracks/catalog-matches")).body.matches).toEqual([]);
      // The copy still plays for its owner: nothing was deleted.
      await get(`/library/uploads/${id}/link`);

      await post("/library/tracks/catalog-swaps/restore", { trackIds: [trackId] });
      const { body: restored } = await get("/library/tracks");
      expect(restored).toHaveLength(1);
      expect(restored[0]).toMatchObject({ id: trackId, source: "local", onlineCopy: { status: "ready" } });
      expect(restored[0].replacedBy).toBeUndefined();
    }, 30_000);

    it("gives older copies their fingerprint, and never tries twice a copy that has none", async () => {
      const trackId = await saveRow();
      const id = await send(trackId, music, { durationSeconds: 40 });
      await service.runSweep();
      await prisma.personalUpload.update({
        where: { id },
        data: { fingerprint: null, fingerprintedAt: null, soundMatchTrackId: null, soundCheckedAt: null, soundCheckedTo: null },
      });
      await prisma.audioFingerprint.create({
        data: { trackId: TRACK, fingerprint: releasedSound, fingerprintHash: TEST_PREFIX, duration: 40 },
      });
      await service.runSweep();
      expect(await row(id)).toMatchObject({ soundMatchTrackId: TRACK });

      await prisma.personalUpload.update({ where: { id }, data: { fingerprint: null, fingerprintedAt: null, soundMatchTrackId: null } });
      const silent = jest.spyOn(service as unknown as { fingerprint: () => Promise<string | null> }, "fingerprint").mockResolvedValue(null);
      await service.runSweep();
      await service.runSweep();
      expect(silent).toHaveBeenCalledTimes(1);
      silent.mockRestore();
      expect(await row(id)).toMatchObject({ status: "ready", fingerprint: null, soundMatchTrackId: null });
      expect((await row(id))!.fingerprintedAt).not.toBeNull();
    }, 30_000);

    it("goes on with the other copies when one cannot be read, and tries that one again a week later", async () => {
      const [broken, fine] = [await send(await saveRow(), music, { durationSeconds: 40 }), await send(await saveRow(), music, { durationSeconds: 40 })];
      await service.runSweep();
      await prisma.personalUpload.updateMany({
        where: { id: { in: [broken, fine] } },
        data: { fingerprint: null, fingerprintedAt: null, soundMatchTrackId: null, soundCheckedAt: null, soundCheckedTo: null },
      });
      await prisma.audioFingerprint.create({
        data: { trackId: TRACK, fingerprint: releasedSound, fingerprintHash: TEST_PREFIX, duration: 40 },
      });
      const brokenUri = (await row(broken))!.fileUri;
      const download = storage.download.bind(storage);
      const down = jest.spyOn(storage, "download").mockImplementation(async (uri: string) => {
        if (uri === brokenUri) throw new Error("storage refused this address");
        return download(uri);
      });
      await service.runSweep();
      // The readable copy got its sound and was compared, in the same sweep.
      expect(await row(fine)).toMatchObject({ soundMatchTrackId: TRACK });
      expect(await row(broken)).toMatchObject({ status: "ready", fingerprint: null, soundMatchTrackId: null });
      down.mockRestore();
      // Not on every sweep…
      await service.runSweep();
      expect((await row(broken))!.fingerprint).toBeNull();
      // …but again once a week has passed.
      await prisma.personalUpload.update({ where: { id: broken }, data: { fingerprintedAt: new Date(Date.now() - 8 * 24 * 60 * 60_000) } });
      await service.runSweep();
      expect(await row(broken)).toMatchObject({ soundMatchTrackId: TRACK });
    }, 60_000);
  });

  it("erasing the account deletes the files, later if storage is down", async () => {
    await send(await saveRow(), shortFlac);
    await service.runSweep();
    const [kept] = await prisma.libraryTrack.findMany({ where: { userId: OWNER } });
    await prisma.libraryCatalogLink.create({
      data: { userId: OWNER, libraryTrackId: kept!.id, catalogTrackId: "a-release", status: "swapped" },
    });
    await app.get(LibraryArtistPictureService).set(OWNER, "Jay-Z", Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64",
    ), "image/png");
    expect(stored()).toHaveLength(2);
    const erasure = new PersonalDataErasureService(
      new PersonalDataResolverService(), new AnalyticsGovernanceService(), new AccountClosureService(),
      undefined, undefined, storage,
    );
    const broken = jest.spyOn(storage, "deleteConfirmed").mockResolvedValue(false);
    erasedId = (await erasure.eraseAccount(OWNER)).newUserId;
    expect(await prisma.personalUpload.findMany({ where: { userId: erasedId } })).toMatchObject([{ libraryTrackId: null }]);
    broken.mockRestore();
    await service.runSweep();
    expect(stored()).toHaveLength(0);
    expect(await prisma.personalUpload.count({ where: { userId: { in: [OWNER, erasedId] } } })).toBe(0);
    expect(await prisma.libraryCatalogLink.count({ where: { userId: { in: [OWNER, erasedId] } } })).toBe(0);
  }, 30_000);
});
