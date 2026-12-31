import { expect, test, type Page } from "@playwright/test";

/**
 * The full player drawn from a song's parts (#3035), against a song with known
 * silences: the voice comes in at 10 s, and the drums stop there.
 */
const SECONDS = 20;
const TYPES = ["vocals", "drums", "bass", "other"];
const level = (value: (second: number) => number) =>
  Buffer.from(Array.from({ length: SECONDS * 20 }, (_, index) => value(index / 20))).toString("base64");
const PARTS = {
  original: level(() => 220),
  vocals: level((second) => (second >= 10 ? 220 : 0)),
  drums: level((second) => (second < 10 ? 220 : 0)),
  bass: level(() => 200),
  other: level(() => 200),
};

function silentWav(): Buffer {
  const rate = 8000;
  const header = Buffer.alloc(44);
  const size = SECONDS * rate;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + size, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(size, 40);
  return Buffer.concat([header, Buffer.alloc(size, 128)]);
}

/** Opens the full player with the song loaded and paused. */
async function openStage(page: Page, parts: object | null = PARTS, drumsWait?: Promise<void>) {
  const wav = silentWav();
  const createdAt = "2026-11-02T00:00:00.000Z";
  const release = {
    id: "rel-3035", artistId: "a-1", title: "Glass Rivers", status: "published", type: "single", primaryArtist: "Aya Lune", explicit: false, createdAt,
    rightsRoute: "STANDARD_ESCROW", artist: { id: "a-1", displayName: "Aya Lune", userId: "someone" },
    tracks: [{
      id: "t-3035", title: "Glass Rivers", position: 1, explicit: false, createdAt, processingStatus: "complete",
      stems: ["ORIGINAL", ...TYPES].map((type) => ({ id: `s-${type}`, type, uri: `/catalog/stems/s-${type}/preview`, durationSeconds: SECONDS })),
    }],
  };
  await page.route("**/catalog/releases/rel-3035", (route) => route.fulfill({ json: release }));
  await page.route("**/catalog/tracks/t-3035", (route) => route.fulfill({ json: { ...release.tracks[0], releaseId: release.id } }));
  await page.route("**/catalog/tracks/t-3035/loudness", (route) => (parts ? route.fulfill({ json: { hz: 20, parts } }) : route.fulfill({ status: 404, json: {} })));
  await page.route(/\/catalog\/(stems\/.+\/(preview|blob)|releases\/rel-3035\/tracks\/.+\/stream)/, async (route) => {
    if (route.request().url().includes("s-drums")) await drumsWait;
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? "");
    if (!range) return route.fulfill({ contentType: "audio/wav", headers: { "accept-ranges": "bytes" }, body: wav });
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : wav.length - 1;
    return route.fulfill({
      status: 206, contentType: "audio/wav", body: wav.subarray(start, end + 1),
      headers: { "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${wav.length}` },
    });
  });
  await page.goto("/player?trackId=t-3035");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(page.getByTestId("song-stage")).toBeVisible();
}

const console_ = (page: Page) => page.getByRole("complementary", { name: "Player console" });

async function pauseAt(page: Page, percent: number) {
  const pause = console_(page).getByRole("button", { name: "Pause" });
  if (await pause.isVisible()) await pause.click();
  const slider = console_(page).getByRole("slider", { name: "Playback position" });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  await page.mouse.click(box.x + (box.width * percent) / 100, box.y + box.height / 2);
}

/** How strongly a part is drawn where the song is now, a little off the middle of its lane.
 * Read just before the playhead: what has played is in full colour, what is to come is held back. */
