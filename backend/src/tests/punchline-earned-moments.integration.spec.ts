/**
 * Earned moments (#3144) — Integration Test.
 *
 * Real Prisma + real EventBus. A free moment can be reserved for fans who
 * earned it; the free claim refuses anyone else with `not_earned`.
 *
 *   (a) open moment: anyone claims
 *   (b) track_listeners: a counted play opens it; an uncounted play or one an
 *       outside assistant started does not
 *   (c) release_listeners: every track on the release must be played
 *   (d) show_supporters: a confirmed pledge on the artist's Show opens it; a
 *       submitted pledge or another artist's Show does not
 *   (e) an unknown stored rule stays closed
 *   (f) claim status reports earned / not earned
 */

import { prisma } from "../db/prisma";
import { EventBus } from "../modules/shared/event_bus";
import {
  PunchlineCollectException,
  PunchlineCollectService,
} from "../modules/punchline/punchline-collect.service";

const TEST_PREFIX = `punchline_earned_${Date.now()}_`;

const ARTIST_USER = `${TEST_PREFIX}artist_user`;
const ARTIST_ID = `${TEST_PREFIX}artist`;
const OTHER_ARTIST_USER = `${TEST_PREFIX}other_artist_user`;
const OTHER_ARTIST_ID = `${TEST_PREFIX}other_artist`;
const RELEASE_ID = `${TEST_PREFIX}release`;
const TRACK_A = `${TEST_PREFIX}track_a`;
const TRACK_B = `${TEST_PREFIX}track_b`;
const DROP_ID = `${TEST_PREFIX}drop`;
const CAMPAIGN_ID = `${TEST_PREFIX}campaign`;
const OTHER_CAMPAIGN_ID = `${TEST_PREFIX}other_campaign`;

const M_OPEN = `${TEST_PREFIX}m_open`;
const M_TRACK = `${TEST_PREFIX}m_track`;
const M_RELEASE = `${TEST_PREFIX}m_release`;
const M_SHOW = `${TEST_PREFIX}m_show`;
const M_UNKNOWN = `${TEST_PREFIX}m_unknown`;

const fan = (name: string) => `${TEST_PREFIX}fan_${name}`;
const FAN_NAMES = [
  "stranger",
  "listener",
  "short",
  "agent",
  "half",
  "whole",
  "backer",
  "pending",
  "elsewhere",
];

function momentData(id: string, claimRule: string) {
  return {
    id,
    title: `Moment ${id}`,
    lyricText: "The line",
    startMs: 1000,
    endMs: 6000,
    editionSize: 100,
    priceCents: 0,
    claimRule,
  };
}

let tokenSeq = 0;
function play(
  listenerUserId: string,
  trackId: string,
  overrides: { counted?: boolean; initiator?: string } = {},
) {
  tokenSeq += 1;
  return prisma.playRecord.create({
    data: {
      token: `${TEST_PREFIX}tok_${tokenSeq}`.slice(-64),
      listenerUserId,
      trackId,
      releaseId: RELEASE_ID,
      artistId: ARTIST_ID,
      requiredSeconds: 30,
      finishedAt: new Date(),
      counted: overrides.counted ?? true,
      initiator: overrides.initiator ?? null,
    },
  });
}

function campaignData(id: string, artistId: string) {
  return {
    id,
    slug: id,
    artistId,
    artistDisplayName: "Earned Artist",
    title: "A Show",
    city: "Lyon",
    country: "FR",
    deadline: new Date(Date.now() + 86_400_000),
    goalAmountUnits: "1000000",
    chainId: 31337,
    status: "active" as const,
  };
}

function pledgeData(userId: string, campaignId: string, status: "confirmed" | "submitted") {
  return {
    campaignId,
    userId,
    walletAddress: `0x${userId.length.toString(16).padStart(40, "0")}`,
    amountUnits: "5000000",
    chainId: 31337,
    status,
  };
}

async function expectNotEarned(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(PunchlineCollectException);
  await expect(promise).rejects.toMatchObject({ code: "not_earned" });
}

