import { expect, test, type Page } from "@playwright/test";
import { signInAsStaff } from "./auth.setup";

/** "Tell us" (#3034): two taps, says only what kind of page it was, and can be switched off. */
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (role: string) =>
  `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "tester-3034", role, iat: 1700000000, exp: 1900000000 })}.mock-signature`;

async function open(page: Page, path: string, { enabled = true } = {}) {
  const sent: string[] = [];
  await page.addInitScript((jwt) => {
    localStorage.setItem("resonate.token", jwt);
    localStorage.setItem("resonate.address", "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c");
    localStorage.setItem("resonate.mock_auth", "true");
  }, token("listener"));
  await page.route("**/config/surfaces", (route) => route.fulfill({ json: { surfaces: { feedback: enabled } } }));
  await page.route("**/support/feedback", (route) => {
    sent.push(route.request().postData() ?? "");
    return route.fulfill({ status: 201, json: { id: "fb-1", createdAt: "2026-12-22T00:00:00.000Z" } });
  });
  await page.goto(path);
  return sent;
}

for (const width of [390, 1366]) {
  test(`opening and one tap is enough at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const sent = await open(page, "/help/contact-support");
    await page.getByRole("button", { name: "Tell us what you think" }).click();
    const panel = page.getByRole("dialog", { name: "How does this page feel?" });
    // What goes with it is on screen before anything is sent.
    await expect(panel.getByText("/help/[slug]")).toBeVisible();
    await panel.getByRole("button", { name: "Confusing" }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByText("The Resonate team reads every message.", { exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("/help/[slug]");
    expect(sent[0]).not.toContain("contact-support");
  });
}

test("a failed send keeps the words", async ({ page }) => {
  await open(page, "/help");
  await page.route("**/support/feedback", (route) => route.fulfill({ status: 503, json: {} }));
  await page.getByRole("button", { name: "Tell us what you think" }).click();
  const words = page.getByLabel("Anything to add? (optional)");
  await words.fill("The menu hides the last item.");
  await page.getByRole("button", { name: "Broken" }).click();
  await expect(page.getByText("It wasn’t sent. Please try again.")).toBeVisible();
  await expect(words).toHaveValue("The menu hides the last item.");
});

test("the switch removes the button", async ({ page }) => {
  const surfaces = page.waitForResponse("**/config/surfaces");
  await open(page, "/help", { enabled: false });
  await surfaces;
  await expect(page.getByRole("link", { name: "Open the User Guide" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tell us what you think" })).toHaveCount(0);
});

test("an operator reads all feedback for one page", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/admin/support/requests?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    const feedback = query.get("kind") === "feedback";
    return route.fulfill({ json: {
      counts: { new: feedback ? 3 : 0, answered: 0, closed: 0 },
      pages: feedback ? [{ page: "/release/[id]", count: 2 }, { page: "/", count: 1 }] : [],
      requests: feedback ? [{
        id: "fb-3034-1", topic: "other", message: "I looked for the share button.", status: "new", signedIn: true, userId: "u-1",
        replyTo: null, createdAt: "2026-12-22T00:00:00.000Z", statusChangedAt: null, kind: "feedback", feeling: "confusing",
        page: "/release/[id]", appVersion: "abc1234", moment: "release_live", hasScreenshot: false,
      }] : [],
    } });
  });
  await open(page, "/help");
  await signInAsStaff(page, "operator");
  await page.goto("/admin/support");
  await page.getByRole("button", { name: "Feedback", exact: true }).click();
  await page.getByLabel("Page", { exact: true }).selectOption({ label: "/release/[id] (2)" });
  await expect(page.getByText("I looked for the share button.")).toBeVisible();
  await expect(page.getByText("Asked after a release went live")).toBeVisible();
  await expect.poll(() => asked.at(-1)).toContain("page=%2Frelease%2F%5Bid%5D");
  await expect(page.getByRole("button", { name: "Mark answered" })).toHaveCount(0);
});
