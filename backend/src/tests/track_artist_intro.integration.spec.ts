/**
 * Artist-recorded intros (#2795) against real Postgres, a real
 * LocalStorageProvider and real ffmpeg: only the people who manage the release
 * save one, the own-voice confirmation is required, the duration is measured
 * on the decoded audio, listeners hear only an active intro of a playable
 * track, and an operator takedown stops it at once.
 *
 * ffmpeg availability follows punchline-clip.integration.spec.ts: the checks
 * that fail before any ffmpeg work run always; the transcoding cases run where
 * ffmpeg is installed (CI installs it for the integration job).
 */
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { TrackArtistIntroService } from "../modules/catalog/track_artist_intro.service";
import { EncryptionService } from "../modules/encryption/encryption.service";
import { AesEncryptionProvider } from "../modules/encryption/providers/aes_encryption_provider";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `trkintro_${Date.now()}_`;
const OWNER = `${TEST_PREFIX}owner`;
const OTHER = `${TEST_PREFIX}other`;
const OPERATOR = `${TEST_PREFIX}operator`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const DRAFT_RELEASE = `${TEST_PREFIX}draft`;
const TRACK = `${TEST_PREFIX}track`;
const DRAFT_TRACK = `${TEST_PREFIX}drafttrack`;

const ffmpegAvailable = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** A tone of the given length, encoded as a browser recorder would (Ogg/Opus). */
function tone(seconds: number): Buffer {
  const dir = mkdtempSync(join(tmpdir(), "intro-fixture-"));
  const out = join(dir, "tone.ogg");
  try {
    execFileSync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=220:duration=${seconds}`, "-c:a", "libopus", out],
      { stdio: "ignore" },
    );
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const upload = (buffer: Buffer, mimetype = "audio/ogg") => ({ buffer, mimetype, size: buffer.length });

let intros: TrackArtistIntroService;
let catalog: CatalogService;
const storage = new LocalStorageProvider();

beforeAll(async () => {
  const configService = new ConfigService({
    ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET || "test-encryption-secret-for-integration",
  });
  const encryption = new EncryptionService(new AesEncryptionProvider(configService) as any, configService);
  catalog = new CatalogService(new EventBus(), encryption as any, storage, new UploadRightsRoutingService());
  intros = new TrackArtistIntroService(storage, catalog);

  await prisma.user.createMany({ data: [OWNER, OTHER, OPERATOR].map((id) => ({ id, email: `${id}@test.resonate` })) });
  await prisma.artist.create({ data: { id: ARTIST, userId: OWNER, displayName: "Ama" } });
  await prisma.release.createMany({
    data: [
      { id: RELEASE, artistId: ARTIST, title: "Tides", status: "published", primaryArtist: "Ama" },
      { id: DRAFT_RELEASE, artistId: ARTIST, title: "Draft", status: "draft", primaryArtist: "Ama" },
    ],
  });
  await prisma.track.createMany({
    data: [
      { id: TRACK, releaseId: RELEASE, title: "Night Swim" },
      { id: DRAFT_TRACK, releaseId: DRAFT_RELEASE, title: "Unreleased" },
    ],
  });
});

afterAll(async () => {
  const rows = await prisma.trackArtistIntro.findMany({ where: { trackId: { startsWith: TEST_PREFIX } }, select: { uri: true } });
  for (const row of rows) await storage.delete(row.uri).catch(() => undefined);
  await prisma.trackArtistIntro.deleteMany({ where: { trackId: { startsWith: TEST_PREFIX } } });
  await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.release.deleteMany({ where: { id: { in: [RELEASE, DRAFT_RELEASE] } } });
  await prisma.artist.deleteMany({ where: { id: ARTIST } });
  await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
});

describe("checks before any audio work (#2795)", () => {
  const fake = upload(Buffer.from("not audio"));

  it("refuses anyone who does not manage the release, before looking at the file", async () => {
    await expect(intros.setIntro(RELEASE, TRACK, OTHER, fake, "true")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(intros.deleteIntro(RELEASE, TRACK, OTHER)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a track of another release", async () => {
    await expect(intros.setIntro(RELEASE, DRAFT_TRACK, OWNER, fake, "true")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("requires the own-voice confirmation, a file and an audio type", async () => {
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, fake, undefined)).rejects.toThrow(/own voice/);
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, fake, "false")).rejects.toThrow(/own voice/);
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, undefined, "true")).rejects.toThrow(/recording or an audio file/);
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, upload(Buffer.from("x"), "image/png"), "true")).rejects.toThrow(/audio recording/);
    expect(await prisma.trackArtistIntro.count({ where: { trackId: TRACK } })).toBe(0);
  });
});

(ffmpegAvailable ? describe : describe.skip)("saving and playing an intro (#2795, real ffmpeg)", () => {
  it("refuses a file that is not audio", async () => {
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, upload(Buffer.from("not audio")), "true")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses intros that are too short or too long, measured from the audio", async () => {
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, upload(tone(2)), "true")).rejects.toThrow(/too short/);
    await expect(intros.setIntro(RELEASE, TRACK, OWNER, upload(tone(24)), "true")).rejects.toThrow(/too long/);
  });

  it("saves a transcoded intro with its confirmation, and listeners hear it", async () => {
    const saved = await intros.setIntro(RELEASE, TRACK, OWNER, upload(tone(8), "audio/webm;codecs=opus"), true);
    expect(saved.status).toBe("active");
    expect(saved.durationMs).toBeGreaterThanOrEqual(7_500);
    expect(saved.durationMs).toBeLessThanOrEqual(8_500);
    const row = await prisma.trackArtistIntro.findUnique({ where: { trackId: TRACK } });
    expect(row).toMatchObject({ mimeType: "audio/mpeg", ownVoiceAttestation: "own-voice/v1", authorUserId: OWNER });
    const audio = await intros.getPublicAudio(TRACK);
    expect(audio).not.toBeNull();
    // An MP3 frame sync or ID3 header: the stored file is our own encode.
    expect(audio![0] === 0xff || audio!.subarray(0, 3).toString() === "ID3").toBe(true);
    expect(await intros.getOwnerAudio(RELEASE, TRACK, OWNER)).not.toBeNull();
    await expect(intros.getOwnerAudio(RELEASE, TRACK, OTHER)).rejects.toBeInstanceOf(ForbiddenException);
    // The public track says how long the intro is, so the AI DJ knows to play it (#2796).
    expect((await catalog.getTrack(TRACK))?.introDurationMs).toBe(saved.durationMs);
  });

  it("replacing an intro deletes the old audio", async () => {
    const before = (await prisma.trackArtistIntro.findUnique({ where: { trackId: TRACK } }))!.uri;
    await intros.setIntro(RELEASE, TRACK, OWNER, upload(tone(6)), "true");
    const after = (await prisma.trackArtistIntro.findUnique({ where: { trackId: TRACK } }))!.uri;
    expect(after).not.toBe(before);
    expect(await storage.download(before)).toBeNull();
  });

  it("stops playing at once after an operator takedown, but the artist can still hear it", async () => {
    expect(await intros.removeByOperator(TRACK)).toEqual({ removed: true });
    expect(await intros.removeByOperator(TRACK)).toEqual({ removed: false });
    expect(await intros.getPublicAudio(TRACK)).toBeNull();
    expect(await intros.getOwnerAudio(RELEASE, TRACK, OWNER)).not.toBeNull();
    expect((await catalog.getTrack(TRACK))?.introDurationMs).toBeNull();
  });

  it("never serves an intro of a track that is not published", async () => {
    await intros.setIntro(DRAFT_RELEASE, DRAFT_TRACK, OWNER, upload(tone(6)), "true");
    expect(await intros.getPublicAudio(DRAFT_TRACK)).toBeNull();
  });

  it("lets the artist remove the intro and its audio", async () => {
    const uri = (await prisma.trackArtistIntro.findUnique({ where: { trackId: TRACK } }))!.uri;
    expect(await intros.deleteIntro(RELEASE, TRACK, OWNER)).toEqual({ removed: true });
    expect(await intros.deleteIntro(RELEASE, TRACK, OWNER)).toEqual({ removed: false });
    expect(await storage.download(uri)).toBeNull();
  });
});
