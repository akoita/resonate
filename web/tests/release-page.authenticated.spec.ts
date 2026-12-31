import { test as base, expect, type Page } from "@playwright/test";

/** Who sees what on a release page once signed in (#3029). */
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (sub: string, role: string) =>
  `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub, role, iat: 1700000000, exp: 1900000000 })}.mock-signature`;

const OWNER = "user-owner-3029";

async function open(page: Page, sub: string, role: string, scopes: string[] = []) {
  await page.addInitScript((jwt) => {
    localStorage.setItem("resonate.token", jwt);
    localStorage.setItem("resonate.address", "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c");
    localStorage.setItem("resonate.mock_auth", "true");
  }, token(sub, role));
  const release = {
    id: "rel-3029b", artistId: "a-1", title: "Paper Moons", status: "published", type: "single", primaryArtist: "Aya Lune",
    explicit: false, createdAt: "2026-11-02T00:00:00.000Z", rightsRoute: "STANDARD_ESCROW",
    artist: { id: "a-1", displayName: "Aya Lune", userId: OWNER },
    tracks: [{ id: "t-1", title: "Paper Moons", position: 1, explicit: false, createdAt: "2026-11-02T00:00:00.000Z", processingStatus: "complete", stems: [] }],
  };
  await page.route("**/catalog/releases/rel-3029b", (route) => route.fulfill({ json: release }));
  await page.route("**/catalog/me/releases/rel-3029b", (route) => sub === OWNER ? route.fulfill({ json: release }) : route.fulfill({ status: 404, json: {} }));
  await page.route("**/management/releases/rel-3029b/access", (route) => scopes.length > 0
    ? route.fulfill({ json: { resourceId: "rel-3029b", currentUserAccess: { isOwner: sub === OWNER, scopes } } })
    : route.fulfill({ status: 403, json: {} }));
  await page.route("**/content-protection/release/rel-3029b", (route) => route.fulfill({ json: {
    tokenId: null, staked: false, attested: false, stakeAmount: "0", stakeAssetSymbol: "ETH", stakeAssetDecimals: 18, depositedAt: "",
    active: false, escrowDays: 14, depositWaived: true, trustTier: "new", economicTrustTier: "new", humanVerificationStatus: "unverified",
    provenanceStatus: "unverified", rightsReviewState: "under_review", rightsVerificationStatus: "under_review", rightsUpgradeRequestStatus: null,
  } }));
  await page.goto("/release/rel-3029b");
  await expect(page.getByRole("heading", { level: 1, name: "Paper Moons" })).toBeVisible();
}

const plainLine = "Resonate is reviewing the rights to this release.";

base("a signed-in listener gets the plain line, not the panel", async ({ page }) => {
  await open(page, "someone-else", "listener");
  await expect(page.getByText(plainLine)).toBeVisible();
  await expect(page.getByText("Content Protection", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Release summary")).toHaveCount(0);
});

base("the owner keeps the full panel and can't report their own release", async ({ page }) => {
  await open(page, OWNER, "artist");
  await expect(page.getByText("Content Protection", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Release summary")).toBeVisible();
  await expect(page.getByRole("link", { name: "Report this release" })).toHaveCount(0);
  await expect(page.getByText(plainLine)).toHaveCount(0);
});

base("an operator sees the full panel and can still report", async ({ page }) => {
  await open(page, "operator-3029", "operator");
  await expect(page.getByText("Content Protection", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Report this release" })).toBeVisible();
});

base("the owner can look at the page as a listener and come back", async ({ page }) => {
  await open(page, OWNER, "artist");
  const views = page.getByRole("group", { name: "How you see this release" });
  await expect(views.getByRole("button", { name: "Owner view" })).toHaveAttribute("aria-pressed", "true");

  await views.getByRole("button", { name: "Listener view" }).click();
  await expect(page.getByText("Content Protection", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Release summary")).toHaveCount(0);
  await expect(page.getByText(plainLine)).toBeVisible();
  // Still their own release: the preview never offers to report it.
  await expect(page.getByRole("link", { name: "Report this release" })).toHaveCount(0);

  await views.getByRole("button", { name: "Owner view" }).click();
  await expect(page.getByText("Content Protection", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Release summary")).toBeVisible();
});

base("a listener is never offered the switch", async ({ page }) => {
  await open(page, "someone-else", "listener");
  await expect(page.getByRole("group", { name: "How you see this release" })).toHaveCount(0);
});

base("the owner renames the release in place", async ({ page }) => {
  await open(page, OWNER, "artist", ["CATALOG_METADATA"]);
  const sent: unknown[] = [];
  await page.route("**/catalog/releases/rel-3029b", (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: "rel-3029b", title: "Paper Suns" } });
  });
  await page.getByRole("button", { name: "Edit release title" }).click();
  const field = page.locator(".release-details-container").getByRole("textbox").first();
  await field.fill("Paper Suns");
  await field.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Paper Suns" })).toBeVisible();
  expect(sent).toEqual([{ title: "Paper Suns" }]);
});
