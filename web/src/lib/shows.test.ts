import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCampaignForViewer,
  listCampaignsForViewer,
  discoverShowCampaignOnChain,
  buildCatalogArtistCandidates,
  campaignArtistHref,
  campaignEditHref,
  campaignHref,
  canonicalCampaignRedirect,
  createPledgeIntent,
  createShowCampaignDraft,
  findArtistCampaigns,
  releaseCampaignArtistIdentity,
  campaignDisplayInitial,
  campaignDisplayTitle,
  campaignStatusBadge,
  campaignRouteCode,
  filterActionableCampaigns,
  isPledgeWindowClosed,
  campaignTrustState,
  campaignTerms,
  pledgeStateLabel,
  maskAddress,
  chainName,
  releasePolicyLabel,
  campaignDisputeView,
  campaignPledgeAvailability,
  campaignFeeNotice,
  formatCampaignFeePercent,
  pledgeConfirmSummary,
  refundDisclosure,
  pledgeDemandGeo,
  showsCampaignListPath,
  validateCampaignDeadlines,
  getCampaign,
  listCampaigns,
  sourceReleaseArtistOptionIds,
  sourceReleaseIdForArtistChoice,
  updateShowCampaignDraft,
  type Campaign,
} from "./shows";
import type { Release } from "./api";

describe("Shows campaign presentation", () => {
  it("filters refund and terminal campaigns from discovery surfaces", () => {
    const campaigns = [
      { id: "active", rawStatus: "active" },
      { id: "funded", rawStatus: "funded" },
      { id: "booking-confirmed", rawStatus: "booking_confirmed" },
      { id: "refund", rawStatus: "refund_available" },
      { id: "cancelled", rawStatus: "cancelled" },
      { id: "failed", rawStatus: "failed" },
      { id: "refunded", rawStatus: "refunded" },
      { id: "released", rawStatus: "released" },
    ];

    expect(filterActionableCampaigns(campaigns).map((campaign) => campaign.id)).toEqual([
      "active",
      "funded",
      "booking-confirmed",
    ]);
  });

  it("builds campaign list query paths for operator filters", () => {
    expect(showsCampaignListPath()).toBe("/shows/campaigns");
    expect(showsCampaignListPath({ scope: "all" })).toBe("/shows/campaigns?scope=all");
    expect(showsCampaignListPath({ status: "cancelled" })).toBe("/shows/campaigns?status=cancelled");
    expect(showsCampaignListPath({ scope: "all", status: "released" })).toBe(
      "/shows/campaigns?status=released",
    );
  });

  it("labels non-actionable campaign states for operator list cards", () => {
    expect(campaignStatusBadge({ rawStatus: "active" })).toBeNull();
    expect(campaignStatusBadge({ rawStatus: "cancelled" })).toEqual({
      label: "Cancelled - refunds open",
      tone: "danger",
    });
    expect(campaignStatusBadge({ rawStatus: "refund_available" })).toEqual({
      label: "Refunds open",
      tone: "warning",
    });
    expect(campaignStatusBadge({ rawStatus: "released" })).toEqual({
      label: "Released",
      tone: "neutral",
    });
  });

  it("uses the campaign title as the public display identity", () => {
    const campaign = {
      title: "Sennarin in Paris",
      artistName: "green",
      city: "Paris",
    };

    expect(campaignDisplayTitle(campaign)).toBe("Sennarin in Paris");
    expect(campaignDisplayInitial(campaign)).toBe("S");
    expect(campaignRouteCode(campaign)).toBe("SEN-PAR");
  });

  it("builds slug-based campaign and edit URLs, encoding the slug", () => {
    expect(campaignHref({ id: "my-show" })).toBe("/shows/my-show");
    expect(campaignEditHref({ id: "my-show" })).toBe("/shows/my-show/edit");
    expect(campaignHref({ id: "a b/c" })).toBe("/shows/a%20b%2Fc");
    expect(campaignEditHref({ id: "a b/c" })).toBe("/shows/a%20b%2Fc/edit");
  });

  it("redirects a campaign reached by internal id to its slug URL (#2130)", () => {
    const campaign = { id: "my-show" };
    const uuid = "3f0c1a52-8f5e-4c1e-9d7a-2b6f1e0c9a41";

    expect(canonicalCampaignRedirect("my-show", campaign)).toBeNull();
    expect(canonicalCampaignRedirect("my-show", campaign, "/edit")).toBeNull();
    expect(canonicalCampaignRedirect(uuid, campaign)).toBe("/shows/my-show");
    expect(canonicalCampaignRedirect(uuid, campaign, "/edit")).toBe("/shows/my-show/edit");
  });

  it("falls back to the platform artist name when a legacy campaign has no title", () => {
    const campaign = {
      title: "",
      artistName: "green",
      city: "Paris",
    };

    expect(campaignDisplayTitle(campaign)).toBe("green in Paris");
    expect(campaignDisplayInitial(campaign)).toBe("G");
  });

  it("builds campaign artist choices from declared catalog credits, not uploaders", () => {
    const releases = [
      {
        id: "release-1",
        artistId: "profile-green",
        title: "Dignified",
        status: "ready",
        type: "single",
        primaryArtist: "SennaRin",
        explicit: false,
        createdAt: "2026-05-01T00:00:00.000Z",
        artist: { id: "profile-green", displayName: "green", userId: "user-green" },
      },
      {
        id: "release-2",
        artistId: "profile-green",
        title: "Second Credit",
        status: "published",
        type: "single",
        primaryArtist: "SennaRin",
        explicit: false,
        createdAt: "2026-05-02T00:00:00.000Z",
        artist: { id: "profile-green", displayName: "green", userId: "user-green" },
      },
      {
        id: "release-3",
        artistId: "profile-bouba",
        title: "She Doesn't Mind",
        status: "ready",
        type: "single",
        primaryArtist: "bouba",
        explicit: false,
        createdAt: "2026-05-03T00:00:00.000Z",
        artist: { id: "profile-bouba", displayName: "bouba", userId: "user-bouba" },
      },
    ] satisfies Release[];

    const candidates = buildCatalogArtistCandidates(releases);

    expect(candidates.map((candidate) => candidate.name)).toEqual(["bouba", "SennaRin"]);
    expect(candidates.find((candidate) => candidate.name === "SennaRin")).toMatchObject({
      artistId: null,
      optionId: "credit:sennarin",
      releaseCount: 2,
      latestReleaseTitle: "Dignified",
    });
    expect(candidates.find((candidate) => candidate.name === "bouba")).toMatchObject({
      artistId: "profile-bouba",
      optionId: "profile:profile-bouba",
      releaseCount: 1,
    });
  });

  it("prefers first-class release artist credits for campaign artist choices", () => {
    const releases = [
      {
        id: "release-credits",
        artistId: "manager-green",
        title: "Dignified",
        status: "ready",
        type: "single",
        primaryArtist: "legacy uploader fallback",
        explicit: false,
        createdAt: "2026-05-01T00:00:00.000Z",
        artist: { id: "manager-green", displayName: "green", userId: "user-green" },
        artistCredits: [
          {
            id: "credit-sennarin",
            releaseId: "release-credits",
            artistId: "public-sennarin",
            role: "main",
            displayName: "SennaRin",
            sortOrder: 0,
            artist: { id: "public-sennarin", displayName: "SennaRin" },
          },
          {
            id: "credit-collab",
            releaseId: "release-credits",
            artistId: "public-collab",
            role: "main",
            displayName: "Collab Artist",
            sortOrder: 1,
          },
          {
            id: "credit-feature",
            releaseId: "release-credits",
            artistId: "public-feature",
            role: "featured",
            displayName: "Featured Guest",
            sortOrder: 2,
          },
        ],
      },
    ] satisfies Release[];

    const candidates = buildCatalogArtistCandidates(releases);

    expect(candidates.map((candidate) => candidate.name)).toEqual(["Collab Artist", "SennaRin"]);
    expect(candidates.find((candidate) => candidate.name === "SennaRin")).toMatchObject({
      artistId: "public-sennarin",
      optionId: "profile:public-sennarin",
      releaseCount: 1,
    });
  });
});

