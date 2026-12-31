/**
 * Song clearance before reuse rights are sold (#3009), against real Postgres:
 * reading stored composition details per track and per stem, a published
 * remix checked through its source, and the seams that sell refusing.
 */
import { prisma } from "../db/prisma";
import {
  checkCompositionClearance,
  checkCompositionClearanceForStem,
} from "../modules/composition/composition-clearance";

const P = `clear_${Date.now()}_`;
const userId = `${P}user`;
const artistId = `${P}artist`;
const releaseId = `${P}rel`;
const remixReleaseId = `${P}remixrel`;
const cleared = `${P}cleared`;
const notAgreed = `${P}notagreed`;
const cover = `${P}cover`;
const bare = `${P}bare`;
const remixTrack = `${P}remixtrk`;
const remixProjectId = `${P}remixproj`;

describe("composition clearance against stored details (#3009)", () => {
  const previous = process.env.COMPOSITION_CLEARANCE_MODE;

  beforeAll(async () => {
    process.env.COMPOSITION_CLEARANCE_MODE = "required";
    await prisma.user.create({ data: { id: userId, email: `${userId}@test.resonate` } });
    await prisma.artist.create({ data: { id: artistId, userId, displayName: `${P}Artist` } });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: "Songs",
        status: "published",
        tracks: {
          create: [cleared, notAgreed, cover, bare].map((id, i) => ({ id, title: id, position: i + 1 })),
        },
      },
    });
    await prisma.trackComposition.createMany({
      data: [
        { trackId: cleared, artistId, selfPublished: true, reuseAuthorized: true, writers: [{ name: "Ada", role: "composer" }] },
        { trackId: notAgreed, artistId, selfPublished: true, reuseAuthorized: false, writers: [{ name: "Ada", role: "composer" }] },
        { trackId: cover, artistId, coverOrSamples: true, reuseAuthorized: false, writers: [{ name: "Ada", role: "composer" }] },
      ],
    });
    for (const trackId of [cleared, bare]) {
      await prisma.stem.create({
        data: { id: `${trackId}_stem`, trackId, type: "original", uri: `mock://${trackId}`, mimeType: "audio/mpeg", isCurrent: true },
      });
    }
    await prisma.release.create({
      data: {
        id: remixReleaseId,
        artistId,
        title: "Remix",
        status: "published",
        tracks: { create: [{ id: remixTrack, title: "Remix", position: 1 }] },
      },
    });
    await prisma.stem.create({
      data: { id: `${remixTrack}_stem`, trackId: remixTrack, type: "master", uri: `mock://${remixTrack}`, mimeType: "audio/mpeg", isCurrent: true },
    });
    await prisma.remixProject.create({
      data: {
        id: remixProjectId,
        creatorUserId: userId,
        sourceTrackId: cleared,
        title: "Remix",
        status: "published",
        policyVersion: "test",
        publishedReleaseId: remixReleaseId,
      },
    });
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.COMPOSITION_CLEARANCE_MODE;
    else process.env.COMPOSITION_CLEARANCE_MODE = previous;
    await prisma.remixProject.deleteMany({ where: { id: remixProjectId } });
    await prisma.stem.deleteMany({ where: { trackId: { startsWith: P } } });
    await prisma.trackComposition.deleteMany({ where: { trackId: { startsWith: P } } });
    await prisma.track.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.release.deleteMany({ where: { id: { in: [releaseId, remixReleaseId] } } });
    await prisma.artist.deleteMany({ where: { id: artistId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("clears a track whose owners agreed, and refuses the others with their reason", async () => {
    await expect(checkCompositionClearance([cleared])).resolves.toEqual({ cleared: true });
    await expect(checkCompositionClearance([notAgreed])).resolves.toMatchObject({ code: "composition_reuse_not_authorized" });
    await expect(checkCompositionClearance([cover])).resolves.toMatchObject({ code: "composition_cover_or_samples" });
    await expect(checkCompositionClearance([bare])).resolves.toMatchObject({ code: "composition_details_required" });
  });

  it("needs every track of a mashup to be cleared", async () => {
    await expect(checkCompositionClearance([cleared, bare])).resolves.toMatchObject({ cleared: false });
  });

  it("checks a stem through its own track", async () => {
    await expect(checkCompositionClearanceForStem(`${cleared}_stem`)).resolves.toEqual({ cleared: true });
    await expect(checkCompositionClearanceForStem(`${bare}_stem`)).resolves.toMatchObject({ cleared: false });
  });

  it("checks a published remix through its source track", async () => {
    await expect(checkCompositionClearanceForStem(`${remixTrack}_stem`)).resolves.toEqual({ cleared: true });
  });

  it("lets everything through when the deployment has not turned it on", async () => {
    process.env.COMPOSITION_CLEARANCE_MODE = "off";
    try {
      await expect(checkCompositionClearance([bare])).resolves.toEqual({ cleared: true });
    } finally {
      process.env.COMPOSITION_CLEARANCE_MODE = "required";
    }
  });
});
