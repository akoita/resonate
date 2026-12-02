import { NotificationService } from "./notification.service";
import { EventBus } from "../shared/event_bus";

// ─── mocks ──────────────────────────────────────────────

const mockEventBus = {
  subscribe: jest.fn().mockReturnValue({ unsubscribe: jest.fn() }),
  publish: jest.fn(),
} as unknown as EventBus;

// Mock Prisma
jest.mock("@prisma/client", () => {
  const mockNotification = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const mockPreference = {
    findUnique: jest.fn(),
    upsert: jest.fn(),
  };
  const mockDispute = {
    findFirst: jest.fn(),
  };
  const mockRelease = {
    findUnique: jest.fn(),
  };
  return {
    // The shared client (db/prisma) is built with a query extension (#2836).
    Prisma: { defineExtension: (extension: unknown) => extension },
    PrismaClient: jest.fn().mockImplementation(function (this: unknown) {
      const client = {
        notification: mockNotification,
        notificationPreference: mockPreference,
        dispute: mockDispute,
        release: mockRelease,
        $extends: () => client,
      };
      return client;
    }),
    __mockNotification: mockNotification,
    __mockPreference: mockPreference,
    __mockDispute: mockDispute,
    __mockRelease: mockRelease,
  };
});

// Get mock references
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { __mockNotification, __mockPreference, __mockDispute, __mockRelease } = require("@prisma/client");

function getSubscribedHandler(eventName: string) {
  const call = (mockEventBus.subscribe as jest.Mock).mock.calls.find(([name]) => name === eventName);
  return call?.[1];
}

