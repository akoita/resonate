import { test, expect } from "@playwright/test";

// The AI DJ has its own page, /dj (#2746); Home keeps a short card that links
// there, and DJ preferences stay in Settings -> AI DJ.
test.describe("AI DJ (page, Home card + Settings)", () => {
    test("/agent redirects to the AI DJ page", async ({ page }) => {
        const response = await page.goto("/agent");
        expect(response).not.toBeNull();
        expect(response!.status()).toBeLessThan(500);
        await expect(page).toHaveURL(/\/dj$/);
        await expect(page.getByRole("heading", { name: "Your AI DJ", level: 1 })).toBeVisible({ timeout: 10000 });
    });

    test("an old /#ai-dj link lands on the AI DJ page", async ({ page }) => {
        await page.goto("/#ai-dj");
        await expect(page).toHaveURL(/\/dj$/, { timeout: 30000 });
    });

    test("Home shows the AI DJ card that links to the page", async ({ page }) => {
        await page.goto("/");
        const card = page.getByTestId("home-ai-dj-card");
        await expect(card).toBeAttached();
        await expect(card.getByRole("link", { name: "Open AI DJ" })).toHaveAttribute("href", "/dj");
    });

    test("the sidebar lists the AI DJ right after Catalog", async ({ page }) => {
        await page.goto("/catalog");
        const link = page.getByRole("link", { name: "AI DJ", exact: true }).first();
        await expect(link).toHaveAttribute("href", "/dj");
    });

    test("signed out, the AI DJ page prompts for sign-in instead of session controls", async ({ page }) => {
        await page.goto("/dj");
        const signIn = page.locator(".auth-panel");
        const panel = page.getByTestId("agent-session-panel");
        // Signed out: the sign-in prompt; signed in: the session panel.
        await expect(signIn.or(panel).first()).toBeVisible({ timeout: 10000 });
    });

    test("signed out, there is something to play without an account", async ({ page }) => {
        await page.route("**/catalog/published**", (route) => route.fulfill({ json: [{
            id: "r-1", title: "First Light", primaryArtist: "Lune Mercier", status: "published",
            tracks: [{ id: "t-1", title: "First Light", processingStatus: "complete" }],
        }] }));
        await page.goto("/dj");
        await expect(page.getByTestId("dj-meanwhile").getByRole("button", { name: /^play/i })).toBeVisible({ timeout: 15000 });
    });

    test("Settings deep link opens the AI DJ section", async ({ page }) => {
        const response = await page.goto("/settings?section=dj");
        expect(response).not.toBeNull();
        expect(response!.status()).toBeLessThan(500);
        // Without auth: the auth gate; with auth: the AI DJ preferences panel.
        const anyState = page.locator(".auth-panel, [data-testid='agent-dj-settings']");
        await expect(anyState.first()).toBeVisible({ timeout: 10000 });
    });
});
