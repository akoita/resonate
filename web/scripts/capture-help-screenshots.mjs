/**
 * Capture the User Guide screenshots from a running Resonate instance.
 *
 * The in-app guide (`/help`) illustrates features with real screenshots.
 * Three passes:
 *   - PUBLIC pass: no-login surfaces (Discover, Catalog, Shows, Marketplace,
 *     Player, Wallet, and the connect wall). Best captured against staging.
 *   - SIGNED-IN pass: pages behind the connect wall (Upload, Create, Settings,
 *     AI DJ, Sonic Radar, Library, Disputes). These can't be reached publicly,
 *     so we inject the same mock-auth localStorage the E2E tests use
 *     (web/tests/auth.setup.ts) to render the signed-in shells. Run this pass
 *     against a LOCAL instance (BASE_URL=http://localhost:3001) for clean,
 *     stable previews.
 *   - SEEDED OWNER pass: data-heavy owner views (Artist Analytics, Managed
 *     Catalog, and Community) against a seeded local backend. This pass logs
 *     in through the local development endpoint and never enables mock auth.
 *   - REMIX STUDIO pass (#1905, opt-in): the Remix Studio guide images from a
 *     fully mocked studio — the same mock the Playwright studio flows use
 *     (web/tests/fixtures/remix-studio-mock.mjs), so no backend or staging
 *     data is needed and every run draws the same pictures. The overview is
 *     annotated with numbered callouts drawn into the image.
 *   - CRATE DIGGER pass (#1963, opt-in): the Crate Digger guide images from a
 *     fully mocked crate API (web/tests/fixtures/crate-digger-mock.mjs, shared
 *     with the Playwright flow), so no backend or catalog data is needed.
 *   - SEEDED PUBLIC pass (#1846, opt-in): the public Shows page, one live
 *     pledgeable campaign page and the Marketplace, drawn from invented
 *     campaigns and listings (web/tests/fixtures/guide-seed-mock.mjs). The
 *     script starts that sample backend itself on API_BASE_URL's port, so no
 *     hosted data is involved and every run draws the same pictures.
 *   - OFFICIAL STEMS pass (#2379, opt-in): the Official stems upload panel on
 *     an artist's release page, and the Official / Separated (AI) badges in
 *     Browse stems, from fixed mock data (web/tests/fixtures/official-stems-mock.mjs).
 *     No backend or catalog data is needed.
 *
 * Usage:
 *   # Public pass against staging (default):
 *   node scripts/capture-help-screenshots.mjs
 *
 *   # Both passes against a local instance:
 *   BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Refresh one screenshot only:
 *   CAPTURE_ONLY=player.png BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Skip the signed-in pass:
 *   CAPTURE_AUTH=false node scripts/capture-help-screenshots.mjs
 *
 *   # Seeded owner pass (run `npx prisma db seed` in the backend first):
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_OWNER=true \
 *     BASE_URL=http://localhost:3001 API_BASE_URL=http://localhost:3000 \
 *     node scripts/capture-help-screenshots.mjs
 *
 *   # Remix Studio pass (a local dev server with mock auth is enough):
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_REMIX=true \
 *     BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Crate Digger pass (a local dev server with mock auth is enough):
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_CRATES=true \
 *     BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Seeded public pass (Shows, a campaign page, Marketplace): the local app
 *   # must talk to the sample backend on port 3000 (the default API URL), so
 *   # stop any real backend on that port first:
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_SEEDED=true \
 *     BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Official stems pass (a local dev server with mock auth is enough):
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_OFFICIAL_STEMS=true \
 *     BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 *   # Sign-in pass (the sign-in window and Settings → Sign-in methods; a local
 *   # dev server with mock auth is enough, no backend):
 *   CAPTURE_PUBLIC=false CAPTURE_AUTH=false CAPTURE_SIGN_IN=true \
 *     BASE_URL=http://localhost:3001 node scripts/capture-help-screenshots.mjs
 *
 * Requirements: a Chromium browser for Playwright
 *   npx playwright install chromium
 *   (or set CHROMIUM_EXECUTABLE_PATH to an installed Chromium binary)
 *
 * Output: web/public/help/screenshots/*.png (1440x900 viewport, 1x; selected
 * data-heavy pages use a taller viewport so all documented panels appear, and
 * a target may run a `prepare` step — e.g. Discover skips QA campaigns).
 */
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "@playwright/test";
import { mockSceneScoutApi } from "../tests/fixtures/scene-scout-mock.mjs";
import { PROJECT_ID as REMIX_PROJECT_ID, mockRemixApi } from "../tests/fixtures/remix-studio-mock.mjs";
import {
  OFFICIAL_STEMS_RELEASE_ID,
  mockOfficialStemsRelease,
  mockSourceListings,
} from "../tests/fixtures/official-stems-mock.mjs";
import {
  CRATE_ID,
  CRATE_REQUEST_TEXT,
  mockCrate,
  mockCrateApi,
  watchingWatch,
} from "../tests/fixtures/crate-digger-mock.mjs";
import { GUIDE_FEATURED_CAMPAIGN_SLUG, startGuideSeedApi } from "../tests/fixtures/guide-seed-mock.mjs";
import { listeningStatsMock } from "../tests/fixtures/listening-stats-mock.mjs";
import { yearRecapMock } from "../tests/fixtures/resonance-mock.mjs";

const BASE_URL = process.env.BASE_URL ?? "https://staging.resonate.pydes.xyz";
const API_BASE_URL = (process.env.API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const CAPTURE_PUBLIC = process.env.CAPTURE_PUBLIC !== "false";
const CAPTURE_AUTH = process.env.CAPTURE_AUTH !== "false";
const CAPTURE_OWNER = process.env.CAPTURE_OWNER === "true";
const CAPTURE_REMIX = process.env.CAPTURE_REMIX === "true";
const CAPTURE_CRATES = process.env.CAPTURE_CRATES === "true";
const CAPTURE_SEEDED = process.env.CAPTURE_SEEDED === "true";
const CAPTURE_OFFICIAL_STEMS = process.env.CAPTURE_OFFICIAL_STEMS === "true";
const CAPTURE_SIGN_IN = process.env.CAPTURE_SIGN_IN === "true";
const OWNER_USER_ID = "e2e-user-00000000-0000-0000-0000-000000000001";
const OWNER_WALLET_ADDRESS = "0x1234567890abcdef1234567890abcdef12345678";
const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../public/help/screenshots",
);

// route -> output filename. Keep in sync with figure `src` values in
// web/src/lib/help/content.ts.
const PUBLIC_TARGETS = [
  [
    "/",
    "discover-home.png",
    {
      selectors: [".ng-hero__campaign-rail", ".ng-tuner"],
      text: ["Recently Added"],
      viewportHeight: 1200,
      reducedMotion: true,
      prepare: featureRealCampaign,
    },
  ],
  ["/catalog", "catalog.png"],
  // shows.png, show-campaign.png and marketplace.png come from the seeded
  // public pass (SEEDED_TARGETS below), not from hosted data (#1846).
  ["/drops", "drops.png"],
  ["/wallet", "wallet.png"],
  ["/library", "connect-wallet.png"],
  ["/player", "player.png", {
    // Keep this target last: its mock DJ set, queue and routes stay in this
    // browser context and must not leak into the other public shots.
    // #2312: the queue as a live AI DJ set (header, pick marks, one pick
    // outside the request), drawn from a fixed mock set so the picture needs
    // no backend. Fixed sample data; nothing here comes from a real listener.
    mockDjQueue: true,
    viewportHeight: 1100,
    reducedMotion: true,
    prepare: seedDjQueue,
  }],
];

// ── Player DJ queue mock (#2312) ─────────────────────────────────────────
// Catalog ids of the sample picks; the player queue and the DJ set both use them.
const DJ_QUEUE_TRACKS = [
  { id: "guide-dj-1", title: "Golden Road", artist: "Nadia Okoro", reason: "Sounds close to your taste", matched: true },
  { id: "guide-dj-2", title: "Lantern Season", artist: "Hana Mori", reason: "Fits this session intent", matched: true },
  { id: "guide-dj-3", title: "Signal Fire", artist: "Night Courier", reason: "Nearby vibe match", matched: false },
  { id: "guide-dj-4", title: "Kora Sunrise", artist: "Amara Sol", reason: "Sounds close to your taste", matched: true },
  // Added by the listener, not by the DJ: carries no DJ mark.
  { id: "guide-own-1", title: "Quiet Harbour", artist: "Felicia Angels", reason: null, matched: null },
  { id: "guide-dj-5", title: "Dune Radio", artist: "Nadia Okoro", reason: "Fits this session intent", matched: true },
];

/** A fixed DJ set in sessionStorage, restored by the app like after a reload. Runs before every page load. */
function djSetInitScript(tracks) {
  const picks = {};
  const trackIds = [];
  for (const track of tracks) {
    if (!track.id.startsWith("guide-dj-")) continue;
    trackIds.push(track.id);
    picks[track.id] = {
      reason: track.reason,
      source: "ai",
      ...(track.matched === false ? { matched: false } : {}),
    };
  }
  sessionStorage.setItem("resonate.aiDjSet", JSON.stringify({
    sessionId: "guide-dj-session",
    preferences: { request: { genres: ["World Music", "Afrobeats"], moods: [], energy: null, bpm: null } },
    trackIds,
    picks,
  }));
}

/**
 * Seeds the player's own persisted queue (IndexedDB "resonate" / "player" /
 * "current_state", the key localforage uses) and reloads, so the app hydrates
 * it exactly as it does for a returning listener. Used as the player target's
 * `prepare` step; the DJ set itself comes from the init script above.
 */