function ink(page: Page, lane: number) {
  return page.getByTestId("song-stage").locator("canvas").evaluate((canvas: HTMLCanvasElement, index) => {
    const density = canvas.width / canvas.clientWidth;
    const height = (canvas.clientHeight - 128) / 4;
    const y = 64 + height * (index + 0.5) - 14;
    const pixels = canvas.getContext("2d")!.getImageData((canvas.clientWidth * 0.36 - 18) * density, y * density, 16 * density, 1).data;
    return Math.max(...pixels.filter((_, at) => at % 4 === 3));
  }, lane);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  test(`the shapes follow the silences at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStage(page);
    await pauseAt(page, 25);
    await expect.poll(() => ink(page, 1)).toBeGreaterThan(180);
    expect(await ink(page, 0)).toBeLessThan(90);
    await pauseAt(page, 75);
    await expect.poll(() => ink(page, 0)).toBeGreaterThan(180);
    expect(await ink(page, 1)).toBeLessThan(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

/** The stems that are playing and can be heard: the others wait, loaded and silent. */
const heard = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("audio")].filter((audio) => audio.src && !audio.paused && audio.volume > 0 && audio.readyState >= 3).map((audio) => audio.src.split("/").at(-2)));

/** The stems that have their audio, playing or not. */
const loaded = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("audio")].filter((audio) => audio.src && audio.readyState >= 3).map((audio) => audio.src.split("/").at(-2)).sort());

test("holding a part plays only that part, and letting go brings the song back", async ({ page }) => {
  await openStage(page);
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  const voice = page.getByRole("button", { name: "Voice" });
  await voice.hover({ position: { x: 200, y: 20 } });
  await page.mouse.down();
  await expect.poll(() => heard(page)).toEqual(["s-vocals"]);
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  // The mixer's own window stays out of it.
  await expect(page.locator(".player-mixer-panel")).toHaveCount(0);
  // Longer than a tap.
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(voice).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => heard(page)).toEqual([]);
});

test("a tap keeps the part, and the keyboard does both", async ({ page }) => {
  await openStage(page);
  const drums = page.getByRole("button", { name: "Drums" });
  const bass = page.getByRole("button", { name: "Bass" });
  await drums.click({ position: { x: 200, y: 20 } });
  await expect(drums).toHaveAttribute("aria-pressed", "true");
  await bass.click({ position: { x: 200, y: 20 } });
  await expect(bass).toHaveAttribute("aria-pressed", "true");
  await expect(drums).toHaveAttribute("aria-pressed", "false");
  await bass.press("Enter");
  await expect(bass).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.down("Space");
  await expect(bass).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(bass).toHaveAttribute("aria-pressed", "false");
});

test("less motion gets the whole song at once, standing still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openStage(page);
  const stage = page.getByTestId("song-stage");
  await expect(stage).toHaveAttribute("data-still", "true");
  const picture = () => stage.locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await picture();
  await page.waitForTimeout(600);
  expect(await picture()).toBe(before);
});

test("nothing is drawn while the stage is scrolled away", async ({ page }) => {
  // Short enough that the stage, and the picture that runs past its edges, scroll fully away.
  await page.setViewportSize({ width: 390, height: 420 });
  await openStage(page);
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  const framesIn = (milliseconds: number) =>
    page.evaluate((wait) => new Promise<number>((resolve) => {
      const context = CanvasRenderingContext2D.prototype;
      const clear = context.clearRect;
      let frames = 0;
      context.clearRect = function (...area) {
        frames += 1;
        clear.apply(this, area);
      };
      setTimeout(() => {
        context.clearRect = clear;
        resolve(frames);
      }, wait);
    }), milliseconds);
  await page.locator(".player-master-stage").evaluate((stage) => stage.scrollTo(0, 0));
  await expect.poll(() => framesIn(400)).toBeGreaterThan(3);
  await page.locator(".player-master-stage").evaluate((stage) => stage.scrollTo(0, stage.scrollHeight));
  await expect.poll(() => framesIn(400)).toBe(0);
});

test("a song that isn't separated is one shape without solo", async ({ page }) => {
  await openStage(page, { original: PARTS.original });
  await expect(page.getByTestId("song-stage").getByText("Whole song")).toBeVisible();
  await expect(page.getByTestId("song-stage").getByRole("button")).toHaveCount(0);
});

test("the parts are loaded as the view opens, so a short hold is heard", async ({ page }) => {
  await openStage(page);
  await expect.poll(() => loaded(page)).toEqual(["s-bass", "s-drums", "s-other", "s-vocals"]);
  expect(await heard(page)).toEqual([]);
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  let asked = 0;
  await page.route("**/catalog/stems/s-drums/preview", (route) => {
    asked += 1;
    return route.fallback();
  });
  const drums = page.getByRole("button", { name: "Drums" });
  await drums.hover({ position: { x: 200, y: 20 } });
  await page.mouse.down();
  // Sooner than any download: the audio is already there.
  await expect.poll(() => heard(page), { timeout: 600, intervals: [50] }).toEqual(["s-drums"]);
  // Longer than a tap.
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect.poll(() => heard(page)).toEqual([]);
  // Asking again does not fetch the part again.
  await page.mouse.down();
  await expect.poll(() => heard(page), { timeout: 600, intervals: [50] }).toEqual(["s-drums"]);
  await page.waitForTimeout(400);
  await page.mouse.up();
  expect(asked).toBe(0);
});

test("a part that is slow says it is loading, then plays", async ({ page }) => {
  let release: () => void = () => {};
  await openStage(page, PARTS, new Promise<void>((resolve) => (release = resolve)));
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  const drums = page.getByRole("button", { name: "Drums" });
  await drums.click({ position: { x: 200, y: 20 } });
  await expect(drums.getByText("Loading…")).toBeVisible();
  expect(await heard(page)).toEqual([]);
  release();
  await expect.poll(() => heard(page)).toEqual(["s-drums"]);
  await expect(drums.getByText("Loading…")).toHaveCount(0);
});

test("a part that isn't ready is asked for again, and plays", async ({ page }) => {
  let asked = 0;
  await openStage(page);
  await page.route("**/catalog/stems/s-drums/preview", (route) => {
    asked += 1;
    return asked === 1 ? route.fulfill({ status: 503, json: { code: "rendition_not_ready" } }) : route.fallback();
  });
  await page.reload();
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  const drums = page.getByRole("button", { name: "Drums" });
  await drums.click({ position: { x: 200, y: 20 } });
  await expect.poll(() => heard(page)).toEqual(["s-drums"]);
  await expect(drums).toHaveAttribute("aria-pressed", "true");
  expect(asked).toBeGreaterThan(1);
});

test("a part that can't be loaded gives the song back and says so", async ({ page }) => {
  test.slow();
  await openStage(page);
  // The parts load when the view opens, so the refusal has to be there before it does.
  await page.route("**/catalog/stems/s-drums/preview", (route) => route.fulfill({ status: 503, json: { code: "rendition_not_ready" } }));
  await page.reload();
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(page.getByTestId("song-stage")).toBeVisible();
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  const drums = page.getByRole("button", { name: "Drums" });
  await drums.click({ position: { x: 200, y: 20 } });
  await expect(drums).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("This part can't be played alone right now. Try again in a moment.")).toBeVisible({ timeout: 15000 });
  await expect(drums).toHaveAttribute("aria-pressed", "false");
  expect(await heard(page)).toEqual([]);
  // Another part still works, and the notice goes.
  const bass = page.getByRole("button", { name: "Bass" });
  await bass.click({ position: { x: 200, y: 20 } });
  await expect.poll(() => heard(page)).toEqual(["s-bass"]);
  await expect(page.getByText("Hold a part to hear it alone. Tap to keep it.")).toBeVisible();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  test(`the listener picks the parts or the cover at ${viewport.width}px, and it is remembered`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStage(page);
    const view = console_(page).getByRole("group", { name: "Full screen shows" });
    await expect(view.getByRole("button", { name: "Song parts" })).toHaveAttribute("aria-pressed", "true");
    await view.getByRole("button", { name: "Cover" }).click();
    await expect(page.getByTestId("song-stage")).toHaveCount(0);
    await expect(view.getByRole("button", { name: "Cover" })).toHaveAttribute("aria-pressed", "true");
    const cover = page.locator(".player-art-master");
    await expect(cover).toBeVisible();
    expect((await cover.boundingBox())!.width).toBeGreaterThan(viewport.width * 0.3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await page.reload();
    await page.getByRole("button", { name: "Full screen", exact: true }).click();
    await expect(view.getByRole("button", { name: "Cover" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("song-stage")).toHaveCount(0);
    await view.getByRole("button", { name: "Song parts" }).click();
    await expect(page.getByTestId("song-stage")).toBeVisible();
  });
}

test("folded to its pill, the console still lets the listener pick the cover or the parts", async ({ page }) => {
  await openStage(page);
  await console_(page).getByRole("button", { name: "Minimize player console" }).click();
  await expect(console_(page).getByRole("group", { name: "Full screen shows" })).toBeHidden();
  await console_(page).getByRole("button", { name: "Show the cover" }).click();
  await expect(page.getByTestId("song-stage")).toHaveCount(0);
  await expect(page.locator(".player-art-master")).toBeVisible();
  await console_(page).getByRole("button", { name: "Show the song parts" }).click();
  await expect(page.getByTestId("song-stage")).toBeVisible();
  await expect(console_(page).getByRole("button", { name: "Show the cover" })).toBeVisible();
});

test("a song without parts has no view to pick", async ({ page }) => {
  await openStage(page, null).catch(() => undefined);
  await expect(page.locator(".player-master-stage.is-immersive")).toBeVisible();
  await expect(console_(page).getByRole("group", { name: "Full screen shows" })).toHaveCount(0);
});

test("a part with no sound where the song is says so, and one that never sounds can't be held", async ({ page }) => {
  await openStage(page, { ...PARTS, bass: level(() => 0) });
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  // The voice comes in at 10 s.
  const voice = page.getByRole("button", { name: "Voice" });
  await voice.click({ position: { x: 200, y: 20 } });
  await expect(voice.getByText("Silent right now")).toBeVisible();
  const drums = page.getByRole("button", { name: "Drums" });
  await drums.click({ position: { x: 200, y: 20 } });
  await expect.poll(() => heard(page)).toEqual(["s-drums"]);
  await expect(page.getByText("Silent right now")).toHaveCount(0);
  const stage = page.getByTestId("song-stage");
  await expect(stage.getByRole("button", { name: "Bass" })).toHaveCount(0);
  await expect(stage.getByText("Not in this song")).toBeVisible();
});

test("the stem mixer plays every part, and moving a fader does not fetch it again", async ({ page }) => {
  await openStage(page);
  await console_(page).getByRole("button", { name: "Cover" }).click();
  const play = console_(page).getByRole("button", { name: "Play", exact: true });
  if (await play.isVisible()) await play.click();
  await page.getByRole("button", { name: "Stem Mixer" }).click();
  await expect.poll(() => heard(page).then((stems) => stems.sort())).toEqual(["s-bass", "s-drums", "s-other", "s-vocals"]);
  let asked = 0;
  await page.route("**/catalog/stems/*/preview", (route) => {
    asked += 1;
    return route.fallback();
  });
  await page.locator(".player-mixer-panel input[type=range]").first().fill("0");
  await expect.poll(() => heard(page).then((stems) => stems.length)).toBe(3);
  await page.waitForTimeout(500);
  expect(asked).toBe(0);
});
