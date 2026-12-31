import { expect, test } from "@playwright/test";
import { injectMockAuth, signInAsStaff } from "./auth.setup";

/** Staff pages do not exist for anyone but admins and operators. */
const PAGES = ["/admin/support", "/admin/users", "/disputes/admin", "/analytics/agent-quality"];

test("signed-out visitors get the normal 404, the same as an address that never existed", async ({ page }) => {
  const missing = await page.goto("/admin/never-existed");
  expect(missing?.status()).toBe(404);
  for (const path of PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("an ordinary account gets the normal 404 and no page name", async ({ page }) => {
  await injectMockAuth(page);
  const response = await page.goto("/admin/support");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText(/support requests/i)).toHaveCount(0);
});

test("an operator opens a staff page, and signing out closes it", async ({ page }) => {
  await page.route("**/admin/support/requests?**", (route) =>
    route.fulfill({ json: { counts: { new: 0, answered: 0, closed: 0 }, pages: [], requests: [] } }),
  );
  await signInAsStaff(page, "operator");
  await page.goto("/admin/support");
  await expect(page.getByRole("heading", { name: "Support requests" })).toBeVisible();
  expect((await page.request.get("/admin/support")).status()).toBe(200);
  // A staff address that really is missing settles on the 404 instead of reloading forever.
  await page.goto("/admin/never-existed");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

  // Sign out once the page has restored the session and handed it over.
  const handedOver = page.waitForResponse((r) => r.url().endsWith("/api/admin-session") && r.request().method() === "POST");
  await page.goto("/help");
  await handedOver;
  const closed = page.waitForResponse((r) => r.url().endsWith("/api/admin-session") && r.request().method() === "DELETE");
  await page.evaluate(() => {
    localStorage.removeItem("resonate.token");
    window.dispatchEvent(new CustomEvent("resonate:auth-invalidated", { detail: { reason: "session_reset" } }));
  });
  await closed;
  expect((await page.request.get("/admin/support")).status()).toBe(404);
});

test("an admin starts a dispute review with their own session", async ({ page }) => {
  const dispute = {
    id: "d-1", tokenId: "7", reporterAddr: "0x1111111111111111111111111111111111111111",
    creatorAddr: "0x2222222222222222222222222222222222222222", status: "filed", outcome: null, evidenceURI: "",
    counterStake: "0", createdAt: "2026-12-20T00:00:00.000Z", evidences: [],
  };
  const authorized: boolean[] = [];
  await page.route("**/metadata/disputes/**", (route) => {
    authorized.push((route.request().headers().authorization ?? "").startsWith("Bearer "));
    return route.fulfill({ json: route.request().method() === "GET" ? [dispute] : dispute });
  });
  await page.route("**/metadata/{release-rights,trusted-sources}/**", (route) => route.fulfill({ json: [] }));
  await signInAsStaff(page, "admin");
  await page.goto("/disputes/admin");
  const review = page.waitForRequest((r) => r.url().endsWith("/disputes/d-1/review") && r.method() === "PATCH");
  await page.getByRole("button", { name: /review/i }).first().click();
  await review;
  expect(authorized.length).toBeGreaterThan(1);
  expect(authorized.every(Boolean)).toBe(true);
});

test("the retired accounts address says nothing to visitors", async ({ page }) => {
  expect((await page.request.get("/admin/accounts", { maxRedirects: 0 })).status()).toBe(404);
});
