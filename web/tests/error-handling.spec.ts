/**
 * @file error-handling.spec.ts
 * @description E2E tests for error handling and form validation.
 * 
 * Tests cover:
 * - Upload form access when authenticated
 * - Form structure and fields
 * - Button states
 * 
 * @requires Dev server running on localhost:3001
 */
"use strict";

import { test, expect } from "./auth.setup";

test.describe("Error Handling & Form Validation", () => {
    test("ERR-01: Upload page shows form when authenticated", async ({ authenticatedPage }) => {
        await authenticatedPage.goto("/artist/upload");

        // Should NOT show auth gate
        await expect(authenticatedPage.getByText("Sign in to upload your music.")).not.toBeVisible();

        // Should show upload form
        await expect(authenticatedPage.getByRole("heading", { name: "Upload your music" })).toBeVisible();
    });

    test("ERR-02: File drop zone has instructions", async ({ authenticatedPage }) => {
        await authenticatedPage.goto("/artist/upload");
        await authenticatedPage.waitForLoadState("networkidle");

        // Drop zone should show supported formats
        await expect(authenticatedPage.getByText(/MP3, WAV, FLAC, AIFF, M4A or OGG/)).toBeVisible();
    });
});
