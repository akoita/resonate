/**
 * Artist notes (#2794) against real Postgres: only the people who manage the
 * release write them, About this track shows an active note labelled as the
 * artist's, and an operator takedown hides it at once.
 */
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { EncryptionService } from "../modules/encryption/encryption.service";
import { AesEncryptionProvider } from "../modules/encryption/providers/aes_encryption_provider";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `trknote_${Date.now()}_`;
const OWNER = `${TEST_PREFIX}owner`;
const OTHER = `${TEST_PREFIX}other`;
const OPERATOR = `${TEST_PREFIX}operator`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const TRACK = `${TEST_PREFIX}track`;
const OTHER_RELEASE = `${TEST_PREFIX}release2`;
const OTHER_TRACK = `${TEST_PREFIX}track2`;

let catalog: CatalogService;

beforeAll(async () => {
  const configService = new ConfigService({
    ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET || "test-encryption-secret-for-integration",
  });
  const encryption = new EncryptionService(new AesEncryptionProvider(configService) as any, configService);
  catalog = new CatalogService(new EventBus(), encryption as any, new LocalStorageProvider(), new UploadRightsRoutingService());

  await prisma.user.createMany({
    data: [OWNER, OTHER, OPERATOR].map((id) => ({ id, email: `${id}@test.resonate` })),
  });
  await prisma.artist.create({ data: { id: ARTIST, userId: OWNER, displayName: "Ama" } });
  await prisma.release.createMany({
    data: [
      { id: RELEASE, artistId: ARTIST, title: "Tides", status: "published", primaryArtist: "Ama" },
      { id: OTHER_RELEASE, artistId: ARTIST, title: "Other", status: "published", primaryArtist: "Ama" },
    ],
  });
  await prisma.track.createMany({
    data: [
      { id: TRACK, releaseId: RELEASE, title: "Night Swim" },
      { id: OTHER_TRACK, releaseId: OTHER_RELEASE, title: "Elsewhere" },
    ],
  });
});

afterAll(async () => {
  await prisma.trackArtistNote.deleteMany({ where: { trackId: { startsWith: TEST_PREFIX } } });
  await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.release.deleteMany({ where: { id: { in: [RELEASE, OTHER_RELEASE] } } });
  await prisma.artist.deleteMany({ where: { id: ARTIST } });
  await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
});

describe("artist notes (#2794)", () => {
  it("refuses anyone who does not manage the release", async () => {
    await expect(catalog.setTrackArtistNote(RELEASE, TRACK, OTHER, { text: "Hi" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(catalog.deleteTrackArtistNote(RELEASE, TRACK, OTHER)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await prisma.trackArtistNote.count({ where: { trackId: TRACK } })).toBe(0);
  });

  it("refuses a track of another release and an invalid note", async () => {
    await expect(catalog.setTrackArtistNote(RELEASE, OTHER_TRACK, OWNER, { text: "Hi" })).rejects.toBeInstanceOf(NotFoundException);
    await expect(catalog.setTrackArtistNote(RELEASE, TRACK, OWNER, { text: "See www.example.test" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("lets the owner write a note that About this track shows as the artist's", async () => {
    const saved = await catalog.setTrackArtistNote(RELEASE, TRACK, OWNER, { text: "  Recorded in one take.  " });
    expect(saved).toMatchObject({ text: "Recorded in one take.", status: "active" });
    const about = await catalog.getTrackAbout(TRACK);
    expect(about!.trackNote).toEqual({ value: { name: "Ama", text: "Recorded in one take." }, source: "artist_note" });
    const owned = await catalog.getReleaseForUser(RELEASE, OWNER);
    const track = (owned as any).tracks.find((t: { id: string }) => t.id === TRACK);
    expect(track.artistNote).toMatchObject({ text: "Recorded in one take.", status: "active" });
  });

  it("hides the note everywhere after an operator takes it down, until the artist writes a new one", async () => {
    expect(await catalog.removeTrackArtistNoteByOperator(TRACK, OPERATOR)).toEqual({ removed: true });
    expect(await catalog.removeTrackArtistNoteByOperator(TRACK, OPERATOR)).toEqual({ removed: false });
    expect((await catalog.getTrackAbout(TRACK))!.trackNote.value).toBeNull();
    const row = await prisma.trackArtistNote.findUnique({ where: { trackId: TRACK } });
    expect(row).toMatchObject({ status: "removed", removedByUserId: OPERATOR });

    await catalog.setTrackArtistNote(RELEASE, TRACK, OWNER, { text: "A new note.", assisted: true });
    const rewritten = await prisma.trackArtistNote.findUnique({ where: { trackId: TRACK } });
    expect(rewritten).toMatchObject({ status: "active", removedAt: null, removedByUserId: null, assisted: true });
    expect((await catalog.getTrackAbout(TRACK))!.trackNote.value?.text).toBe("A new note.");
  });

  it("lets the owner remove the note", async () => {
    expect(await catalog.deleteTrackArtistNote(RELEASE, TRACK, OWNER)).toEqual({ removed: true });
    expect(await catalog.deleteTrackArtistNote(RELEASE, TRACK, OWNER)).toEqual({ removed: false });
    expect((await catalog.getTrackAbout(TRACK))!.trackNote.value).toBeNull();
  });
});
