/**
 * Erasing an account removes what the person wrote and recorded for their
 * tracks (#2794, #2795): the track notes, the intro rows, and the stored
 * intro audio, while another person's intro stays. The artist picture they
 * uploaded (#3031) goes too.
 */
import { prisma } from "../db/prisma";
import { AnalyticsGovernanceService } from "../modules/analytics/analytics_governance.service";
import { PersonalDataResolverService } from "../modules/identity/personal_data_resolver.service";
import { AccountClosureService } from "../modules/privacy/account_closure.service";
import { PersonalDataErasureService } from "../modules/privacy/personal_data_erasure.service";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `introerase_${Date.now()}_`;
const PERSON = `${TEST_PREFIX}person`;
const OTHER = `${TEST_PREFIX}other`;
const storage = new LocalStorageProvider();

const service = new PersonalDataErasureService(
  new PersonalDataResolverService(),
  new AnalyticsGovernanceService(),
  new AccountClosureService(),
  undefined,
  undefined,
  storage,
);

let personUri = "";
let otherUri = "";
let pictureUri = "";
let feedbackUri = "";
let erasedId = "";

async function seedTrack(owner: string, tag: string, uri: string) {
  await prisma.artist.create({ data: { id: `${TEST_PREFIX}artist_${tag}`, userId: owner, displayName: `Artist ${tag}` } });
  await prisma.release.create({
    data: { id: `${TEST_PREFIX}release_${tag}`, artistId: `${TEST_PREFIX}artist_${tag}`, title: "R", status: "published" },
  });
  const trackId = `${TEST_PREFIX}track_${tag}`;
  await prisma.track.create({ data: { id: trackId, releaseId: `${TEST_PREFIX}release_${tag}`, title: "T" } });
  await prisma.trackArtistNote.create({ data: { trackId, text: "My words.", authorUserId: owner } });
  await prisma.trackArtistIntro.create({
    data: {
      trackId,
      uri,
      storageProvider: "local",
      mimeType: "audio/mpeg",
      durationMs: 8000,
      bytes: 4,
      authorUserId: owner,
      ownVoiceAttestedAt: new Date(),
      ownVoiceAttestation: "own-voice/v1",
    },
  });
}

beforeAll(async () => {
  await prisma.user.createMany({ data: [PERSON, OTHER].map((id) => ({ id, email: `${id}@test.resonate` })) });
  personUri = (await storage.upload(Buffer.from("ID3a"), `${TEST_PREFIX}a.mp3`, "audio/mpeg")).uri;
  otherUri = (await storage.upload(Buffer.from("ID3b"), `${TEST_PREFIX}b.mp3`, "audio/mpeg")).uri;
  await seedTrack(PERSON, "a", personUri);
  await seedTrack(OTHER, "b", otherUri);
  pictureUri = (await storage.upload(Buffer.from("jpg"), `${TEST_PREFIX}face.jpg`, "image/jpeg")).uri;
  await prisma.artist.update({
    where: { id: `${TEST_PREFIX}artist_a` },
    data: { imageUrl: `/artists/${TEST_PREFIX}artist_a/image?v=1`, imageStorageUri: pictureUri, imageMimeType: "image/jpeg" },
  });
  feedbackUri = (await storage.upload(Buffer.from("png"), `${TEST_PREFIX}shot.png`, "image/png")).uri;
  await prisma.supportRequest.create({
    data: {
      userId: PERSON, kind: "feedback", topic: "other", message: "", feeling: "broken", page: "/",
      screenshotUri: feedbackUri, screenshotMimeType: "image/png",
    },
  });
  await prisma.artist.update({
    where: { id: `${TEST_PREFIX}artist_b` },
    data: { imageUrl: "https://example.test/b.jpg" },
  });
});

afterAll(async () => {
  await storage.delete(otherUri).catch(() => undefined);
  await storage.delete(personUri).catch(() => undefined);
  await prisma.trackArtistIntro.deleteMany({ where: { trackId: { startsWith: TEST_PREFIX } } });
  await prisma.trackArtistNote.deleteMany({ where: { trackId: { startsWith: TEST_PREFIX } } });
  await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.release.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.artist.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.user.deleteMany({ where: { id: { in: [PERSON, OTHER, erasedId].filter(Boolean) } } });
});

it("deletes the person's notes, intros and intro audio, and nobody else's", async () => {
  const summary = await service.eraseAccount(PERSON);
  erasedId = summary.newUserId;
  expect(summary.status).toBe("erased");

  expect(await prisma.trackArtistNote.count({ where: { trackId: `${TEST_PREFIX}track_a` } })).toBe(0);
  expect(await prisma.trackArtistIntro.count({ where: { trackId: `${TEST_PREFIX}track_a` } })).toBe(0);
  expect(await storage.download(personUri)).toBeNull();

  // Feedback and the picture added to it (#3034).
  expect(await prisma.supportRequest.count({ where: { screenshotUri: feedbackUri } })).toBe(0);
  expect(await storage.download(feedbackUri)).toBeNull();

  expect(await storage.download(pictureUri)).toBeNull();
  expect(await prisma.artist.findUnique({ where: { id: `${TEST_PREFIX}artist_a` } })).toMatchObject({
    imageUrl: null, imageStorageUri: null, imageMimeType: null,
  });
  expect((await prisma.artist.findUnique({ where: { id: `${TEST_PREFIX}artist_b` } }))?.imageUrl).toBe("https://example.test/b.jpg");

  expect(await prisma.trackArtistNote.count({ where: { trackId: `${TEST_PREFIX}track_b` } })).toBe(1);
  expect(await prisma.trackArtistIntro.count({ where: { trackId: `${TEST_PREFIX}track_b` } })).toBe(1);
  expect(await storage.download(otherUri)).not.toBeNull();
});
