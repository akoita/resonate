import { ForbiddenException } from "@nestjs/common";
import { prisma } from "../db/prisma";
import { CommunityEligibilityService } from "../modules/community/community_eligibility.service";
import { CommunityModerationAssistService } from "../modules/community/community_moderation_assist.service";
import { CommunityRoomsService } from "../modules/community/community_rooms.service";

/**
 * #3131: a collected Drops moment is a key in the benefits engine. It opens
 * the artist's holder room and can gate an artist's benefit rule.
 */
const TEST_PREFIX = `community_moment_${Date.now()}_`;
const artistUserId = `${TEST_PREFIX}artist_user`;
const collectorUserId = `${TEST_PREFIX}collector`;
const halfSetUserId = `${TEST_PREFIX}half_set`;
const pendingUserId = `${TEST_PREFIX}pending`;
const strangerUserId = `${TEST_PREFIX}stranger`;
const artistId = `${TEST_PREFIX}artist`;
const otherArtistId = `${TEST_PREFIX}other_artist`;
const releaseId = `${TEST_PREFIX}release`;
const trackId = `${TEST_PREFIX}track`;
const dropId = `${TEST_PREFIX}drop`;
const draftDropId = `${TEST_PREFIX}draft_drop`;
const otherDropId = `${TEST_PREFIX}other_drop`;
const momentA = `${TEST_PREFIX}moment_a`;
const momentB = `${TEST_PREFIX}moment_b`;

const eventBus = { publish: jest.fn() };
const eligibility = new CommunityEligibilityService(eventBus as any);
const rooms = new CommunityRoomsService(eligibility, eventBus as any, new CommunityModerationAssistService());
const artistActor = { userId: artistUserId, role: "artist" };

function momentData(id: string, drop: string) {
  return {
    id,
    dropId: drop,
    title: `Moment ${id}`,
    lyricText: "A line worth keeping",
    startMs: 1000,
    endMs: 9000,
    editionSize: 10,
    priceCents: 0,
  };
}

async function holderRoomFor(userId: string) {
  const result = await rooms.listArtistRooms(artistId, userId);
  return result.rooms.find((room) => room.roomType === "artist_holder")!;
}