describe("pledge window deadline", () => {
  const now = Date.parse("2026-09-24T12:00:00Z");
  const past = "2026-09-01T00:00:00Z";
  const future = "2026-10-15T00:00:00Z";

  it("drops active campaigns whose pledge deadline has passed from discovery", () => {
    const campaigns = [
      { id: "open", rawStatus: "active", deadline: future },
      { id: "expired", rawStatus: "active", deadline: past },
      { id: "funded-after-deadline", rawStatus: "funded", deadline: past },
      { id: "booked-after-deadline", rawStatus: "booking_confirmed", deadline: past },
    ];
    expect(filterActionableCampaigns(campaigns, now).map((campaign) => campaign.id)).toEqual([
      "open",
      "funded-after-deadline",
      "booked-after-deadline",
    ]);
  });

  it("only treats the window as closed for active campaigns with a valid past deadline", () => {
    expect(isPledgeWindowClosed({ rawStatus: "active", deadline: past }, now)).toBe(true);
    expect(isPledgeWindowClosed({ rawStatus: "active", deadline: future }, now)).toBe(false);
    expect(isPledgeWindowClosed({ rawStatus: "funded", deadline: past }, now)).toBe(false);
    expect(isPledgeWindowClosed({ rawStatus: "active" }, now)).toBe(false);
    expect(isPledgeWindowClosed({ rawStatus: "active", deadline: "not-a-date" }, now)).toBe(false);
  });
});