async function seedDjQueue(page) {
  await page.evaluate(async (tracks) => {
    const createdAt = "2026-10-01T12:00:00.000Z";
    const queue = tracks.map((track) => ({
      id: track.id,
      catalogTrackId: track.id,
      title: track.title,
      artist: track.artist,
      albumArtist: track.artist,
      album: "First Light",
      year: 2026,
      genre: "World Music",
      duration: 180,
      createdAt,
      source: "remote",
      // Absolute: a root-relative artwork path is resolved against the API host.
      remoteArtworkUrl: `${location.origin}/shows/felicia-angels-cover.webp`,
    }));
    const open = (version) => new Promise((resolve, reject) => {
      const request = version ? indexedDB.open("resonate", version) : indexedDB.open("resonate");
      // localforage creates each store lazily with a version bump and out-of-line keys; do the same.
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("player")) request.result.createObjectStore("player");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    let db = await open();
    if (!db.objectStoreNames.contains("player")) {
      const next = db.version + 1;
      db.close();
      db = await open(next);
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction("player", "readwrite");
      tx.objectStore("player").put(
        { queue, currentIndex: 0, volume: 0.8, shuffle: false, repeatMode: "none", queueSource: null },
        "current_state",
      );
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, DJ_QUEUE_TRACKS);
  await page.reload({ waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.locator(".queue-dj-header").waitFor({ state: "visible", timeout: 15000 });
  await page.getByText("Outside your request", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
}

/** An invented cover for the live screen, drawn here so that no one's artwork is used. */
const LIVE_COVER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#1c1266"/><stop offset=".7" stop-color="#b0504a"/></linearGradient></defs><rect width="600" height="600" fill="url(#s)"/><circle cx="310" cy="220" r="112" fill="#ffcf70"/><path d="M0 380q120-60 260-20t340-20v260H0z" fill="#7a2a78"/><path d="M0 450q160-50 300-10t300-30v190H0z" fill="#4d1c58"/><path d="M0 520q180-40 320-5t280-20v105H0z" fill="#25132f"/></svg>`;

/** An invented song in four parts, for the full-screen player: 60 s at 20 steps a second. */
const partCurve = (level) =>
  Buffer.from(Array.from({ length: 1200 }, (_, i) => Math.max(0, Math.min(255, Math.round(level(i / 20)))))).toString("base64");
const STAGE_PARTS = {
  vocals: partCurve((t) => (t % 7 < 4.6 ? 214 + 24 * Math.sin((t % 7) * 1.9) * Math.sin(t * 5.3) - 60 * Math.max(0, (t % 7) - 3.9) : 0)),
  drums: partCurve((t) => 236 - 170 * (t % 0.5) - (t % 1 >= 0.5 ? 14 : 0)),
  bass: partCurve((t) => 214 + 20 * Math.sin(t * 1.3) - 12 * (t % 1)),
  other: partCurve((t) => 196 + 30 * Math.sin(t * 0.8) + 10 * Math.sin(t * 6)),
};

const AUTH_TARGETS = [
  ["/about", "song-stage.png", {
    prepare: async (page) => {
      const createdAt = "2026-12-01T00:00:00.000Z";
      const track = {
        id: "guide-stage-track", title: "Glass Rivers", position: 1, explicit: false, createdAt, processingStatus: "complete", aiDisclosure: { level: "none", facets: [] },
        stems: Object.keys(STAGE_PARTS).concat("ORIGINAL").map((type) => ({ id: `guide-${type}`, type, uri: `/catalog/stems/guide-${type}/preview`, durationSeconds: 60 })),
      };
      const release = {
        id: "guide-stage", artistId: "guide-artist", title: "Glass Rivers", primaryArtist: "Aya Lune", status: "ready", type: "single",
        explicit: false, createdAt, rightsRoute: "STANDARD_ESCROW", artworkMimeType: "image/png",
        artist: { id: "guide-artist", displayName: "Aya Lune", userId: "someone" }, tracks: [track],
      };
      const wav = Buffer.concat([Buffer.from("524946460000000057415645666d74201000000001000100401f0000401f0000010008006461746100000000", "hex"), Buffer.alloc(480000, 128)]);
      wav.writeUInt32LE(480036, 4);
      wav.writeUInt32LE(480000, 40);
      // The colours are read from the cover's pixels, so it has to be a picture.
      const cover = await sharp(Buffer.from(LIVE_COVER)).png().toBuffer();
      const cors = { "access-control-allow-origin": "*" };
      await page.route("**/releases/guide-stage", (route) => route.fulfill({ json: release }));
      await page.route("**/releases/guide-stage/artwork**", (route) => route.fulfill({ contentType: "image/png", headers: cors, body: cover }));
      await page.route("**/tracks/guide-stage-track", (route) => route.fulfill({ json: { ...track, releaseId: release.id } }));
      await page.route("**/tracks/guide-stage-track/loudness", (route) => route.fulfill({ json: { hz: 20, parts: STAGE_PARTS } }));
      await page.route(/stems\/guide-.*|guide-stage-track\/stream/, (route) => route.fulfill({ contentType: "audio/wav", body: wav }));
      await page.goto(`${BASE_URL}/player?trackId=guide-stage-track`, { waitUntil: "domcontentloaded", timeout: 90000 });
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Full screen", exact: true }).click();
      await page.getByTestId("song-stage").waitFor({ state: "visible", timeout: 30000 });
      // Far enough in for something to have been played, and long enough for the controls to step aside.
      const play = page.getByRole("complementary", { name: "Player console" }).getByRole("button", { name: "Play", exact: true });
      if (await play.isVisible()) await play.click();
      await page.waitForTimeout(8500);
    },
  }],
  ["/about", "release-live.png", {
    prepare: async (page) => {
      const createdAt = new Date().toISOString();
      const release = {
        id: "guide-live", artistId: "guide-artist", title: "Glass Rivers", primaryArtist: "Aya Lune", status: "ready", type: "single",
        explicit: false, createdAt, rightsRoute: "STANDARD_ESCROW", artworkMimeType: "image/svg+xml",
        artist: { id: "guide-artist", displayName: "Aya Lune", userId: "test-user" },
        tracks: [{ id: "guide-track", title: "Glass Rivers", position: 1, explicit: false, createdAt, processingStatus: "complete", stems: [] }],
      };
      // Steady verse, breakdown, louder ending: a shape to look at.
      const curve = Buffer.from(Array.from({ length: 720 }, (_, i) => 170 + (i > 300 && i < 400 ? -45 : i / 14) + 22 * Math.sin(i * 1.7) * Math.sin(i / 60)));
      await page.route("**/releases/guide-live", (route) => route.fulfill({ json: release }));
      await page.route("**/releases/guide-live/artwork**", (route) => route.fulfill({ contentType: "image/svg+xml", body: LIVE_COVER }));
      await page.route("**/tracks/guide-track/loudness", (route) => route.fulfill({ json: { hz: 20, parts: { original: curve.toString("base64") } } }));
      await page.goto(`${BASE_URL}/release/guide-live`, { waitUntil: "domcontentloaded", timeout: 90000 });
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("dialog", { name: "Your music is live" }).waitFor({ state: "visible", timeout: 30000 });
    },
  }],
  ["/", "tell-us.png", {
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Tell us what you think" }).click();
      await page.getByRole("button", { name: "Love it" }).waitFor({ state: "visible", timeout: 15000 });
    },
  }],
  ["/about", "analytics-consent-banner.png", {
    mockAnalyticsConsent: true,
    screenshotSelector: ".analytics-consent-banner",
    prepare: async (page) => {
      // The question waits for the second page someone opens (#3027).
      await page.locator('.app-content a[href="/report"]').first().click();
      await page.locator(".analytics-consent-banner").waitFor({ state: "visible", timeout: 15000 });
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    },
  }],
  ["/artist/analytics", "scene-scout-demand.png", {
    mockSceneScout: "demand",
    selectors: [".artist-action-card"],
    text: ["Review vocals stem supply"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("heading", { name: "Recommended next actions" }).scrollIntoViewIfNeeded();
    },
  }],
  ["/artist/analytics", "scene-scout-reception.png", {
    mockSceneScout: "reception",
    selectors: [".artist-action-card"],
    text: ["First-week reception for First Light"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("heading", { name: "Recommended next actions" }).scrollIntoViewIfNeeded();
    },
  }],
  ["/artist/analytics", "scene-scout-city.png", {
    mockSceneScout: true,
    selectors: [".artist-action-card"],
    text: ["Consider a show in Paris"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("heading", { name: "Recommended next actions" }).scrollIntoViewIfNeeded();
    },
  }],
  ["/artist/upload", "upload.png", {
    // #3032: a song was dropped and its cover chosen; nothing is sent.
    viewportHeight: 1160,
    selectors: [".file-drop-zone"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      const cover = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 900;
        const context = canvas.getContext("2d");
        ["#1b1038", "#3b1f7a", "#6b2fa8", "#c2417a", "#ff8a5c", "#ffd9a0"].forEach((color, index) => {
          context.fillStyle = color;
          if (index === 0) return context.fillRect(0, 0, 900, 900);
          context.beginPath();
          context.arc(450, 490, 500 - index * 85, 0, Math.PI * 2);
          context.fill();
        });
        return canvas.toDataURL("image/png").split(",")[1];
      });
      // One second of silence is enough of a song for the page to read.
      const song = Buffer.alloc(44 + 88200);
      song.write("RIFF", 0);
      song.writeUInt32LE(song.length - 8, 4);
      song.write("WAVEfmt ", 8);
      song.writeUInt32LE(16, 16);
      song.writeUInt16LE(1, 20);
      song.writeUInt16LE(1, 22);
      song.writeUInt32LE(44100, 24);
      song.writeUInt32LE(88200, 28);
      song.writeUInt16LE(2, 32);
      song.writeUInt16LE(16, 34);
      song.write("data", 36);
      song.writeUInt32LE(88200, 40);
      await page.locator("input[type=file][accept*=audio]").setInputFiles({ name: "Night Drive.wav", mimeType: "audio/wav", buffer: song });
      await page.locator("#release-cover").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from(cover, "base64") });
      await page.locator("label[for=release-cover] img").waitFor();
      await page.locator("#release-genre").fill("Electronic");
      await page.getByRole("radio", { name: /Human-made/ }).check();
      await page.evaluate(() => document.activeElement?.blur());
    },
  }],
  ["/artist/onboarding", "artist-agreement.png", {
    // #2666: step 2 of artist onboarding, drawn from a fixed agreement and
    // status so the picture needs no backend.
    mockParticipation: true,
    viewportHeight: 1400,
    selectors: ["input[type='checkbox']"],
    text: ["Your agreement, your choices"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(0, 0);
    },
  }],
  ["/create", "create.png", {
    // #3000: this account has already confirmed being 18 or older.
    beforeGoto: async (page) => {
      await page.route("**/generation/adult-confirmation", (request) =>
        request.fulfill({ json: { confirmedAt: "2026-12-23T18:00:00.000Z" } }));
    },
  }],
  ["/settings?section=assistants", "connect-chatgpt.png", {
    // Try Resonate in Claude or ChatGPT: the connect steps with ChatGPT
    // picked. The connections list is mocked empty so no backend is needed.
    beforeGoto: async (page) => {
      await page.route("**/assistant-auth/connections", (request) =>
        request.fulfill({ json: { available: true, connections: [] } }));
    },
    selectors: ["[data-testid='assistant-server-address']"],
    screenshotSelector: "[data-testid='connected-assistants']",
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "ChatGPT", exact: true }).click();
      await page.mouse.move(0, 0);
    },
  }],
  ["/settings", "settings.png", {
    // #2006: the Taste Memory section with the "Tell us what you want more or
    // less of" box and a previewed edit, drawn from a fixed taste memory so the
    // picture does not need a backend.
    mockTasteMemory: true,
    viewportHeight: 2800,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.locator(".settings-nav button").filter({ hasText: "Taste Memory" }).first().click();
      await page.getByLabel("Your words").fill("Less drill, more jazz, something calmer, and no more Night Courier");
      await page.getByRole("button", { name: "Preview changes" }).click();
      await page.getByRole("list", { name: "Proposed taste changes" }).waitFor({ state: "visible" });
      await page.evaluate(() => document.activeElement?.blur());
      await page.getByRole("heading", { name: "Tell us what you want more or less of" }).scrollIntoViewIfNeeded();
    },
  }],
  ["/dj", "ai-dj.png", {
    mockTasteMemory: true,
    mockMyMix: true,
    // #2249 slice 3: the journal's newest find feeds "More like…".
    mockDiscoveries: true,
    viewportHeight: 1200,
    prepare: async (page) => {
      await page.clock.setFixedTime(new Date("2026-10-03T19:00:00.000Z"));
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "My Mix", exact: true }).click();
      await page.getByText("Soul · Warm", { exact: true }).first().waitFor();
      await page.locator("main.dj-page").scrollIntoViewIfNeeded();
      await page.evaluate(() => document.activeElement?.blur());
    },
  }],
  ["/sonic-radar", "sonic-radar.png", {
    // ADR-TE-5: the discovery journal, drawn from a fixed sample journal.
    // Taller so the new-releases and "Almost there" shelves and the journal all show.
    mockDiscoveries: true,
    viewportHeight: 2300,
    prepare: async (page) => { await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); },
  }],
  ["/listening", "your-listening.png", {
    // Your listening over 30 days, from invented plays (no real listener data).
    mockListening: true,
    selectors: [".ls-trend"],
    prepare: async (page) => { await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); },
  }],
  ["/resonance", "resonance.png", {
    // Resonance, the year in review, from an invented year (no real listener data).
    mockResonance: true,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Play silently" }).click();
      // Time together, Where it began, Your artist, then Where it went.
      for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowRight");
      await page.locator(".rz-record-row").waitFor();
      await page.mouse.move(0, 0);
    },
  }],
  ["/library", "library.png", {
    mockLibrary: true,
    selectors: [".library-item:not(.library-item-header)"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.locator(".library-item:not(.library-item-header) .track-action-menu-trigger").first().click();
      await page.getByRole("button", { name: "Remove from library" }).waitFor({ state: "visible" });
    },
  }],
  // #3081: Add music, with three small stand-in files chosen.
  ["/library", "library-add-music.png", {
    mockLibrary: true,
    selectors: [".library-item:not(.library-item-header)"],
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; } .local-file-dialog__overlay { backdrop-filter: blur(3px) !important; background: rgba(0, 0, 0, 0.6) !important; }" });
      await page.getByRole("button", { name: "Add music" }).click();
      const dialog = page.getByRole("dialog", { name: "Add your music" });
      await dialog.locator("input[type=file]").setInputFiles(["Low Tide.flac", "Blue Hour.mp3", "Orange Morning.mp3"].map((name) => (
        { name, mimeType: "audio/mpeg", buffer: Buffer.alloc(8 * 1024 * 1024) }
      )));
      await dialog.getByRole("checkbox").check();
    },
  }],
  ["/disputes", "disputes.png"],
  // #2664: the public report form, signed out (no account needed).
  ["/report", "report-content.png", {
    selectors: ["form[aria-label='Report content']"],
    viewportHeight: 1500,
    prepare: async (page) => { await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); },
  }],
  // #2667: Contact support, signed out.
  ["/support", "contact-support.png", {
    selectors: ["form[aria-label='Contact support']"],
    prepare: async (page) => { await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); },
  }],
  ["/artist/management", "artist-management.png", {
    selectors: ["section[aria-labelledby='owned-heading']"],
    viewportHeight: 1900,
    mockManagement: true,
    selectManagementRelease: true,
    prepare: async (page) => {
      await page.locator("section[aria-labelledby='owned-heading']").evaluate((element) => element.scrollIntoView({ block: "start" }));
    },
  }],
  ["/artist/management", "artist-claim-request.png", {
    selectors: ["section[aria-labelledby='artist-claim-center-heading']"],
    viewportHeight: 1100,
    mockManagement: true,
    mockClaim: true,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByLabel("Find a credited profile").fill("Aya Lune");
      await page.getByRole("list", { name: "Matching artist profiles" }).getByRole("button").first().click();
      await page.getByText("First Light", { exact: false }).waitFor();
      await page.getByRole("button", { name: "Continue to evidence" }).click();
    },
  }],
  ["/artist/guide-enrichment-artist", "artist-enrichment.png", {
    selectors: [".artist-edit-profile-btn"],
    viewportHeight: 1200,
    mockEnrichment: true,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Edit profile" }).click();
      await page.getByRole("button", { name: "Find suggestions" }).click();
      await page.getByRole("radio").first().check();
      await page.getByRole("button", { name: "Review suggestions" }).click();
      await page.getByRole("checkbox", { name: /Bio/ }).check();
      await page.locator(".artist-enrichment").scrollIntoViewIfNeeded();
    },
  }],
  ["/artist/management", "artist-management-invitation.png", {
    selectors: ["section[aria-labelledby='owned-heading']"],
    mockManagement: true,
    mockInvitation: true,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Notifications" }).click();
      await page.getByText("Management invitation", { exact: true }).waitFor();
    },
  }],
  ["/artist/management", "artist-management-recovery.png", {
    selectors: ["section[aria-labelledby='accepted-transfers-heading']"],
    viewportHeight: 1050,
    mockManagement: true,
    mockRecovery: true,
    prepare: async (page) => {
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("heading", { name: "Accepted management transfers" }).scrollIntoViewIfNeeded();
    },
  }],
];

