import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { AnalyticsService } from "../modules/analytics/analytics.service";
import { type ArtistAnalyticsReportSource } from "../modules/analytics/analytics_bigquery_report";
import { AnalyticsWarehouseExportService } from "../modules/analytics/analytics_warehouse";
import { AnalyticsCatalogMetadataService } from "../modules/analytics/analytics_catalog_metadata.service";

function recentAnalyticsIso(minutes = 0) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - 1);
  date.setUTCHours(8, minutes, 0, 0);
  return date.toISOString();
}

describe("analytics", () => {
  it("aggregates plays and payouts by artist", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);
    const occurredAt = new Date(Date.now() - 60_000).toISOString();

    await ingest.ingest({
      eventName: "license.granted",
      occurredAt,
      payload: { artistId: "artist-1", trackId: "track-1", title: "Neon Drift" },
    });
    await ingest.ingest({
      eventName: "payment.settled",
      occurredAt,
      payload: {
        artistId: "artist-1",
        trackId: "track-1",
        title: "Neon Drift",
        amountUsd: 1.5,
        paymentToken: "0x0000000000000000000000000000000000000000",
        paymentAssetId: "local:eth",
        paymentAssetSymbol: "ETH",
        paymentAssetDecimals: 18,
        settlementAmount: "0.0005",
        settlementAmountUnits: "500000000000000",
      },
    });

    const result = await analytics.getArtistStats("artist-1", 7);
    expect(result.summary.totalPlays).toBe(1);
    expect(result.summary.totalPayoutUsd).toBe(1.5);
    // #2144: the "payout" figure is the gross settled sale amount, not the artist's net share.
    expect(result.summary.payoutBasis).toBe("gross_settled");
    expect(result.summary.payoutsByAsset).toEqual([
      expect.objectContaining({
        paymentToken: "0x0000000000000000000000000000000000000000",
        assetId: "local:eth",
        symbol: "ETH",
        settlementAmount: "0.0005",
        settlementAmountUnits: "500000000000000",
        canonicalAmountUsd: 1.5,
        count: 1,
      }),
    ]);
    expect(result.tracks[0].payoutUsd).toBe(1.5);
    expect(result.tracks[0].payoutsByAsset[0].symbol).toBe("ETH");
  });

  it("builds v1 dashboard breakdowns", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    await ingest.ingest({
      eventName: "license.granted",
      occurredAt: recentAnalyticsIso(30),
      payload: {
        artistId: "artist-2",
        trackId: "track-9",
        title: "Pulse",
        sessionId: "session-9",
        source: "agent",
      },
    });
    await ingest.ingest({
      eventName: "payment.settled",
      occurredAt: recentAnalyticsIso(31),
      payload: {
        artistId: "artist-2",
        trackId: "track-9",
        title: "Pulse",
        sessionId: "session-9",
        source: "agent",
        amountUsd: 2,
        paymentToken: "0x1111111111111111111111111111111111111111",
        paymentAssetId: "base-sepolia:usdc",
        paymentAssetSymbol: "USDC",
        paymentAssetDecimals: 6,
        settlementAmount: "2",
        settlementAmountUnits: "2000000",
      },
    });
    await ingest.ingest({
      eventName: "rights.route_decided",
      occurredAt: recentAnalyticsIso(32),
      payload: {
        artistId: "artist-2",
        releaseId: "release-9",
        route: "STANDARD_ESCROW",
        evidenceTypes: ["rights_metadata"],
        decisionReason: "artist profile verified",
      },
    });

    const result = await analytics.getArtistDashboard("artist-2", 30);
    expect(result.summary.totalPlays).toBe(1);
    expect(result.summary.payoutBasis).toBe("gross_settled");
    expect(result.export.payoutBasis).toBe("gross_settled");
    expect(result.sessions[0].payoutUsd).toBe(2);
    expect(result.sessions[0].payoutsByAsset[0]).toEqual(
      expect.objectContaining({
        symbol: "USDC",
        settlementAmount: "2",
        canonicalAmountUsd: 2,
      }),
    );
    expect(result.export.payoutsByAsset[0].symbol).toBe("USDC");
    expect(result.sources[0].source).toBe("agent");
    expect(result.protection).toEqual(
      expect.objectContaining({
        totalDecisions: 1,
        releasesWithDecisions: 1,
        marketplaceReadyReleases: 1,
        restrictedReleases: 0,
        blockedReleases: 0,
      }),
    );
    expect(result.protection.routes[0]).toEqual(
      expect.objectContaining({
        route: "STANDARD_ESCROW",
        decisions: 1,
        releases: 1,
      }),
    );
    expect(result.actions.map((action) => action.type)).toContain("review_marketplace_readiness");
    expect(result.actions.map((action) => action.type)).not.toContain("promote_top_track");
    expect(result.actions.map((action) => action.type)).not.toContain("start_listener_community");
  });

  it("derives artist action cards from aggregate dashboard signals", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "playback.completed",
        occurredAt: recentAnalyticsIso(10 + index),
        payload: {
          artistId: "artist-actions",
          trackId: "track-actions",
          title: "Signal Bloom",
          sessionId: `session-actions-${index}`,
          source: "web",
        },
      });
    }
    await ingest.ingest({
      eventName: "rights.route_decided",
      occurredAt: recentAnalyticsIso(20),
      payload: {
        artistId: "artist-actions",
        releaseId: "release-actions",
        route: "STANDARD_ESCROW",
        evidenceTypes: ["rights_metadata"],
        decisionReason: "artist profile verified",
      },
    });

    const result = await analytics.getArtistDashboard("artist-actions", 30);
    const cardsByType = new Map(result.actions.map((action) => [action.type, action]));

    expect(cardsByType.get("promote_top_track")).toEqual(expect.objectContaining({
      id: "promote_top_track:track-actions",
      priority: "medium",
      sourceSignal: expect.objectContaining({ category: "playback", count: 5 }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: true, minimumThreshold: 5 }),
      cta: expect.objectContaining({ href: "/player?trackId=track-actions" }),
    }));
    expect(cardsByType.get("review_marketplace_readiness")).toEqual(expect.objectContaining({
      sourceSignal: expect.objectContaining({ category: "marketplace", count: 1 }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: false }),
      cta: expect.objectContaining({ href: "/artist/listings" }),
    }));
    expect(cardsByType.get("start_listener_community")).toEqual(expect.objectContaining({
      sourceSignal: expect.objectContaining({ category: "community", count: 5 }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: true, minimumThreshold: 5 }),
      cta: expect.objectContaining({ href: "/artist/artist-actions?tab=community" }),
    }));
  });

  it("derives workflow action cards from thresholded Shows, holder, and remix signals", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.show_city_interest_joined",
        occurredAt: recentAnalyticsIso(10 + index),
        payload: {
          artistId: "artist-workflows",
          campaignId: "campaign-city",
          campaignSlug: "signal-bloom-paris",
          campaignStatus: "signal",
          roomId: "room-city",
          roomType: "show_city_demand",
          city: "Paris",
          country: "FR",
        },
      });
      await ingest.ingest({
        eventName: "community.campaign_update_viewed",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-workflows",
          campaignId: "campaign-update",
          campaignSlug: "signal-bloom-lyon",
          campaignStatus: "active",
          roomId: "room-supporter",
          roomType: "show_campaign_supporter",
          latestMessageId: "message-latest",
          visibleUpdateCount: 2,
        },
      });
      await ingest.ingest({
        eventName: "community.room_joined",
        occurredAt: recentAnalyticsIso(30 + index),
        payload: {
          artistId: "artist-workflows",
          roomId: "room-holder",
          roomType: "artist_holder",
        },
      });
      await ingest.ingest({
        eventName: "community.role_granted",
        occurredAt: recentAnalyticsIso(35 + index),
        payload: {
          artistId: "artist-workflows",
          campaignId: "campaign-update",
          roleType: "supporter",
          scopeType: "show_campaign",
          scopeId: "campaign-update",
          sourceType: "campaign_pledge",
          sourceId: `pledge-${index}`,
          visibility: "private",
        },
      });
      // Mixed remix signals (#1121): legacy minted remixes and Remix Studio
      // drafts both count toward the prepare_remix_challenge threshold.
      await ingest.ingest(
        index < 3
          ? {
              eventName: "remix.created",
              occurredAt: recentAnalyticsIso(40 + index),
              payload: {
                artistId: "artist-workflows",
                remixId: `remix-${index}`,
                creatorId: `creator-${index}`,
                sourceTrackId: "track-remix-source",
                stemIds: ["stem-1", "stem-2"],
              },
            }
          : {
              eventName: "remix.project_created",
              occurredAt: recentAnalyticsIso(40 + index),
              payload: {
                artistId: "artist-workflows",
                remixProjectId: `remix-project-${index}`,
                creatorId: `creator-${index}`,
                sourceTrackId: "track-remix-source",
                stemIds: ["stem-1", "stem-2"],
                mode: "stem_mix",
                policyVersion: "2026-06-11.v3",
              },
            },
      );
    }
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "community.show_city_interest_joined",
        occurredAt: recentAnalyticsIso(50 + index),
        payload: {
          artistId: "artist-workflows",
          campaignId: "campaign-small",
          campaignSlug: "small-group",
          roomId: "room-small",
          roomType: "show_city_demand",
          city: "Nice",
          country: "FR",
        },
      });
    }

    const result = await analytics.getArtistDashboard("artist-workflows", 30);
    const cardsByType = new Map(result.actions.map((action) => [action.type, action]));

    expect(cardsByType.get("review_show_city_demand")).toEqual(expect.objectContaining({
      id: "review_show_city_demand:campaign-city",
      reason: expect.stringContaining("5 aggregate city-interest joins"),
      sourceSignal: expect.objectContaining({ category: "shows", count: 5 }),
      cta: expect.objectContaining({ href: "/shows/signal-bloom-paris" }),
      privacy: expect.objectContaining({ thresholdApplied: true, minimumThreshold: 5 }),
    }));
    expect(cardsByType.get("post_campaign_update")).toEqual(expect.objectContaining({
      id: "post_campaign_update:campaign-update",
      sourceSignal: expect.objectContaining({ category: "shows", count: 5 }),
      cta: expect.objectContaining({ href: "/shows/signal-bloom-lyon" }),
    }));
    expect(cardsByType.get("create_holder_benefit")).toEqual(expect.objectContaining({
      title: "Create a holder benefit",
      reason: expect.stringContaining("no holder-benefit creation signal"),
      sourceSignal: expect.objectContaining({
        category: "community",
        summary: "Holder-room joins without recent benefit creation",
        count: 5,
      }),
      cta: expect.objectContaining({ href: "/artist/artist-workflows?tab=community" }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));
    expect(cardsByType.get("invite_holder_collectors")).toEqual(expect.objectContaining({
      sourceSignal: expect.objectContaining({ category: "community", count: 5 }),
      cta: expect.objectContaining({ href: "/artist/artist-workflows?tab=community" }),
    }));
    expect(cardsByType.get("reward_early_supporters")).toEqual(expect.objectContaining({
      id: "reward_early_supporters:campaign-update",
      reason: expect.stringContaining("5 aggregate supporter role grants"),
      sourceSignal: expect.objectContaining({
        category: "community",
        summary: "Campaign supporter role grants",
        count: 5,
      }),
      cta: expect.objectContaining({ href: "/artist/artist-workflows?tab=community" }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));
    expect(cardsByType.get("prepare_remix_challenge")).toEqual(expect.objectContaining({
      sourceSignal: expect.objectContaining({ category: "remix", count: 5 }),
      priority: "medium",
      cta: expect.objectContaining({ href: "/artist/listings?status=active" }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));
    expect(cardsByType.get("prepare_remix_challenge")?.cta.disabled).toBeUndefined();
    expect(JSON.stringify(result.actions)).not.toContain("campaign-small");
  });

  it("does not repeat holder-benefit creation cards when benefit creation is already visible", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.room_joined",
        occurredAt: recentAnalyticsIso(10 + index),
        payload: {
          artistId: "artist-holder-benefit-active",
          roomId: "room-holder-active",
          roomType: "artist_holder",
        },
      });
    }

    await ingest.ingest({
      eventName: "community.benefit_rule_created",
      occurredAt: recentAnalyticsIso(20),
      payload: {
        artistId: "artist-holder-benefit-active",
        benefitRuleId: "benefit-rule-active",
        benefitType: "room_access",
        status: "active",
      },
    });

    const result = await analytics.getArtistDashboard("artist-holder-benefit-active", 30);
    const cardTypes = result.actions.map((action) => action.type);

    expect(cardTypes).not.toContain("create_holder_benefit");
    expect(cardTypes).toContain("invite_holder_collectors");
  });

  it("derives early-supporter reward cards from supporter room joins without small-group leakage", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.campaign_room_joined",
        occurredAt: recentAnalyticsIso(10 + index),
        payload: {
          artistId: "artist-supporter-rewards",
          campaignId: "campaign-supporter-room",
          campaignSlug: "supporter-room-signal",
          roomId: "room-supporter-rewards",
          roomType: "show_campaign_supporter",
        },
      });
    }
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "community.campaign_room_joined",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-supporter-small",
          campaignId: "campaign-supporter-small",
          roomId: "room-supporter-small",
          roomType: "show_campaign_supporter",
        },
      });
    }

    const result = await analytics.getArtistDashboard("artist-supporter-rewards", 30);
    expect(result.actions).toContainEqual(expect.objectContaining({
      id: "reward_early_supporters:campaign-supporter-room",
      reason: expect.stringContaining("5 aggregate supporter-room joins"),
      sourceSignal: expect.objectContaining({
        category: "community",
        summary: "Campaign supporter room joins",
        count: 5,
      }),
      cta: expect.objectContaining({ href: "/artist/artist-supporter-rewards?tab=community" }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));

    const smallResult = await analytics.getArtistDashboard("artist-supporter-small", 30);
    expect(smallResult.actions.map((action) => action.type)).not.toContain("reward_early_supporters");
  });

  it("derives marketplace lifecycle and pricing action cards from attributed marketplace signals", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(10),
      payload: {
        artistId: "artist-marketplace-actions",
        statusFilter: "all",
        activeCount: 2,
        expiredCount: 3,
        expiringSoonCount: 1,
        relistableCount: 3,
        totalListings: 6,
      },
    });

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "marketplace.purchase_intent",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-marketplace-actions",
          listingId: `listing-${index}`,
          stemId: "stem-priced",
          licenseType: "personal",
          amount: "1",
          paymentMethod: "onchain",
        },
      });
    }
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "marketplace.purchase_intent",
        occurredAt: recentAnalyticsIso(40 + index),
        payload: {
          artistId: "artist-marketplace-small",
          listingId: `listing-small-${index}`,
          stemId: "stem-small",
        },
      });
    }

    const result = await analytics.getArtistDashboard("artist-marketplace-actions", 30);
    const cardsByType = new Map(result.actions.map((action) => [action.type, action]));

    expect(cardsByType.get("relist_expired_inventory")).toEqual(expect.objectContaining({
      reason: expect.stringContaining("3 listings can be relisted"),
      sourceSignal: expect.objectContaining({ category: "marketplace", count: 3 }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: false }),
      cta: expect.objectContaining({ href: "/artist/listings?status=expired" }),
    }));
    expect(cardsByType.get("improve_marketplace_conversion")).toEqual(expect.objectContaining({
      title: "Improve marketplace checkout conversion",
      reason: expect.stringContaining("5 aggregate purchase intents and no settled commerce"),
      sourceSignal: expect.objectContaining({
        category: "marketplace",
        summary: "Purchase intent without settled commerce",
        count: 5,
      }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: true, minimumThreshold: 5 }),
      cta: expect.objectContaining({ href: "/artist/listings?status=active" }),
    }));
    expect(cardsByType.get("review_marketplace_pricing")).toBeUndefined();

    const smallResult = await analytics.getArtistDashboard("artist-marketplace-small", 30);
    expect(smallResult.actions.map((action) => action.type)).not.toContain("improve_marketplace_conversion");
  });

  it("keeps generic pricing review when purchase intent has settled commerce", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "marketplace.purchase_intent",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-marketplace-priced",
          listingId: `listing-priced-${index}`,
          stemId: "stem-priced-settled",
          licenseType: "remix",
          amount: "1",
          paymentMethod: "onchain",
        },
      });
    }
    await ingest.ingest({
      eventName: "commerce.settled",
      occurredAt: recentAnalyticsIso(40),
      payload: {
        artistId: "artist-marketplace-priced",
        trackId: "stem-priced-settled",
        paymentId: "payment-priced",
        canonicalAmountUsd: 12,
        settlementAsset: "USDC",
      },
    });

    const result = await analytics.getArtistDashboard("artist-marketplace-priced", 30);
    const cardsByType = new Map(result.actions.map((action) => [action.type, action]));

    expect(cardsByType.get("review_marketplace_pricing")).toEqual(expect.objectContaining({
      reason: expect.stringContaining("5 aggregate purchase intents"),
      sourceSignal: expect.objectContaining({ category: "marketplace", count: 5 }),
      privacy: expect.objectContaining({ aggregateOnly: true, thresholdApplied: true, minimumThreshold: 5 }),
      cta: expect.objectContaining({ href: "/artist/listings?status=active" }),
    }));
    expect(cardsByType.get("improve_marketplace_conversion")).toBeUndefined();
  });

  it("keeps generic pricing review when purchase intent settles via payment.settled", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "marketplace.purchase_intent",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-marketplace-payment-settled",
          listingId: `listing-payment-${index}`,
          stemId: "stem-payment-settled",
          licenseType: "remix",
          amount: "1",
          paymentMethod: "onchain",
        },
      });
    }
    // Production settlements are emitted as `payment.settled`, not `commerce.settled`.
    await ingest.ingest({
      eventName: "payment.settled",
      occurredAt: recentAnalyticsIso(40),
      payload: {
        artistId: "artist-marketplace-payment-settled",
        trackId: "stem-payment-settled",
        paymentId: "payment-settled-1",
        amountUsd: 12,
      },
    });

    const result = await analytics.getArtistDashboard("artist-marketplace-payment-settled", 30);
    const cardsByType = new Map(result.actions.map((action) => [action.type, action]));

    expect(cardsByType.get("review_marketplace_pricing")).toEqual(expect.objectContaining({
      reason: expect.stringContaining("5 aggregate purchase intents"),
      sourceSignal: expect.objectContaining({ category: "marketplace", count: 5 }),
      cta: expect.objectContaining({ href: "/artist/listings?status=active" }),
    }));
    expect(cardsByType.get("improve_marketplace_conversion")).toBeUndefined();
  });

  it("derives remix supply pricing cards from attributed remix demand and empty active inventory", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(10),
      payload: {
        artistId: "artist-remix-pricing-high",
        statusFilter: "active",
        activeCount: 0,
        expiredCount: 2,
        expiringSoonCount: 0,
        relistableCount: 2,
        totalListings: 2,
      },
    });
    // Server-attributed demand only (#1168 review): remix.project_created
    // carries the source artistId resolved server-side. remix.cta_* product
    // events have no artistId in production and must not count (regression
    // below).
    for (let index = 0; index < 25; index += 1) {
      await ingest.ingest({
        eventName: index % 2 === 0 ? "remix.project_created" : "remix.created",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-remix-pricing-high",
          remixProjectId: `project-high-${index}`,
          remixId: `remix-high-${index}`,
          creatorId: `creator-${index}`,
          sourceTrackId: "track-remix-demand",
          stemIds: ["stem-demand"],
        },
      });
    }

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(60),
      payload: {
        artistId: "artist-remix-pricing-medium",
        statusFilter: "active",
        activeCount: 0,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 0,
      },
    });
    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "remix.project_created",
        occurredAt: recentAnalyticsIso(70 + index),
        payload: {
          artistId: "artist-remix-pricing-medium",
          remixProjectId: `project-medium-${index}`,
          sourceTrackId: "track-remix-medium",
          stemIds: ["stem-medium"],
        },
      });
    }

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(90),
      payload: {
        artistId: "artist-remix-pricing-small",
        statusFilter: "active",
        activeCount: 0,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 0,
      },
    });
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "remix.cta_clicked",
        occurredAt: recentAnalyticsIso(100 + index),
        payload: {
          artistId: "artist-remix-pricing-small",
          trackId: "track-remix-small",
        },
      });
    }

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(120),
      payload: {
        artistId: "artist-remix-pricing-active",
        statusFilter: "active",
        activeCount: 1,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 1,
      },
    });
    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "remix.cta_clicked",
        occurredAt: recentAnalyticsIso(130 + index),
        payload: {
          artistId: "artist-remix-pricing-active",
          trackId: "track-remix-active",
        },
      });
    }

    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(150),
      payload: {
        artistId: "artist-remix-pricing-unattributed",
        statusFilter: "active",
        activeCount: 0,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 0,
      },
    });
    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "remix.cta_clicked",
        occurredAt: recentAnalyticsIso(160 + index),
        payload: {
          trackId: "track-remix-unattributed",
        },
      });
    }

    const highResult = await analytics.getArtistDashboard("artist-remix-pricing-high", 30);
    const highCard = new Map(highResult.actions.map((action) => [action.type, action])).get(
      "review_remix_supply_pricing",
    );
    expect(highCard).toEqual(expect.objectContaining({
      priority: "high",
      confidence: 0.8,
      reason: expect.stringContaining("25 aggregate remix demand signals"),
      sourceSignal: expect.objectContaining({
        category: "remix",
        summary: "Remix demand with no active owner inventory",
        count: 25,
      }),
      cta: expect.objectContaining({ href: "/artist/listings?status=active" }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));

    const mediumResult = await analytics.getArtistDashboard("artist-remix-pricing-medium", 30);
    expect(new Map(mediumResult.actions.map((action) => [action.type, action])).get("review_remix_supply_pricing"))
      .toEqual(expect.objectContaining({
        priority: "medium",
        confidence: 0.66,
        sourceSignal: expect.objectContaining({ count: 5 }),
      }));

    const smallResult = await analytics.getArtistDashboard("artist-remix-pricing-small", 30);
    expect(smallResult.actions.map((action) => action.type)).not.toContain("review_remix_supply_pricing");

    const activeResult = await analytics.getArtistDashboard("artist-remix-pricing-active", 30);
    expect(activeResult.actions.map((action) => action.type)).not.toContain("review_remix_supply_pricing");

    const unattributedResult = await analytics.getArtistDashboard("artist-remix-pricing-unattributed", 30);
    expect(unattributedResult.actions.map((action) => action.type)).not.toContain("review_remix_supply_pricing");
  });

  it("derives fan-triage cards from attributed community messages without recent artist updates", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);
    const encodedArtistId = "artist fan/triage";

    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.message_created",
        occurredAt: recentAnalyticsIso(10 + index),
        payload: {
          artistId: encodedArtistId,
          roomId: "room-fan-triage",
          messageId: `message-fan-${index}`,
          messageType: "message",
        },
      });
    }
    for (let index = 0; index < 25; index += 1) {
      await ingest.ingest({
        eventName: "community.message_created",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-fan-triage-high",
          roomId: "room-fan-triage-high",
          messageId: `message-fan-high-${index}`,
          messageType: "message",
        },
      });
    }
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "community.message_created",
        occurredAt: recentAnalyticsIso(50 + index),
        payload: {
          artistId: "artist-fan-triage-small",
          roomId: "room-fan-triage-small",
          messageId: `message-fan-small-${index}`,
          messageType: "message",
        },
      });
    }
    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.message_created",
        occurredAt: recentAnalyticsIso(70 + index),
        payload: {
          artistId: "artist-fan-triage-active",
          roomId: "room-fan-triage-active",
          messageId: `message-fan-active-${index}`,
          messageType: "message",
        },
      });
    }
    await ingest.ingest({
      eventName: "community.message_created",
      occurredAt: recentAnalyticsIso(80),
      payload: {
        artistId: "artist-fan-triage-active",
        roomId: "room-fan-triage-active",
        messageId: "message-artist-update",
        messageType: "announcement",
      },
    });
    for (let index = 0; index < 5; index += 1) {
      await ingest.ingest({
        eventName: "community.message_created",
        occurredAt: recentAnalyticsIso(90 + index),
        payload: {
          roomId: "room-fan-triage-unattributed",
          messageId: `message-fan-unattributed-${index}`,
          messageType: "message",
        },
      });
    }

    const result = await analytics.getArtistDashboard(encodedArtistId, 30);
    const card = new Map(result.actions.map((action) => [action.type, action])).get("triage_fan_questions");
    expect(card).toEqual(expect.objectContaining({
      priority: "medium",
      confidence: 0.64,
      reason: expect.stringContaining("5 aggregate fan messages"),
      sourceSignal: expect.objectContaining({
        category: "community",
        summary: "Fan messages without recent artist updates",
        count: 5,
      }),
      cta: expect.objectContaining({ href: `/artist/${encodeURIComponent(encodedArtistId)}?tab=community` }),
      privacy: expect.objectContaining({
        aggregateOnly: true,
        thresholdApplied: true,
        minimumThreshold: 5,
      }),
    }));

    const highResult = await analytics.getArtistDashboard("artist-fan-triage-high", 30);
    expect(new Map(highResult.actions.map((action) => [action.type, action])).get("triage_fan_questions")).toEqual(
      expect.objectContaining({
        priority: "high",
        confidence: 0.78,
        sourceSignal: expect.objectContaining({ count: 25 }),
      }),
    );

    const smallResult = await analytics.getArtistDashboard("artist-fan-triage-small", 30);
    expect(smallResult.actions.map((action) => action.type)).not.toContain("triage_fan_questions");

    const activeResult = await analytics.getArtistDashboard("artist-fan-triage-active", 30);
    expect(activeResult.actions.map((action) => action.type)).not.toContain("triage_fan_questions");

    const unattributedResult = await analytics.getArtistDashboard("room-fan-triage-unattributed", 30);
    expect(unattributedResult.actions.map((action) => action.type)).not.toContain("triage_fan_questions");
  });

  it("does not count remix CTA product events toward remix supply demand (#1168 review)", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    // In production remix.cta_* payloads carry no artistId (compact payloads,
    // #1160); even a payload that smuggles one must not feed the artist-facing
    // demand signal — demand counts server-attributed drafts only.
    await ingest.ingest({
      eventName: "marketplace.owner_inventory_viewed",
      occurredAt: recentAnalyticsIso(10),
      payload: {
        artistId: "artist-cta-only",
        statusFilter: "active",
        activeCount: 0,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 0,
      },
    });
    for (let index = 0; index < 25; index += 1) {
      await ingest.ingest({
        eventName: index % 2 === 0 ? "remix.cta_clicked" : "remix.cta_impression",
        occurredAt: recentAnalyticsIso(20 + index),
        payload: {
          artistId: "artist-cta-only",
          trackId: "track-cta-only",
          state: "license_required",
          variant: "button",
        },
      });
    }

    const result = await analytics.getArtistDashboard("artist-cta-only", 30);
    expect(result.actions.map((action) => action.type)).not.toContain(
      "review_remix_supply_pricing",
    );

    // Below the floor, attributed drafts alone must not fire the card either.
    for (let index = 0; index < 4; index += 1) {
      await ingest.ingest({
        eventName: "remix.project_created",
        occurredAt: recentAnalyticsIso(60 + index),
        payload: {
          artistId: "artist-cta-only",
          remixProjectId: `project-below-floor-${index}`,
          sourceTrackId: "track-cta-only",
          stemIds: ["stem-1"],
        },
      });
    }
    const belowFloor = await analytics.getArtistDashboard("artist-cta-only", 30);
    expect(belowFloor.actions.map((action) => action.type)).not.toContain(
      "review_remix_supply_pricing",
    );
  });

  it("reads current reports from analytics facts generated by warehouse layers", async () => {
    const ingest = new AnalyticsIngestService();
    const warehouse = new AnalyticsWarehouseExportService(ingest);
    const analytics = new AnalyticsService(ingest, warehouse);

    await ingest.ingest({
      eventName: "playback.completed",
      occurredAt: recentAnalyticsIso(60),
      payload: {
        artistId: "artist-warehouse",
        trackId: "track-warehouse",
        title: "Fact Pattern",
        sessionId: "session-warehouse",
        source: "web",
      },
    });
    await ingest.ingest({
      eventName: "commerce.settled",
      occurredAt: recentAnalyticsIso(61),
      payload: {
        artistId: "artist-warehouse",
        trackId: "track-warehouse",
        title: "Fact Pattern",
        sessionId: "session-warehouse",
        source: "web",
        canonicalAmountUsd: 3.25,
        paymentToken: "0x2222222222222222222222222222222222222222",
        paymentAssetId: "base:usdc",
        paymentAssetSymbol: "USDC",
        paymentAssetDecimals: 6,
        settlementAmount: "3.25",
        settlementAmountUnits: "3250000",
      },
    });

    const result = await analytics.getArtistDashboard("artist-warehouse", 30);

    expect(result.summary.totalPlays).toBe(1);
    expect(result.summary.totalPayoutUsd).toBe(3.25);
    expect(result.tracks[0]).toEqual(
      expect.objectContaining({
        trackId: "track-warehouse",
        title: "Fact Pattern",
        plays: 1,
        payoutUsd: 3.25,
      }),
    );
    expect(result.sessions[0]).toEqual(
      expect.objectContaining({
        sessionId: "session-warehouse",
        plays: 1,
        payoutUsd: 3.25,
      }),
    );
    expect(result.sources[0]).toEqual(expect.objectContaining({ source: "web", plays: 1 }));
  });

  it("enriches dashboard track names from catalog metadata when facts omit titles", async () => {
    const ingest = new AnalyticsIngestService();
    const warehouse = new AnalyticsWarehouseExportService(ingest);
    const catalogMetadata: Pick<AnalyticsCatalogMetadataService, "findTracks"> = {
      findTracks: jest.fn().mockResolvedValue(
        new Map([
          [
            "track-metadata",
            {
              trackId: "track-metadata",
              title: "Zongi Sanga",
              releaseId: "release-metadata",
              releaseTitle: "Extra Musica",
              artistId: "artist-metadata",
              artistName: "Grey",
              managerArtistId: "artist-metadata",
              managerArtistName: "Manager Grey",
              creditedArtistId: "credited-grey",
              creditedArtistName: "Grey",
              creditedArtistIds: ["credited-grey"],
              creditedArtistNames: ["Grey"],
            },
          ],
        ]),
      ),
    };
    const analytics = new AnalyticsService(
      ingest,
      warehouse,
      undefined,
      catalogMetadata as AnalyticsCatalogMetadataService,
    );

    await ingest.ingest({
      eventName: "playback.completed",
      occurredAt: recentAnalyticsIso(60),
      payload: {
        artistId: "artist-metadata",
        trackId: "track-metadata",
        sessionId: "session-metadata",
        source: "web_player",
      },
    });

    const result = await analytics.getArtistDashboard("artist-metadata", 30);

    expect(catalogMetadata.findTracks).toHaveBeenCalledWith(["track-metadata"]);
    expect(result.topTracks[0]).toEqual(
      expect.objectContaining({
        trackId: "track-metadata",
        title: "Zongi Sanga",
        plays: 1,
      }),
    );
    expect(result.trackPerformance[0]).toEqual(
      expect.objectContaining({
        trackId: "track-metadata",
        title: "Zongi Sanga",
      }),
    );
  });

  it("returns explicit no-data metadata instead of placeholder dashboard values", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);

    const result = await analytics.getArtistDashboard("artist-empty", 30);

    expect(result.summary.totalPlays).toBe(0);
    expect(result.summary.totalPayoutUsd).toBe(0);
    expect(result.tracks).toEqual([]);
    expect(result.playsOverTime).toEqual([]);
    expect(result.meta).toEqual(
      expect.objectContaining({
        source: "warehouse_export",
        isEmpty: true,
        freshness: { asOf: null, lagSeconds: null },
      }),
    );
    expect(result.listenerGrowth.status).toBe("unavailable");
    expect(result.protection).toEqual({
      totalDecisions: 0,
      releasesWithDecisions: 0,
      marketplaceReadyReleases: 0,
      restrictedReleases: 0,
      blockedReleases: 0,
      routes: [],
    });
  });

  it("builds aggregate AI DJ recommendation quality metrics without user drilldowns", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);
    const base = Date.now() - 60_000;
    const at = (offsetMs: number) => new Date(base + offsetMs).toISOString();

    await ingest.ingest({
      eventName: "agent.intent_selected",
      occurredAt: at(0),
      subjectType: "agent_config",
      subjectId: "agent-config-1",
      payload: {
        source: "agent_session_intent_panel",
        intent: "focus",
        intentName: "Neural Flow",
        mood: "focused",
        tasteSignalSource: "bigquery",
        materializationVersion: "baseline/v1",
      },
    });
    await ingest.ingest({
      eventName: "agent.session_started",
      occurredAt: at(1_000),
      sessionId: "agent-session-1",
      subjectType: "agent_session",
      subjectId: "agent-session-1",
      payload: {
        source: "agent_session_intent_panel",
        intent: "focus",
        intentName: "Neural Flow",
        strategy: "model-assisted",
        tasteSignalSource: "bigquery",
        materializationVersion: "baseline/v1",
      },
    });
    await ingest.ingest({
      eventName: "agent.next_pick_requested",
      occurredAt: at(2_000),
      sessionId: "agent-session-1",
      subjectType: "agent_session",
      subjectId: "agent-session-1",
      payload: {
        source: "agent_next_pick_card",
        status: "ok",
        trackId: "track-agent-1",
        intent: "focus",
        intentName: "Neural Flow",
        strategy: "model-assisted",
        tasteSignalSource: "bigquery",
        materializationVersion: "baseline/v1",
      },
    });
    await ingest.ingest({
      eventName: "playback.completed",
      occurredAt: at(3_000),
      sessionId: "agent-session-1",
      subjectType: "track",
      subjectId: "track-agent-1",
      payload: {
        source: "agent_queue",
        artistId: "artist-agent",
        trackId: "track-agent-1",
        completionRatio: 0.92,
        firstPick: true,
      },
    });
    await ingest.ingest({
      eventName: "library.saved",
      occurredAt: at(4_000),
      sessionId: "agent-session-1",
      subjectType: "track",
      subjectId: "track-agent-1",
      payload: {
        source: "agent_queue",
        trackId: "track-agent-1",
      },
    });
    await ingest.ingest({
      eventName: "commerce.settled",
      occurredAt: at(5_000),
      sessionId: "agent-session-1",
      subjectType: "track",
      subjectId: "track-agent-1",
      payload: {
        source: "agent_purchase",
        trackId: "track-agent-1",
        canonicalAmountUsd: 2.5,
      },
    });
    await ingest.ingest({
      eventName: "agent.session_stopped",
      occurredAt: at(6_000),
      sessionId: "agent-session-1",
      subjectType: "agent_session",
      subjectId: "agent-session-1",
      payload: {
        source: "agent_command_bar",
        intent: "focus",
        intentName: "Neural Flow",
        sessionDurationMs: 180000,
      },
    });
    await ingest.ingest({
      eventName: "playback.completed",
      occurredAt: at(7_000),
      subjectType: "track",
      subjectId: "track-unrelated",
      payload: {
        source: "web_player",
        artistId: "artist-unrelated",
        trackId: "track-unrelated",
        completionRatio: 1,
      },
    });

    const result = await analytics.getAgentQualityDashboard(7);

    expect(result.summary.sessionsStarted).toBe(1);
    expect(result.summary.nextPickRequests).toBe(1);
    expect(result.summary.acceptedPicks).toBe(1);
    expect(result.summary.acceptanceRate).toBe(1);
    expect(result.summary.playbackCompletions).toBe(1);
    expect(result.summary.saves).toBe(1);
    expect(result.summary.purchases).toBe(1);
    expect(result.summary.purchaseUsd).toBe(2.5);
    expect(result.summary.averageSessionDurationMs).toBe(180000);
    expect(result.intentBreakdown[0]).toEqual(
      expect.objectContaining({
        key: "focus",
        label: "Neural Flow",
        acceptanceRate: 1,
      }),
    );
    expect(result.tasteSourceBreakdown[0]).toEqual(
      expect.objectContaining({
        key: "bigquery",
      }),
    );
    expect(result.versionBreakdown[0]).toEqual(
      expect.objectContaining({
        key: "baseline/v1",
      }),
    );
    expect(result.privacy.excludes).toContain("actor ids");
  });

  it("aggregates dashboard metrics from a BigQuery-backed report source", async () => {
    const ingest = new AnalyticsIngestService();
    const reportSource: ArtistAnalyticsReportSource = {
      async listArtistFacts() {
        return {
          facts: [
            {
              factId: "fact_play",
              factType: "playback_event",
              eventId: "evt_play",
              occurredAt: "2026-05-20T10:00:00.000Z",
              occurredDate: "2026-05-20",
              artistId: "artist-bq",
              trackId: "track-bq",
              count: 1,
              dimensions: {
                eventName: "playback.completed",
                title: "Warehouse Signal",
                sessionId: "session-bq",
                source: "web",
              },
            },
            {
              factId: "fact_play_2",
              factType: "playback_event",
              eventId: "evt_play_2",
              occurredAt: "2026-05-20T10:00:30.000Z",
              occurredDate: "2026-05-20",
              artistId: "artist-bq",
              trackId: "track-bq",
              count: 1,
              dimensions: {
                eventName: "playback.completed",
                title: "Warehouse Signal",
                sessionId: "session-bq-2",
                source: "web",
              },
            },
            {
              factId: "fact_rights",
              factType: "rights_event",
              eventId: "evt_rights",
              occurredAt: "2026-05-20T10:02:00.000Z",
              occurredDate: "2026-05-20",
              artistId: "artist-bq",
              releaseId: "release-bq",
              count: 1,
              dimensions: {
                eventName: "rights.route_decided",
                route: "QUARANTINED_REVIEW",
              },
            },
            {
              factId: "fact_payout",
              factType: "commerce_event",
              eventId: "evt_payout",
              occurredAt: "2026-05-20T10:01:00.000Z",
              occurredDate: "2026-05-20",
              artistId: "artist-bq",
              trackId: "track-bq",
              canonicalAmountUsd: 4.5,
              count: 1,
              dimensions: {
                eventName: "commerce.settled",
                title: "Warehouse Signal",
                sessionId: "session-bq",
                source: "web",
                paymentToken: "0x3333333333333333333333333333333333333333",
                paymentAssetId: "base:usdc",
                paymentAssetSymbol: "USDC",
                paymentAssetDecimals: 6,
                settlementAmountUnits: "4500000",
              },
            },
          ],
          views: [
            {
              viewName: "daily_event_artist_track",
              grain: "day_event_artist_track",
              date: "2026-05-20",
              eventName: "playback.completed",
              artistId: "artist-bq",
              trackId: "track-bq",
              eventCount: 1,
              playCount: 1,
              payoutUsd: 0,
            },
            {
              viewName: "daily_event_artist_track",
              grain: "day_event_artist_track",
              date: "2026-05-20",
              eventName: "commerce.settled",
              artistId: "artist-bq",
              trackId: "track-bq",
              eventCount: 1,
              playCount: 0,
              payoutUsd: 4.5,
            },
          ],
          metadata: {
            source: "bigquery",
            generatedAt: "2026-05-22T12:00:00.000Z",
            timeWindow: {
              from: "2026-04-22T12:00:00.000Z",
              to: "2026-05-22T12:00:00.000Z",
              days: 30,
            },
            freshness: {
              asOf: "2026-05-20T10:01:00.000Z",
              lagSeconds: 179940,
            },
            isEmpty: false,
            cache: {
              hit: false,
              ttlSeconds: 60,
            },
          },
        };
      },
    };
    const analytics = new AnalyticsService(ingest, undefined, reportSource);

    const result = await analytics.getArtistDashboard("artist-bq", 30);

    expect(result.summary.totalPlays).toBe(2);
    expect(result.summary.totalPayoutUsd).toBe(4.5);
    expect(result.topTracks[0]).toEqual(
      expect.objectContaining({
        trackId: "track-bq",
        title: "Warehouse Signal",
        plays: 2,
        payoutUsd: 4.5,
      }),
    );
    expect(result.playsOverTime).toEqual([{ date: "2026-05-20", plays: 2, payoutUsd: 4.5 }]);
    expect(result.trackPerformance[0].payoutsByAsset[0]).toEqual(
      expect.objectContaining({
        symbol: "USDC",
        settlementAmount: "4.5",
        canonicalAmountUsd: 4.5,
      }),
    );
    expect(result.protection.restrictedReleases).toBe(1);
    expect(result.protection.routes[0]).toEqual(
      expect.objectContaining({
        route: "QUARANTINED_REVIEW",
        latestDecisionAt: "2026-05-20T10:02:00.000Z",
      }),
    );
    expect(result.meta.source).toBe("bigquery");
    expect(result.export.freshness.asOf).toBe("2026-05-20T10:01:00.000Z");
  });

  it("reconciles playsOverTime with totalPlays when BigQuery facts carry count=0 (#1425)", async () => {
    // The BigQuery fact mapping defaults count with `?? 1`, which does NOT catch
    // a stored 0 — so play facts can arrive with count=0. Before the fix,
    // playsOverTime summed `fact.count` and read near-zero while the totals read
    // correctly (the reported staging regression). It must count one play per
    // play-event fact, like every other tile.
    const ingest = new AnalyticsIngestService();
    const playFact = (id: string, date: string) => ({
      factId: id,
      factType: "playback_event",
      eventId: id,
      occurredAt: `${date}T10:00:00.000Z`,
      occurredDate: date,
      artistId: "artist-z",
      trackId: "track-z",
      count: 0, // BigQuery stored zero — the bug trigger
      dimensions: {
        eventName: "playback.completed",
        title: "Zero Count",
        sessionId: id,
        source: "web_player",
      },
    });
    const reportSource: ArtistAnalyticsReportSource = {
      async listArtistFacts() {
        return {
          facts: [
            playFact("z1", "2026-05-20"),
            playFact("z2", "2026-05-20"),
            playFact("z3", "2026-05-21"),
          ],
          views: [],
          metadata: {
            source: "bigquery",
            generatedAt: "2026-05-22T12:00:00.000Z",
            timeWindow: {
              from: "2026-04-22T12:00:00.000Z",
              to: "2026-05-22T12:00:00.000Z",
              days: 30,
            },
            freshness: { asOf: "2026-05-21T10:00:00.000Z", lagSeconds: 0 },
            isEmpty: false,
            cache: { hit: false, ttlSeconds: 60 },
          },
        };
      },
    };
    const analytics = new AnalyticsService(ingest, undefined, reportSource);

    const result = await analytics.getArtistDashboard("artist-z", 30);

    // Three play facts → 3 plays everywhere, regardless of the bogus count=0.
    expect(result.summary.totalPlays).toBe(3);
    const seriesTotal = result.playsOverTime.reduce((sum, r) => sum + r.plays, 0);
    const trackTotal = result.trackPerformance.reduce((sum, t) => sum + t.plays, 0);
    const sourceTotal = result.sources.reduce((sum, s) => sum + s.plays, 0);
    // The reconciliation invariant — the whole point of #1425. Before the fix,
    // seriesTotal was 0 here while totalPlays was 3.
    expect(seriesTotal).toBe(3);
    expect(trackTotal).toBe(3);
    expect(sourceTotal).toBe(3);
    // Series bucketed correctly by date (2 on the 20th, 1 on the 21st).
    expect(result.playsOverTime).toEqual([
      { date: "2026-05-20", plays: 2, payoutUsd: 0 },
      { date: "2026-05-21", plays: 1, payoutUsd: 0 },
    ]);
  });
});