describe("Shows campaign explorer mapping", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const backendCampaign = {
    id: "campaign-1",
    slug: "base-sepolia-show",
    artistDisplayName: "Test Artist",
    title: "Test Artist in Paris",
    city: "Paris",
    country: "FR",
    deadline: "2026-09-01T00:00:00.000Z",
    goalAmountUnits: "1000000",
    raisedAmountUnits: "0",
    currency: "EUR",
    status: "active",
  };

  function mockCampaignResponse(campaign: Record<string, unknown>) {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => campaign,
    })) as unknown as typeof fetch;
  }

  it("maps a backend campaign to the configured Blockscout contract view for its chain", async () => {
    const contractAddress = "0xd7035cf620c09653542b75a9b95bbec1514d8b23";
    vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", "84532");
    vi.stubEnv("NEXT_PUBLIC_EXPLORER_URL", "https://base-sepolia.blockscout.com");
    mockCampaignResponse({ ...backendCampaign, chainId: 84532, contractAddress });

    const campaign = await getCampaign(backendCampaign.slug);

    expect(campaign?.contractAddress).toBe(contractAddress);
    expect(campaign?.etherscanUrl).toBe(
      `https://base-sepolia.blockscout.com/address/${contractAddress}?tab=contract`,
    );
  });

  it("maps and sends the source release association on draft create and update", async () => {
    const returned = { ...backendCampaign, sourceReleaseId: "release-source-1" };
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => returned })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;
    const draft = {
      artistDisplayName: "Test Artist",
      sourceReleaseId: "release-source-1",
      city: "Paris",
      country: "FR",
      deadline: "2026-09-01T00:00:00.000Z",
      goalAmountUnits: "1000000",
      currency: "EUR" as const,
      paymentAssetSymbol: "USDC",
      paymentAssetDecimals: 6,
      tiers: [],
    };

    const created = await createShowCampaignDraft({ token: "test-token", draft });
    expect(created.sourceReleaseId).toBe("release-source-1");
    const campaign = { backendId: "campaign-1" } as Campaign;
    const updated = await updateShowCampaignDraft({ campaign, token: "test-token", draft });
    expect(updated.sourceReleaseId).toBe("release-source-1");
    const calls = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toContain("/shows/campaigns");
    expect(JSON.parse(calls[0][1].body as string)).toMatchObject({ sourceReleaseId: "release-source-1" });
    expect(calls[1][1].method).toBe("PATCH");
    expect(JSON.parse(calls[1][1].body as string)).toMatchObject({ sourceReleaseId: "release-source-1" });
  });

  it("associates every non-ambiguous main collaborator with a release", () => {
    const release = {
      id: "collab-release",
      artistId: "owner-profile",
      title: "Collaboration",
      status: "ready",
      type: "single",
      explicit: false,
      createdAt: "2026-10-03T00:00:00.000Z",
      primaryArtist: "Unrelated primary artist",
      artist: { id: "owner-profile", displayName: "Release Owner" },
      artistCredits: [
        { id: "credit-a", releaseId: "collab-release", artistId: "artist-a", role: "main", displayName: "Artist A", identityStatus: "selected", sortOrder: 0 },
        { id: "credit-b", releaseId: "collab-release", artistId: "artist-b", role: "primary", displayName: "Artist B", identityStatus: "reviewed", sortOrder: 1 },
        { id: "credit-ambiguous", releaseId: "collab-release", artistId: "artist-c", role: "main", displayName: "Artist C", identityStatus: "ambiguous", sortOrder: 2 },
      ],
    } as unknown as Release;
    const candidates = buildCatalogArtistCandidates([release]);

    expect(sourceReleaseArtistOptionIds(release, candidates)).toEqual([
      "profile:artist-a",
      "profile:artist-b",
    ]);
  });

  it("preserves an existing binding for a credited artist and clears it for an unrelated artist", () => {
    expect(sourceReleaseIdForArtistChoice("saved-release", ["profile:artist-a"], "profile:artist-a"))
      .toBe("saved-release");
    expect(sourceReleaseIdForArtistChoice("saved-release", ["profile:artist-a"], "profile:artist-b"))
      .toBeNull();
  });

  it("does not substitute a contract or explorer link when the backend address is absent", async () => {
    mockCampaignResponse({ ...backendCampaign, chainId: 84532 });

    const campaign = await getCampaign(backendCampaign.slug);

    expect(campaign?.contractAddress).toBeNull();
    expect(campaign?.escrowContractAddress).toBeNull();
    expect(campaign?.etherscanUrl).toBeUndefined();
  });

  it("versions canonical hero, card, and gallery visual URLs from server revisions", async () => {
    mockCampaignResponse({
      ...backendCampaign,
      heroImageUrl: "/shows/campaigns/campaign-1/visuals/hero",
      cardImageUrl: "/shows/campaigns/campaign-1/visuals/card",
      visuals: [
        {
          id: "visual-hero",
          role: "hero",
          publicUrl: "/shows/campaigns/campaign-1/visuals/hero",
          artworkRevision: 3,
          sortOrder: 0,
        },
        {
          id: "visual-card",
          role: "card",
          publicUrl: "/shows/campaigns/campaign-1/visuals/card",
          artworkRevision: 4,
          sortOrder: 1,
        },
        {
          id: "visual-gallery",
          role: "gallery",
          publicUrl: "/shows/campaigns/campaign-1/visuals/visual-gallery",
          artworkRevision: 5,
          sortOrder: 2,
        },
      ],
    });

    const campaign = await getCampaign(backendCampaign.slug);

    expect(campaign?.heroImage).toBe(
      "http://localhost:3000/shows/campaigns/campaign-1/visuals/hero/v3",
    );
    expect(campaign?.cardImage).toBe(
      "http://localhost:3000/shows/campaigns/campaign-1/visuals/card/v4",
    );
    expect(campaign?.visuals).toMatchObject([
      {
        id: "visual-hero",
        url: "http://localhost:3000/shows/campaigns/campaign-1/visuals/hero/v3",
        artworkRevision: 3,
      },
      {
        id: "visual-card",
        url: "http://localhost:3000/shows/campaigns/campaign-1/visuals/card/v4",
        artworkRevision: 4,
      },
      {
        id: "visual-gallery",
        url: "http://localhost:3000/shows/campaigns/campaign-1/visuals/visual-gallery/v5",
        artworkRevision: 5,
      },
    ]);
  });
});

