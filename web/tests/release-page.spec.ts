import { expect, test, type Page } from "@playwright/test";

/**
 * The release page opens on the music (#3029). A listener sees one plain line
 * about rights; every separate signal is one tap away, and reporting is always
 * in view. People who review releases keep the full panel.
 */
const RELEASE = {
  id: "rel-3029",
  artistId: "uploader-1",
  title: "Hanging Gardens of Yesterday",
  status: "published",
  type: "album",
  primaryArtist: "Lune Mercier",
  genre: "Electronic",
  explicit: false,
  releaseDate: "2026-11-02T00:00:00.000Z",
  createdAt: "2026-11-02T00:00:00.000Z",
  rightsRoute: "STANDARD_ESCROW",
  artist: { id: "uploader-1", displayName: "Uploader", userId: "user-uploader" },
  artistCredits: [{ artistId: "artist-lune", displayName: "Lune Mercier", role: "primary", identityStatus: "verified" }],
  tracks: ["Drift", "Return"].map((title, index) => ({
    id: `track-${index}`,
    title,
    position: index + 1,
    explicit: false,
    createdAt: "2026-11-02T00:00:00.000Z",
    processingStatus: "complete",
    stems: [{ id: `stem-${index}`, type: "original", uri: "/x", durationSeconds: 60 }],
  })),
};

const PROTECTION = {
  tokenId: null, staked: false, attested: false, stakeAmount: "0", stakeAssetSymbol: "ETH", stakeAssetDecimals: 18,
  depositedAt: "", active: false, escrowDays: 14, depositWaived: true, trustTier: "new", economicTrustTier: "new",
  humanVerificationStatus: "unverified", provenanceStatus: "unverified", rightsReviewState: "disputed",
  rightsVerificationStatus: "disputed", rightsUpgradeRequestStatus: null,
};

async function mockRelease(page: Page) {
  await page.route("**/catalog/releases/rel-3029", (route) => route.fulfill({ json: RELEASE }));
  await page.route("**/content-protection/release/rel-3029", (route) => route.fulfill({ json: PROTECTION }));
  await page.route("**/catalog/artist/artist-lune", (route) => route.fulfill({
    json: [RELEASE, { ...RELEASE, id: "rel-other", title: "After the Rain", type: "single" }],
  }));
  await page.route("**/catalog/tracks/track-0/about**", (route) => route.fulfill({
    json: {
      trackId: "track-0",
      artistNote: { value: { artistId: "artist-lune", name: "Lune Mercier", text: "A profile note." }, source: "artist_profile" },
      trackNote: { value: { name: "Lune Mercier", text: "One piano take, mistakes kept." }, source: "artist_note" },
    },
  }));
}

for (const [name, viewport] of [["laptop", { width: 1366, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`a listener sees the music first and one plain line on rights (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockRelease(page);
    await page.goto("/release/rel-3029");

    await expect(page.getByRole("heading", { level: 1, name: RELEASE.title })).toBeVisible();
    await expect(page.getByTestId("release-meta")).toHaveText("Album · 2026 · 2 tracks · 2:00 · Electronic");
    const main = page.locator(".release-details-container");
    await expect(main.getByRole("button", { name: `Play all ${RELEASE.title}` })).toBeVisible();
    await expect(main.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    await expect(main.getByText("One piano take, mistakes kept.")).toBeVisible();
    await expect(main.getByRole("link", { name: /After the Rain/ })).toHaveAttribute("href", "/release/rel-other");

    const about = page.getByTestId("release-about");
    await expect(about.getByText("The rights to this release are disputed.")).toBeVisible();
    await expect(about.getByRole("link", { name: "Report this release" })).toBeVisible();
    await expect(main.getByText(/\b(deposit|stake|escrow|human verif)/i)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // One tap: every separate signal, with its exact label.
    await about.locator("summary").first().click();
    for (const label of ["Economic Trust", "Not Human Verified", "Not Self-Attested", "Disputed", "Rights Upgrade"]) {
      await expect(about.getByText(label, { exact: true })).toBeVisible();
    }
    // No deposit is asked for, so none is mentioned.
    await expect(about.getByText(/deposit|not staked/i)).toHaveCount(0);
  });
}

test("Share opens beside its button and closes on Escape", async ({ page }) => {
  await mockRelease(page);
  await page.goto("/release/rel-3029");
  const share = page.locator(".release-details-container").getByRole("button", { name: "Share", exact: true }).first();
  await share.click();
  const panel = page.getByRole("dialog", { name: `Share “${RELEASE.title}”` });
  await expect(panel.getByRole("link", { name: "Share on X" })).toHaveAttribute("href", /release%2Frel-3029/);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(share).toBeFocused();
});

test("a song in the list plays from there, with the rest of the release after it", async ({ page }) => {
  await mockRelease(page);
  await page.goto("/release/rel-3029");
  await page.locator(".track-row").filter({ hasText: "Return" }).getByText("Return", { exact: true }).first().click();
  const bar = page.locator(".app-player");
  await expect(bar.getByText("Return", { exact: true }).first()).toBeVisible();
  await expect(bar.getByText("Lune Mercier").first()).toBeVisible();
  await expect(bar.getByRole("button", { name: /track 2 of 2/ })).toBeVisible();
});