const OWNER_TARGETS = [
  [
    "/artist/analytics",
    "artist-analytics.png",
    {
      selectors: ["section[aria-label=\"Artist analytics summary\"]"],
      text: ["Plays over time", "Track Performance"],
      // The action cockpit and Scene Scout push the stat cards and the plays
      // chart below a 900px fold.
      viewportHeight: 1700,
      prepare: async (page) => {
        await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      },
    },
  ],
  [
    "/artist/catalog",
    "artist-catalog.png",
    {
      selectors: ["section[aria-label=\"Managed catalog summary\"]"],
      text: ["Releases", "Tracks"],
    },
  ],
  [
    "/community",
    "community.png",
    {
      selectors: [".community-workspace", ".cohort-grid"],
      text: ["Your listener communities", "Joined"],
      viewportHeight: 1200,
    },
  ],
];

// Mock auth identical to web/tests/auth.setup.ts — a non-cryptographic JWT the
// frontend accepts (role: artist). Activates the client mock-auth path via the
// `resonate.mock_auth` localStorage flag, so no rebuild/env change is needed.
const MOCK_AUTH = {
  address: "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c",
  token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiYXJ0aXN0IiwiYWRkcmVzcyI6IjB4NzQyZDM1Y2M2NjM0YzA1MzI5MjVhM2I4NDRiYzllNzU5NWYxZWEyYyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxODAwMDAwMDAwfQ.mock-signature",
};

// Staging carries QA campaigns ("TEST #1666 — …") that can outrank real ones in
// the home hero. Feature the first campaign that doesn't look like test data so
// the guide never illustrates a throwaway record.
const TEST_DATA_TITLE = /^\s*(test|qa|e2e|tmp|dummy)\b/i;

async function featureRealCampaign(page) {
  const tabs = page.locator(".ng-hero__campaign-tab");
  const count = await tabs.count();
  for (let i = 0; i < count; i += 1) {
    const tab = tabs.nth(i);
    const title = await tab.locator(".ng-hero__campaign-copy strong").first().innerText();
    if (TEST_DATA_TITLE.test(title)) continue;
    await tab.click();
    // Drop focus so no focus ring lands in the shot; reduced motion keeps the
    // hero from rotating away from the selection.
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(0, 0);
    return;
  }
  console.warn("! /: every featured campaign looks like test data; keeping the default hero");
}

async function waitForRouteReady(page, route, ready) {
  if (!ready) return;

  try {
    for (const selector of ready.selectors ?? []) {
      await page.locator(selector).first().waitFor({ state: "visible", timeout: 45000 });
    }
    for (const text of ready.text ?? []) {
      await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout: 45000 });
    }
  } catch (err) {
    console.warn(`! ${route}: ready state not observed (${String(err).slice(0, 120)})`);
  }
}

