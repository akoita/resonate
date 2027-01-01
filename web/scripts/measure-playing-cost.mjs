/**
 * Measure what Resonate costs while music plays.
 *
 * `perf:load` covers opening a page and `perf:idle` a paused, untouched tab.
 * Neither sees the state the app spends most of its life in: a track playing
 * and the listener on some page. This probe plays a long silent track from a
 * large library, visits each route by client-side navigation (so the player
 * keeps playing), and records over a window:
 *
 *   - main thread: task, script and style time, style recalcs, layouts
 *   - CPU seconds of the renderer and GPU processes
 *   - JS heap after a collection, DOM nodes, and the renderer's memory (Linux)
 *
 * Usage (production build; compare runs only on the same machine):
 *   NEXT_PUBLIC_MOCK_AUTH=true npm run build && npm start -- -p 3001
 *   npm run perf:playing
 *
 * Environment:
 *   PLAYING_BASE_URL        origin to measure (default http://localhost:3001)
 *   PLAYING_ROUTES          default "/library,/,/catalog,/player"
 *   PLAYING_LIBRARY_TRACKS  tracks in the library and the queue (default 300)
 *   PLAYING_SETTLE_MS       quiet time after navigation (default 4000)
 *   PLAYING_WINDOW_MS       measured window (default 6000)
 *   PLAYING_OUT_DIR         JSON output directory (default web/build/perf)
 *   PLAYING_SCREENSHOT_DIR  write a screenshot per route when set
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE  Chromium binary override
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { startHomeLoadMockApi } from "./home-load-mock-api.mjs";

const BASE_URL = (process.env.PLAYING_BASE_URL ?? "http://localhost:3001").replace(/\/$/, "");
const ROUTES = (process.env.PLAYING_ROUTES ?? "/library,/,/catalog,/player").split(",").map((r) => r.trim()).filter(Boolean);
const LIBRARY_TRACKS = Number(process.env.PLAYING_LIBRARY_TRACKS ?? 300);
const SETTLE_MS = Number(process.env.PLAYING_SETTLE_MS ?? 4000);
const WINDOW_MS = Number(process.env.PLAYING_WINDOW_MS ?? 6000);
const SCREENSHOT_DIR = process.env.PLAYING_SCREENSHOT_DIR;
const OUT_DIR = process.env.PLAYING_OUT_DIR
  ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../build/perf");

// Same mock session as tests/auth.setup.ts (not a real credential).
const MOCK_AUTH = {
  address: "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c",
  token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiYXJ0aXN0IiwiYWRkcmVzcyI6IjB4NzQyZDM1Y2M2NjM0YzA1MzI5MjVhM2I4NDRiYzllNzU5NWYxZWEyYyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxODAwMDAwMDAwfQ.mock-signature",
};

const round = (value, digits = 1) => +Number(value).toFixed(digits);

async function readMetrics(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

async function readProcesses(browserCdp) {
  const { processInfo } = await browserCdp.send("SystemInfo.getProcessInfo");
  return processInfo;
}

/** Private memory of the busiest renderer, from /proc; null off Linux. */
function rendererMemoryMB(processes) {
  const renderer = processes.filter((p) => p.type === "renderer").sort((a, b) => b.cpuTime - a.cpuTime)[0];
  try {
    const rollup = fs.readFileSync(`/proc/${renderer.id}/smaps_rollup`, "utf8");
    return round(Number(/^Pss:\s+(\d+)/m.exec(rollup)[1]) / 1024, 0);
  } catch {
    return null;
  }
}

async function navigate(page, route) {
  if (new URL(page.url()).pathname === route) return;
  await page.locator(`a[href="${route}"]`).first().click();
  await page.waitForURL((url) => url.pathname === route, { timeout: 30000 });
}

async function measure(page, cdp, browserCdp, route) {
  await navigate(page, route);
  await page.waitForTimeout(SETTLE_MS);
  await cdp.send("HeapProfiler.collectGarbage");
  const cpuOf = (list, type) => list.filter((p) => p.type === type).reduce((sum, p) => sum + p.cpuTime, 0);
  const processesBefore = await readProcesses(browserCdp);
  const before = await readMetrics(cdp);
  const t0 = Date.now();
  await page.waitForTimeout(WINDOW_MS);
  const after = await readMetrics(cdp);
  const seconds = (Date.now() - t0) / 1000;
  const processesAfter = await readProcesses(browserCdp);
  await cdp.send("HeapProfiler.collectGarbage");
  const settled = await readMetrics(cdp);
  const playing = await page.locator(".app-player .player-btn-play[aria-pressed=true]").count();
  if (!playing) throw new Error(`${route}: the track stopped playing, the reading is not valid`);
  if (SCREENSHOT_DIR) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `playing${route.replace(/\W+/g, "-")}.png`) });
  }
  const perSecond = (key) => (after[key] - before[key]) / seconds;
  return {
    route,
    "main thread ms/s": round(perSecond("TaskDuration") * 1000),
    "script ms/s": round(perSecond("ScriptDuration") * 1000),
    "style+layout ms/s": round((perSecond("RecalcStyleDuration") + perSecond("LayoutDuration")) * 1000),
    "renderer CPU %": round(((cpuOf(processesAfter, "renderer") - cpuOf(processesBefore, "renderer")) / seconds) * 100),
    "GPU CPU %": round(((cpuOf(processesAfter, "GPU") - cpuOf(processesBefore, "GPU")) / seconds) * 100),
    "heap MB": round(settled.JSHeapUsedSize / 1048576),
    "DOM nodes": await page.evaluate(() => document.querySelectorAll("*").length),
    "tab memory MB": rendererMemoryMB(processesAfter),
  };
}

const api = await startHomeLoadMockApi({ libraryTracks: LIBRARY_TRACKS });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((auth) => {
    localStorage.setItem("resonate.token", auth.token);
    localStorage.setItem("resonate.address", auth.address);
    localStorage.setItem("resonate.mock_auth", "true");
  }, MOCK_AUTH);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  const browserCdp = await browser.newBrowserCDPSession();

  await page.goto(`${BASE_URL}/library`, { waitUntil: "load" });
  const firstRow = page.locator(".library-item:not(.library-item-header)").first();
  await firstRow.waitFor({ timeout: 30000 });
  await firstRow.locator(".library-item-title").click();
  await page.locator(".app-player .player-btn-play[aria-pressed=true]").waitFor({ timeout: 20000 });

  const results = [];
  for (const route of ROUTES) results.push(await measure(page, cdp, browserCdp, route));
  console.log(`\nWhile a track plays, ${LIBRARY_TRACKS} tracks in the library and the queue`);
  console.table(results);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, "playing-latest.json");
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), baseUrl: BASE_URL, libraryTracks: LIBRARY_TRACKS, results }, null, 2));
  console.log(`Wrote ${file}`);
} finally {
  await browser.close();
  await api.close();
}
