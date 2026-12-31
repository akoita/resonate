import type { Page } from "@playwright/test";
import { expect as baseExpect, test } from "./auth.setup";

// The first look waits for a cold page to hydrate.
const expect = baseExpect.configure({ timeout: 15_000 });

/** What the Library shows today, so the page can be reorganised safely. */
const saved = (n: number, title: string, artist: string, album: string) => ({
  id: `lib-${n}`, userId: "test-user", source: "remote", catalogTrackId: `cat-${n}`, title, artist, albumArtist: artist,
  album, duration: 60 + n, createdAt: `2026-09-0${n}T12:00:00.000Z`,
});
const TRACKS = [
  saved(1, "First song", "Artist A", "Album A"),
  saved(2, "Second song", "Artist A", "Album A"),
  saved(3, "Other song", "Artist B", "Album B"),
];

async function openLibrary(page: Page, query = "") {
  await page.route("**/library/tracks", (route) => route.fulfill({ json: TRACKS }));
  await page.goto(`/library${query}`, { waitUntil: "domcontentloaded" });
}
const rows = (page: Page) => page.locator(".library-item:not(.library-item-header)");
const tab = (page: Page, name: RegExp) => page.locator(".library-tabs").getByRole("button", { name });

test("counts the whole library, whichever tab or search is open", async ({ authenticatedPage: page }) => {
  await openLibrary(page);
  await expect(rows(page)).toHaveCount(3);
  const summary = page.locator(".library-summary");
  await expect(summary).toHaveText("3 tracks · 2 artists · 2 albums");
  await expect(tab(page, /^Tracks/)).toHaveAttribute("aria-current", "page");
  await expect(tab(page, /^Artists/)).toContainText("2");

  await page.locator(".library-search-input").fill("artist b");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Other song");
  await expect(summary).toHaveText("3 tracks · 2 artists · 2 albums");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(rows(page)).toHaveCount(3);
});

test("each tab has its own address, and Back returns to the one before", async ({ authenticatedPage: page }) => {
  await openLibrary(page, "?tab=tracks");
  await expect(rows(page)).toHaveCount(3);
  await tab(page, /^Albums/).click();
  await expect(page).toHaveURL(/tab=albums/);
  await expect(page.getByText("Album A").first()).toBeVisible();
  await page.goBack();
  await expect(tab(page, /^Tracks/)).toHaveAttribute("aria-current", "page");
  await expect(rows(page)).toHaveCount(3);
});

test("an album opens on its own songs", async ({ authenticatedPage: page }) => {
  await openLibrary(page, "?tab=albums");
  await page.getByText("Album A").first().click();
  await expect(page.locator(".detail-tracks")).toContainText("First song");
  await expect(page.locator(".detail-tracks")).toContainText("Second song");
  await expect(page.locator(".detail-tracks")).not.toContainText("Other song");
});

test("an empty tab says what it is for", async ({ authenticatedPage: page }) => {
  await openLibrary(page, "?tab=stems");
  await expect(page.locator(".library-empty__title")).toBeVisible();
  // Where to find stems depends on whether this environment sells them.
  await expect(page.locator(".library-empty__actions").getByRole("link").first())
    .toHaveAttribute("href", /^\/(crates\?tab=stems|catalog)$/);
});