async function capture(page, targets, passName) {
  for (const [route, file, ready] of targets) {
    if (process.env.CAPTURE_ONLY && file !== process.env.CAPTURE_ONLY) continue;
    if (ready?.mockSceneScout) await mockSceneScoutApi(page, typeof ready.mockSceneScout === "string" ? ready.mockSceneScout : "city");
    if (ready?.mockParticipation) {
      const choices = { remixConsent: "allowed", aiRemixApproval: "required", aiSourceUse: "disabled", stemListing: "disabled", assistantFocusUse: "allowed", agentLicensing: "ask", agentAiUse: "never" };
      const hash = "0".repeat(64);
      await page.route("**/artists/me", (request) => request.fulfill({ json: {
        id: "guide-artist", userId: "test-user", displayName: "Guide Artist", profileType: "artist",
      } }));
      await page.route("**/participation/agreement", (request) => request.fulfill({ json: {
        version: "2026-12-01",
        textHash: hash,
        placeholder: false,
        available: true,
        text: [
          "# Artist participation agreement",
          "",
          "This agreement explains, in plain words, what Resonate does with the music you upload and what it never does.",
          "",
          "## Your music stays yours",
          "",
          "You keep every right in your music. Resonate may store, stream and sell it on the terms below, and only while you keep it on the platform.",
          "",
          "## How you are paid",
          "",
          "You receive at least 85% of each sale of your work, with no minimum threshold.",
          "",
          "## Your choices",
          "",
          "The choices below control remixing, collectibles and any AI-assisted use of your work. You can change them at any time.",
        ].join("\n"),
      } }));
      await page.route("**/artists/test-artist-id/participation", (request) => request.fulfill({ json: {
        artistId: "test-artist-id",
        agreement: { version: "2026-12-01", textHash: hash, placeholder: false, available: true },
        required: true,
        accepted: null,
        needsAcceptance: true,
        acceptances: [],
        choices: { remixConsent: "allowed", aiRemixApproval: "not_required", aiSourceUse: "allowed", stemListing: "allowed" },
        defaultChoices: choices,
        history: [],
      } }));
    }
    if (ready?.mockAnalyticsConsent) {
      await page.route("**/analytics/consent", (request) => request.fulfill({ json: {
        productAnalytics: false, decided: false, needsDecision: true,
        currentPolicyVersion: "analytics-consent:2026-10-03",
      } }));
    }
    if (ready?.mockDjQueue) {
      await page.addInitScript(djSetInitScript, DJ_QUEUE_TRACKS);
      // The current track's actions (Save, Add to playlist, ...): a fixed answer instead of a catalog lookup.
      await page.route("**/catalog/tracks/guide-dj-*/actions**", (request) => request.fulfill({ json: {
        track: {
          id: "guide-dj-1", title: "Golden Road", releaseId: "guide-release", releaseTitle: "First Light",
          artistId: "guide-artist-nadia-okoro", artistName: "Nadia Okoro", genre: "World Music", moods: [],
        },
        library: null,
        actions: [
          { key: "save", label: "Save", status: "available" },
          { key: "add_to_playlist", label: "Add to playlist", status: "available" },
          { key: "inspect_stems", label: "Inspect stems", status: "disabled", reason: "No stems are available for this track." },
          { key: "remix", label: "Remix", status: "disabled", reason: "Remix rights are not available for this track." },
          { key: "buy_license", label: "Buy/license", status: "disabled", reason: "No active license is available." },
        ],
      } }));
    }
    if (ready?.mockLibrary) {
      const createdAt = "2026-09-01T12:00:00.000Z";
      await page.route("**/library/tracks", (request) => request.fulfill({
        json: [
          { id: "guide-song-1", userId: "guide-listener", source: "remote", title: "Golden Hour", artist: "Felicia Angels", albumArtist: "Felicia Angels", album: "First Light", duration: 213, remoteArtworkUrl: "/shows/felicia-angels-cover.webp", createdAt },
          { id: "guide-song-2", userId: "guide-listener", source: "remote", title: "After the Rain", artist: "Felicia Angels", albumArtist: "Felicia Angels", album: "First Light", duration: 189, remoteArtworkUrl: "/shows/felicia-angels-cover.webp", createdAt },
        ],
      }));
      await page.route("**/library/uploads", (request) => request.fulfill({
        json: {
          enabled: true, usedSeconds: 7_800, limitSeconds: 36_000, maxFileBytes: 200 * 1024 * 1024, maxTrackSeconds: 10_800,
          extensions: [".mp3", ".m4a", ".aac", ".flac", ".wav", ".aif", ".aiff", ".ogg", ".oga", ".opus", ".wma"], uploads: [],
        },
      }));
    }
    if (ready?.mockTasteMemory) {
      const createdAt = "2026-09-20T09:00:00.000Z";
      const laneContexts = (weights) => ({
        "night:weekday": weights.nightWeekday ?? 0,
        "night:weekend": weights.nightWeekend ?? 0,
        "morning:weekday": weights.morningWeekday ?? 0,
        "morning:weekend": weights.morningWeekend ?? 0,
        "afternoon:weekday": weights.afternoonWeekday ?? 0,
        "afternoon:weekend": weights.afternoonWeekend ?? 0,
        "evening:weekday": weights.eveningWeekday ?? 0,
        "evening:weekend": weights.eveningWeekend ?? 0,
      });
      await page.route("**/recommendations/taste-memory", (request) => request.fulfill({
        json: {
          schemaVersion: "listener-taste-memory/v1",
          settings: {
            socialMatchingEnabled: false,
            citySceneDiscoveryEnabled: false,
            agentPlaybackTrainingEnabled: true,
            recommendationExplanationPreference: "balanced",
            resetAt: null,
          },
          summary: {
            favoredGenres: ["Amapiano", "Soul"],
            favoredMoods: ["Warm"],
            favoredArtists: ["Felicia Angels"],
            favoredEnergyBands: ["low", "medium"],
            favoredTempoBands: ["slow", "mid", "fast"],
            contexts: [
              {
                localHourBucket: "evening",
                weekdayKind: "weekday",
                favoredGenres: ["Jazz", "Soul"],
                favoredMoods: ["Warm"],
              },
              {
                localHourBucket: "night",
                weekdayKind: "weekend",
                favoredGenres: ["Ambient"],
                favoredMoods: ["Calm"],
              },
            ],
            listeningLanes: [
              {
                id: "lane_0123456789abcdef0123456789abcdef",
                label: "Soul · Warm",
                genreWeights: { Soul: 0.8, Jazz: 0.5 },
                moodWeights: { Warm: 0.7 },
                strength: 0.9,
                contexts: laneContexts({ eveningWeekday: 0.9, nightWeekend: 0.3 }),
                energyBand: "low",
                hidden: false,
              },
              {
                id: "lane_fedcba9876543210fedcba9876543210",
                label: "Ambient · Zen",
                genreWeights: { Ambient: 0.9 },
                moodWeights: { Zen: 0.8 },
                strength: 0.8,
                contexts: laneContexts({ nightWeekend: 0.95 }),
                energyBand: null,
                hidden: !ready.mockMyMix,
              },
            ],
            recentIntents: [],
            noveltyPattern: "Likes a mix of familiar and new",
            commercePreference: "Not enough signal yet",
            explanationPreference: "balanced",
          },
          controls: [
            { id: "guide-control-1", signalType: "genre", value: "Jazz", action: "boosted", source: "declared_text_edit", createdAt },
            { id: "guide-control-2", signalType: "mood", value: "Dark", action: "downranked", source: null, createdAt },
            ...(ready.mockMyMix ? [] : [
              { id: "guide-lane-control-1", signalType: "lane", value: "lane_fedcba9876543210fedcba9876543210", action: "hidden", source: "settings", createdAt },
            ]),
          ],
          privacy: {
            socialMatching: "disabled",
            citySceneDiscovery: "disabled",
            agentPlaybackTraining: "enabled",
            notes: [],
          },
        },
      }));
      await page.route("**/recommendations/taste-memory/edits/preview", (request) => request.fulfill({
        json: {
          items: [
            { id: "edit-1", kind: "downrank_genre", signalType: "genre", value: "Drill", action: "downranked", phrase: "Less drill", statement: "Show less Drill" },
            { id: "edit-2", kind: "boost_genre", signalType: "genre", value: "Jazz", action: "boosted", phrase: "more jazz", statement: "Show more Jazz" },
            { id: "edit-3", kind: "energy_preference", signalType: "energy", value: "low", action: "boosted", phrase: "something calmer", statement: "Prefer calmer, lower-energy music" },
            { id: "edit-4", kind: "unmapped", signalType: null, value: "", action: null, phrase: "no more Night Courier", statement: "Couldn't map 'no more Night Courier' to a taste signal" },
          ],
        },
      }));
    }
    if (ready?.mockMyMix) {
      await page.route("**/agents/config", (request) => request.fulfill({ json: {
        id: "guide-dj", userId: "guide-listener", name: "Your DJ",
        vibes: ["Soul", "Ambient"], stemTypes: [], isActive: false,
        monthlyCapUsd: 0, sessionMode: "curate", tasteScore: 0,
        reputationScore: 0, learnedTasteProfile: null, reputationSnapshot: null,
      } }));
      await page.route("**/agents/config/history", (request) => request.fulfill({ json: [] }));
      await page.route("**/agents/config/session/mix-vocabulary", (request) => request.fulfill({ json: {
        genres: ["Soul", "Ambient", "Jazz", "Dancehall"],
        moods: ["Warm", "Zen", "Focus", "Hype"],
      } }));
      // The For you row (#2245, #2249): Right now and New artists in… need their summaries.
      await page.route("**/agents/config/session/right-now**", (request) => request.fulfill({ json: {
        status: "ready", context: "evening:weekend", highlights: ["Soul", "Ambient"],
      } }));
      await page.route("**/agents/config/session/sounds**", (request) => request.fulfill({ json: {
        families: [
          { id: "hip-hop", label: "Hip-Hop & Rap", count: 9 },
          { id: "r&b-soul", label: "R&B & Soul", count: 6 },
          { id: "pop", label: "Pop Hits", count: 8 },
          { id: "afrobeats", label: "Afrobeats & Amapiano", count: 4 },
          { id: "world", label: "World Music", count: 4 },
        ],
        minTracks: 3,
        topFamilyId: "r&b-soul",
      } }));
    }
    if (ready?.mockResonance) {
      await page.route("**/listening/recap/artist**", (request) => request.fulfill({ status: 404, json: {} }));
      await page.route(/\/listening\/recap(\?.*)?$/, (request) => request.fulfill({ json: yearRecapMock() }));
    }
    if (ready?.mockListening) {
      await page.route("**/listening/stats**", (request) => {
        const days = Number(new URL(request.request().url()).searchParams.get("days") ?? 30);
        return request.fulfill({ json: listeningStatsMock(days) });
      });
    }
    if (ready?.mockDiscoveries) {
      const item = (trackId, title, artistName, extra) => ({
        trackId, title, artistId: `guide-artist-${artistName.toLowerCase().replace(/\s+/g, "-")}`, artistName,
        releaseId: "guide-release", releaseTitle: "First Light", artworkUrl: "/shows/felicia-angels-cover.webp",
        hasUploadedArtwork: false, artworkRevision: null, resonatedAt: "2026-09-29T19:40:00.000Z",
        followUp: "saved", discovery: false,
        reason: { code: "learned_taste", text: "Boosted by learned taste" }, nextAction: null, ...extra,
      });
      await page.route("**/agents/discoveries**", (request) => request.fulfill({
        json: {
          schemaVersion: "discovery-journal/v1",
          window: { days: 28, from: "2026-09-02T00:00:00.000Z", to: "2026-09-30T00:00:00.000Z" },
          headline: { resonantDiscoveriesThisWeek: 2, newArtistsThisWeek: 2 },
          groups: [
            { key: "day:2026-09-29", sessionId: null, date: "2026-09-29", items: [
              item("guide-song-1", "Golden Hour", "Felicia Angels", {
                discovery: true, followUp: "replayed",
                reason: { code: "discovery_pick", text: "Discovery pick: new verified artist close to your taste" },
                nextAction: { kind: "show_campaign", label: "Back the Paris show", href: "/shows/felicia-angels-paris" },
              }),
              item("guide-song-2", "After the Rain", "Felicia Angels"),
            ] },
            { key: "day:2026-09-27", sessionId: null, date: "2026-09-27", items: [
              item("guide-song-3", "Night Signals", "Sennarin", {
                discovery: true, resonatedAt: "2026-09-27T21:10:00.000Z",
                reason: { code: "discovery_pick", text: "Discovery pick: new verified artist close to your taste" },
                nextAction: { kind: "artist_page", label: "Visit the artist", href: "/artist/guide-artist-sennarin" },
              }),
            ] },
          ],
          // "Almost there": played through, not yet replayed or saved. The
          // save-by dates are relative to now so the days-left badges are stable.
          pending: [
            ["guide-song-4", "Low Tide", "Mara Sol", 3, true],
            ["guide-song-5", "Paper Lanterns", "Okonkwo", 5, false],
          ].map(([trackId, title, artistName, daysLeft, discovery]) => ({
            trackId, title, artistId: `guide-artist-${artistName.toLowerCase().replace(/\s+/g, "-")}`, artistName,
            releaseId: "guide-release", releaseTitle: "First Light", artworkUrl: "/shows/felicia-angels-cover.webp",
            hasUploadedArtwork: false, artworkRevision: null,
            completedAt: new Date(Date.now() - (7 - daysLeft) * 86_400_000).toISOString(),
            followUpBy: new Date(Date.now() + daysLeft * 86_400_000 - 60_000).toISOString(),
            discovery,
          })),
          // "New from artists you discovered": recent releases by journal artists.
          newFromDiscovered: [
            ["guide-song-6", "Blue Hour", "Felicia Angels", 2],
            ["guide-song-7", "Signal Fire", "Sennarin", 9],
          ].map(([trackId, title, artistName, daysAgo]) => ({
            trackId, title, artistId: `guide-artist-${artistName.toLowerCase().replace(/\s+/g, "-")}`, artistName,
            releaseId: "guide-release", releaseTitle: "First Light", artworkUrl: "/shows/felicia-angels-cover.webp",
            hasUploadedArtwork: false, artworkRevision: null,
            addedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
            reason: { code: "new_from_discovered_artist", text: "New from an artist you discovered" },
          })),
        },
      }));
    }
    if (ready?.mockManagement) {
      await page.route("**/artists/claims/me", (request) => request.fulfill({ json: [] }));
      if (ready.mockClaim) {
        await page.route("**/artists/search?**", (request) => request.fulfill({ json: [
          { id: "79b28c7b-79d3-4d83-9c76-8332a0316e0a", displayName: "Aya Lune", profileType: "public_artist", claimStatus: "unclaimed", canRequestClaim: true },
        ] }));
        await page.route("**/catalog/artist/79b28c7b-79d3-4d83-9c76-8332a0316e0a", (request) => request.fulfill({ json: [
          { id: "guide-first-light", artistId: "79b28c7b-79d3-4d83-9c76-8332a0316e0a", title: "First Light", type: "EP", status: "ready", releaseDate: "2026-09-01T00:00:00.000Z", explicit: false, createdAt: "2026-09-01T00:00:00.000Z", tracks: [] },
        ] }));
      }
      await page.route("**/management/me", (request) => request.fulfill({
        json: {
          ownedArtists: ready.mockInvitation || ready.mockRecovery ? [] : [{ id: "guide-artist", name: "Test Artist" }],
          managedArtists: [],
          ownedReleases: ready.mockInvitation || ready.mockRecovery ? [] : [{ id: "guide-release", title: "Test Release", artistId: "guide-artist" }],
          managedReleases: [],
          pendingGrants: ready.mockInvitation ? [{
            id: "guide-invitation",
            artistId: "test-artist-id",
            releaseId: null,
            resourceName: "Test Artist",
            scopes: ["PROFILE_EDIT"],
            status: "pending",
            expiresAt: null,
          }] : [],
          pendingTransfers: [],
          outgoingTransfers: [],
        },
      }));
      await page.route("**/management/releases/guide-release/access", (request) => request.fulfill({
        json: {
          resourceType: "release",
          resourceId: "guide-release",
          currentUserAccess: { isOwner: true, scopes: ["CATALOG_READ", "CATALOG_METADATA", "CATALOG_MEDIA"] },
          grants: [{
            id: "guide-grant",
            granteeEmail: "manager@example.com",
            scopes: ["CATALOG_READ", "CATALOG_METADATA"],
            status: "active",
            expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          }],
        },
      }));
      await page.route("**/management/recoveries/me", (request) => request.fulfill({
        json: {
          transfers: ready.mockRecovery ? [{
            id: "guide-accepted-transfer",
            resourceType: "release",
            resourceIds: ["guide-release"],
            resources: [{ id: "guide-release", name: "Test Release" }],
            acceptedAt: "2026-09-01T12:00:00.000Z",
            eligible: true,
            recovery: null,
          }] : [],
        },
      }));
    }
    if (ready?.mockEnrichment) {
      const id = "guide-enrichment-artist";
      await page.route(`**/artists/${id}`, (request) => request.fulfill({ json: {
        id, displayName: "Felicia Angels", profileType: "public_artist",
        imageUrl: null, summary: null, website: null, socialLinks: null,
      } }));
      await page.route(`**/management/artists/${id}/access`, (request) => request.fulfill({ json: {
        resourceType: "artist_profile", resourceId: id,
        currentUserAccess: { isOwner: true, scopes: ["PROFILE_EDIT"] }, grants: [],
      } }));
      await page.route(`**/catalog/artist/${id}`, (request) => request.fulfill({ json: [] }));
      await page.route(`**/artists/${id}/enrichment/candidates`, (request) => request.fulfill({ json: [
        { id: "f3be8e9e-542a-4e4c-a5b3-ea2d58123e71", name: "Felicia Angels", area: "United States", type: "Person", score: 97, sourceUrl: "https://musicbrainz.org/artist/f3be8e9e-542a-4e4c-a5b3-ea2d58123e71" },
        { id: "6226dc04-b38c-451a-86a8-8d5abddba733", name: "Felicia Angels", disambiguation: "producer", area: "Canada", type: "Person", score: 72, sourceUrl: "https://musicbrainz.org/artist/6226dc04-b38c-451a-86a8-8d5abddba733" },
      ] }));
      await page.route(`**/artists/${id}/enrichment/suggestions`, (request) => request.fulfill({ json: {
        candidate: { id: "f3be8e9e-542a-4e4c-a5b3-ea2d58123e71", name: "Felicia Angels", area: "United States", type: "Person", sourceUrl: "https://musicbrainz.org/artist/f3be8e9e-542a-4e4c-a5b3-ea2d58123e71" },
        suggestions: [
          { field: "summary", value: "Felicia Angels is an independent singer and songwriter.", sourceUrl: "https://www.wikidata.org/wiki/Q123", sourceLabel: "Wikidata", confidence: "medium" },
          { field: "website", value: "https://feliciaangels.example", sourceUrl: "https://musicbrainz.org/artist/f3be8e9e-542a-4e4c-a5b3-ea2d58123e71", sourceLabel: "MusicBrainz", confidence: "medium" },
        ],
        warnings: [],
      } }));
    }
    if (ready?.mockInvitation) {
      await page.route("**/management/invitations/pending", (request) => request.fulfill({
        json: {
          grants: [{
            id: "guide-invitation",
            artistId: "test-artist-id",
            releaseId: null,
            resourceName: "Test Artist",
            scopes: ["PROFILE_EDIT"],
            expiresAt: null,
          }],
          transfers: [],
        },
      }));
    }
    if (ready?.beforeGoto) await ready.beforeGoto(page);
    // Reset per target so one tall capture doesn't leak into the next.
    await page.setViewportSize({ width: 1440, height: ready?.viewportHeight ?? 900 });
    await page.emulateMedia({ reducedMotion: ready?.reducedMotion ? "reduce" : "no-preference" });
    try {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle", timeout: 45000 });
    } catch (err) {
      console.warn(`! ${route}: ${String(err).slice(0, 80)}`);
    }
    await waitForRouteReady(page, route, ready);
    if (ready?.selectManagementRelease) {
      await page.getByLabel("Choose a resource").selectOption("release:guide-release");
      await page.getByText("Transfer management").waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Edit access" }).click();
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    if (ready?.prepare) await ready.prepare(page);
    // Let fonts, artwork, and async client data settle before the shot.
    await page.waitForTimeout(3200);
    const screenshotTarget = ready?.screenshotSelector ? page.locator(ready.screenshotSelector) : page;
    await screenshotTarget.screenshot({ path: path.join(OUT_DIR, file) });
    console.log(`✓ [${passName}] ${route} -> public/help/screenshots/${file}`);
  }
}

async function loginSeededOwner(page) {
  const response = await page.request.post(`${API_BASE_URL}/auth/login`, {
    data: { userId: OWNER_USER_ID, role: "artist" },
  });
  if (!response.ok()) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Seeded owner login failed (${response.status()}): ${detail.slice(0, 240) || response.statusText()}`,
    );
  }

  const body = await response.json();
  if (!body || typeof body.accessToken !== "string" || body.accessToken.length === 0) {
    throw new Error("Seeded owner login returned no accessToken");
  }
  return { token: body.accessToken, address: OWNER_WALLET_ADDRESS };
}


// ── Seeded public pass (#1846) ───────────────────────────────────────────
// The public Shows pages and the Marketplace, drawn from the invented sample
// backend in tests/fixtures/guide-seed-mock.mjs instead of a hosted environment.
/** Hides the Next.js dev indicator and parks the pointer, so nothing hovers or overlays the shot. */
async function settleSeededPage(page) {
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
}

const SEEDED_TARGETS = [
  ["/shows", "shows.png", {
    selectors: [".campaign-card"],
    text: ["Fans bring the show"],
    // All six campaign cards in full.
    viewportHeight: 1800,
    reducedMotion: true,
    prepare: settleSeededPage,
  }],
  [`/shows/${GUIDE_FEATURED_CAMPAIGN_SLUG}`, "show-campaign.png", {
    selectors: [".show-detail__pledge-action"],
    text: ["Nadia Okoro in Paris"],
    // Banner, funding progress, signal tiers and the pledge module.
    viewportHeight: 1500,
    reducedMotion: true,
    prepare: settleSeededPage,
  }],
  ["/crates?tab=stems", "marketplace.png", {
    selectors: [".stem-card"],
    text: ["Own the stems"],
    // Two full rows of listing cards, ending before the "Mint your own stems" tile.
    viewportHeight: 1845,
    reducedMotion: true,
    prepare: settleSeededPage,
  }],
];

/** Starts the sample backend, captures the seeded targets, stops it. */
async function captureSeeded(browser) {
  const apiPort = Number(new URL(API_BASE_URL).port || 80);
  const sampleApi = process.env.CAPTURE_SEEDED_START_API === "false"
    ? null
    : await startGuideSeedApi({ port: apiPort });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      locale: "en-US",
      timezoneId: "UTC",
    });
    await capture(await ctx.newPage(), SEEDED_TARGETS, "seeded-public");
    await ctx.close();
  } finally {
    await sampleApi?.close();
  }
}

// ── Remix Studio pass (#1905) ────────────────────────────────────────────
// A project with a rendered draft and one earlier version, for the overview
// and the Drafts panel. Fixed dates older than a day render as absolute
// times, and the pass pins locale and time zone, so the text never drifts.
const REMIX_WITH_DRAFTS = {
  generationJobId: "job-current",
  generationProvider: "stem-mix-render",
  generationMetadata: {
    status: "completed",
    grounding: "stem_audio",
    estimatedCostUsd: 0,
    completedAt: "2026-09-20T13:36:00.000Z",
    output: { outputUri: "/storage/remix-drafts/job-current.mp3" },
    // #2574: a marked draft, so the guide shows the disclosure.
    renderMetadata: { watermark: { status: "embedded" } },
    previousDrafts: [
      {
        jobId: "job-older",
        provider: "stem-mix-render",
        grounding: "stem_audio",
        estimatedCostUsd: 0,
        completedAt: "2026-09-19T10:00:00.000Z",
        outputUri: "/storage/remix-drafts/job-older.mp3",
      },
    ],
  },
};

/** A draft rendered with stems (#2550). */
const REMIX_WITH_STEMS = {
  ...REMIX_WITH_DRAFTS,
  generationMetadata: {
    ...REMIX_WITH_DRAFTS.generationMetadata,
    renderStems: true,
    stems: {
      schemaVersion: "resonate-stems/v1",
      files: [
        { name: "01-vocals.flac", kind: "stem", label: "Vocals", bytes: 1 },
        { name: "02-drums.flac", kind: "stem", label: "Drums", bytes: 1 },
        { name: "03-bass.flac", kind: "stem", label: "Bass", bytes: 1 },
      ],
    },
  },
  stemsExport: { available: true, reason: null },
};

/** Numbered callouts for the overview; keep in sync with the guide's legend. */
const REMIX_OVERVIEW_CALLOUTS = [
  { selector: ".remix-session", label: "Session" },
  { selector: ".remix-transport-bar", label: "Transport" },
  { selector: ".remix-studio-create-column", label: "Create" },
  { selector: "section[aria-label='Drafts']", label: "Drafts" },
];

/** Draws numbered outlines + labels over elements, in document coordinates. */
async function drawCallouts(page, callouts) {
  await page.evaluate((marks) => {
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none";
    document.body.appendChild(layer);
    marks.forEach(({ selector, label }, index) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`callout target missing: ${selector}`);
      const r = element.getBoundingClientRect();
      const x = r.left + window.scrollX;
      const y = r.top + window.scrollY;
      const box = document.createElement("div");
      box.style.cssText = `position:absolute;left:${x - 4}px;top:${y - 4}px;width:${r.width + 8}px;height:${r.height + 8}px;border:3px solid #facc15;border-radius:16px;box-sizing:border-box`;
      const tag = document.createElement("div");
      tag.textContent = `${index + 1}  ${label}`;
      tag.style.cssText = `position:absolute;left:${x - 14}px;top:${y - 18}px;padding:0 12px;height:32px;border-radius:16px;background:#facc15;color:#111;font:800 16px/32px system-ui,sans-serif;white-space:pre;box-shadow:0 2px 10px rgba(0,0,0,.55)`;
      layer.append(box, tag);
    });
  }, callouts);
}

