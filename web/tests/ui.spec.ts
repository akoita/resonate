"use strict";

import { test, expect } from "@playwright/test";

// Disable the time-based home auto-rotation (honors prefers-reduced-motion) so
// the featured-hero assertion stays deterministic.
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("home hero renders", async ({ page }) => {
  await page.goto("/");
  // Post-Stitch home lead section (#646). Pin to a stable visible label from
  // the real sample show fixtures loaded in global-setup (#1869); SennaRin is
  // always in the hero (title or campaign rail).
  const hero = page.locator(".ng-hero:visible", { hasText: "SennaRin in Paris" }).first();
  await expect(hero).toBeVisible();
});

test("wallet page asks a signed-out visitor to sign in", async ({ page }) => {
  await page.goto("/wallet");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Create account" })).toBeVisible();
  // An empty $0 wallet would look like theirs: it only shows once signed in
  // (WALLET-01 in wallet.authenticated.spec.ts covers the signed-in page).
  await expect(main.getByRole("heading", { name: "Your balance" })).toHaveCount(0);
});

test("player controls visible", async ({ page }) => {
  await page.goto("/player");
  // Use specific selectors to avoid matching multiple elements
  await expect(page.getByRole("main").getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Prev" })).toBeVisible();
});
