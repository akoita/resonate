/**
 * @file auth.setup.ts
 * @description Playwright fixtures for authenticated E2E tests.
 * 
 * Provides utilities to inject mock authentication state into localStorage
 * before page load, allowing tests to bypass the AuthGate and access
 * protected features like the upload form.
 * 
 * @example
 * ```typescript
 * import { test } from "./auth.setup";
 * 
 * test("authenticated test", async ({ authenticatedPage }) => {
 *   await authenticatedPage.goto("/artist/upload");
 *   // Page is now authenticated
 * });
 * ```
 */

import { expect, test as base, Page } from "@playwright/test";
import { STAFF_USERS } from "./staffUsers";

// Mock credentials for test user
export const MOCK_AUTH = {
    // Valid-looking Ethereum address
    address: "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c",
    // Mock JWT token (not cryptographically valid, but passes UI checks)
    // Payload: { sub: "test-user", role: "artist" }
    token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiYXJ0aXN0IiwiYWRkcmVzcyI6IjB4NzQyZDM1Y2M2NjM0YzA1MzI5MjVhM2I4NDRiYzllNzU5NWYxZWEyYyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxODAwMDAwMDAwfQ.mock-signature",
};

/**
 * Injects mock authentication into localStorage before page navigation.
 * This allows the AuthProvider to read the credentials on mount and
 * set status to "authenticated".
 */
export async function injectMockAuth(page: Page): Promise<void> {
    await page.addInitScript((auth) => {
        localStorage.setItem("resonate.token", auth.token);
        localStorage.setItem("resonate.address", auth.address);
        localStorage.setItem("resonate.mock_auth", "true");
    }, MOCK_AUTH);
}

/**
 * Creates a page with mock authentication already injected.
 * Use this when you need authenticated access to protected routes.
 */
export async function createAuthenticatedPage(page: Page): Promise<Page> {
    await injectMockAuth(page);
    return page;
}

/**
 * Signs in as an admin or operator with a token the test backend really issued:
 * staff pages answer 404 to a session the API does not accept.
 */
export async function signInAsStaff(page: Page, role: keyof typeof STAFF_USERS): Promise<void> {
    const backend = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
    const login = await page.request.post(`${backend}/auth/login`, { data: { userId: STAFF_USERS[role], role } });
    expect(login.ok()).toBe(true);
    const { accessToken } = await login.json();
    expect(JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()).role).toBe(role);
    await page.addInitScript(
        ({ token, address }) => {
            localStorage.setItem("resonate.token", token);
            localStorage.setItem("resonate.address", address);
            localStorage.setItem("resonate.mock_auth", "true");
        },
        { token: accessToken as string, address: STAFF_USERS[role] },
    );
}

// Extended test fixture with authenticated page
type AuthFixtures = {
    authenticatedPage: Page;
};

/**
 * Extended Playwright test with authenticated page fixture.
 * 
 * @example
 * ```typescript
 * import { test, expect } from "./auth.setup";
 * 
 * test("can access upload page", async ({ authenticatedPage }) => {
 *   await authenticatedPage.goto("/artist/upload");
 *   await expect(authenticatedPage.getByText("Upload your track")).toBeVisible();
 * });
 * ```
 */
export const test = base.extend<AuthFixtures>({
    authenticatedPage: async ({ page }, use) => {
        await injectMockAuth(page);
        // eslint-disable-next-line react-hooks/rules-of-hooks
        await use(page);
    },
});

export { expect } from "@playwright/test";