/** A box around several elements plus padding, for page.screenshot's clip. */
async function unionClip(page, locators, pad = 12) {
  const boxes = [];
  for (const locator of locators) boxes.push(await locator.boundingBox());
  const left = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  const top = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  return { x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) };
}

// file -> { viewportHeight, project, prepare(page) => { locator } | { clip } | {} }
const REMIX_TARGETS = [
  {
    // Play view (#2944): vibe cards, mood pad, Surprise me, hold for original.
    file: "remix-studio-play.png",
    view: "play",
    viewportHeight: 1100,
    prepare: async () => ({}),
  },
  {
    // Phone Play view (#2950): snapping vibe strip, transport bar at the bottom.
    file: "remix-studio-play-phone.png",
    view: "play",
    viewportWidth: 390,
    viewportHeight: 844,
    prepare: async () => ({}),
  },
  {
    file: "remix-studio-overview.png",
    viewportHeight: 1280,
    project: REMIX_WITH_DRAFTS,
    prepare: async (page) => {
      await drawCallouts(page, REMIX_OVERVIEW_CALLOUTS);
      return {};
    },
  },
  {
    file: "remix-studio-sections.png",
    prepare: async (page) => {
      await page.getByRole("button", { name: "Drums: section 2 on" }).click();
      await page.getByRole("button", { name: "Drums: section 2 off" }).waitFor();
      await page.getByText("All changes saved").waitFor();
      return { locator: page.locator(".remix-session") };
    },
  },
  {
    file: "remix-studio-loop.png",
    prepare: async (page) => {
      await page.getByRole("button", { name: /Loop section 3/ }).click();
      await page.getByText("Looping bar 17").waitFor();
      return {
        clip: await unionClip(page, [
          page.locator(".remix-transport-bar"),
          page.getByRole("button", { name: /Loop section 3/ }),
          page.getByRole("button", { name: "Mute Vocals" }),
        ]),
      };
    },
  },
  {
    file: "remix-studio-vibe.png",
    viewportHeight: 1400,
    prepare: async (page) => {
      await page.getByRole("group", { name: "Vibe" }).getByRole("button", { name: "Slowed + reverb" }).click();
      await page.getByText("All changes saved").waitFor();
      return { clip: await unionClip(page, [page.locator(".remix-create-cards")]) };
    },
  },
  {
    file: "remix-studio-snapshots.png",
    viewportHeight: 1000,
    prepare: async (page) => {
      await page.getByRole("button", { name: "Mute Drums" }).click();
      await page.locator(".remix-snapshot-A").click();
      await page.getByRole("button", { name: "Mute Drums" }).click();
      await page.locator(".remix-snapshot-B").click();
      await page.locator(".remix-snapshot-A").click();
      await page.getByRole("button", { name: "Undo: Snapshot A" }).waitFor();
      const header = page.locator(".remix-snapshots").locator("xpath=..");
      return { locator: header };
    },
  },
  {
    file: "remix-studio-history.png",
    viewportHeight: 1000,
    prepare: async (page) => {
      await page.getByRole("button", { name: "Mute Drums" }).click();
      await page.getByRole("group", { name: "Vibe" }).getByRole("button", { name: "Lo-fi" }).click();
      await page.getByRole("button", { name: "Undo: Lo-fi vibe" }).waitFor();
      await page.locator(".remix-history-toggle").click();
      const list = page.locator(".remix-history-list");
      await list.waitFor();
      return { locator: list };
    },
  },
  {
    file: "remix-studio-effects.png",
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      await page.getByRole("button", { name: /^Effects for Vocals/ }).click();
      const row = page.getByRole("group", { name: "Vocals effects" });
      await row.getByRole("slider", { name: /Vocals echo/ }).fill("0.35");
      await row.getByRole("slider", { name: "Vocals EQ High 4 kHz" }).fill("2");
      await row.getByRole("slider", { name: "Vocals pan" }).fill("-0.2");
      await page.getByText("All changes saved").waitFor();
      return { locator: page.locator(".remix-session-lanes") };
    },
  },
  {
    file: "remix-studio-grid.png",
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      const panel = page.getByRole("group", { name: "Grid correction" });
      await panel.getByRole("spinbutton", { name: "Tempo in BPM" }).fill("118.4");
      await panel.getByRole("button", { name: "+10 ms" }).click();
      await panel.getByRole("button", { name: "+10 ms" }).click();
      await panel.scrollIntoViewIfNeeded();
      return { locator: panel };
    },
  },
  {
    file: "remix-studio-cues.png",
    project: REMIX_WITH_DRAFTS,
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      const panel = page.getByRole("group", { name: "Cue and loop points" });
      await panel.getByRole("group", { name: "Intro loop" }).getByRole("checkbox").check();
      await panel.getByRole("group", { name: "Outro loop" }).getByRole("checkbox").check();
      await panel.getByRole("button", { name: "Save cues" }).click();
      await panel.getByRole("button", { name: "Export DJ version" }).waitFor();
      await page.waitForFunction(() => !document.querySelector(".remix-cues-panel")?.textContent?.includes("Save the cues"));
      await panel.scrollIntoViewIfNeeded();
      return { locator: panel };
    },
  },
  {
    file: "remix-studio-automation.png",
    project: REMIX_WITH_DRAFTS,
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      const panel = page.getByRole("group", { name: "Automation lanes" });
      await panel.getByRole("combobox", { name: "Automation stem" }).selectOption({ label: "Bass" });
      await panel.getByRole("button", { name: "Add point at bar 1" }).click();
      const bar = panel.getByRole("spinbutton", { name: "Point bar (now 1)" });
      await bar.fill("5");
      await bar.press("Enter");
      await panel.getByRole("button", { name: "Add point at bar 1" }).click();
      await panel.getByRole("slider", { name: "Level at bar 1" }).fill("-24");
      await panel.getByRole("group", { name: "Level lane: 2 points" }).waitFor();
      await panel.scrollIntoViewIfNeeded();
      return { locator: panel };
    },
  },
  {
    file: "remix-studio-mashup.png",
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      const panel = page.getByRole("group", { name: "Mashup" });
      await panel.getByRole("button", { name: "Add a second track" }).click();
      await panel.getByRole("button", { name: "Use this track" }).click();
      await panel.getByRole("button", { name: "Remove track B" }).waitFor();
      await panel.getByRole("spinbutton", { name: "Bar of track A where track B starts" }).fill("4");
      await panel.scrollIntoViewIfNeeded();
      return { locator: panel };
    },
  },
  {
    file: "remix-studio-stems.png",
    project: REMIX_WITH_STEMS,
    prepare: async (page) => {
      await page.getByRole("switch", { name: /^Pro/ }).click();
      await page.getByRole("button", { name: /^Export stems/ }).waitFor();
      return { locator: page.locator("section[aria-label='Drafts']") };
    },
  },
  {
    file: "remix-studio-drafts.png",
    project: REMIX_WITH_DRAFTS,
    prepare: async (page) => {
      await page.getByRole("button", { name: /^Delete version from/ }).waitFor();
      return { locator: page.locator("section[aria-label='Drafts']") };
    },
  },
  {
    file: "remix-studio-ai-part.png",
    viewportHeight: 1200,
    prepare: async (page) => {
      await page.getByRole("group", { name: "What to create" }).getByRole("button", { name: "Add AI" }).click();
      await page.getByRole("radiogroup", { name: "Instrument" }).getByText("Bass", { exact: true }).click();
      await page.getByRole("button", { name: "Generate 3 takes" }).click();
      const tray = page.locator(".remix-parts-tray");
      await tray.locator(".remix-parts-take-ready").nth(2).waitFor({ timeout: 15000 });
      await tray.getByText("3 takes ready.").waitFor();
      await tray.scrollIntoViewIfNeeded();
      return {
        clip: await unionClip(page, [page.getByText("Add a part", { exact: true }), tray]),
      };
    },
  },
];