describe("Earned moments (integration)", () => {
  let service: PunchlineCollectService;

  beforeAll(async () => {
    service = new PunchlineCollectService(new EventBus());

    await prisma.user.createMany({
      data: [
        { id: ARTIST_USER, email: `${TEST_PREFIX}artist@test.resonate` },
        { id: OTHER_ARTIST_USER, email: `${TEST_PREFIX}other@test.resonate` },
        ...FAN_NAMES.map((name) => ({ id: fan(name), email: `${fan(name)}@test.resonate` })),
      ],
    });
    await prisma.artist.create({
      data: { id: ARTIST_ID, userId: ARTIST_USER, displayName: "Earned Artist" },
    });
    await prisma.artist.create({
      data: { id: OTHER_ARTIST_ID, userId: OTHER_ARTIST_USER, displayName: "Other Artist" },
    });
    await prisma.release.create({
      data: { id: RELEASE_ID, artistId: ARTIST_ID, title: "Earned Release", status: "ready" },
    });
    await prisma.track.createMany({
      data: [
        { id: TRACK_A, releaseId: RELEASE_ID, title: "A", position: 1 },
        { id: TRACK_B, releaseId: RELEASE_ID, title: "B", position: 2 },
      ],
    });
    await prisma.punchlineDrop.create({
      data: {
        id: DROP_ID,
        trackId: TRACK_A,
        artistId: ARTIST_ID,
        status: "published",
        publishedAt: new Date(),
        moments: {
          create: [
            momentData(M_OPEN, "open"),
            momentData(M_TRACK, "track_listeners"),
            momentData(M_RELEASE, "release_listeners"),
            momentData(M_SHOW, "show_supporters"),
            momentData(M_UNKNOWN, "something_newer"),
          ],
        },
      },
    });
    await prisma.showCampaign.create({ data: campaignData(CAMPAIGN_ID, ARTIST_ID) });
    await prisma.showCampaign.create({ data: campaignData(OTHER_CAMPAIGN_ID, OTHER_ARTIST_ID) });

    await play(fan("listener"), TRACK_A);
    await play(fan("short"), TRACK_A, { counted: false });
    await play(fan("agent"), TRACK_A, { initiator: "external_agent" });
    await play(fan("half"), TRACK_A);
    await play(fan("whole"), TRACK_A);
    await play(fan("whole"), TRACK_B);
    await prisma.showPledge.create({ data: pledgeData(fan("backer"), CAMPAIGN_ID, "confirmed") });
    await prisma.showPledge.create({ data: pledgeData(fan("pending"), CAMPAIGN_ID, "submitted") });
    await prisma.showPledge.create({
      data: pledgeData(fan("elsewhere"), OTHER_CAMPAIGN_ID, "confirmed"),
    });
  });

  afterAll(async () => {
    await prisma.punchlineCollectible.deleteMany({
      where: { collectorUserId: { startsWith: TEST_PREFIX } },
    });
    await prisma.showPledge.deleteMany({
      where: { campaignId: { in: [CAMPAIGN_ID, OTHER_CAMPAIGN_ID] } },
    });
    await prisma.showCampaign.deleteMany({
      where: { id: { in: [CAMPAIGN_ID, OTHER_CAMPAIGN_ID] } },
    });
    await prisma.playRecord.deleteMany({
      where: { listenerUserId: { startsWith: TEST_PREFIX } },
    });
    await prisma.punchlineMoment.deleteMany({ where: { dropId: DROP_ID } });
    await prisma.punchlineDrop.deleteMany({ where: { id: DROP_ID } });
    await prisma.track.deleteMany({ where: { id: { in: [TRACK_A, TRACK_B] } } });
    await prisma.release.deleteMany({ where: { id: RELEASE_ID } });
    await prisma.artist.deleteMany({ where: { id: { in: [ARTIST_ID, OTHER_ARTIST_ID] } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  });

  it("lets anyone claim an open moment", async () => {
    const result = await service.collectMoment(fan("stranger"), M_OPEN);
    expect(result.collectible.status).toBe("owned");
  });

  it("opens a track-listeners moment after one counted play", async () => {
    await expectNotEarned(service.collectMoment(fan("stranger"), M_TRACK));
    const result = await service.collectMoment(fan("listener"), M_TRACK);
    expect(result.collectible.paymentRail).toBe("free_claim");
  });

  it("does not count a play that was too short or started by an outside assistant", async () => {
    await expectNotEarned(service.collectMoment(fan("short"), M_TRACK));
    await expectNotEarned(service.collectMoment(fan("agent"), M_TRACK));
  });

  it("needs every track of the release for a release-listeners moment", async () => {
    await expectNotEarned(service.collectMoment(fan("half"), M_RELEASE));
    const result = await service.collectMoment(fan("whole"), M_RELEASE);
    expect(result.collectible.status).toBe("owned");
  });

  it("opens a Show-supporters moment to a confirmed backer of this artist only", async () => {
    await expectNotEarned(service.collectMoment(fan("pending"), M_SHOW));
    await expectNotEarned(service.collectMoment(fan("elsewhere"), M_SHOW));
    const result = await service.collectMoment(fan("backer"), M_SHOW);
    expect(result.collectible.status).toBe("owned");
  });

  it("keeps a moment with an unknown rule closed", async () => {
    await expectNotEarned(service.collectMoment(fan("whole"), M_UNKNOWN));
    await expect(service.getClaimStatus(fan("whole"), M_UNKNOWN)).resolves.toMatchObject({
      claimRule: "reserved",
      earned: false,
    });
  });

  it("reports whether the fan has earned the claim", async () => {
    await expect(service.getClaimStatus(fan("stranger"), M_TRACK)).resolves.toEqual({
      momentId: M_TRACK,
      claimRule: "track_listeners",
      earned: false,
    });
    await expect(service.getClaimStatus(fan("half"), M_TRACK)).resolves.toMatchObject({
      earned: true,
    });
    await expect(service.getClaimStatus(fan("stranger"), M_OPEN)).resolves.toMatchObject({
      claimRule: "open",
      earned: true,
    });
  });
});
