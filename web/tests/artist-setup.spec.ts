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