async function captureRemix(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((auth) => {
    localStorage.setItem("resonate.token", auth.token);
    localStorage.setItem("resonate.address", auth.address);
    localStorage.setItem("resonate.mock_auth", "true");
    // Pro mode starts off on every run (the switch is remembered per device).
    localStorage.removeItem("resonate.remixStudio.proMode");
  }, MOCK_AUTH);
  for (const target of REMIX_TARGETS) {
    if (process.env.CAPTURE_ONLY && target.file !== process.env.CAPTURE_ONLY) continue;
    // A fresh page per target: routes and studio state never leak between shots.
    const page = await ctx.newPage();
    // Play or Studio view (#2944), remembered per device: Studio unless asked.
    await page.addInitScript((view) => {
      localStorage.setItem("resonate.remixStudio.view", view);
    }, target.view ?? "studio");
    await mockRemixApi(page, { project: target.project });
    await page.setViewportSize({ width: target.viewportWidth ?? 1440, height: target.viewportHeight ?? 1000 });
    await page.goto(`${BASE_URL}/remix/studio/${REMIX_PROJECT_ID}`, { waitUntil: "networkidle", timeout: 90000 });
    if (target.view === "play") {
      await page.getByRole("region", { name: "Play" }).waitFor({ timeout: 90000 });
      await page.locator(".remix-play-wave svg path").first().waitFor({ timeout: 45000 });
    } else {
      await page.getByRole("heading", { name: "Session" }).waitFor({ timeout: 90000 });
      // Waveforms appear once every stem preview is decoded.
      await page.locator(".remix-session-lanes svg path").first().waitFor({ timeout: 45000 });
    }
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    const shot = await target.prepare(page);
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1500);
    const out = path.join(OUT_DIR, target.file);
    if (shot.locator) await shot.locator.screenshot({ path: out });
    else if (shot.clip) await page.screenshot({ path: out, clip: shot.clip });
    else await page.screenshot({ path: out });
    console.log(`✓ [remix] ${target.file}`);
    await page.close();
  }
  await ctx.close();
}

