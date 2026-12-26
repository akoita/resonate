/**
 * Drop holders for the artist (#3146) — Integration Test.
 *
 * Real Prisma. The artist gets counts for every holder and a name only for a
 * fan who already shows their collection in public (profile `public` AND
 * `showOwnedItems`). A public profile without that consent, a private
 * profile, a pending edition and a revoked one are never named.
 */

import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { prisma } from "../db/prisma";
import { PunchlineMetricsService } from "../modules/punchline/punchline-metrics.service";

const TEST_PREFIX = `punchline_holders_${Date.now()}_`;

const OWNER_USER = `${TEST_PREFIX}owner`;
const STRANGER_USER = `${TEST_PREFIX}stranger`;
const ARTIST_ID = `${TEST_PREFIX}artist`;
const STRANGER_ARTIST_ID = `${TEST_PREFIX}artist2`;
const RELEASE_ID = `${TEST_PREFIX}release`;
const TRACK_ID = `${TEST_PREFIX}track`;
const DROP_ID = `${TEST_PREFIX}drop`;
const MOMENT_A = `${TEST_PREFIX}m_a`;
const MOMENT_B = `${TEST_PREFIX}m_b`;

const fan = (name: string) => `${TEST_PREFIX}fan_${name}`;
const FANS = ["open", "profile_only", "consent_only", "private", "pending", "revoked"];

function moment(id: string, title: string, priceCents = 0) {
  return { id, title, lyricText: "x", startMs: 0, endMs: 4000, editionSize: 10, priceCents };
}

function collectible(
  momentId: string,
  name: string,
  editionNumber: number,
  overrides: { status?: "owned" | "pending" | "revoked"; pricePaidCents?: number } = {},
) {
  return {
    id: `${TEST_PREFIX}c_${momentId.slice(-3)}_${name}`,
    momentId,
    collectorUserId: fan(name),
    editionNumber,
    status: overrides.status ?? ("owned" as const),
    pricePaidCents: overrides.pricePaidCents ?? 0,
    paymentRail: overrides.pricePaidCents ? "x402" : "free_claim",
    acquiredAt: new Date(),
  };
}

describe("Punchline drop holders (integration)", () => {
  const service = new PunchlineMetricsService();

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [OWNER_USER, STRANGER_USER, ...FANS.map(fan)].map((id) => ({
        id,
        email: `${id}@test.resonate`,
      })),
    });
    await prisma.artist.create({
      data: { id: ARTIST_ID, userId: OWNER_USER, displayName: "Owner" },
    });
    await prisma.artist.create({
      data: { id: STRANGER_ARTIST_ID, userId: STRANGER_USER, displayName: "Stranger" },
    });
    await prisma.release.create({
      data: { id: RELEASE_ID, artistId: ARTIST_ID, title: "H", status: "ready" },
    });
    await prisma.track.create({
      data: { id: TRACK_ID, releaseId: RELEASE_ID, title: "H", position: 1 },
    });
    await prisma.punchlineDrop.create({
      data: {
        id: DROP_ID,
        trackId: TRACK_ID,
        artistId: ARTIST_ID,
        status: "published",
        publishedAt: new Date(),
        moments: { create: [moment(MOMENT_A, "A"), moment(MOMENT_B, "B", 500)] },
      },
    });

    await prisma.communityProfile.createMany({
      data: [
        { userId: fan("open"), displayName: "Open Fan", profileVisibility: "public" },
        { userId: fan("profile_only"), displayName: "Profile Only", profileVisibility: "public" },
        { userId: fan("consent_only"), displayName: "Consent Only", profileVisibility: "private" },
        { userId: fan("pending"), displayName: "Pending Fan", profileVisibility: "public" },
        { userId: fan("revoked"), displayName: "Revoked Fan", profileVisibility: "public" },
      ],
    });
    await prisma.communityVisibilitySettings.createMany({
      data: [
        { userId: fan("open"), showOwnedItems: true },
        { userId: fan("profile_only"), showOwnedItems: false },
        { userId: fan("consent_only"), showOwnedItems: true },
        { userId: fan("pending"), showOwnedItems: true },
        { userId: fan("revoked"), showOwnedItems: true },
      ],
    });

    await prisma.punchlineCollectible.createMany({
      data: [
        collectible(MOMENT_A, "open", 1),
        collectible(MOMENT_A, "profile_only", 2),
        collectible(MOMENT_A, "consent_only", 3),
        collectible(MOMENT_A, "private", 4),
        collectible(MOMENT_A, "revoked", 5, { status: "revoked" }),
        collectible(MOMENT_B, "open", 1, { pricePaidCents: 500 }),
        collectible(MOMENT_B, "pending", 2, { status: "pending", pricePaidCents: 500 }),
      ],
    });
  });

  afterAll(async () => {
    await prisma.punchlineCollectible.deleteMany({
      where: { collectorUserId: { startsWith: TEST_PREFIX } },
    });
    await prisma.communityVisibilitySettings.deleteMany({
      where: { userId: { startsWith: TEST_PREFIX } },
    });
    await prisma.communityProfile.deleteMany({
      where: { userId: { startsWith: TEST_PREFIX } },
    });
    await prisma.punchlineDrop.deleteMany({ where: { id: DROP_ID } });
    await prisma.track.deleteMany({ where: { id: TRACK_ID } });
    await prisma.release.deleteMany({ where: { id: RELEASE_ID } });
    await prisma.artist.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  });

  it("counts every holder and names only fans who show their collection in public", async () => {
    const result = await service.getDropHolders(OWNER_USER, DROP_ID);

    expect(result.collectors).toBe(4);
    expect(result.completeSets).toBe(1);

    const a = result.moments.find((m) => m.momentId === MOMENT_A)!;
    expect(a.holders).toBe(4);
    expect(a.pending).toBe(0);
    expect(a.freeClaims).toBe(4);
    expect(a.paidCollects).toBe(0);
    expect(a.privateHolders).toBe(3);
    expect(a.publicHolders).toEqual([
      { userId: fan("open"), displayName: "Open Fan", avatarUrl: null, editionNumber: 1 },
    ]);

    const b = result.moments.find((m) => m.momentId === MOMENT_B)!;
    expect(b.holders).toBe(1);
    expect(b.pending).toBe(1);
    expect(b.paidCollects).toBe(2);
    expect(b.publicHolders.map((holder) => holder.displayName)).toEqual(["Open Fan"]);
  });

  it("never carries a private holder's id, a wallet or a payment detail", async () => {
    const serialized = JSON.stringify(await service.getDropHolders(OWNER_USER, DROP_ID));
    for (const name of ["profile_only", "consent_only", "private", "pending", "revoked"]) {
      expect(serialized).not.toContain(fan(name));
    }
    expect(serialized).not.toMatch(/wallet|paymentRef|pricePaidCents/i);
  });

  it("is for the drop's artist only", async () => {
    await expect(service.getDropHolders(STRANGER_USER, DROP_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.getDropHolders(fan("open"), DROP_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.getDropHolders(OWNER_USER, `${TEST_PREFIX}missing`),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