describe("Drops moments as community keys (integration)", () => {
  beforeAll(async () => {
    await prisma.user.createMany({
      data: [artistUserId, collectorUserId, halfSetUserId, pendingUserId, strangerUserId].map((id) => ({
        id,
        email: `${id}@test.resonate`,
      })),
    });
    await prisma.artist.create({
      data: { id: artistId, userId: artistUserId, displayName: "Moment Room Artist", payoutAddress: "0x" + "7".repeat(40) },
    });
    await prisma.artist.create({ data: { id: otherArtistId, displayName: "Other Moment Artist" } });
    await prisma.release.create({
      data: { id: releaseId, artistId, title: "Moment Room Release", status: "published" },
    });
    await prisma.track.create({ data: { id: trackId, releaseId, title: "Moment Room Track" } });
    await prisma.punchlineDrop.create({
      data: { id: dropId, trackId, artistId, status: "published", publishedAt: new Date() },
    });
    await prisma.punchlineDrop.create({ data: { id: draftDropId, trackId, artistId, status: "draft" } });
    await prisma.punchlineDrop.create({
      data: { id: otherDropId, trackId, artistId: otherArtistId, status: "published", publishedAt: new Date() },
    });
    await prisma.punchlineMoment.createMany({ data: [momentData(momentA, dropId), momentData(momentB, dropId)] });
    await prisma.punchlineCollectible.createMany({
      data: [
        { momentId: momentA, collectorUserId, editionNumber: 1, status: "owned", acquiredAt: new Date() },
        { momentId: momentB, collectorUserId, editionNumber: 1, status: "owned", acquiredAt: new Date() },
        { momentId: momentA, collectorUserId: halfSetUserId, editionNumber: 2, status: "owned", acquiredAt: new Date() },
        { momentId: momentA, collectorUserId: pendingUserId, editionNumber: 3, status: "pending" },
      ],
    });
    await rooms.enableArtistCommunity(artistUserId, artistId);
  });

  afterAll(async () => {
    const artistIds = [artistId, otherArtistId];
    await prisma.communityBenefitRedemption.deleteMany({ where: { userId: { startsWith: TEST_PREFIX } } });
    await prisma.communityBenefitRule.deleteMany({ where: { artistId: { in: artistIds } } });
    await prisma.communityMembership.deleteMany({ where: { room: { ownerId: { in: artistIds } } } });
    await prisma.communityRoom.deleteMany({ where: { ownerId: { in: artistIds } } });
    await prisma.punchlineCollectible.deleteMany({ where: { collectorUserId: { startsWith: TEST_PREFIX } } });
    await prisma.punchlineMoment.deleteMany({ where: { dropId: { in: [dropId, draftDropId, otherDropId] } } });
    await prisma.punchlineDrop.deleteMany({ where: { id: { in: [dropId, draftDropId, otherDropId] } } });
    await prisma.track.deleteMany({ where: { id: trackId } });
    await prisma.release.deleteMany({ where: { id: releaseId } });
    await prisma.artist.deleteMany({ where: { id: { in: artistIds } } });
    await prisma.wallet.deleteMany({ where: { userId: { startsWith: TEST_PREFIX } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.$disconnect();
  });

  it("opens the artist holder room to a moment collector, with no wallet needed", async () => {
    const room = await holderRoomFor(collectorUserId);

    expect(room.access).toMatchObject({
      joinable: true,
      reason: "eligible",
      reasons: expect.arrayContaining(["moment_collector"]),
    });
    await expect(rooms.joinRoom(collectorUserId, room.id)).resolves.toMatchObject({
      membership: { status: "active", role: "holder" },
    });
  });

  it("keeps the holder room locked for a listener with no moment", async () => {
    const room = await holderRoomFor(strangerUserId);

    expect(room.access).toMatchObject({ joinable: false, reason: "holder_required" });
    await expect(rooms.joinRoom(strangerUserId, room.id)).rejects.toThrow(ForbiddenException);
  });

  it("does not count a pending edition", async () => {
    const room = await holderRoomFor(pendingUserId);

    expect(room.access).toMatchObject({ joinable: false, reason: "holder_required" });
  });

  it("closes the room again when the moment is revoked", async () => {
    const room = await holderRoomFor(halfSetUserId);
    await rooms.joinRoom(halfSetUserId, room.id);

    await prisma.punchlineCollectible.updateMany({
      where: { collectorUserId: halfSetUserId },
      data: { status: "revoked" },
    });
    const revoked = await holderRoomFor(halfSetUserId);

    expect(revoked.access).toMatchObject({ joinable: false, reason: "holder_required" });
    expect(revoked.membership).toMatchObject({ status: "removed" });

    await prisma.punchlineCollectible.updateMany({
      where: { collectorUserId: halfSetUserId },
      data: { status: "owned" },
    });
  });

  it("keeps access when the artist archives the drop", async () => {
    await prisma.punchlineDrop.update({ where: { id: dropId }, data: { status: "archived" } });
    const room = await holderRoomFor(collectorUserId);
    await prisma.punchlineDrop.update({ where: { id: dropId }, data: { status: "published" } });

    expect(room.access).toMatchObject({ joinable: true, reason: "eligible" });
  });

  it("tells a complete set from a single moment", async () => {
    const policy = { type: "moment", artistId, dropId, requirement: "complete_set" };

    await expect(eligibility.evaluateAccessPolicy(collectorUserId, policy)).resolves.toMatchObject({
      eligible: true,
      reasons: ["moment_set_complete"],
    });
    await expect(eligibility.evaluateAccessPolicy(halfSetUserId, policy)).resolves.toMatchObject({
      eligible: false,
      reasons: ["moment_set_incomplete"],
    });
  });

  it("fails closed for a moment policy with no scope or an unpublished drop", async () => {
    await expect(eligibility.evaluateAccessPolicy(collectorUserId, { type: "moment" })).resolves.toMatchObject({
      eligible: false,
    });
    await expect(
      eligibility.evaluateAccessPolicy(collectorUserId, { type: "moment", dropId: draftDropId, requirement: "complete_set" }),
    ).resolves.toMatchObject({ eligible: false });
  });

  it("lets an artist create a moment-collector benefit rule and shows it to collectors", async () => {
    const created = await eligibility.createArtistBenefitRule(artistActor, artistId, {
      title: `${TEST_PREFIX}early listen`,
      benefitType: "early_access",
      eligibilityPolicy: { type: "moment" },
      status: "active",
    });

    expect(created.rule.eligibility).toMatchObject({ type: "moment", label: "Moment collectors", scope: "artist" });
    expect(JSON.stringify(created)).not.toContain(collectorUserId);

    const mine = await eligibility.listMyBenefits(collectorUserId);
    expect(JSON.stringify(mine)).toContain(`${TEST_PREFIX}early listen`);
  });

  it("rejects moment rules scoped outside the managed artist", async () => {
    const base = { title: `${TEST_PREFIX}bad`, benefitType: "room_access" };

    await expect(eligibility.createArtistBenefitRule(artistActor, artistId, {
      ...base,
      eligibilityPolicy: { type: "moment", dropId: otherDropId },
    })).rejects.toThrow("moment dropId must belong to the managed artist");
    await expect(eligibility.createArtistBenefitRule(artistActor, artistId, {
      ...base,
      eligibilityPolicy: { type: "moment", artistId: otherArtistId },
    })).rejects.toThrow("moment artistId must match the managed artist");
    await expect(eligibility.createArtistBenefitRule(artistActor, artistId, {
      ...base,
      eligibilityPolicy: { type: "moment", dropId: draftDropId },
    })).rejects.toThrow("moment dropId must be a published drop");
    await expect(eligibility.createArtistBenefitRule(artistActor, artistId, {
      ...base,
      eligibilityPolicy: { type: "moment", requirement: "complete_set" },
    })).rejects.toThrow("moment complete_set requires a dropId");
    await expect(eligibility.createArtistBenefitRule(artistActor, artistId, {
      ...base,
      eligibilityPolicy: { type: "moment", requirement: "most" },
    })).rejects.toThrow("moment requirement must be any or complete_set");
  });
});
