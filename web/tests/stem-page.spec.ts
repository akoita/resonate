import { expect as baseExpect, test, type Page } from "@playwright/test";
import { decodeFunctionData, encodeFunctionResult, type Hex } from "viem";
import { StemNFTABI } from "../src/contracts_abi";

// The first look waits for a cold page to hydrate.
const expect = baseExpect.configure({ timeout: 15_000 });

/**
 * What the stem page shows today, so it can be reorganised safely: the chain
 * answers through a mocked RPC and the catalog through mocked routes.
 */
const TOKEN = "4127";
const CREATOR = "0x1111111111111111111111111111111111111111";
const ZERO = "0x0000000000000000000000000000000000000000";

const METADATA = {
  name: "Blue Hour (Vocals)",
  attributes: [
    { trait_type: "Type", value: "vocals" },
    { trait_type: "Track", value: "Blue Hour" },
    { trait_type: "Artist", value: "Mara Sol" },
  ],
  properties: { stem_id: "stem-blue", track_id: "track-blue", release_id: "rel-blue", stem_source: "official" },
};

type StemAnswers = { exists?: boolean; parents?: bigint[]; metadata?: object | null; listings?: object[] };

async function mockStem(page: Page, { exists = true, parents = [], metadata = METADATA, listings = [] }: StemAnswers = {}) {
  const read = (data: Hex): Hex => {
    const { functionName } = decodeFunctionData({ abi: StemNFTABI, data });
    const answers: Record<string, unknown> = {
      stems: [CREATOR, ZERO, 500n, true, exists],
      uri: "https://example.test/metadata/4127",
      getParentIds: parents,
      isRemix: parents.length > 0,
      totalStems: 12n,
      balanceOf: 0n,
    };
    return encodeFunctionResult({ abi: StemNFTABI, functionName, result: answers[functionName] } as never);
  };
  const answer = ({ id, method, params }: { id: number; method: string; params?: [{ data: Hex }] }) => {
    if (method !== "eth_call") return { jsonrpc: "2.0", id, result: "0x1" };
    try {
      return { jsonrpc: "2.0", id, result: read(params![0].data) };
    } catch {
      return { jsonrpc: "2.0", id, error: { code: 3, message: "execution reverted" } };
    }
  };
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() !== "POST" || !request.postData()?.includes('"jsonrpc"')) return route.fallback();
    const body = request.postDataJSON();
    return route.fulfill({ json: Array.isArray(body) ? body.map(answer) : answer(body) });
  });
  await page.route("**/config/surfaces", (route) => route.fulfill({ json: { surfaces: { stemPurchases: true } } }));
  await page.route(`**/api/metadata/*/${TOKEN}`, (route) =>
    metadata ? route.fulfill({ json: metadata }) : route.fulfill({ status: 503, json: {} }));
  await page.route("**/api/metadata/listings?**", (route) => route.fulfill({ json: { listings } }));
  await page.route("**/api/stem-pricing/stem-blue", (route) =>
    route.fulfill({ json: { basePlayPriceUsd: 0.05, remixLicenseUsd: 5, commercialLicenseUsd: 25 } }));
}

const listing = (licenseType: string, listingId: string) => ({
  listingId, tokenId: TOKEN, chainId: 31337, seller: CREATOR, price: "1000000000000000", paymentToken: ZERO,
  licenseType, amount: "3", expiresAt: "2030-01-01T00:00:00.000Z",
  stem: { id: "stem-blue", title: "Blue Hour (Vocals)", type: "vocals", track: "Blue Hour", artist: "Mara Sol", releaseId: "rel-blue" },
});

test("shows the stem, its song and its rights when nothing is on sale", async ({ page }) => {
  await mockStem(page);
  await page.goto(`/stem/${TOKEN}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Blue Hour (Vocals)" })).toBeVisible();
  await expect(main.getByText("Mara Sol").first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Play preview" })).toBeVisible();
  await expect(main.getByText("Not listed right now — tier prices below are seller defaults")).toBeVisible();
  await expect(main.getByRole("button", { name: /^Buy/ })).toHaveCount(0);
  await expect(main.getByRole("heading", { name: "License tiers" })).toBeVisible();
  await expect(main.getByText("5%", { exact: true })).toBeVisible();
  await expect(main.getByText("Original stem", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Start a crate from this track" })).toHaveAttribute("href", "/crates?referenceTrackId=track-blue");
  await expect(main.getByRole("link", { name: "Report this stem" })).toHaveAttribute("href", "/report?release=rel-blue&track=track-blue");
});

test("a listed stem offers its licence, and Buy opens the purchase window", async ({ page }) => {
  await mockStem(page, { listings: [listing("remix", "77")] });
  await page.goto(`/stem/${TOKEN}`);
  const main = page.getByRole("main");
  await expect(main.getByText(/Not listed right now/)).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Buy Remix license" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Buy Commercial license" })).toHaveCount(0);
  await main.getByRole("button", { name: /^Buy · remix license/ }).click();
  await expect(page.locator(".buy-modal")).toBeVisible();
  await page.locator(".buy-modal__close").click();
  await expect(page.locator(".buy-modal")).toHaveCount(0);
});

test("music made entirely by AI has no way to buy it, only the reason", async ({ page }) => {
  await mockStem(page, {
    metadata: { ...METADATA, properties: { ...METADATA.properties, ai_disclosure_level: "all" } },
    listings: [listing("remix", "77")],
  });
  await page.goto(`/stem/${TOKEN}`);
  await expect(page.locator(".stem-not-for-sale")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: /^Buy/ })).toHaveCount(0);
});

test("a remix links to the stems it came from", async ({ page }) => {
  await mockStem(page, { parents: [7n, 9n] });
  await page.goto(`/stem/${TOKEN}`);
  await expect(page.getByText("Remix of 2 parent stems:")).toBeVisible();
  await expect(page.getByRole("link", { name: "Stem #7" })).toHaveAttribute("href", "/stem/7");
  await expect(page.getByRole("link", { name: "Stem #9" })).toHaveAttribute("href", "/stem/9");
});

test("without the catalog the page still shows what the chain knows", async ({ page }) => {
  await mockStem(page, { metadata: null });
  await page.goto(`/stem/${TOKEN}`);
  await expect(page.getByText(/Catalog details are unavailable right now/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "On-Chain Metadata" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play preview" })).toHaveCount(0);
});

test("a bad link and an unknown stem say so instead of failing", async ({ page }) => {
  await mockStem(page, { exists: false });
  await page.goto("/stem/not-a-number");
  await expect(page.getByText("This link does not point to a stem.")).toBeVisible();
  await page.goto(`/stem/${TOKEN}`);
  await expect(page.getByText(`Token #${TOKEN} does not exist or has not been minted.`)).toBeVisible();
});