// ── Crate Digger pass (#1963) ────────────────────────────────────────────
// Two earlier crates for the list under the request box. Fixed dates and a
// pinned locale and time zone keep the list text identical on every run.
const CRATE_LIST_SAMPLES = [
  mockCrate("guide-crate-saved", {
    title: "Sunday sunset set",
    status: "saved",
    items: mockCrate("sample").items.slice(0, 5),
  }),
  mockCrate("guide-crate-draft", { items: mockCrate("sample").items.slice(0, 4) }),
];

const CRATE_CLOCK_MS = Date.parse("2026-09-28T09:30:00.000Z");

// file -> { viewportHeight, prepare(page) => { locator } | { clip } | {} }
const CRATE_TARGETS = [
  {
    file: "crate-digger-request.png",
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/crates`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByRole("link", { name: /Sunday sunset set/ }).waitFor({ timeout: 45000 });
      await page.getByLabel("What does your set need?").fill(CRATE_REQUEST_TEXT);
      return {};
    },
  },
  {
    file: "crate-digger-crate.png",
    viewportHeight: 1376,
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/crates`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByLabel("What does your set need?").fill(CRATE_REQUEST_TEXT);
      await page.getByRole("button", { name: "Build crate" }).click();
      await page.waitForURL(`**/crates/${CRATE_ID}`, { timeout: 45000 });
      await page.getByText("6 of 8 found").waitFor({ timeout: 45000 });
      // A saved, titled crate, with the first line's license grants open.
      await page.getByLabel("Crate title").fill("Friday warm-up");
      await page.getByRole("button", { name: "Save crate" }).click();
      await page.getByText("Crate saved").waitFor();
      await page.getByText("Crate saved").waitFor({ state: "hidden", timeout: 15000 });
      await page.locator(".crates-line").first().getByText(/^License options/).click();
      return {};
    },
  },
  {
    // #1964: the quote panel the DJ approves before one signature buys the crate.
    file: "crate-digger-quote.png",
    viewportHeight: 2600,
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/crates`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByLabel("What does your set need?").fill(CRATE_REQUEST_TEXT);
      await page.getByRole("button", { name: "Build crate" }).click();
      await page.waitForURL(`**/crates/${CRATE_ID}`, { timeout: 45000 });
      await page.getByText("6 of 8 found").waitFor({ timeout: 45000 });
      const panel = page.getByRole("region", { name: "Buy this crate" });
      await panel.getByRole("button", { name: "Get a quote" }).click();
      await panel.getByRole("heading", { name: "Your quote" }).waitFor({ timeout: 45000 });
      // A second stem on one line, so the picture shows more than the default.
      await panel.locator('.crates-quote-line[data-track-id="track-glass-harbour"]').getByLabel("Drums").click();
      await panel.getByText("$2.50", { exact: true }).first().waitFor({ timeout: 45000 });
      return { locator: panel };
    },
  },
  {
    // #1965: the export panel, with the stems owned, a folder typed and the
    // two format buttons ready.
    file: "crate-digger-export.png",
    viewportHeight: 2600,
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/crates`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByLabel("What does your set need?").fill(CRATE_REQUEST_TEXT);
      await page.getByRole("button", { name: "Build crate" }).click();
      await page.waitForURL(`**/crates/${CRATE_ID}`, { timeout: 45000 });
      await page.getByText("6 of 8 found").waitFor({ timeout: 45000 });
      const panel = page.getByRole("region", { name: "Export to rekordbox or Serato" });
      await panel.getByRole("heading", { name: /^Stems you can export/ }).waitFor({ timeout: 45000 });
      await panel.getByLabel("Folder where you saved these files").fill("/Users/you/Music/Resonate");
      return { locator: panel };
    },
  },
  {
    // #1967: the watch panel on a saved crate that is watching, with the
    // month's summary and the recent matches.
    file: "crate-digger-watch.png",
    viewportHeight: 2600,
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/crates`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByLabel("What does your set need?").fill(CRATE_REQUEST_TEXT);
      await page.getByRole("button", { name: "Build crate" }).click();
      await page.waitForURL(`**/crates/${CRATE_ID}`, { timeout: 45000 });
      await page.getByText("6 of 8 found").waitFor({ timeout: 45000 });
      await page.getByLabel("Crate title").fill("Friday warm-up");
      await page.getByRole("button", { name: "Save crate" }).click();
      await page.getByText("Crate saved").waitFor();
      const panel = page.getByRole("region", { name: "Watch for new releases" });
      await panel.getByLabel("Notify me").click();
      await panel.getByRole("button", { name: "Stop watching" }).waitFor({ timeout: 45000 });
      await page.getByText("Watching this crate").waitFor({ state: "hidden", timeout: 15000 });
      return { locator: panel };
    },
  },
];

async function captureCrates(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((auth) => {
    localStorage.setItem("resonate.token", auth.token);
    localStorage.setItem("resonate.address", auth.address);
    localStorage.setItem("resonate.mock_auth", "true");
  }, MOCK_AUTH);
  for (const target of CRATE_TARGETS) {
    if (process.env.CAPTURE_ONLY && target.file !== process.env.CAPTURE_ONLY) continue;
    // A fresh page per target: routes and crate state never leak between shots.
    const page = await ctx.newPage();
    // The quote shows a countdown: freeze the page's clock and the instant quotes
    // expire against, so "Prices are good for 10:00" reads the same on every run.
    await page.clock.setFixedTime(CRATE_CLOCK_MS);
    await mockCrateApi(page, {
      savedCrates: CRATE_LIST_SAMPLES,
      now: CRATE_CLOCK_MS,
      // Watching shows this month's matches the moment it starts (#1967).
      watchOnState: { summary: watchingWatch().summary, recentMatches: watchingWatch().recentMatches },
    });
    await page.setViewportSize({ width: 1440, height: target.viewportHeight ?? 900 });
    const shot = await target.prepare(page);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1500);
    const out = path.join(OUT_DIR, target.file);
    if (shot.locator) await shot.locator.screenshot({ path: out });
    else if (shot.clip) await page.screenshot({ path: out, clip: shot.clip });
    else await page.screenshot({ path: out });
    console.log(`✓ [crates] ${target.file}`);
    await page.close();
  }
  await ctx.close();
}

// ── Official stems pass (#2379) ───────────────────────────────────────────
// file -> { viewportHeight, prepare(page) => { locator } | { clip } | {} }
const OFFICIAL_STEMS_TARGETS = [
  {
    // The artist's panel: one track with official vocals and bass already on
    // sale as chips, and the upload form open on the other with three files
    // chosen and Upload enabled.
    file: "official-stems-panel.png",
    viewportHeight: 1800,
    prepare: async (page) => {
      await mockOfficialStemsRelease(page);
      await page.goto(`${BASE_URL}/release/${OFFICIAL_STEMS_RELEASE_ID}`, { waitUntil: "networkidle", timeout: 90000 });
      const panel = page.getByTestId("official-stems-panel");
      await panel.waitFor({ timeout: 45000 });
      await panel.getByLabel("Official stems of Golden Road").waitFor({ timeout: 15000 });
      // The release page refreshes itself while it loads and can re-mount the
      // panel under the click; retry until the form stays open.
      const hint = panel.getByText(/one is enough/);
      for (let attempt = 0; attempt < 12 && !(await hint.isVisible()); attempt += 1) {
        await panel.getByRole("button", { name: "Upload official stems" }).click({ timeout: 3000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
      }
      await hint.waitFor({ timeout: 15000 });
      // Three parts picked: Upload turns primary and says how many.
      const sample = (name, mimeType, megabytes) => ({ name, mimeType, buffer: Buffer.alloc(Math.round(megabytes * 1024 * 1024)) });
      await panel.getByLabel("Vocals file (WAV or FLAC)").setInputFiles(sample("lantern-season-vocals.wav", "audio/wav", 31.4));
      await panel.getByLabel("Drums file (WAV or FLAC)").setInputFiles(sample("lantern-season-drums.flac", "audio/flac", 18.2));
      await panel.getByLabel("Bass file (WAV or FLAC)").setInputFiles(sample("lantern-season-bass.wav", "audio/wav", 24.8));
      await panel.getByRole("button", { name: "Upload 3 parts" }).waitFor({ timeout: 15000 });
      return { locator: panel };
    },
  },
  {
    // Browse stems: the same part sold as Official and as Separated (AI).
    file: "stem-source-badges.png",
    viewportHeight: 1300,
    prepare: async (page) => {
      await mockSourceListings(page);
      await page.goto(`${BASE_URL}/crates?tab=stems`, { waitUntil: "networkidle", timeout: 90000 });
      await page.getByText("Golden Road Bass").first().waitFor({ timeout: 45000 });
      const cards = page.locator(".stem-card");
      await cards.nth(2).waitFor({ timeout: 15000 });
      // From the source menu down to the first row of cards: the same vocals
      // part sold as Official and as Separated (AI).
      const clip = await unionClip(page, [page.getByTestId("marketplace-source-filter"), cards.nth(0), cards.nth(2)]);
      return { clip };
    },
  },
];

async function captureOfficialStems(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((auth) => {
    localStorage.setItem("resonate.token", auth.token);
    localStorage.setItem("resonate.address", auth.address);
    localStorage.setItem("resonate.mock_auth", "true");
  }, MOCK_AUTH);
  for (const target of OFFICIAL_STEMS_TARGETS) {
    if (process.env.CAPTURE_ONLY && target.file !== process.env.CAPTURE_ONLY) continue;
    // A fresh page per target: routes never leak between shots.
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1440, height: target.viewportHeight ?? 900 });
    const shot = await target.prepare(page);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1500);
    const out = path.join(OUT_DIR, target.file);
    if (shot.locator) await shot.locator.screenshot({ path: out });
    else if (shot.clip) await page.screenshot({ path: out, clip: shot.clip });
    else await page.screenshot({ path: out });
    console.log(`✓ [official-stems] ${target.file}`);
    await page.close();
  }
  await ctx.close();
}

// ── Sign-in pass (#2880) ─────────────────────────────────────────────────
// The sign-in window (signed out, a remembered email account) and Settings →
// Sign-in methods for a passkey-only account. Email sign-in is forced on for
// the browser, the methods list is mocked, and no provider or backend is
// reached: nothing is typed or sent.
const SIGN_IN_TARGETS = [
  {
    file: "sign-in-window.png",
    signedIn: false,
    prepare: async (page) => {
      await page.goto(`${BASE_URL}/catalog`, { waitUntil: "domcontentloaded", timeout: 90000 });
      // The top bar hydrates after the first paint; click until the window opens.
      const signIn = page.getByRole("button", { name: "Sign in", exact: true }).first();
      const offered = page.getByRole("button", { name: /Continue as/ });
      for (let attempt = 0; attempt < 15 && !(await offered.isVisible()); attempt += 1) {
        await signIn.click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(2000);
      }
      await offered.waitFor({ timeout: 15000 });
      await page.evaluate(() => document.activeElement?.blur());
      // The window alone, with a little of the page around it.
      const dialog = page.getByRole("dialog").filter({ hasText: "Sign in to Resonate" });
      return { clip: await unionClip(page, [dialog], 24) };
    },
  },
  {
    file: "sign-in-methods.png",
    signedIn: true,
    prepare: async (page) => {
      await page.route("**/me/sign-in-methods", (request) => request.fulfill({ json: {
        passkeys: [{ id: "guide-passkey", addedAt: "2026-11-20T09:12:00.000Z", lastUsedAt: "2026-12-10T18:40:00.000Z" }],
        emails: [],
      } }));
      await page.goto(`${BASE_URL}/settings?section=sign-in`, { waitUntil: "domcontentloaded", timeout: 90000 });
      const add = page.getByRole("button", { name: "Add email sign-in" });
      await add.waitFor({ timeout: 45000 });
      // The Sign-in methods panel, from its heading to its last button.
      const heading = page.getByRole("heading", { name: "Sign-in methods" }).first();
      const last = page.getByRole("button", { name: "Manage email notices" });
      const list = page.locator(".sign-in-methods__list").first();
      return { clip: await unionClip(page, [heading, list, add, last], 28) };
    },
  },
];

async function captureSignIn(browser) {
  for (const target of SIGN_IN_TARGETS) {
    if (process.env.CAPTURE_ONLY && target.file !== process.env.CAPTURE_ONLY) continue;
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      locale: "en-US",
      timezoneId: "UTC",
      reducedMotion: "reduce",
    });
    await ctx.addInitScript(({ auth, signedIn }) => {
      localStorage.setItem("resonate.preview.emailSignIn", "1");
      if (signedIn) {
        localStorage.setItem("resonate.token", auth.token);
        localStorage.setItem("resonate.address", auth.address);
        localStorage.setItem("resonate.mock_auth", "true");
      } else {
        localStorage.setItem("resonate.signIn.last", JSON.stringify({ kind: "email", email: "kim@example.org" }));
      }
    }, { auth: MOCK_AUTH, signedIn: target.signedIn });
    const page = await ctx.newPage();
    const shot = await target.prepare(page);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT_DIR, target.file), ...(shot.clip ? { clip: shot.clip } : {}) });
    console.log(`✓ [sign-in] ${target.file}`);
    await ctx.close();
  }
}

async function main() {
  // CHROMIUM_EXECUTABLE_PATH: use an already-installed Chromium whose build
  // differs from the one this Playwright version expects.
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  try {
    if (CAPTURE_PUBLIC) {
      const publicCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      });
      // A tip bubble would cover what the picture is meant to show.
      await publicCtx.addInitScript(() => {
        localStorage.setItem("resonate.featureTips", JSON.stringify({ off: true, seen: [], lastShownAt: null }));
      });
      await capture(await publicCtx.newPage(), PUBLIC_TARGETS, "public");
      await publicCtx.close();
    }

    if (CAPTURE_AUTH) {
      const authCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      });
      await authCtx.addInitScript((auth) => {
        localStorage.setItem("resonate.token", auth.token);
        localStorage.setItem("resonate.address", auth.address);
        localStorage.setItem("resonate.mock_auth", "true");
      }, MOCK_AUTH);
      await capture(await authCtx.newPage(), AUTH_TARGETS, "signed-in");
      await authCtx.close();
    }

    if (CAPTURE_OWNER) {
      const ownerCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      });
      const ownerPage = await ownerCtx.newPage();
      const ownerAuth = await loginSeededOwner(ownerPage);
      await ownerCtx.addInitScript((auth) => {
        localStorage.setItem("resonate.token", auth.token);
        localStorage.setItem("resonate.address", auth.address);
        localStorage.removeItem("resonate.mock_auth");
      }, ownerAuth);
      await capture(ownerPage, OWNER_TARGETS, "seeded-owner");
      await ownerCtx.close();
    }

    if (CAPTURE_REMIX) await captureRemix(browser);
    if (CAPTURE_CRATES) await captureCrates(browser);
    if (CAPTURE_SEEDED) await captureSeeded(browser);
    if (CAPTURE_OFFICIAL_STEMS) await captureOfficialStems(browser);
    if (CAPTURE_SIGN_IN) await captureSignIn(browser);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
