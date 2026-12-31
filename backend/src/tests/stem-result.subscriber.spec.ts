/**
 * Stem Result Subscriber Tests
 *
 * Verifies that StemResultSubscriber correctly:
 * - Creates topic and subscription on init
 * - Handles successful separation results
 * - Handles failed separation results
 * - Acks/nacks messages appropriately
 */

const mockTopicExists = jest.fn();
const mockSubExists = jest.fn();
const mockCreateTopic = jest.fn().mockResolvedValue([{}]);
const mockCreateSubscription = jest.fn().mockResolvedValue([{
  on: jest.fn(),
  removeAllListeners: jest.fn(),
  close: jest.fn(),
}]);

const mockSubscriptionOn = jest.fn();
const mockSubscriptionObj = {
  exists: mockSubExists,
  on: mockSubscriptionOn,
  removeAllListeners: jest.fn(),
  close: jest.fn().mockResolvedValue(undefined),
};

jest.mock("@google-cloud/pubsub", () => ({
  PubSub: jest.fn().mockImplementation(() => ({
    topic: jest.fn().mockReturnValue({
      exists: mockTopicExists,
      createSubscription: mockCreateSubscription,
    }),
    subscription: jest.fn().mockReturnValue(mockSubscriptionObj),
    createTopic: mockCreateTopic,
  })),
}));