function createService(): NotificationService {
  return new NotificationService(mockEventBus);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("NotificationService", () => {
  describe("createNotification", () => {
    it("should persist notification and emit event", async () => {
      __mockPreference.findUnique.mockResolvedValue(null); // no prefs = all enabled
      __mockNotification.create.mockResolvedValue({
        id: "notif-1",
        walletAddress: "0xabc",
        type: "dispute_filed",
        title: "Content Flagged",
        message: "Your content has been flagged.",
      });

      const service = createService();
      service.onModuleInit(); // subscribe to events
      const result = await service.createNotification({
        walletAddress: "0xabc",
        type: "dispute_filed",
        title: "Content Flagged",
        message: "Your content has been flagged.",
        disputeId: "d-1",
        releaseId: "rel-1",
      });

      expect(result).toBeTruthy();
      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          walletAddress: "0xabc",
          type: "dispute_filed",
          releaseId: "rel-1",
        }),
      });
      expect(mockEventBus.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "notification.created",
          walletAddress: "0xabc",
          type: "dispute_filed",
          releaseId: "rel-1",
        }),
      );
    });

    it("should skip notification when preference is disabled", async () => {
      __mockPreference.findUnique.mockResolvedValue({
        walletAddress: "0xabc",
        disputeFiled: false, // disabled
        disputeResolved: true,
        disputeAppealed: true,
        evidenceSubmitted: true,
        listingExpiringSoon: true,
        listingExpired: true,
      });

      const service = createService();
      service.onModuleInit();
      const result = await service.createNotification({
        walletAddress: "0xabc",
        type: "dispute_filed",
        title: "Content Flagged",
        message: "Your content has been flagged.",
      });

      expect(result).toBeNull();
      expect(__mockNotification.create).not.toHaveBeenCalled();
      expect(mockEventBus.publish).not.toHaveBeenCalled();
    });
  });

  describe("getNotifications", () => {
    it("should fetch paginated notifications", async () => {
      __mockNotification.findMany.mockResolvedValue([
        { id: "1", type: "dispute_filed", read: false },
        { id: "2", type: "dispute_resolved", read: true },
      ]);

      const service = createService();
      const result = await service.getNotifications("0xabc", 20, 0);

      expect(__mockNotification.findMany).toHaveBeenCalledWith({
        where: { walletAddress: "0xabc" },
        orderBy: { createdAt: "desc" },
        take: 20,
        skip: 0,
      });
      expect(result).toHaveLength(2);
    });
  });

  describe("getUnreadCount", () => {
    it("should return unread count", async () => {
      __mockNotification.count.mockResolvedValue(3);

      const service = createService();
      const result = await service.getUnreadCount("0xabc");

      expect(__mockNotification.count).toHaveBeenCalledWith({
        where: { walletAddress: "0xabc", read: false },
      });
      expect(result).toBe(3);
    });
  });

  describe("markAsRead", () => {
    it("should mark notification as read", async () => {
      __mockNotification.update.mockResolvedValue({ id: "notif-1", read: true });

      const service = createService();
      const result = await service.markAsRead("notif-1");

      expect(__mockNotification.update).toHaveBeenCalledWith({
        where: { id: "notif-1" },
        data: { read: true },
      });
      expect(result.read).toBe(true);
    });
  });

  describe("markAllAsRead", () => {
    it("should mark all unread notifications as read", async () => {
      __mockNotification.updateMany.mockResolvedValue({ count: 5 });

      const service = createService();
      const result = await service.markAllAsRead("0xabc");

      expect(__mockNotification.updateMany).toHaveBeenCalledWith({
        where: { walletAddress: "0xabc", read: false },
        data: { read: true },
      });
      expect(result.count).toBe(5);
    });
  });

  describe("preferences", () => {
    it("should upsert default preferences on get", async () => {
      __mockPreference.upsert.mockResolvedValue({
        walletAddress: "0xabc",
        disputeFiled: true,
        disputeResolved: true,
        disputeAppealed: true,
        evidenceSubmitted: true,
        listingExpiringSoon: true,
        listingExpired: true,
      });

      const service = createService();
      const result = await service.getPreferences("0xabc");

      expect(__mockPreference.upsert).toHaveBeenCalledWith({
        where: { walletAddress: "0xabc" },
        create: { walletAddress: "0xabc" },
        update: {},
      });
      expect(result.disputeFiled).toBe(true);
    });

    it("should update specific preferences", async () => {
      __mockPreference.upsert.mockResolvedValue({
        walletAddress: "0xabc",
        disputeFiled: false,
        disputeResolved: true,
        disputeAppealed: true,
        evidenceSubmitted: true,
      });

      const service = createService();
      const result = await service.updatePreferences("0xabc", { disputeFiled: false });

      expect(__mockPreference.upsert).toHaveBeenCalledWith({
        where: { walletAddress: "0xabc" },
        create: { walletAddress: "0xabc", disputeFiled: false },
        update: { disputeFiled: false },
      });
      expect(result.disputeFiled).toBe(false);
    });
  });

  describe("marketplace lifecycle notifications", () => {
    it("creates listing lifecycle notifications only once per listing and type", async () => {
      __mockNotification.findFirst.mockResolvedValueOnce(null);
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockNotification.create.mockResolvedValue({
        id: "notif-listing",
        walletAddress: "0xseller",
        type: "listing_expired",
        stemListingId: "listing-row-1",
      });

      const service = createService();
      const result = await service.createListingLifecycleNotification({
        walletAddress: "0xseller",
        type: "listing_expired",
        title: "Listing expired",
        message: "Listing expired.",
        stemListingId: "listing-row-1",
      });

      expect(result).toBeTruthy();
      expect(__mockNotification.findFirst).toHaveBeenCalledWith({
        where: {
          walletAddress: "0xseller",
          type: "listing_expired",
          stemListingId: "listing-row-1",
        },
      });
      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: "listing_expired",
          stemListingId: "listing-row-1",
        }),
      });
    });

    it("respects marketplace lifecycle notification preferences", async () => {
      __mockNotification.findFirst.mockResolvedValue(null);
      __mockPreference.findUnique.mockResolvedValue({
        walletAddress: "0xseller",
        disputeFiled: true,
        disputeResolved: true,
        disputeAppealed: true,
        evidenceSubmitted: true,
        listingExpiringSoon: false,
        listingExpired: true,
      });

      const service = createService();
      const result = await service.createListingLifecycleNotification({
        walletAddress: "0xseller",
        type: "listing_expiring_soon",
        title: "Listing ending soon",
        message: "Listing ending soon.",
        stemListingId: "listing-row-1",
      });

      expect(result).toBeNull();
      expect(__mockNotification.create).not.toHaveBeenCalled();
    });
  });

  describe("event subscriptions", () => {
    it("should subscribe to 3 dispute events on init", () => {
      const service = createService();
      service.onModuleInit();

      expect(mockEventBus.subscribe).toHaveBeenCalledWith(
        "contract.dispute_filed",
        expect.any(Function),
      );
      expect(mockEventBus.subscribe).toHaveBeenCalledWith(
        "contract.dispute_resolved",
        expect.any(Function),
      );
      expect(mockEventBus.subscribe).toHaveBeenCalledWith(
        "contract.dispute_appealed",
        expect.any(Function),
      );
    });

    it("creates a creator notification for dispute_filed events", async () => {
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockNotification.create.mockResolvedValue({
        id: "notif-filed",
        walletAddress: "0xcreator",
        type: "dispute_filed",
      });

      const service = createService();
      service.onModuleInit();
      const handler = getSubscribedHandler("contract.dispute_filed");

      await handler({
        eventName: "contract.dispute_filed",
        eventVersion: 1,
        occurredAt: "2026-04-07T10:00:00.000Z",
        disputeId: "123",
        tokenId: "77",
        reporterAddress: "0xreporter",
        creatorAddress: "0xCreator",
        counterStake: "1000",
        evidenceURI: "ipfs://evidence",
        chainId: 31337,
        contractAddress: "0xcontract",
        transactionHash: "0xtx",
        blockNumber: "1",
      });

      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          walletAddress: "0xcreator",
          type: "dispute_filed",
          disputeId: "123",
        }),
      });
      expect(mockEventBus.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "notification.created",
          walletAddress: "0xcreator",
        }),
      );
    });

    it("creates reporter and creator notifications for dispute_resolved events", async () => {
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockDispute.findFirst.mockResolvedValue({
        disputeIdOnChain: "456",
        tokenId: "88",
        reporterAddr: "0xreporter",
        creatorAddr: "0xcreator",
      });
      __mockNotification.create
        .mockResolvedValueOnce({ id: "notif-reporter" })
        .mockResolvedValueOnce({ id: "notif-creator" });

      const service = createService();
      service.onModuleInit();
      const handler = getSubscribedHandler("contract.dispute_resolved");

      await handler({
        eventName: "contract.dispute_resolved",
        eventVersion: 1,
        occurredAt: "2026-04-07T10:05:00.000Z",
        disputeId: "456",
        tokenId: "88",
        outcome: "1",
        chainId: 31337,
        contractAddress: "0xcontract",
        transactionHash: "0xtx",
        blockNumber: "2",
      });

      expect(__mockDispute.findFirst).toHaveBeenCalledWith({
        where: { disputeIdOnChain: "456" },
      });
      expect(__mockNotification.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({
            walletAddress: "0xreporter",
            type: "dispute_resolved",
          }),
        }),
      );
      expect(__mockNotification.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          data: expect.objectContaining({
            walletAddress: "0xcreator",
            type: "dispute_resolved",
          }),
        }),
      );
    });

    it("creates confirmation and counterparty notifications for dispute_appealed events", async () => {
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockDispute.findFirst.mockResolvedValue({
        disputeIdOnChain: "789",
        tokenId: "99",
        reporterAddr: "0xreporter",
        creatorAddr: "0xcreator",
      });
      __mockNotification.create
        .mockResolvedValueOnce({ id: "notif-other-party" })
        .mockResolvedValueOnce({ id: "notif-appealer" });

      const service = createService();
      service.onModuleInit();
      const handler = getSubscribedHandler("contract.dispute_appealed");

      await handler({
        eventName: "contract.dispute_appealed",
        eventVersion: 1,
        occurredAt: "2026-04-07T10:10:00.000Z",
        disputeId: "789",
        appealerAddress: "0xReporter",
        appealNumber: "2",
        chainId: 31337,
        contractAddress: "0xcontract",
        transactionHash: "0xtx",
        blockNumber: "3",
      });

      expect(__mockNotification.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({
            walletAddress: "0xcreator",
            type: "dispute_appealed",
          }),
        }),
      );
      expect(__mockNotification.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          data: expect.objectContaining({
            walletAddress: "0xreporter",
            type: "dispute_appealed",
          }),
        }),
      );
    });
  });

  describe("cleanup", () => {
    it("should unsubscribe all on destroy", () => {
      const service = createService();
      service.onModuleInit();
      service.onModuleDestroy();

      // 3 dispute subscriptions + 1 credit-request subscription (#1334)
      // + 1 credit-grant subscription (#1885) + 1 refund_due-stale (#1506)
      // + 1 remix source hold (#2601) + 1 removed remix draft (#2600)
      expect(mockEventBus.subscribe).toHaveBeenCalledTimes(8);
    });
  });

  describe("remix source holds (#2601)", () => {
    const wallet = "0x" + "Cd".repeat(20);
    const event = {
      eventName: "remix.source_hold_changed",
      eventVersion: 1,
      occurredAt: "2026-11-09T10:00:00.000Z",
      releaseId: "release-1",
      remixProjectId: "project-1",
      creatorId: wallet,
      held: true,
      reason: "source_consent_revoked",
    };

    beforeEach(() => {
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockNotification.create.mockResolvedValue({ id: "notif-hold" });
      __mockRelease.findUnique.mockResolvedValue({ title: "Night Drive (remix)" });
    });

    it("tells the remixer why the remix is hidden, without blaming them", async () => {
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.source_hold_changed")(event);

      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          walletAddress: wallet.toLowerCase(),
          type: "remix_source_hold",
          releaseId: "release-1",
          message:
            'The original artist switched off remixing, so "Night Drive (remix)" is hidden for now. '
            + "It comes back by itself if they switch it on again. People who already bought it keep it.",
        }),
      });
    });

    it("promises no return for a track that was taken down", async () => {
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.source_hold_changed")({ ...event, reason: "source_removed" });

      const message = __mockNotification.create.mock.calls[0][0].data.message;
      expect(message).toContain("The original track was taken down");
      expect(message).not.toContain("comes back");
    });

    it("says so when the remix is available again", async () => {
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.source_hold_changed")({ ...event, held: false });

      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: "remix_source_hold_lifted",
          message: '"Night Drive (remix)" is available again.',
        }),
      });
    });

    it("skips a remixer whose id is not a wallet address", async () => {
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.source_hold_changed")({ ...event, creatorId: "user-uuid" });

      expect(__mockNotification.create).not.toHaveBeenCalled();
    });
  });

  describe("removed remix drafts (#2600)", () => {
    const wallet = "0x" + "Ab".repeat(20);
    const event = {
      eventName: "remix.draft_source_removed",
      eventVersion: 1,
      occurredAt: "2026-11-09T10:00:00.000Z",
      remixProjectId: "project-1",
      creatorId: wallet,
      sourceTrackId: "track-1",
      projectTitle: "Night Drive (slowed)",
      sourceTrackTitle: "Night Drive",
    };

    it("tells the draft's creator which draft went and why", async () => {
      __mockPreference.findUnique.mockResolvedValue(null);
      __mockNotification.create.mockResolvedValue({ id: "notif-draft" });
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.draft_source_removed")(event);

      expect(__mockNotification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          walletAddress: wallet.toLowerCase(),
          type: "remix_draft_removed",
          message: expect.stringContaining('your draft "Night Drive (slowed)" was removed'),
        }),
      });
    });

    it("skips a creator whose id is not a wallet address", async () => {
      const service = createService();
      service.onModuleInit();

      await getSubscribedHandler("remix.draft_source_removed")({ ...event, creatorId: "user-uuid" });

      expect(__mockNotification.create).not.toHaveBeenCalled();
    });
  });
});