describe("listCampaigns sample fallback (#1869)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const backendCampaign = {
    id: "campaign-1",
    slug: "real-show",
    artistDisplayName: "Real Artist",
    title: "Real Artist in Lyon",
    city: "Lyon",
    country: "FR",
    deadline: "2099-09-01T00:00:00.000Z",
    goalAmountUnits: "1000000",
    raisedAmountUnits: "0",
    currency: "EUR",
    status: "active",
  };

  it("returns an empty list — not sample campaigns — when the API answers with no campaigns", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [],
    })) as unknown as typeof fetch;

    await expect(listCampaigns()).resolves.toEqual([]);
    await expect(listCampaigns({ scope: "all" })).resolves.toEqual([]);
    await expect(listCampaigns({ status: "active" })).resolves.toEqual([]);
  });

  it("maps the real campaigns the API returns without mixing in samples", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [backendCampaign],
    })) as unknown as typeof fetch;

    const campaigns = await listCampaigns();

    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]).toMatchObject({ id: "real-show", isSample: false });
  });

  it("falls back to the offline sample campaigns only when the request fails", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;

    const offline = await listCampaigns();

    expect(offline.length).toBeGreaterThan(0);
    expect(offline.every((campaign) => campaign.isSample)).toBe(true);
  });

  it("falls back to the offline sample campaigns when the API responds with an error status", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    })) as unknown as typeof fetch;

    const offline = await listCampaigns();

    expect(offline.length).toBeGreaterThan(0);
    expect(offline.every((campaign) => campaign.isSample)).toBe(true);
  });
});

describe("listCampaigns viewer session (#2836)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubStorage(token: string | null) {
    vi.stubGlobal("window", { localStorage: { getItem: () => token } });
  }

  function sentHeaders(fetchMock: ReturnType<typeof vi.fn>): Record<string, string> {
    return (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.headers as Record<string, string>;
  }

  it("sends the signed-in viewer's token so restricted artists' shows are listed for them", async () => {
    stubStorage("viewer-token");
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [] }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await listCampaigns();

    expect(sentHeaders(fetchMock)).toMatchObject({ Authorization: "Bearer viewer-token" });
  });

  it("sends no Authorization header when signed out", async () => {
    stubStorage(null);
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [] }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await listCampaigns();

    expect(sentHeaders(fetchMock)).not.toHaveProperty("Authorization");
  });

  it("re-reads the list for the viewer and gives null, not samples, when the API is down", async () => {
    stubStorage("viewer-token");
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;

    expect(await listCampaignsForViewer()).toBeNull();
    expect(await getCampaignForViewer("sennarin-paris")).toBeNull();
  });

  it("reads a restricted artist's campaign with the viewer's session", async () => {
    stubStorage("viewer-token");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        id: "c-1",
        slug: "tiken-brooklyn",
        artistDisplayName: "Test Artist",
        title: "Test Artist in Brooklyn",
        city: "New York",
        country: "US",
        deadline: "2099-09-01T00:00:00.000Z",
        goalAmountUnits: "1000000",
        raisedAmountUnits: "0",
        currency: "USD",
        status: "active",
      }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const campaign = await getCampaignForViewer("tiken-brooklyn");

    expect(campaign?.artistName).toBe("Test Artist");
    expect(sentHeaders(fetchMock)).toMatchObject({ Authorization: "Bearer viewer-token" });
  });
});

