/**
 * "Ask the artist" requests — Integration Test (#3133, ADR-LD-12 §5)
 *
 * Business use of a song and releasing a remix outside Resonate are not sold
 * at a fixed price: the person writes to the artist, and the artist answers
 * once. This suite covers the request against real Postgres: who can ask, the
 * one-open-request rule, the artist's inbox and answer, and that nothing is
 * sold or granted by it.
 *
 * Run: npm run test:integration
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "../db/prisma";
import {
  LICENSE_REQUESTS_PATH,
  LicenseRequestService,
} from "../modules/license_requests/license-request.service";

const TEST_PREFIX = `license_request_${Date.now()}_`;
const ASKER_ID = `${TEST_PREFIX}asker`;
const OTHER_ASKER_ID = `${TEST_PREFIX}other_asker`;
const ARTIST_USER_ID = `${TEST_PREFIX}artist_user`;
const MANAGER_USER_ID = `${TEST_PREFIX}manager_user`;
const STRANGER_ID = `${TEST_PREFIX}stranger`;
const ARTIST_ID = `${TEST_PREFIX}artist`;
const MANAGED_ARTIST_ID = `${TEST_PREFIX}managed_artist`;
const GHOST_ARTIST_ID = `${TEST_PREFIX}ghost_artist`;
const TRACK_ID = `${TEST_PREFIX}track`;
const SECOND_TRACK_ID = `${TEST_PREFIX}second_track`;
const MANAGED_TRACK_ID = `${TEST_PREFIX}managed_track`;
const GHOST_TRACK_ID = `${TEST_PREFIX}ghost_track`;
const AI_TRACK_ID = `${TEST_PREFIX}ai_track`;
const DRAFT_TRACK_ID = `${TEST_PREFIX}draft_track`;

const notices = { sendTargeted: jest.fn().mockResolvedValue({ recipientCount: 1, created: 1 }) };
const service = new LicenseRequestService(notices as any);

const USER_IDS = [ASKER_ID, OTHER_ASKER_ID, ARTIST_USER_ID, MANAGER_USER_ID, STRANGER_ID];
const ARTIST_IDS = [ARTIST_ID, MANAGED_ARTIST_ID, GHOST_ARTIST_ID];

async function seedTrack(input: {
  trackId: string;
  artistId: string;
  title: string;
  releaseStatus?: string;
  aiDisclosureLevel?: "ALL";
}) {
  const releaseId = `${input.trackId}_release`;
  await prisma.release.create({
    data: {
      id: releaseId,
      artistId: input.artistId,
      title: `${input.title} (release)`,
      status: input.releaseStatus ?? "ready",
    },
  });
  await prisma.track.create({
    data: {
      id: input.trackId,
      releaseId,
      title: input.title,
      position: 1,
      contentStatus: "clean",
      ...(input.aiDisclosureLevel ? { aiDisclosureLevel: input.aiDisclosureLevel } : {}),
    },
  });
}

const ask = (overrides: Record<string, unknown> = {}) => ({
  trackId: TRACK_ID,
  kind: "business_use",
  requesterName: "Studio Lumen",
  project: "A 30-second online advert for a bicycle shop.",
  media: "Paid social, two months, France",
  contact: "hello@studio-lumen.example",
  ...overrides,
});

describe("LicenseRequestService (integration)", () => {
  beforeAll(async () => {
    for (const id of USER_IDS) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    await prisma.artist.create({
      data: { id: ARTIST_ID, userId: ARTIST_USER_ID, displayName: "Mira Sol", payoutAddress: `0x${"1".repeat(40)}` },
    });
    await prisma.artist.create({
      data: {
        id: MANAGED_ARTIST_ID,
        managementOwnerUserId: MANAGER_USER_ID,
        displayName: "Managed Act",
        payoutAddress: `0x${"2".repeat(40)}`,
      },
    });
    await prisma.artist.create({
      data: { id: GHOST_ARTIST_ID, displayName: "No Account", payoutAddress: `0x${"3".repeat(40)}` },
    });
    await seedTrack({ trackId: TRACK_ID, artistId: ARTIST_ID, title: "Night Drive" });
    await seedTrack({ trackId: SECOND_TRACK_ID, artistId: ARTIST_ID, title: "Morning Run" });
    await seedTrack({ trackId: MANAGED_TRACK_ID, artistId: MANAGED_ARTIST_ID, title: "Managed Song" });
    await seedTrack({ trackId: GHOST_TRACK_ID, artistId: GHOST_ARTIST_ID, title: "Ghost Song" });
    await seedTrack({ trackId: AI_TRACK_ID, artistId: ARTIST_ID, title: "Generated", aiDisclosureLevel: "ALL" });
    await seedTrack({ trackId: DRAFT_TRACK_ID, artistId: ARTIST_ID, title: "Unreleased", releaseStatus: "draft" });
  });

  afterAll(async () => {
    await prisma.licenseUseRequest.deleteMany({ where: { artistId: { in: ARTIST_IDS } } }).catch(() => {});
    await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } }).catch(() => {});
    await prisma.release.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } }).catch(() => {});
    await prisma.artist.deleteMany({ where: { id: { in: ARTIST_IDS } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: USER_IDS } } }).catch(() => {});
  });

  beforeEach(() => {
    notices.sendTargeted.mockClear();
  });

  it("sends a request to the artist and tells them, without selling anything", async () => {
    const purchasesBefore = await prisma.stemPurchase.count();

    const created = await service.create(ASKER_ID, ask());

    expect(created).toEqual(
      expect.objectContaining({
        kind: "business_use",
        status: "pending",
        requesterName: "Studio Lumen",
        project: "A 30-second online advert for a bicycle shop.",
        media: "Paid social, two months, France",
        reply: null,
        track: expect.objectContaining({ id: TRACK_ID, title: "Night Drive" }),
        artist: { id: ARTIST_ID, displayName: "Mira Sol" },
      }),
    );
    // The asker's own view never echoes the contact back with other fields
    // the artist alone needs; the artist's inbox carries it.
    expect(created).not.toHaveProperty("contact");
    expect(notices.sendTargeted).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: [ARTIST_USER_ID], link: LICENSE_REQUESTS_PATH }),
      { userId: "system:license-requests" },
      { dedupeKey: `license_request:${created.id}` },
    );
    // A request is a message: no purchase row comes from it.
    expect(await prisma.stemPurchase.count()).toBe(purchasesBefore);
  });

  it("keeps one open request per song and kind", async () => {
    await expect(service.create(ASKER_ID, ask())).rejects.toMatchObject({
      response: expect.objectContaining({ code: "already_asked" }),
    });
    // Another kind, another song and another person are separate requests.
    await expect(service.create(ASKER_ID, ask({ kind: "release_outside" }))).resolves.toEqual(
      expect.objectContaining({ kind: "release_outside", status: "pending" }),
    );
    await expect(service.create(ASKER_ID, ask({ trackId: SECOND_TRACK_ID }))).resolves.toBeDefined();
    await expect(service.create(OTHER_ASKER_ID, ask())).resolves.toBeDefined();
  });

  it("refuses requests that cannot reach an answer", async () => {
    await expect(service.create(ARTIST_USER_ID, ask())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.create(ASKER_ID, ask({ trackId: GHOST_TRACK_ID }))).rejects.toMatchObject({
      response: expect.objectContaining({ code: "artist_unreachable" }),
    });
    await expect(service.create(ASKER_ID, ask({ trackId: `${TEST_PREFIX}missing` }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // A song that is not public yet is not found, like any other.
    await expect(service.create(ASKER_ID, ask({ trackId: DRAFT_TRACK_ID }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // Fully AI-generated music is never licensed, so there is nothing to ask.
    await expect(service.create(ASKER_ID, ask({ trackId: AI_TRACK_ID }))).rejects.toBeInstanceOf(ConflictException);
  });

  it("validates what the person wrote", async () => {
    await expect(service.create(ASKER_ID, ask({ kind: "sync" }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(ASKER_ID, ask({ requesterName: "  " }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(ASKER_ID, ask({ project: "" }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(ASKER_ID, ask({ project: "x".repeat(1001) }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("shows the artist their inbox with the contact, and nobody else's", async () => {
    const incoming = await service.listIncoming(ARTIST_USER_ID, "pending");
    expect(incoming.length).toBeGreaterThanOrEqual(4);
    expect(incoming.every((row) => row.artist.id === ARTIST_ID)).toBe(true);
    expect(incoming.find((row) => row.kind === "business_use" && row.track.id === TRACK_ID)).toEqual(
      expect.objectContaining({ contact: "hello@studio-lumen.example" }),
    );
    expect(await service.countPendingIncoming(ARTIST_USER_ID)).toEqual({ pending: incoming.length });
    expect(await service.listIncoming(STRANGER_ID)).toEqual([]);
    expect(await service.countPendingIncoming(STRANGER_ID)).toEqual({ pending: 0 });
    await expect(service.listIncoming(ARTIST_USER_ID, "sold")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("lets the manager answer for a managed artist", async () => {
    const created = await service.create(ASKER_ID, ask({ trackId: MANAGED_TRACK_ID }));
    expect(notices.sendTargeted).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: [MANAGER_USER_ID] }),
      expect.anything(),
      expect.anything(),
    );
    const answered = await service.answer(MANAGER_USER_ID, created.id, { answer: "decline" });
    expect(answered.status).toBe("declined");
  });

  it("lets the artist answer once, tells the asker, and grants nothing", async () => {
    const sent = await service.listSent(ASKER_ID);
    const request = sent.find((row) => row.kind === "business_use" && row.track.id === TRACK_ID)!;
    const purchasesBefore = await prisma.stemPurchase.count();

    // Somebody else cannot answer, and cannot tell the id exists.
    await expect(service.answer(STRANGER_ID, request.id, { answer: "open" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.answer(ARTIST_USER_ID, request.id, { answer: "sell" })).rejects.toBeInstanceOf(
      BadRequestException,
    );

    const answered = await service.answer(ARTIST_USER_ID, request.id, {
      answer: "open",
      reply: "Yes in principle. Write to my manager with the budget.",
    });
    expect(answered).toEqual(
      expect.objectContaining({
        id: request.id,
        status: "open",
        reply: "Yes in principle. Write to my manager with the budget.",
        decidedAt: expect.any(String),
      }),
    );
    expect(notices.sendTargeted).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: [ASKER_ID],
        title: "Mira Sol is open to your request",
        link: LICENSE_REQUESTS_PATH,
      }),
      { userId: "system:license-requests" },
      { dedupeKey: `license_request_answer:${request.id}` },
    );

    await expect(service.answer(ARTIST_USER_ID, request.id, { answer: "decline" })).rejects.toMatchObject({
      response: expect.objectContaining({ code: "already_answered" }),
    });
    // The asker reads the answer; an answered request can be followed by a new one.
    const after = (await service.listSent(ASKER_ID)).find((row) => row.id === request.id)!;
    expect(after.status).toBe("open");
    expect(after.reply).toMatch(/manager/);
    expect(await prisma.stemPurchase.count()).toBe(purchasesBefore);
    await expect(service.create(ASKER_ID, ask())).resolves.toEqual(
      expect.objectContaining({ status: "pending" }),
    );
  });
});
