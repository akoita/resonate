import { expect, test, type Page } from "@playwright/test";

/**
 * Create with AI for an account with no artist profile (#3000), against a
 * mocked API: reached from the shared menu, asked once about being 18 or
 * older, then free to generate.
 */

const LISTENER_ID = "0x2222222222222222222222222222222222222222";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** Unsigned mock JWT: the UI only decodes `sub` and `role`. */
const LISTENER_TOKEN = [
  encode({ alg: "HS256", typ: "JWT" }),
  encode({ sub: LISTENER_ID, role: "listener", iat: 1700000000, exp: 4000000000 }),
  "mock-signature",
].join(".");

async function openAsListener(page: Page) {
  const seen = { confirmations: [] as unknown[], quotes: 0, creates: [] as unknown[] };
  let confirmedAt: string | null = null;

  await page.addInitScript(({ token, address }) => {
    localStorage.setItem("resonate.token", token);
    localStorage.setItem("resonate.address", address);
    localStorage.setItem("resonate.mock_auth", "true");
    localStorage.setItem("resonate.mock_artist", "none");
  }, { token: LISTENER_TOKEN, address: LISTENER_ID });
  await page.route("**/config/surfaces", (route) =>
    route.fulfill({ json: { surfaces: { aiGeneration: true } } }));
  await page.route("**/generation/adult-confirmation", async (route) => {
    if (route.request().method() === "POST") {
      seen.confirmations.push(route.request().postDataJSON());
      confirmedAt = "2026-12-23T18:00:00.000Z";
    }
    await route.fulfill({ json: { confirmedAt } });
  });
  await page.route("**/generation/quote", async (route) => {
    seen.quotes += 1;
    await route.fulfill({
      json: {
        provider: "lyria-4", durationSeconds: 30, costCents: 10, replayCostCents: 0, isEditTurn: false,
        targetSection: null, remainingBalanceCents: 100, sufficientBalance: true, aiDisclosureLevel: "ALL",
      },
    });
  });
  await page.route("**/generation/create", async (route) => {
    seen.creates.push(route.request().postDataJSON());
    await route.fulfill({ json: { jobId: "job-1" } });
  });
  await page.route("**/generation/job-1/status", (route) =>
    route.fulfill({ json: { jobId: "job-1", status: "queued" } }));
  return seen;
}

test("a listener confirms their age once, then generates without an artist profile", async ({ page }) => {
  const seen = await openAsListener(page);
  await page.goto("/create");

  const menu = page.locator("#primary-navigation");
  await expect(menu.locator('a[href="/create"]')).toHaveCount(1);
  await expect(menu.getByText("For artists")).toHaveCount(0);

  // Nothing to generate with, and nothing asked of the server, before the answer.
  await expect(page.getByRole("heading", { name: "Before you create with AI" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Generate Track/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();
  expect(seen.confirmations).toEqual([]);
  expect(seen.quotes).toBe(0);

  await page.getByRole("checkbox", { name: "I am 18 or older" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("What kind of track do you want?").fill("Rainy night piano");
  expect(seen.confirmations).toEqual([{ confirmed: true }]);

  await page.getByRole("button", { name: /Generate Track/ }).click();
  await expect.poll(() => seen.creates.length).toBe(1);
  expect(seen.creates[0]).toMatchObject({ prompt: "Rainy night piano" });
  expect(seen.creates[0]).not.toHaveProperty("artistId");

  await page.reload();
  await expect(page.getByLabel("What kind of track do you want?")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Before you create with AI" })).toHaveCount(0);
});
