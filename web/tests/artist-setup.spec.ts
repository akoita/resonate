import { test, expect } from "./auth.setup";

const TEXT_HASH = "a".repeat(64);
const DEFAULTS = {
  remixConsent: "allowed",
  aiRemixApproval: "required",
  aiSourceUse: "disabled",
  stemListing: "disabled",
  assistantFocusUse: "allowed",
  agentLicensing: "ask",
  agentAiUse: "never",
};

test("setup asks whose music it is, then uses the right words for a manager", async ({ authenticatedPage: page }) => {
  let created: Record<string, unknown> | null = null;
  await page.addInitScript(() => localStorage.setItem("resonate.mock_artist", "none"));
  await page.route("**/artists", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    created = route.request().postDataJSON();
    return route.fulfill({ json: { id: "new-artist", profileType: "manager", ...created } });
  });
  await page.route("**/artists/new-artist/participation**", (route) =>
    route.fulfill({ json: { required: false, needsAcceptance: false } }));

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/artist/onboarding");
  await expect(page.getByRole("group", { name: "Whose music will you upload?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);

  await page.getByRole("radio", { name: /My own music/ }).check();
  await expect(page.getByLabel("Artist name")).toBeVisible();
  await page.getByLabel("Artist name").fill("TheGreatest");
  await page.getByRole("radio", { name: /Artists I manage/ }).check();
  await expect(page.getByLabel("Manager or label name")).toHaveValue("TheGreatest");
  await expect(page.getByText("Listeners see the artist you choose on each release.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("link", { name: "See your profile" })).toBeVisible();
  expect(created).toMatchObject({ displayName: "TheGreatest", uploadsFor: "managed" });
});

test("Settings switches whose music the account uploads, and undoes a failed save", async ({ authenticatedPage: page }) => {
  let sent: unknown = null;
  let fail = false;
  await page.route("**/artists/test-artist-id/settings", (route) => {
    sent = route.request().postDataJSON();
    return fail ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: {} });
  });
  await page.goto("/settings?section=artist");
  const own = page.getByRole("radio", { name: /My own music/ });
  const managed = page.getByRole("radio", { name: /Artists I manage/ });
  await expect(own).not.toBeChecked();
  await expect(managed).not.toBeChecked();

  await managed.click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual({ uploadsFor: "managed" });

  fail = true;
  await own.click();
  await expect(page.getByText("This wasn’t saved. Please try again.")).toBeVisible();
  await expect(managed).toBeChecked();
});

test("the agreement step folds agent choices, says what they are, and records every choice (#3031)", async ({
  authenticatedPage: page,
}) => {
  const agreement = { version: "2026-12-01", textHash: TEXT_HASH, placeholder: false, available: true };
  const status = {
    artistId: "test-artist-id",
    agreement,
    required: true,
    accepted: null,
    needsAcceptance: true,
    acceptances: [],
    choices: DEFAULTS,
    defaultChoices: DEFAULTS,
    history: [],
  };
  let accepted: unknown = null;
  await page.route("**/participation/agreement", (route) =>
    route.fulfill({ json: { ...agreement, text: "# Artist participation agreement\n\nYour music stays yours." } }));
  await page.route("**/artists/test-artist-id/participation**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: status });
    accepted = route.request().postDataJSON();
    return route.fulfill({ json: { ...status, needsAcceptance: false } });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/artist/onboarding?returnUrl=https://example.test/away");
  await expect(page.getByRole("heading", { name: "Your agreement, your choices" })).toBeVisible();

  const agentChoice = page.getByRole("checkbox", { name: /Allow my music in assistant focus sessions/ });
  await expect(agentChoice).toBeHidden();
  const fold = page.locator("summary").filter({ hasText: "Agents and my music" });
  await expect(fold).toContainText("Assistant focus sessions: on · Licensing requests: on · AI and training requests: off");
  await fold.click();
  await agentChoice.uncheck();
  await expect(fold).toContainText("Assistant focus sessions: off");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await page.getByRole("checkbox", { name: /I have read the artist participation agreement/ }).check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  // A return address outside the app is ignored.
  await expect(page).toHaveURL(/\/artist\/upload/);
  expect(accepted).toEqual({
    version: "2026-12-01",
    textHash: TEXT_HASH,
    choices: { ...DEFAULTS, assistantFocusUse: "disabled" },
  });
});