// Mock prisma
jest.mock("../db/prisma", () => ({
  prisma: {
    stem: {
      create: jest.fn().mockResolvedValue({ id: "stem_created" }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    track: {
      findUnique: jest.fn().mockResolvedValue({ id: "trk_1", releaseId: "rel_1" }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    release: {
      findUnique: jest.fn().mockResolvedValue({ id: "rel_1", tracks: [{ id: "trk_1" }] }),
      update: jest.fn().mockResolvedValue({}),
    },
  },
}));

import { StemResultSubscriber } from "../modules/ingestion/stem-result.subscriber";
import { Logger } from "@nestjs/common";
import { EventBus } from "../modules/shared/event_bus";
import { StorageUriPolicyError } from "../modules/storage/storage_uri_policy";
import { prisma } from "../db/prisma";

describe("StemResultSubscriber", () => {
  let subscriber: StemResultSubscriber;
  let eventBus: EventBus;

  const mockStorageProvider = {
    download: jest.fn().mockResolvedValue(Buffer.from("audio data")),
    upload: jest.fn().mockResolvedValue({ uri: "/stems/encrypted.mp3", provider: "local" }),
  } as any;

  const mockEncryptionService = {
    encrypt: jest.fn().mockResolvedValue(Buffer.from("encrypted")),
    isReady: true,
  } as any;

  const mockArtistService = {
    findById: jest.fn().mockResolvedValue({
      id: "artist_1",
      payoutAddress: "0x1234",
    }),
  } as any;

  const mockBackfillService = {
    applyAnalysisResults: jest
      .fn()
      .mockResolvedValue({ updated: 0, failed: 0, malformed: 0 }),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STEM_PROCESSING_MODE = "pubsub";
    // Set emulator host so the graceful-skip guard doesn't trigger
    process.env.PUBSUB_EMULATOR_HOST = "localhost:8085";
    eventBus = new EventBus();
    subscriber = new StemResultSubscriber(
      eventBus,
      mockStorageProvider,
      mockEncryptionService,
      mockArtistService,
      {} as any,
      mockBackfillService,
    );
  });

  afterEach(() => {
    delete process.env.STEM_PROCESSING_MODE;
    delete process.env.PUBSUB_EMULATOR_HOST;
  });

  describe("onModuleInit", () => {
    it("creates topic when it doesn't exist", async () => {
      mockTopicExists.mockResolvedValue([false]);
      mockSubExists.mockResolvedValue([true]);

      await subscriber.onModuleInit();

      expect(mockCreateTopic).toHaveBeenCalledWith("stem-results");
    });

    it("creates subscription when it doesn't exist", async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([false]);

      await subscriber.onModuleInit();

      expect(mockCreateSubscription).toHaveBeenCalledWith(
        "stem-results-backend",
        expect.objectContaining({ ackDeadlineSeconds: 120 })
      );
    });

    it("listens without a warning when it may not look the subscription up", async () => {
      mockTopicExists.mockRejectedValue(Object.assign(new Error("7 PERMISSION_DENIED"), { code: 7 }));
      const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);

      await subscriber.onModuleInit();

      expect(warn).not.toHaveBeenCalled();
      expect(mockSubscriptionOn).toHaveBeenCalledWith("message", expect.any(Function));
      warn.mockRestore();
    });

    it("registers message handler on subscription", async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);

      await subscriber.onModuleInit();

      expect(mockSubscriptionOn).toHaveBeenCalledWith("message", expect.any(Function));
      expect(mockSubscriptionOn).toHaveBeenCalledWith("error", expect.any(Function));
    });

    it("skips init when STEM_PROCESSING_MODE=sync", async () => {
      process.env.STEM_PROCESSING_MODE = "sync";
      subscriber = new StemResultSubscriber(
        eventBus,
        mockStorageProvider,
        mockEncryptionService,
        mockArtistService,
        {} as any,
        mockBackfillService,
      );

      await subscriber.onModuleInit();

      expect(mockTopicExists).not.toHaveBeenCalled();
    });
  });

  describe("handleMessage", () => {
    let messageHandler: (message: any) => Promise<void>;

    beforeEach(async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);

      await subscriber.onModuleInit();

      // Extract the message handler from the on("message", ...) call
      messageHandler = mockSubscriptionOn.mock.calls.find(
        (call: any[]) => call[0] === "message"
      )?.[1];
    });

    it("acks malformed messages without crashing", async () => {
      const mockMessage = {
        data: Buffer.from("not valid json"),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      await messageHandler(mockMessage);

      expect(mockMessage.ack).toHaveBeenCalled();
      expect(mockMessage.nack).not.toHaveBeenCalled();
    });

    it("emits stems.failed event for failed results", async () => {
      const failed = jest.fn();
      eventBus.subscribe("stems.failed", failed);
      const resultMessage = {
        jobId: "sep_rel1_trk1",
        releaseId: "rel_1",
        artistId: "artist_1",
        trackId: "trk_1",
        status: "failed",
        error: "Could not find audio",
      };

      const mockMessage = {
        data: Buffer.from(JSON.stringify(resultMessage)),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      await messageHandler(mockMessage);

      // Verify message was acked
      expect(failed).toHaveBeenCalledWith(expect.objectContaining({ releaseId: "rel_1", trackId: "trk_1" }));
      expect(mockMessage.ack).toHaveBeenCalled();
    });
  });

  describe("separated stem format", () => {
    it("stores a FLAC stem as FLAC, an MP3 stem as MP3, and records the worker's model", async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);
      await subscriber.onModuleInit();
      const handler = mockSubscriptionOn.mock.calls.find((call: any[]) => call[0] === "message")?.[1];
      const processed: any[] = [];
      eventBus.subscribe("stems.processed", (event: any) => { processed.push(event); });

      const message = {
        data: Buffer.from(JSON.stringify({
          jobId: "sep_rel1_trk1",
          releaseId: "rel_1",
          artistId: "artist_1",
          trackId: "trk_1",
          status: "completed",
          separationModel: "demucs-htdemucs-ft",
          stems: { vocals: "gs://bucket/vocals.flac", drums: "gs://bucket/drums.mp3" },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };
      await handler(message);

      expect(message.ack).toHaveBeenCalled();
      const uploads = mockStorageProvider.upload.mock.calls.map((call: any[]) => [call[1].split(".").pop(), call[2]]);
      expect(uploads).toEqual([["flac", "audio/flac"], ["mp3", "audio/mpeg"]]);
      expect(processed).toHaveLength(1);
      expect(processed[0].modelVersion).toBe("demucs-htdemucs-ft");
      const stems = processed[0].tracks[0].stems;
      expect(stems.map((stem: any) => stem.mimeType)).toEqual(["audio/flac", "audio/mpeg"]);
      for (const stem of stems) expect(stem).not.toHaveProperty("data");
    });
  });

  describe("separated stems at an absolute address", () => {
    const workerUrl = (stem: string) => `https://storage.googleapis.com/stems-bucket/stems/rel_1/trk_1/${stem}.mp3`;
    let handler: (message: any) => Promise<void>;
    let processed: any[];
    let failed: any[];
    let fetchSpy: jest.SpyInstance;

    const deliver = async (stems: Record<string, string>) => {
      const message = {
        data: Buffer.from(JSON.stringify({
          jobId: "sep_rel1_trk1",
          releaseId: "rel_1",
          artistId: "artist_1",
          trackId: "trk_1",
          status: "completed",
          stems,
          originalStemMeta: { id: "stem_original", uri: "/catalog/stems/stem_original/blob" },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };
      await handler(message);
      return message;
    };

    beforeEach(async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);
      await subscriber.onModuleInit();
      handler = mockSubscriptionOn.mock.calls.find((call: any[]) => call[0] === "message")?.[1];
      processed = [];
      failed = [];
      eventBus.subscribe("stems.processed", (event: any) => { processed.push(event); });
      eventBus.subscribe("stems.failed", (event: any) => { failed.push(event); });
      fetchSpy = jest.spyOn(globalThis, "fetch");
      (prisma.release.findUnique as jest.Mock).mockResolvedValue({ id: "rel_1" });
    });

    afterEach(() => {
      fetchSpy.mockRestore();
      mockStorageProvider.download.mockReset().mockResolvedValue(Buffer.from("audio data"));
    });

    it("reads them through the storage provider, which holds the credentials", async () => {
      fetchSpy.mockRejectedValue(new Error("a private bucket refuses a plain fetch"));

      await deliver({ vocals: workerUrl("vocals"), drums: workerUrl("drums") });

      expect(mockStorageProvider.download.mock.calls.map((call: any[]) => call[0])).toEqual([
        workerUrl("vocals"),
        workerUrl("drums"),
      ]);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(processed).toHaveLength(1);
      expect(processed[0].tracks[0].stems.map((stem: any) => stem.type)).toEqual(["original", "vocals", "drums"]);
    });

    it("falls back to a plain fetch for an address the provider does not own", async () => {
      mockStorageProvider.download.mockRejectedValue(new StorageUriPolicyError("local"));
      fetchSpy.mockResolvedValue(new Response(Buffer.from("audio data"), { status: 200 }));

      await deliver({ vocals: "https://worker.example/outputs/vocals.mp3" });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(processed).toHaveLength(1);
      expect(processed[0].tracks[0].stems.map((stem: any) => stem.type)).toEqual(["original", "vocals"]);
    });

    it("fails the track when no separated stem could be stored", async () => {
      mockStorageProvider.download.mockResolvedValue(null);
      fetchSpy.mockResolvedValue(new Response("forbidden", { status: 403 }));

      const message = await deliver({ vocals: workerUrl("vocals"), drums: workerUrl("drums") });

      expect(message.ack).toHaveBeenCalled();
      expect(processed).toHaveLength(0);
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({ releaseId: "rel_1", trackId: "trk_1", error: "No separated stems could be stored" });
    });
  });

  describe("analysis results (#2013)", () => {
    let messageHandler: (message: any) => Promise<void>;
    let separationSpies: jest.SpyInstance[];

    beforeEach(async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);
      await subscriber.onModuleInit();
      messageHandler = mockSubscriptionOn.mock.calls.find(
        (call: any[]) => call[0] === "message",
      )?.[1];
      separationSpies = [
        jest.spyOn(subscriber as any, "processCompletedSeparation"),
        jest.spyOn(subscriber as any, "processFailedSeparation"),
      ];
    });

    function messageOf(payload: unknown) {
      return {
        data: Buffer.from(JSON.stringify(payload)),
        ack: jest.fn(),
        nack: jest.fn(),
      };
    }

    it("applies analysis results and acks without touching separation paths", async () => {
      const payload = {
        kind: "analysis",
        jobId: "analyze_1_abcd1234",
        status: "completed",
        results: [{ stemId: "stem_1", features: { schemaVersion: "stem-audio-features/v1" } }],
      };
      const message = messageOf(payload);

      await messageHandler(message);

      expect(mockBackfillService.applyAnalysisResults).toHaveBeenCalledWith(payload);
      expect(message.ack).toHaveBeenCalled();
      expect(message.nack).not.toHaveBeenCalled();
      for (const spy of separationSpies) expect(spy).not.toHaveBeenCalled();
    });

    it("acks a legacy analyze_ failure without kind and skips separation failure handling", async () => {
      const message = messageOf({
        jobId: "analyze_1_abcd1234",
        releaseId: "",
        trackId: "",
        status: "failed",
        error: "missing releaseId",
      });

      await messageHandler(message);

      expect(mockBackfillService.applyAnalysisResults).not.toHaveBeenCalled();
      expect(message.ack).toHaveBeenCalled();
      expect(message.nack).not.toHaveBeenCalled();
      for (const spy of separationSpies) expect(spy).not.toHaveBeenCalled();
    });

    it("nacks when applying analysis results throws", async () => {
      mockBackfillService.applyAnalysisResults.mockRejectedValueOnce(
        new Error("db down"),
      );
      const message = messageOf({
        kind: "analysis",
        jobId: "analyze_2_abcd1234",
        status: "completed",
        results: [],
      });

      await messageHandler(message);

      expect(message.nack).toHaveBeenCalled();
      expect(message.ack).not.toHaveBeenCalled();
    });
  });

  describe("onModuleDestroy", () => {
    it("cleans up subscription on shutdown", async () => {
      mockTopicExists.mockResolvedValue([true]);
      mockSubExists.mockResolvedValue([true]);

      await subscriber.onModuleInit();
      await subscriber.onModuleDestroy();

      expect(mockSubscriptionObj.removeAllListeners).toHaveBeenCalled();
      expect(mockSubscriptionObj.close).toHaveBeenCalled();
    });
  });
});
