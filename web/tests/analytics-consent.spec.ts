import { expect, test, type Page } from "@playwright/test";

/*
 * The usage-measurement question (#3027): it waits for a second page, takes its
 * own space under the top bar instead of covering the page, and offers the two
 * answers in reading order. The session and the undecided state are mocked.
 */
async function signInUndecided(page: Page) {
  const address = "0x00000000000000000000000000000000000000c5";
  const login = await page.request.post("http://localhost:3000/auth/login", {
    data: { userId: address, role: "listener" },
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  await page.addInitScript(
    ([token, storedAddress]) => {
      localStorage.setItem("resonate.token", token);
      localStorage.setItem("resonate.address", storedAddress);
    },
    [accessToken, address],
  );
  await page.route("**/analytics/consent", (route) =>
    route.fulfill({
      json: { decided: false, needsDecision: true, productAnalytics: false, currentPolicyVersion: "analytics-consent:test" },
    }),
  );
}

for (const width of [360, 390, 1366]) {
  test(`the question waits, then covers nothing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 740 : 768 });
    await signInUndecided(page);
    await page.goto("/about", { waitUntil: "networkidle" });
    const question = page.getByRole("region", { name: "May we measure how you use Resonate?" });
    await expect(question).toHaveCount(0);

    await page.locator('.app-content a[href="/report"]').first().click();
    await expect(page).toHaveURL(/\/report/);
    await expect(question).toBeVisible();

    const strip = (await question.boundingBox())!;
    const content = (await page.locator("#main-content").boundingBox())!;
    expect(strip.y + strip.height).toBeLessThanOrEqual(content.y + 1);
    // The page keeps most of the screen, even on a small phone. The bound leaves
    // room for one more line of text when the brand font is not there yet.
    expect(strip.height).toBeLessThan(width < 500 ? 240 : 180);

    const no = question.getByRole("button", { name: "No, do not measure" });
    const yes = question.getByRole("button", { name: "Yes, measure my use" });
    const [noBox, yesBox] = [(await no.boundingBox())!, (await yes.boundingBox())!];
    expect(Math.abs(noBox.width - yesBox.width)).toBeLessThanOrEqual(1);
    expect(noBox.height).toBe(yesBox.height);

    // Reading order, and focus moves on past the question: no trap.
    await question.getByText("What this covers", { exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(no).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(yes).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(yes).not.toBeFocused();
  });
}
