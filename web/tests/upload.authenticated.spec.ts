/**
 * E2E tests for the artist upload page with mock authentication (#3032):
 * the file comes first, what it holds fills the form, and only what the artist
 * must say themselves is asked for.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "./auth.setup";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** A very short MP3 with a title, artist, genre and cover, as music software writes them. */
function taggedMp3(): Buffer {
  const frame = (id: string, body: Buffer) => {
    const head = Buffer.alloc(10);
    head.write(id, 0, "latin1");
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const text = (id: string, value: string) => frame(id, Buffer.from(`\0${value}`, "latin1"));
  const frames = Buffer.concat([
    text("TIT2", "Paper Moons"),
    text("TPE1", "Aya Lune"),
    text("TCON", "Electronic"),
    frame("APIC", Buffer.concat([Buffer.from("\0image/png\0\x03\0", "latin1"), PIXEL])),
  ]);
  const size = frames.length;
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  const audio = Buffer.concat(Array.from({ length: 12 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)])));
  return Buffer.concat([header, frames, audio]);
}

const song = { name: "01 paper moons.mp3", mimeType: "audio/mpeg", buffer: taggedMp3() };

/** Answers the chain's balance reads: the network fee is checked before anything is confirmed. */
async function answerFeeBalance(page: Page, balance: string) {
  await page.route((url) => url.protocol === "https:", async (route) => {
    const body = route.request().method() === "POST" ? route.request().postData() ?? "" : "";
    if (!body.includes("eth_getBalance")) return route.fallback();
    const calls = JSON.parse(body);
    const answer = ({ id, method }: { id: number; method: string }) => ({ jsonrpc: "2.0", id, result: method === "eth_getBalance" ? balance : "0x" });
    await route.fulfill({ json: Array.isArray(calls) ? calls.map(answer) : answer(calls) });
  });
}

/** Sent files wait a few seconds, at most, for a record that is nearly written. */
const DONE_MS = 20_000;

/** Answers the upload itself: the test backend refuses the mock session. */
async function acceptUpload(page: Page) {
  await page.route((url) => url.pathname === "/ingestion/upload", (route) =>
    route.fulfill({ json: { releaseId: "rel_paper_moons", status: "processing" } }),
  );
}

