/**
 * @file player.spec.ts
 * @description E2E tests for the audio player page and controls.
 * 
 * Tests cover:
 * - Play/Prev/Next control buttons
 * - Now playing label
 * - Volume control
 * - Track info card
 * - Progress slider
 * 
 * @note Player shows default state when no track is selected
 * @requires Dev server running on localhost:3001
 */
"use strict";

import { test, expect } from "@playwright/test";

test.describe("Player Page", () => {
    test("PLAYER-01: Player page renders controls", async ({ page }) => {
        await page.goto("/player");
        // Use main role to scope to player area and avoid sidebar matches
        const main = page.getByRole("main");
        await expect(main.getByRole("button", { name: "Play", exact: true })).toBeVisible();
        await expect(main.getByRole("button", { name: "Prev" })).toBeVisible();
        await expect(main.getByRole("button", { name: "Next" })).toBeVisible();
    });

    test("PLAYER-02: Now playing label is visible", async ({ page }) => {
        await page.goto("/player");
        await expect(page.locator("#player-console .studio-label").getByText("Now playing", { exact: true }).filter({ visible: true })).toBeVisible();
    });

    test("PLAYER-03: Volume label is present", async ({ page }) => {
        await page.goto("/player");
        await expect(page.locator("#player-console .studio-label").getByText("Volume", { exact: true }).filter({ visible: true })).toBeVisible();
    });

    test("PLAYER-04: Track Title is present", async ({ page }) => {
        await page.goto("/player");
        // Default text when no track is selected. Streaming can briefly leave a
        // hidden second copy of the page in the DOM: look at the one on screen.
        await expect(page.getByText("No track selected").filter({ visible: true })).toBeVisible();
    });

    test("PLAYER-05: Progress slider is present", async ({ page }) => {
        await page.goto("/player");
        const sliders = page.locator("input.player-range");
        await expect(sliders).toHaveCount(2); // Progress and volume
    });
});

// #2569: the console docks, floats, moves and minimizes, remembered per device.
test.describe("Player console layout", () => {
    test("PLAYER-06: docks left, minimizes, and remembers it after reload", async ({ page }) => {
        await page.goto("/player");
        const panel = page.getByRole("complementary", { name: "Player console" });
        await expect(panel).toBeVisible();

        await panel.getByRole("button", { name: "Console layout" }).click();
        await page.getByRole("menuitem", { name: "Dock left" }).click();
        const stage = page.locator(".player-master-stage");
        await expect(stage).toHaveAttribute("data-console-dock", "left");
        const box = await panel.boundingBox();
        const viewport = page.viewportSize();
        expect(box && viewport && box.x + box.width / 2 < viewport.width / 2).toBe(true);

        await panel.getByRole("button", { name: "Minimize player console" }).click();
        await expect(page.locator("#player-console .studio-label").getByText("Volume", { exact: true })).toBeHidden();

        await page.reload();
        await expect(stage).toHaveAttribute("data-console-dock", "left");
        await expect(panel.getByRole("button", { name: "Restore player console" })).toBeVisible();
        await panel.getByRole("button", { name: "Restore player console" }).click();
        await expect(page.locator("#player-console .studio-label").getByText("Volume", { exact: true }).filter({ visible: true })).toBeVisible();
    });

    test("PLAYER-07: dragging the header undocks the console and moves it", async ({ page }) => {
        await page.goto("/player");
        const panel = page.getByRole("complementary", { name: "Player console" });
        const handle = panel.getByRole("button", { name: /Move player console/ });
        const start = await handle.boundingBox();
        if (!start) throw new Error("move handle not laid out");
        await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
        await page.mouse.down();
        await page.mouse.move(start.x - 200, start.y + 60, { steps: 8 });
        await page.mouse.move(start.x - 300, start.y + 80, { steps: 4 });
        await page.mouse.up();
        await expect(page.locator(".player-master-stage")).toHaveAttribute("data-console-dock", "floating");
        const moved = await handle.boundingBox();
        expect(moved && moved.x < start.x - 200).toBe(true);

        // Arrow keys move a floating console; reset returns it to the right dock.
        await handle.focus();
        const before = await panel.boundingBox();
        await page.keyboard.press("ArrowDown");
        await expect.poll(async () => (await panel.boundingBox())?.y).toBeGreaterThan(before?.y ?? 0);
        await panel.getByRole("button", { name: "Console layout" }).click();
        await page.getByRole("menuitem", { name: "Reset layout" }).click();
        await expect(page.locator(".player-master-stage")).toHaveAttribute("data-console-dock", "right");
    });
});

// On a phone the console sits under the cover and the page scrolls. The queue
// used to keep only its minimum height there: one or two tracks at a time.
test.describe("Player queue on a phone", () => {
    test.use({ viewport: { width: 430, height: 932 } });

    test("PLAYER-10: the queue shows most of a screen of tracks", async ({ page }) => {
        test.setTimeout(120_000);
        const list = page.locator("#player-console .queue-list");
        // The player may write its own (empty) state as it hydrates, after the
        // seed: seed and look again until the seeded queue is the one shown.
        await expect(async () => {
            await page.goto("/library");
            await page.waitForLoadState("networkidle").catch(() => undefined);
            await page.evaluate(async () => {
                const queue = Array.from({ length: 19 }, (_, i) => ({
                    id: `q${i}`, catalogTrackId: `q${i}`, title: `Phone queue ${i + 1}`, artist: "Test Artist", album: null, albumArtist: null,
                    genre: null, year: null, duration: 200, createdAt: "", source: "remote", remoteUrl: `${location.origin}/q-${i}.wav`,
                }));
                await new Promise<void>((resolve, reject) => {
                    const open = indexedDB.open("resonate");
                    open.onerror = () => reject(open.error);
                    open.onsuccess = () => {
                        const db = open.result;
                        if (!db.objectStoreNames.contains("player")) return reject(new Error("player store not ready"));
                        const tx = db.transaction("player", "readwrite");
                        tx.objectStore("player").put(
                            { queue, currentIndex: 0, volume: 0.5, shuffle: false, repeatMode: "none", queueSource: null },
                            "current_state",
                        );
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    };
                });
            });
            await page.goto("/player");
            await expect(list.locator(".queue-item")).toHaveCount(19, { timeout: 10_000 });
        }).toPass({ timeout: 90_000 });

        const fullyShown = await list.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [...el.querySelectorAll(".queue-item")].filter((row) => {
                const r = row.getBoundingClientRect();
                return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
            }).length;
        });
        expect(fullyShown).toBeGreaterThanOrEqual(6);
        // Still one screen at most, so Loop and repeat and Share stay in reach.
        const height = await list.evaluate((el) => el.getBoundingClientRect().height);
        expect(height).toBeLessThanOrEqual(932);
    });
});
