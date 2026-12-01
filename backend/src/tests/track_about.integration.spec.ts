/**
 * "About this track" (#2771) against real Postgres: grounded facts, the pick
 * note only for its own listener, a live show, and hidden tracks stay hidden.
 */
import { ConfigService } from "@nestjs/config";
import { prisma } from "../db/prisma";
import { CatalogService } from "../modules/catalog/catalog.service";
import { EncryptionService } from "../modules/encryption/encryption.service";
import { AesEncryptionProvider } from "../modules/encryption/providers/aes_encryption_provider";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `trkabout_${Date.now()}_`;
const OWNER = `${TEST_PREFIX}owner`;
const LISTENER = `${TEST_PREFIX}listener`;
const OTHER = `${TEST_PREFIX}other`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const TRACK = `${TEST_PREFIX}track`;
const HIDDEN_TRACK = `${TEST_PREFIX}hidden`;
const SESSION = `${TEST_PREFIX}session`;
const LICENSE = `${TEST_PREFIX}license`;

let catalog: CatalogService;

beforeAll(async () => {
  const configService = new ConfigService({
    ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET || "test-encryption-secret-for-integration",
  });
  const encryption = new EncryptionService(new AesEncryptionProvider(configService) as any, configService);
  catalog = new CatalogService(new EventBus(), encryption as any, new LocalStorageProvider(), new UploadRightsRoutingService());

  await prisma.user.createMany({
    data: [OWNER, LISTENER, OTHER].map((id) => ({ id, email: `${id}@test.resonate` })),
  });
  await prisma.artist.create({
    data: { id: ARTIST, userId: OWNER, displayName: "Ama", summary: "Ama makes warm late-night music." },
  });
  await prisma.release.create({
    data: {
      id: RELEASE,
      artistId: ARTIST,
      title: "Tides",
      status: "published",
      primaryArtist: "Ama",
      genre: "Afrobeat",
      label: "Blue Room",
      releaseDate: new Date("2024-05-03T00:00:00Z"),
    },
  });
  await prisma.releaseArtistCredit.create({
    data: { releaseId: RELEASE, artistId: ARTIST, role: "primary", displayName: "Ama" },
  });
  await prisma.track.create({
    data: {
      id: TRACK,
      releaseId: RELEASE,
      title: "Night Swim",
      aiDisclosureLevel: "NONE",
      stems: {
        create: {
          type: "original",
          uri: `local://${TEST_PREFIX}original`,
          audioFeatures: {
            schemaVersion: "stem-audio-features/v1",
            extractor: { name: "librosa", version: "0.10" },
            tempoBpm: 118.4,
            tempoConfidence: 0.8,
            key: { tonic: "A", mode: "minor", confidence: 0.4 },
            energyRms: 0.15,
            onsetDensity: 4,
          },
        },
      },
    },
  });
  await prisma.track.create({
    data: { id: HIDDEN_TRACK, releaseId: RELEASE, title: "Hidden", position: 2, rightsRoute: "BLOCKED" },
  });
  await prisma.session.create({ data: { id: SESSION, userId: LISTENER, budgetCapUsd: 0 } });
  await prisma.license.create({
    data: { id: LICENSE, sessionId: SESSION, trackId: TRACK, type: "personal", priceUsd: 0, durationSeconds: 0 },
  });
  await prisma.agentPickNote.create({
    data: { licenseId: LICENSE, userId: LISTENER, explanation: ["Matches your Afrobeat mix."], curatedBy: "rules" },
  });
  // Not pledge-open (no authority, no escrow): never advertised.
  await prisma.showCampaign.create({
    data: {
      slug: `${TEST_PREFIX}draftish`,
      artistId: ARTIST,
      artistDisplayName: "Ama",
      title: "Not open",
      city: "Accra",
      country: "GH",
      deadline: new Date("2099-01-01T00:00:00Z"),
      goalAmountUnits: "1000000",
      chainId: 31337,
      status: "active",
    },
  });
  await prisma.showCampaign.create({
    data: {
      slug: `${TEST_PREFIX}show`,
      artistId: ARTIST,
      artistDisplayName: "Ama",
      title: "Ama live",
      city: "Lagos",
      country: "NG",
      deadline: new Date("2099-01-01T00:00:00Z"),
      goalAmountUnits: "1000000",
      chainId: 31337,
      status: "active",
      artistAuthorityStatus: "artist_authorized",
      contractAddress: "0x0000000000000000000000000000000000000001",
      contractCampaignId: `${TEST_PREFIX}c1`,
    },
  });
});

afterAll(async () => {
  await prisma.showCampaign.deleteMany({ where: { slug: { startsWith: TEST_PREFIX } } });
  await prisma.agentPickNote.deleteMany({ where: { userId: LISTENER } });
  await prisma.license.deleteMany({ where: { id: LICENSE } });
  await prisma.session.deleteMany({ where: { id: SESSION } });
  await prisma.stem.deleteMany({ where: { trackId: { startsWith: TEST_PREFIX } } });
  await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.releaseArtistCredit.deleteMany({ where: { releaseId: RELEASE } });
  await prisma.release.deleteMany({ where: { id: RELEASE } });
  await prisma.artist.deleteMany({ where: { id: ARTIST } });
  await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
});

describe("CatalogService.getTrackAbout (#2771)", () => {
  it("returns grounded facts with their sources", async () => {
    const about = await catalog.getTrackAbout(TRACK);
    expect(about).not.toBeNull();
    expect(about!.title).toEqual({ value: "Night Swim", source: "release" });
    expect(about!.artists.value).toEqual([{ name: "Ama", artistId: ARTIST, role: "primary" }]);
    expect(about!.year.value).toBe(2024);
    expect(about!.genre.value).toBe("Afrobeat");
    expect(about!.label.value).toBe("Blue Room");
    expect(about!.tempoBpm).toEqual({ value: 118, source: "measurement" });
    expect(about!.key.value).toBe("A minor");
    expect(about!.energy.value).toBe("medium");
    expect(about!.aiDisclosure.value).toBe("NONE");
    expect(about!.artistNote.value?.text).toBe("Ama makes warm late-night music.");
    expect(about!.show.value).toEqual({ id: expect.any(String), slug: `${TEST_PREFIX}show`, title: "Ama live", city: "Lagos", country: "NG" });
  });

  it("shows the pick note only to the listener it was recorded for", async () => {
    expect((await catalog.getTrackAbout(TRACK))!.pick.value).toBeNull();
    expect((await catalog.getTrackAbout(TRACK, { userId: OTHER, sessionId: SESSION }))!.pick.value).toBeNull();
    // Without the session it was picked in, the panel does not claim a DJ pick.
    expect((await catalog.getTrackAbout(TRACK, { userId: LISTENER }))!.pick.value).toBeNull();
    const own = await catalog.getTrackAbout(TRACK, { userId: LISTENER, sessionId: SESSION });
    expect(own!.pick.value).toEqual({ reasons: ["Matches your Afrobeat mix."], curatedBy: "rules" });
    const otherSession = await catalog.getTrackAbout(TRACK, { userId: LISTENER, sessionId: `${TEST_PREFIX}nope` });
    expect(otherSession!.pick.value).toBeNull();
  });

  it("returns null for a missing or hidden track", async () => {
    expect(await catalog.getTrackAbout(`${TEST_PREFIX}missing`)).toBeNull();
    expect(await catalog.getTrackAbout(HIDDEN_TRACK)).toBeNull();
  });
});
