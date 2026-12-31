import { expect, test, type Page } from "@playwright/test";

/** "Your music is live" (#3033): the artist's moment, once, and nobody else's. */
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (sub: string, role: string) =>
  `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub, role, iat: 1700000000, exp: 1900000000 })}.mock-signature`;
const OWNER = "user-owner-3033";

async function open(page: Page, { sub = OWNER, over = {} }: { sub?: string; over?: object } = {}) {
  await page.addInitScript((jwt) => {
    localStorage.setItem("resonate.token", jwt);
    localStorage.setItem("resonate.address", "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c");
    localStorage.setItem("resonate.mock_auth", "true");
  }, token(sub, sub === OWNER ? "artist" : "listener"));
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  const release = {
    id: "rel-3033", artistId: "a-1", title: "Glass Rivers", status: "published", type: "single", primaryArtist: "Aya Lune",
    explicit: false, createdAt, rightsRoute: "STANDARD_ESCROW",
    artist: { id: "a-1", displayName: "Aya Lune", userId: OWNER },
    tracks: [{ id: "t-1", title: "Glass Rivers", position: 1, explicit: false, createdAt, processingStatus: "complete", stems: [] }],
    ...over,
  };
  await page.route("**/catalog/releases/rel-3033", (route) => route.fulfill({ json: release }));
  await page.route("**/catalog/me/releases/rel-3033", (route) => (sub === OWNER ? route.fulfill({ json: release }) : route.fulfill({ status: 404, json: {} })));
  await page.route("**/management/releases/rel-3033/access", (route) => route.fulfill({ status: 403, json: {} }));
  await page.route("**/catalog/tracks/t-1/loudness", (route) =>
    route.fulfill({ json: { hz: 20, parts: { original: Buffer.from(Array.from({ length: 400 }, (_, i) => 120 + (i % 130))).toString("base64") } } }));
  await page.goto("/release/rel-3033");
  await expect(page.getByRole("heading", { name: "Glass Rivers", level: 1 })).toBeVisible();
}

for (const viewport of [{ width: 360, height: 640 }, { width: 1366, height: 768 }]) {
  test(`opens once for the artist, with link, shape and pictures, at ${viewport.width}px`, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(viewport);
    await open(page);
    const live = page.getByRole("dialog", { name: "Your music is live" });
    await expect(live).toBeVisible();
    await expect(live.getByTestId("release-waveform").locator("span")).toHaveCount(72);
    await expect(live.getByRole("link", { name: "Square" })).toHaveAttribute("href", /\/release\/rel-3033\/share-image\/square/);
    expect(await live.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    await live.getByRole("button", { name: "Copy link", exact: true }).first().click();
    await expect(live.getByText("Link copied.")).toBeAttached();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("/release/rel-3033");
    await page.keyboard.press("Escape");
    await expect(live).toBeHidden();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Glass Rivers", level: 1 })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(live).toBeHidden();
    // The pictures stay within reach under Share.
    await page.getByRole("button", { name: "Share", exact: true }).first().click();
    await expect(page.getByRole("link", { name: "Story" })).toBeVisible();
  });
}

for (const [who, options] of [
  ["a listener", { sub: "user-listener" }],
  ["a release held for review", { over: { rightsRoute: "QUARANTINED_REVIEW" } }],
  ["last year's release", { over: { createdAt: "2025-11-02T00:00:00.000Z" } }],
] as const) {
  test(`stays closed for ${who}`, async ({ page }) => {
    await open(page, options);
    await page.waitForTimeout(500);
    await expect(page.getByRole("dialog", { name: "Your music is live" })).toHaveCount(0);
  });
}
