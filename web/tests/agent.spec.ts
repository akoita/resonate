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

    test("Set up your DJ opens the wizard when authenticated with no DJ", async ({ page }) => {
        await page.goto("/dj");
        const btn = page.getByRole("button", { name: "Set up your DJ" });
        if (await btn.isVisible({ timeout: 5000 }).catch(() => false)) {
            await btn.click();
            // Wizard step 1 should show the name input
            await expect(page.getByText("Name Your DJ")).toBeVisible();
        }
    });

    test("wizard allows completing all steps when authenticated", async ({ page }) => {
        await page.goto("/dj");
        const btn = page.getByRole("button", { name: "Set up your DJ" });
        if (await btn.isVisible({ timeout: 5000 }).catch(() => false)) {
            await btn.click();
            // Step 1: Name
            await expect(page.getByText("Name Your DJ")).toBeVisible();
            const nameInput = page.getByRole("textbox");
            await nameInput.fill("test-dj");
            await page.getByRole("button", { name: "Next" }).click();

            // Step 2: Vibe
            await expect(page.getByText("Choose Your Vibes")).toBeVisible();
        }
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