test.describe("Authenticated upload", () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.goto("/artist/upload");
    await expect(page.getByRole("heading", { name: "Upload your music" })).toBeVisible();
  });

  test("starts with the file, and says why another kind of file cannot be used", async ({ authenticatedPage: page }) => {
    await expect(page.getByRole("button", { name: "Choose audio files" })).toBeVisible();
    await expect(page.getByText(/^MP3, WAV, FLAC, AIFF, M4A or OGG/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);

    const input = page.locator('input[type="file"][accept*="audio"]');
    await input.setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
    await expect(page.getByRole("alert").filter({ hasText: "notes.pdf isn’t an audio file we can use" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Upload your music" })).toBeVisible();
  });

  test("a tagged file with a cover asks for the AI answer only", async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);

    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await expect(page.getByLabel("Track title")).toHaveValue("Paper Moons");
    await expect(page.getByLabel("Genre")).toHaveValue("Electronic");
    await expect(page.getByLabel("Artist on this release", { exact: true })).toHaveValue("Aya Lune");
    await expect(page.locator('label[for="release-cover"] img')).toBeVisible();

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("One thing left before you can publish.")).toBeVisible();
    await expect(page.getByText("Choose one to publish.")).toBeVisible();
    await expect(page.getByRole("radio", { name: /Human-made/ })).toBeFocused();

    await page.getByRole("radio", { name: /AI-assisted/ }).check();
    await expect(page.getByText("Say where AI helped.")).toBeVisible();
    await page.getByRole("checkbox", { name: "Vocals" }).check();
    await expect(page.getByText(/left before you can publish/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("keeps every other field one tap away, and a single keeps one title", async ({ authenticatedPage: page }) => {
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByLabel("Release title").fill("Paper Moons (Live)");
    await expect(page.getByLabel("Track title")).toHaveValue("Paper Moons (Live)");

    const more = page.locator("summary").filter({ hasText: "More details" });
    await expect(more).toContainText("Single · No moods");
    await expect(page.getByLabel("Release type")).toBeHidden();
    await more.click();
    await page.getByLabel("Release type").selectOption("live");
    await page.getByRole("button", { name: "Chill", exact: true }).click();
    await expect(more).toContainText("Live · Chill");
    await expect(page.getByLabel("Release date")).toBeVisible();
    await expect(page.getByLabel("Label (optional)")).toBeVisible();

    await page.locator("summary").filter({ hasText: "Track details" }).click();
    await page.getByLabel("ISRC (optional)").fill("USRC17607839");
    await page.getByLabel("Explicit content").check();
    await expect(page.locator("summary").filter({ hasText: "Track details" })).toContainText("ISRC USRC17607839 · Explicit");
    await expect(page.getByLabel("Track artist, if different")).toBeVisible();
    await expect(page.getByLabel("Featured artists")).toBeVisible();
    await expect(page.getByText("Writers and publisher (optional)")).toBeVisible();
  });

  test("answers the AI question once for several tracks", async ({ authenticatedPage: page }) => {
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles([song, { ...song, name: "02 second.mp3" }]);
    await expect(page.getByLabel("Track 2")).toBeVisible();
    await expect(page.locator("summary").filter({ hasText: "More details" })).toContainText("EP");
    await page.getByRole("group", { name: "Same answer for every track:" }).getByRole("button", { name: "Human-made" }).click();
    await expect(page.getByRole("radio", { name: /Human-made/, checked: true })).toHaveCount(2);

    // Removing every track starts over, without the first song's title or cover.
    await page.getByRole("button", { name: "Remove Paper Moons" }).first().click();
    await page.getByRole("button", { name: "Remove Paper Moons" }).click();
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles({ name: "Other.mp3", mimeType: "audio/mpeg", buffer: Buffer.alloc(417) });
    await expect(page.getByLabel("Release title")).toHaveValue("Other");
    await expect(page.locator('label[for="release-cover"] img')).toHaveCount(0);
  });

  // Publishing used to wait for the on-chain record: an email account whose
  // provider session had ended was asked to prove its address before any file went.
  test("publishing sends the files at once and never asks an email account to confirm", async ({ authenticatedPage: page }) => {
    await answerFeeBalance(page, "0x11c37937e08000");
    await acceptUpload(page);
    await page.evaluate(() => {
      localStorage.setItem("resonate.preview.emailSignIn", "1");
      localStorage.setItem("resonate.signInMethod", "email");
      localStorage.setItem("resonate.signIn.last", JSON.stringify({ kind: "email", email: "aya@example.org" }));
    });
    await page.reload();
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByRole("radio", { name: /Human-made/ }).check();
    await expect(page.getByText("Your files are sent as soon as you choose Publish.")).toBeVisible();
    await expect(page.getByText(/passkey/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Publish", exact: true }).click();

    // The test browser holds no provider session. The record is left for later
    // and nothing is put in front of the person.
    await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: DONE_MS });
    await expect(page.getByRole("heading", { name: "We have Paper Moons" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Confirm it’s you" })).toHaveCount(0);
  });

  // The test browser has no passkey to answer with: the release is published all the same.
  test("a passkey account publishes whatever happens to its device prompt", async ({ authenticatedPage: page }) => {
    await answerFeeBalance(page, "0x11c37937e08000");
    await acceptUpload(page);
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByRole("radio", { name: /Human-made/ }).check();
    await expect(page.getByText("We send your files at once. If your device asks you to confirm, that records that the upload is yours.")).toBeVisible();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: DONE_MS });
  });

  // An artist who has the song's real parts adds them with the song.
  test("offers the artist's own parts with the song, sends them after it and says what became of them", async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await answerFeeBalance(page, "0x11c37937e08000");
    await acceptUpload(page);
    await page.route((url) => url.pathname.endsWith("/releases/rel_paper_moons"), (route) =>
      route.fulfill({ json: { id: "rel_paper_moons", title: "Paper Moons", status: "processing", rightsEvaluatedAt: "2026-12-29T10:00:00.000Z", tracks: [{ id: "trk_1", position: 1, title: "Paper Moons" }] } }),
    );
    const sent: string[] = [];
    await page.route((url) => url.pathname === "/ingestion/releases/rel_paper_moons/tracks/trk_1/official-stems", async (route) => {
      const body = route.request().postData() ?? "";
      for (const part of ["vocals", "drums", "bass", "guitar", "piano", "other"]) if (body.includes(`name="${part}"`)) sent.push(part);
      await route.fulfill({
        status: 201,
        json: { releaseId: "rel_paper_moons", trackId: "trk_1", replaced: 0, held: true, stems: sent.map((type) => ({ id: type, type, source: "official", mimeType: "audio/wav", durationSeconds: 1 })) },
      });
    });

    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByRole("radio", { name: /Human-made/ }).check();

    // Closed and optional until the artist opens it.
    const fold = page.locator("summary").filter({ hasText: "Your own parts" });
    await expect(fold).toContainText("Optional. Without them, we separate the song for you.");
    await expect(page.getByTestId("upload-track-parts")).toBeHidden();
    await fold.click();

    const wav = (name: string) => ({ name, mimeType: "audio/wav", buffer: Buffer.from("RIFF") });
    await page.getByTestId("upload-track-parts").locator("input[multiple]").setInputFiles([wav("Paper Moons vocals.wav"), wav("take 3.wav"), wav("bass.wav")]);
    await expect(page.getByTestId("upload-track-parts").getByRole("status")).toContainText("We could not tell which part this is: take 3.wav.");
    await page.getByLabel("Drums file (WAV or FLAC)").setInputFiles(wav("take 3.wav"));
    await page.getByLabel("Piano file (WAV or FLAC)").setInputFiles({ name: "piano.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("x") });
    await expect(page.getByText("piano.mp3 is not a WAV or FLAC file. Your own parts must be lossless.")).toBeVisible();
    await expect(fold).toContainText("Vocals, Drums, and Bass: sent with the song, then checked against it.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // They are kept with the unfinished release.
    await expect(page.getByText("Saved on this device. You can leave and finish later.")).toBeVisible();
    await page.reload();
    await page.getByRole("region", { name: "Unfinished releases" }).getByRole("button", { name: "Continue Paper Moons" }).click();
    await expect(page.locator("summary").filter({ hasText: "Your own parts" })).toContainText("Vocals, Drums, and Bass");

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: DONE_MS });
    expect(sent).toEqual(["vocals", "drums", "bass"]);
    await expect(page.getByTestId("upload-parts-added")).toContainText("Paper Moons: Vocals, Drums, and Bass");
    await expect(page.getByTestId("upload-parts-added")).toContainText("once your song has passed its audio check");
  });

  // Leaving the page used to lose everything that was filled in.
  test("keeps an unfinished release and opens it again where it was left", async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles([song, { ...song, name: "02 second.mp3" }]);
    await expect(page.getByLabel("Track 2")).toHaveValue("Paper Moons");
    await page.getByLabel("Release title").fill("Night Tides");
    await page.getByLabel("Track 2").fill("Low Water");
    await page.getByRole("radio", { name: /Human-made/ }).first().check();
    await page.locator("summary").filter({ hasText: "More details" }).click();
    await page.getByRole("button", { name: "Chill", exact: true }).click();
    await expect(page.getByText("Saved on this device. You can leave and finish later.")).toBeVisible();

    await page.reload();
    const list = page.getByRole("region", { name: "Unfinished releases" });
    await expect(list).toContainText("Night Tides");
    await expect(list).toContainText("Aya Lune · 2 tracks · saved");
    await expect(list.locator("img")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await list.getByRole("button", { name: "Continue Night Tides" }).click();
    await expect(page.getByLabel("Release title")).toHaveValue("Night Tides");
    await expect(page.getByLabel("Track 2")).toHaveValue("Low Water");
    await expect(page.getByRole("radio", { name: /Human-made/, checked: true })).toHaveCount(1);
    await expect(page.locator("summary").filter({ hasText: "More details" })).toContainText("EP · Chill");
    await expect(page.locator('label[for="release-cover"] img')).toBeVisible();
    await expect(page.getByText(/^02 second\.mp3 · /)).toBeVisible();

    // A change made just before leaving is kept too, in the same draft.
    await page.getByLabel("Release title").fill("Night Tides II");
    await page.getByRole("button", { name: "Save and close" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("Night Tides II");

    await list.getByRole("button", { name: "Delete Night Tides II" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(list).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Upload your music" })).toBeVisible();
    await expect(list).toHaveCount(0);
  });

  test("saves at once when the artist goes to another page", async ({ authenticatedPage: page }) => {
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByLabel("Release title").fill("Left in a hurry");
    await page.locator('a[href="/wallet"], a[href="/help"], a[href="/"]').first().click();
    await expect(page).not.toHaveURL(/artist\/upload/);
    // Back through the app: a full load here would race the save it is checking.
    await page.goBack();
    await expect(page.getByRole("region", { name: "Unfinished releases" })).toContainText("Left in a hurry");
  });

  test("a release being published in one tab cannot be opened in another", async ({ authenticatedPage: page }) => {
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByRole("button", { name: "Save and close" }).click();
    const list = page.getByRole("region", { name: "Unfinished releases" });
    await expect(list.getByRole("button", { name: "Continue Paper Moons" })).toBeVisible();

    const other = await page.context().newPage();
    await other.goto("/help");
    await other.evaluate(async () => {
      const store = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open("resonate-uploads");
        request.onsuccess = () => resolve(request.result);
      });
      const [id] = await new Promise<IDBValidKey[]>((resolve) => {
        const request = store.transaction("drafts").objectStore("drafts").getAllKeys();
        request.onsuccess = () => resolve(request.result);
      });
      store.close();
      await new Promise<void>((held) => {
        void navigator.locks.request(`resonate-upload:${String(id)}`, () => {
          held();
          return new Promise(() => undefined);
        });
      });
      new BroadcastChannel("resonate-uploads").postMessage("changed");
    });
    await expect(list.getByText("Publishing…")).toBeVisible();
    await expect(list.getByRole("button")).toHaveCount(0);
  });

  // The welcome-money API is answered here: a faucet sends real transfers.
  // An empty account used to be stopped here, with its files unsent.
  test("an account that cannot pay the network fee still publishes", async ({ authenticatedPage: page }) => {
    await answerFeeBalance(page, "0x0");
    await acceptUpload(page);
    const welcome = { available: true, chainId: 84532, amountEth: "0.005", amountUsdc: null, eth: null, usdc: null, canClaim: true };
    await page.route((url) => url.port === "3000" && url.pathname === "/welcome-funds", (route) =>
      route.fulfill({
        json: route.request().method() === "POST"
          ? { result: { status: "skipped", reason: "daily_limit" }, welcome }
          : welcome,
      }),
    );
    await page.locator('input[type="file"][accept*="audio"]').setInputFiles(song);
    await expect(page.getByLabel("Release title")).toHaveValue("Paper Moons");
    await page.getByRole("radio", { name: /Human-made/ }).check();
    await page.getByRole("button", { name: "Publish", exact: true }).click();

    await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: DONE_MS });
    await expect(page.getByTestId("fee-money-help")).toHaveCount(0);
  });
});
