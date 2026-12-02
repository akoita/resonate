/**
 * Catalog counts for "Artists inside the DJ" on the AI DJ quality dashboard
 * (#2799), against real Postgres: only playable tracks count, only active
 * notes and intros count, and assisted notes are told apart from hand-written.
 */
import { prisma } from "../db/prisma";
import { ArtistVoiceCatalogSource } from "../modules/analytics/analytics_artist_voice";

const TEST_PREFIX = `artvoice_${Date.now()}_`;
const OWNER = `${TEST_PREFIX}owner`;
const ARTIST = `${TEST_PREFIX}artist`;
const RELEASE = `${TEST_PREFIX}release`;
const DRAFT = `${TEST_PREFIX}draft`;
const id = (name: string) => `${TEST_PREFIX}${name}`;

const intro = (trackId: string, status = "active") => ({
  trackId,
  uri: `local://${trackId}.mp3`,
  storageProvider: "local",
  mimeType: "audio/mpeg",
  durationMs: 8_000,
  bytes: 1_000,
  authorUserId: OWNER,
  ownVoiceAttestedAt: new Date(),
  ownVoiceAttestation: "own-voice-v1",
  status,
});

beforeAll(async () => {
  await prisma.user.create({ data: { id: OWNER, email: `${OWNER}@test.resonate` } });
  await prisma.artist.create({ data: { id: ARTIST, userId: OWNER, displayName: "Ama" } });
  await prisma.release.createMany({
    data: [
      { id: RELEASE, artistId: ARTIST, title: "Tides", status: "published", primaryArtist: "Ama" },
      { id: DRAFT, artistId: ARTIST, title: "Draft", status: "draft", primaryArtist: "Ama" },
    ],
  });
  const playable = { releaseId: RELEASE, processingStatus: "complete", contentStatus: "clean" };
  await prisma.track.createMany({
    data: [
      { id: id("assisted"), title: "Assisted note and intro", ...playable },
      { id: id("byhand"), title: "Hand-written note", ...playable },
      { id: id("removed"), title: "Removed note and intro", ...playable },
      { id: id("plain"), title: "Nothing yet", ...playable },
      { id: id("quarantined"), title: "Quarantined", ...playable, contentStatus: "quarantined" },
      { id: id("processing"), title: "Still processing", ...playable, processingStatus: "processing" },
      { id: id("unreleased"), title: "Draft release", ...playable, releaseId: DRAFT },
    ],
  });
  await prisma.trackArtistNote.createMany({
    data: [
      { trackId: id("assisted"), text: "A warm track.", authorUserId: OWNER, assisted: true },
      { trackId: id("byhand"), text: "Written by me.", authorUserId: OWNER },
      { trackId: id("removed"), text: "Taken down.", authorUserId: OWNER, status: "removed", removedAt: new Date() },
      { trackId: id("quarantined"), text: "Not playable.", authorUserId: OWNER },
      { trackId: id("unreleased"), text: "Not out yet.", authorUserId: OWNER, assisted: true },
    ],
  });
  await prisma.trackArtistIntro.createMany({
    data: [intro(id("assisted")), intro(id("removed"), "removed"), intro(id("processing"))],
  });
});

afterAll(async () => {
  await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  await prisma.release.deleteMany({ where: { id: { in: [RELEASE, DRAFT] } } });
  await prisma.artist.deleteMany({ where: { id: ARTIST } });
  await prisma.user.deleteMany({ where: { id: OWNER } });
});

describe("ArtistVoiceCatalogSource (#2799)", () => {
  it("counts active notes and intros on playable tracks only", async () => {
    const counts = await new ArtistVoiceCatalogSource().getCounts({ artistId: ARTIST });
    expect(counts).toEqual({ playableTracks: 4, withNote: 2, withIntro: 1, notesAssisted: 1, notesByHand: 1 });
  });

  it("counts across the catalog without an artist", async () => {
    const counts = await new ArtistVoiceCatalogSource().getCounts();
    expect(counts.playableTracks).toBeGreaterThanOrEqual(4);
    expect(counts.notesAssisted + counts.notesByHand).toBe(counts.withNote);
  });
});
