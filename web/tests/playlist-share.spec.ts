import { expect, test } from "./auth.setup";

const playlist = {
  id: "share-e2e-playlist",
  name: "Shared mix",
  // Songs that no longer resolve still show as rows, which is all this needs:
  // the share panel opens over the first rows of the list.
  trackIds: ["gone-1", "gone-2", "gone-3", "gone-4", "gone-5", "gone-6"],
  folderId: null,
  visibility: "public",
  kind: "user",
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
};

test("Copy in a playlist's share panel copies the public link", async ({ authenticatedPage: page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/playlists/folders", route => route.fulfill({ json: [] }));
  await page.route("**/playlists", route => route.fulfill({ json: [playlist] }));
  await page.goto("/library?tab=playlists", { waitUntil: "domcontentloaded" });

  await page.locator(".playlist-card").filter({ hasText: "Shared mix" }).locator(".playlist-card-title").click();
  await expect(page.locator(".pl-track")).toHaveCount(playlist.trackIds.length);

  await page.getByRole("button", { name: "Public", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Share playlist" });
  const copy = panel.getByRole("button", { name: "Copy", exact: true });
  await expect(copy).toBeVisible();

  // The panel hangs over the track rows. Click where a person would, without
  // Playwright's own checks, so a row lying on top of the button takes the
  // click as it would for them.
  const box = (await copy.boundingBox())!;
  expect(box.y).toBeGreaterThan((await page.locator(".pl-track").first().boundingBox())!.y);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect(page.getByText("Link copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `${new URL(page.url()).origin}/playlist/${playlist.id}`,
  );
});