describe("Shows trust / terms / pledge helpers (#949)", () => {
  const baseCampaign = {
    campaignLevel: "active_escrow_campaign",
    rawStatus: "active",
    artistAuthorityStatus: "artist_authorized",
  };

  it("derives the trust state across the campaign ladder and terminal states", () => {
    expect(campaignTrustState(baseCampaign).key).toBe("authorized_escrow");
    expect(campaignTrustState({ ...baseCampaign, campaignLevel: "signal" }).key).toBe(
      "demand_signal",
    );
    expect(
      campaignTrustState({ ...baseCampaign, campaignLevel: "provisional_campaign", artistAuthorityStatus: "none" }).key,
    ).toBe("provisional");
    expect(campaignTrustState({ ...baseCampaign, artistAuthorityStatus: "revoked" }).key).toBe(
      "authority_revoked",
    );
    expect(campaignTrustState({ ...baseCampaign, rawStatus: "refund_available" }).key).toBe(
      "refund_available",
    );
    expect(campaignTrustState({ ...baseCampaign, rawStatus: "cancelled" }).key).toBe("cancelled");
    // Terminal/refund wins over authority + level.
    expect(
      campaignTrustState({ campaignLevel: "signal", rawStatus: "cancelled", artistAuthorityStatus: "revoked" }).key,
    ).toBe("cancelled");
  });

  it("never implies a guaranteed ticket in trust descriptions", () => {
    for (const key of ["demand_signal", "provisional", "authorized_escrow"]) {
      const state = campaignTrustState(
        key === "demand_signal"
          ? { ...baseCampaign, campaignLevel: "signal" }
          : key === "provisional"
            ? { ...baseCampaign, campaignLevel: "provisional_campaign", artistAuthorityStatus: "none" }
            : baseCampaign,
      );
      expect(state.description.toLowerCase()).not.toContain("guarantee");
      expect(state.description.toLowerCase()).not.toContain("ticket");
    }
  });

  it("formats immutable terms a fan can read before signing", () => {
    const terms = campaignTerms({
      goalCents: 300000,
      currency: "USD",
      deadline: "2026-07-01T00:00:00.000Z",
      bookingDeadline: "2026-07-15T00:00:00.000Z",
      thresholdBackers: 100,
      paymentAssetSymbol: "USDC",
      chainId: 84532,
      depositReleaseBps: 1000,
      disputeWindowSeconds: 604800,
      releasePolicy: "staged_release",
      feeBps: 600,
    } as unknown as Campaign);
    const byLabel = Object.fromEntries(terms.map((t) => [t.label, t.value]));
    expect(byLabel["Minimum backers"]).toBe("100");
    expect(byLabel["Payment"]).toBe("From your Resonate wallet (USDC on Base Sepolia)");
    expect(byLabel["Deposit released on booking"]).toBe("10%");
    expect(byLabel["Dispute window"]).toBe("7 days");
    expect(byLabel["Refund policy"]).toContain("Part paid at booking");
    expect(byLabel["Funding deadline"]).toBe("1 Jul 2026");
    expect(byLabel["Platform fee"]).toBe("6% success-only; refunds fee-free");
  });

  it("derives platform fee copy from basis points and omits missing or zero fees", () => {
    expect(formatCampaignFeePercent(600)).toBe("6%");
    expect(formatCampaignFeePercent(625)).toBe("6.25%");
    expect(formatCampaignFeePercent(50)).toBe("0.5%");
    expect(formatCampaignFeePercent(0)).toBeNull();
    expect(campaignFeeNotice({ feeBps: null })).toBeNull();
    expect(campaignFeeNotice({ feeBps: 600 })).toBe(
      "A 6% platform fee applies only if the campaign is funded — deducted from the artist payout at release. If the campaign fails, you are refunded 100%.",
    );
  });

  it("does not throw on a malformed date (server-render safety)", () => {
    const run = () =>
      campaignTerms({
        goalCents: 1000,
        currency: "USD",
        deadline: "not-a-date",
        thresholdBackers: 0,
      } as unknown as Campaign);
    expect(run).not.toThrow();
    const byLabel = Object.fromEntries(run().map((t) => [t.label, t.value]));
    expect(byLabel["Funding deadline"]).toBe("not-a-date");
    expect(byLabel["Minimum backers"]).toBe("—");
  });

  it("derives the fan-visible dispute view (#950)", () => {
    const future = new Date(Date.now() + 3 * 86400_000).toISOString();
    const past = new Date(Date.now() - 86400_000).toISOString();

    const active = campaignDisputeView({ disputeStatus: "active", disputeWindowClosesAt: future });
    expect(active.label).toBe("Dispute under review");
    expect(active.tone).toBe("warning");

    const resolved = campaignDisputeView({ disputeStatus: "resolved", disputeWindowClosesAt: past });
    expect(resolved.label).toBe("Dispute resolved");
    expect(resolved.windowOpen).toBe(false);

    const windowOpen = campaignDisputeView({ disputeStatus: "none", disputeWindowClosesAt: future });
    expect(windowOpen.label).toBe("Dispute window open");
    expect(windowOpen.windowOpen).toBe(true);
    expect(windowOpen.windowClosesAt).toBe(future.slice(0, 10));

    const none = campaignDisputeView({ disputeStatus: "none", disputeWindowClosesAt: null });
    expect(none.label).toBe("No active dispute");
    expect(none.windowOpen).toBe(false);
  });

  it("labels every pledge state and masks addresses", () => {
    expect(pledgeStateLabel("submitted", "pending")).toContain("waiting for confirmation");
    expect(pledgeStateLabel("confirmed")).toBe("Confirmed");
    expect(pledgeStateLabel("refund_available")).toBe("Refund available");
    expect(pledgeStateLabel("released")).toBe("Funds released to artist");
    expect(pledgeStateLabel("weird_state")).toBe("weird state");
    expect(maskAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
    expect(maskAddress(null)).toBe("—");
    expect(chainName(11155111)).toBe("Sepolia");
    expect(releasePolicyLabel("refund_only_until_booking")).toContain("Refundable until");
  });
});

describe("campaignPledgeAvailability empty states (#949)", () => {
  const openCampaign = {
    campaignLevel: "active_escrow_campaign",
    rawStatus: "active",
    artistAuthorityStatus: "artist_authorized",
    beneficiaryAddress: "0x1234567890abcdef1234567890abcdef12345678",
    beneficiaryType: "wallet",
    contractAddress: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
    contractCampaignId: "1",
  } as unknown as Campaign;

  it("closes pledging once the deadline has passed, but only when the caller supplies the clock", () => {
    const expired = { ...openCampaign, deadline: "2026-09-01T00:00:00Z" } as Campaign;
    const now = Date.parse("2026-09-24T12:00:00Z");
    // Without a clock (server render / hydration) the panel stays deterministic.
    expect(campaignPledgeAvailability(expired).open).toBe(true);
    const closed = campaignPledgeAvailability(expired, now);
    expect(closed.open).toBe(false);
    expect(closed.key).toBe("deadline_passed");
    expect(closed.title).toBe("Pledging closed");
  });

  it("opens pledging only when the campaign mirrors the server's pledgeable gate", () => {
    const result = campaignPledgeAvailability(openCampaign);
    expect(result.open).toBe(true);
    expect(result.key).toBe("open");
  });

  it("flags a provisional campaign as awaiting artist authority", () => {
    const result = campaignPledgeAvailability({
      ...openCampaign,
      campaignLevel: "provisional_campaign",
      artistAuthorityStatus: "none",
    } as unknown as Campaign);
    expect(result.open).toBe(false);
    expect(result.key).toBe("pending_authority");
    expect(result.message.toLowerCase()).toContain("confirms the artist approves");
  });

  it("treats an unbound beneficiary as still pending even when authorized", () => {
    const result = campaignPledgeAvailability({
      ...openCampaign,
      beneficiaryAddress: null,
      beneficiaryType: null,
    } as unknown as Campaign);
    expect(result.key).toBe("pending_authority");
  });

  it("keeps pledging closed until the on-chain escrow is linked", () => {
    const result = campaignPledgeAvailability({
      ...openCampaign,
      contractAddress: null,
      contractCampaignId: null,
    } as unknown as Campaign);
    expect(result.open).toBe(false);
    expect(result.key).toBe("escrow_unavailable");
    expect(result.message).toContain("secure account that holds this campaign's pledges");
  });

  it("flags revoked / rejected / expired authority as not authorized", () => {
    for (const authority of ["revoked", "rejected", "expired"]) {
      const result = campaignPledgeAvailability({
        ...openCampaign,
        artistAuthorityStatus: authority,
      } as unknown as Campaign);
      expect(result.open).toBe(false);
      expect(result.key).toBe("not_authorized");
    }
  });

  it("labels a demand signal honestly (no escrow)", () => {
    const result = campaignPledgeAvailability({
      ...openCampaign,
      campaignLevel: "signal",
    } as unknown as Campaign);
    expect(result.key).toBe("signal");
    expect(result.message.toLowerCase()).toContain("no money is collected");
  });

  it("closes pledging for terminal/refund states ahead of authority checks", () => {
    expect(campaignPledgeAvailability({ ...openCampaign, rawStatus: "cancelled" } as unknown as Campaign).key).toBe(
      "cancelled",
    );
    expect(
      campaignPledgeAvailability({ ...openCampaign, rawStatus: "refund_available" } as unknown as Campaign).key,
    ).toBe("closed_refund");
    // Terminal wins even when authority is also broken.
    expect(
      campaignPledgeAvailability({
        ...openCampaign,
        rawStatus: "cancelled",
        artistAuthorityStatus: "revoked",
      } as unknown as Campaign).key,
    ).toBe("cancelled");
  });

  it("closes pledging for an authorized campaign that is no longer active", () => {
    const result = campaignPledgeAvailability({
      ...openCampaign,
      rawStatus: "booking_confirmed",
    } as unknown as Campaign);
    expect(result.open).toBe(false);
    expect(result.key).toBe("closed");
  });
});

describe("pledgeConfirmSummary pre-sign terms (#1240)", () => {
  const campaign = {
    goalCents: 300000,
    currency: "USD",
    deadline: "2026-07-01T00:00:00.000Z",
    bookingDeadline: "2026-07-15T00:00:00.000Z",
    thresholdBackers: 100,
    paymentAssetSymbol: "USDC",
    chainId: 84532,
    depositReleaseBps: 1000,
    disputeWindowSeconds: 604800,
    releasePolicy: "staged_release",
    feeBps: 600,
  } as unknown as Campaign;

  const tier = { title: "Ticket intent", amountCents: 7500, currency: "USD" as const };

  it("summarizes the selected tier amount and the fan-risk terms", () => {
    const summary = pledgeConfirmSummary(campaign, tier);
    expect(summary).toContain("$75");
    expect(summary).toContain("Ticket intent");
    expect(summary).toContain("Payment: From your Resonate wallet (USDC on Base Sepolia)");
    expect(summary).toContain("Deposit released on booking: 10%");
    expect(summary).toContain("Dispute window: 7 days");
    expect(summary).toContain("Refund policy: Part paid at booking");
    expect(summary).toContain("Platform fee: A 6% platform fee applies only if the campaign is funded");
    expect(summary).toContain("If the campaign fails, you are refunded 100%.");
  });

  it("never promises a guaranteed ticket", () => {
    const summary = pledgeConfirmSummary(campaign, tier).toLowerCase();
    expect(summary).toContain("never guarantees a ticket");
    expect(summary).toContain("refunds open automatically and you claim your pledge back");
    expect(summary).not.toContain("guaranteed ticket");
  });

  it("omits term rows that are unknown rather than showing a dash", () => {
    const summary = pledgeConfirmSummary(
      { ...campaign, depositReleaseBps: null } as unknown as Campaign,
      tier,
    );
    expect(summary).not.toContain("Deposit released on booking");
    // Other known rows still present.
    expect(summary).toContain("Dispute window: 7 days");
  });

  it("warns before signing that a refund after the deposit is about 90% (#2150)", () => {
    const summary = pledgeConfirmSummary(campaign, tier);
    expect(summary).toContain("Refund after a deposit: Once the booking is confirmed, 10% of the money pledged");
    expect(summary).toContain("you would get back about 90% of your pledge.");
  });

  it("adds no reduction wording to the summary when no deposit can be released (#2150)", () => {
    const summary = pledgeConfirmSummary({ ...campaign, depositReleaseBps: 0 } as unknown as Campaign, tier);
    expect(summary).not.toContain("Refund after a deposit");
    expect(summary).not.toContain("get back about");
  });
});

describe("refundDisclosure (#2150)", () => {
  it("returns null when the campaign cannot release a deposit", () => {
    expect(refundDisclosure({ depositReleaseBps: 0 })).toBeNull();
    expect(refundDisclosure({ depositReleaseBps: null })).toBeNull();
    expect(refundDisclosure({})).toBeNull();
  });

  it("returns null for invalid shares rather than inventing numbers", () => {
    expect(refundDisclosure({ depositReleaseBps: -100 })).toBeNull();
    expect(refundDisclosure({ depositReleaseBps: 10_000 })).toBeNull();
    expect(refundDisclosure({ depositReleaseBps: 12.5 })).toBeNull();
  });

  it("derives both percentages from the 10% deposit term", () => {
    expect(refundDisclosure({ depositReleaseBps: 1000 })).toBe(
      "Once the booking is confirmed, 10% of the money pledged can be released to the artist as a deposit. If the show is cancelled after that, refunds share only what is left: you would get back about 90% of your pledge.",
    );
  });

  it("covers the 25% and 30% (escrow maximum) deposit terms", () => {
    const quarter = refundDisclosure({ depositReleaseBps: 2500 });
    expect(quarter).toContain("25% of the money pledged");
    expect(quarter).toContain("about 75% of your pledge");
    const max = refundDisclosure({ depositReleaseBps: 3000 });
    expect(max).toContain("30% of the money pledged");
    expect(max).toContain("about 70% of your pledge");
  });

  it("keeps fractional shares exact so the two figures add up to 100%", () => {
    const half = refundDisclosure({ depositReleaseBps: 1250 });
    expect(half).toContain("12.5% of the money pledged");
    expect(half).toContain("about 87.5% of your pledge");
    const fine = refundDisclosure({ depositReleaseBps: 1 });
    expect(fine).toContain("0.01% of the money pledged");
    expect(fine).toContain("about 99.99% of your pledge");
  });
});

describe("validateCampaignDeadlines (#1356)", () => {
  const NOW = Date.UTC(2026, 0, 1, 0, 0, 0);
  const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();

  it("accepts a future funding deadline with booking strictly after it", () => {
    const errors = validateCampaignDeadlines(
      { deadline: iso(30), bookingDeadline: iso(45) },
      NOW,
    );
    expect(errors).toEqual({});
  });

  it("flags a past funding deadline", () => {
    const errors = validateCampaignDeadlines(
      { deadline: iso(-1), bookingDeadline: iso(45) },
      NOW,
    );
    expect(errors.deadline).toBeTruthy();
  });

  it("flags a booking deadline on or before the funding deadline", () => {
    const errors = validateCampaignDeadlines(
      { deadline: iso(30), bookingDeadline: iso(30) },
      NOW,
    );
    expect(errors.bookingDeadline).toContain("after the funding deadline");
  });

  it("ignores an absent booking deadline (optional field)", () => {
    const errors = validateCampaignDeadlines({ deadline: iso(30) }, NOW);
    expect(errors).toEqual({});
  });
});

describe("discoverShowCampaignOnChain (#1390 Tier 2)", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const campaign = { backendId: "camp-1" } as unknown as Campaign;

  it("POSTs the discovery route with auth and parses the matches", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        escrowAddress: "0xESCROW",
        matches: [
          {
            contractCampaignId: "2",
            onChainStatus: "Draft",
            beneficiary: "0xbeef",
            paymentToken: "0xcafe",
            goalAmount: "1234567",
            minimumBackers: 7,
            deadline: 1234,
            bookingDeadline: 5678,
          },
        ],
      }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await discoverShowCampaignOnChain({ campaign, token: "tok" });
    expect(result.escrowAddress).toBe("0xESCROW");
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].contractCampaignId).toBe("2");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/shows/campaigns/camp-1/discover-onchain");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("throws with the backend detail on a non-ok response", async () => {
    globalThis.fetch = (vi.fn(async () => ({
      ok: false,
      status: 400,
      text: async () => "escrow not configured",
    })) as unknown) as typeof fetch;

    await expect(discoverShowCampaignOnChain({ campaign, token: "tok" })).rejects.toThrow(
      "escrow not configured",
    );
  });
});

describe("campaign <-> artist navigation", () => {
  const NOW = Date.parse("2026-09-26T12:00:00.000Z");
  const future = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
  const campaign = (
    id: string,
    overrides: Partial<Pick<Campaign, "artistId" | "artistName" | "rawStatus" | "deadline">> = {},
  ) => ({
    id,
    artistName: "Tiken Jah Fakoly",
    artistId: null as string | null,
    rawStatus: "active",
    deadline: future(10),
    ...overrides,
  });

  it("links a campaign to the artist profile when linked, else the catalog credit", () => {
    expect(campaignArtistHref({ artistName: "Tiken Jah Fakoly", artistId: "artist-1" }))
      .toBe("/artist/artist-1");
    expect(campaignArtistHref({ artistName: " Tiken Jah Fakoly ", artistId: null }))
      .toBe("/catalog/artists/Tiken%20Jah%20Fakoly");
    expect(campaignArtistHref({ artistName: "AC/DC" })).toBe("/catalog/artists/AC%2FDC");
  });

  it("matches by profile id first and never across different profiles", () => {
    const campaigns = [
      campaign("same-id", { artistId: "artist-1" }),
      campaign("other-profile-same-name", { artistId: "artist-2" }),
      campaign("unlinked-same-name", { artistId: null, deadline: future(2) }),
      campaign("unlinked-other-name", { artistId: null, artistName: "Alpha Blondy" }),
    ];

    expect(findArtistCampaigns(campaigns, { artistId: "artist-1", artistName: "Tiken Jah Fakoly" }, NOW)
      .map((c) => c.id)).toEqual(["same-id", "unlinked-same-name"]);
  });

  it("falls back to case- and whitespace-insensitive exact name matching", () => {
    const campaigns = [
      campaign("spaced", { artistName: "  tiken   JAH fakoly " }),
      campaign("partial", { artistName: "Tiken Jah" }),
      campaign("linked", { artistId: "artist-9" }),
    ];

    expect(findArtistCampaigns(campaigns, { artistName: "Tiken Jah Fakoly" }, NOW).map((c) => c.id))
      .toEqual(["spaced", "linked"]);
    expect(findArtistCampaigns(campaigns, { artistId: null, artistName: "  " }, NOW)).toEqual([]);
  });

  it("drops non-actionable campaigns and orders live pledging before funded, then by deadline", () => {
    const campaigns = [
      campaign("funded", { rawStatus: "funded", deadline: future(1) }),
      campaign("active-later", { deadline: future(20) }),
      campaign("active-sooner", { deadline: future(3) }),
      campaign("refunds", { rawStatus: "refund_available" }),
      campaign("expired", { deadline: future(-1) }),
    ];

    expect(findArtistCampaigns(campaigns, { artistName: "Tiken Jah Fakoly" }, NOW).map((c) => c.id))
      .toEqual(["active-sooner", "active-later", "funded"]);
  });

  it("keys a release's campaigns on the credited artist, not an unrelated uploader", () => {
    const base = {
      id: "release-1",
      artistId: "manager-profile",
      title: "Dignified",
      status: "ready",
      type: "single",
      explicit: false,
      createdAt: "2026-05-01T00:00:00.000Z",
    } satisfies Release;

    expect(releaseCampaignArtistIdentity({
      ...base,
      primaryArtist: "SennaRin",
      artist: { id: "manager-profile", displayName: "green" },
    })).toEqual({ artistId: null, artistName: "SennaRin" });

    expect(releaseCampaignArtistIdentity({
      ...base,
      primaryArtist: "green",
      artist: { id: "manager-profile", displayName: "green" },
    })).toEqual({ artistId: "manager-profile", artistName: "green" });

    expect(releaseCampaignArtistIdentity({
      ...base,
      primaryArtist: "legacy",
      artist: { id: "manager-profile", displayName: "green" },
      artistCredits: [{
        id: "credit-1",
        releaseId: "release-1",
        artistId: "artist-sennarin",
        role: "main",
        displayName: "SennaRin",
        sortOrder: 0,
      }],
    })).toEqual({ artistId: "artist-sennarin", artistName: "SennaRin" });
  });
});

describe("Pledge city declaration (#1968)", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("builds a coarse user-declared city envelope", () => {
    expect(pledgeDemandGeo({ countryCode: " fr ", city: "  Paris " })).toEqual({
      countryCode: "FR",
      citySlug: "paris",
      source: "user_declared",
      precision: "city",
    });
  });

  it("slugifies accented and multi-word cities like the backend", () => {
    expect(pledgeDemandGeo({ countryCode: "BR", city: "São Paulo" })?.citySlug).toBe("sao-paulo");
    expect(pledgeDemandGeo({ countryCode: "FR", city: "Saint-Étienne!" })?.citySlug).toBe("saint-etienne");
  });

  it("rejects invalid countries and blank values", () => {
    expect(pledgeDemandGeo({ countryCode: "FRA", city: "Paris" })).toBeNull();
    expect(pledgeDemandGeo({ countryCode: "F1", city: "Paris" })).toBeNull();
    expect(pledgeDemandGeo({ countryCode: "", city: "Paris" })).toBeNull();
    expect(pledgeDemandGeo({ countryCode: "FR", city: "   " })).toBeNull();
    expect(pledgeDemandGeo({ countryCode: "FR", city: "!!!" })).toBeNull();
    expect(pledgeDemandGeo({})).toBeNull();
    expect(pledgeDemandGeo(null)).toBeNull();
    expect(pledgeDemandGeo(undefined)).toBeNull();
  });

  it("sends geo on the pledge intent only when a valid city is declared", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;
    const base = {
      campaign: { backendId: "campaign-1" } as Campaign,
      tierId: "tier-1",
      walletAddress: "0xabc",
      token: "test-token",
    };

    await createPledgeIntent({ ...base, declaredCity: { countryCode: "fr", city: "Lyon" } });
    await createPledgeIntent(base);
    await createPledgeIntent({ ...base, declaredCity: { countryCode: "FR", city: "" } });

    const calls = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls).toHaveLength(3);
    expect(calls[0][0]).toContain("/shows/campaigns/campaign-1/pledges/intent");
    expect(JSON.parse(calls[0][1].body as string)).toEqual({
      tierId: "tier-1",
      walletAddress: "0xabc",
      geo: { countryCode: "FR", citySlug: "lyon", source: "user_declared", precision: "city" },
    });
    expect(JSON.parse(calls[1][1].body as string)).toEqual({ tierId: "tier-1", walletAddress: "0xabc" });
    expect(JSON.parse(calls[2][1].body as string)).not.toHaveProperty("geo");
  });

  it("records the shown refund disclosure as intent metadata only when one was shown (#2150)", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;
    const base = {
      campaign: { backendId: "campaign-1" } as Campaign,
      tierId: "tier-1",
      walletAddress: "0xabc",
      token: "test-token",
    };

    await createPledgeIntent({ ...base, refundDisclosureDepositReleaseBps: 1000 });
    await createPledgeIntent({ ...base, refundDisclosureDepositReleaseBps: null });

    const calls = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Array<[string, RequestInit]>;
    expect(JSON.parse(calls[0][1].body as string)).toEqual({
      tierId: "tier-1",
      walletAddress: "0xabc",
      metadata: { refundDisclosureShown: true, refundDisclosureDepositReleaseBps: 1000 },
    });
    expect(JSON.parse(calls[1][1].body as string)).not.toHaveProperty("metadata");
  });
});
