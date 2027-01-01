#!/usr/bin/env node
/*
 * Starts the built site the way a deployment does (a copy of
 * .next/standalone, away from the repository and without the operator's
 * variables) and opens every legal page. Catches a page that only works
 * where the repository's files are present. Run after `npm run build`.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PAGES = { "/terms": "Terms", "/privacy": "Privacy", "/refunds": "Refund", "/imprint": "Legal notice", "/support": "support" };
const port = process.env.LEGAL_CHECK_PORT ?? "3900";
const origin = `http://127.0.0.1:${port}`;
const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const copy = mkdtempSync(join(tmpdir(), "resonate-web-"));

cpSync(join(web, ".next/standalone"), copy, { recursive: true, verbatimSymlinks: true });
const server = spawn(process.execPath, ["server.js"], {
  cwd: copy,
  env: { PATH: process.env.PATH, NODE_ENV: "production", PORT: port, HOSTNAME: "127.0.0.1" },
  stdio: "inherit",
});

async function open(path) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(20_000) });
    } catch (error) {
      if (attempt >= 30 || server.exitCode !== null) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

const failures = [];
try {
  for (const [path, word] of Object.entries(PAGES)) {
    const response = await open(path);
    const heading = (await response.text()).match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1] ?? "";
    const ok = response.status === 200 && heading.includes(word);
    console.log(`${ok ? "ok  " : "FAIL"} ${path} ${response.status} ${heading}`);
    if (!ok) failures.push(path);
  }
} finally {
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  if (server.exitCode === null) {
    server.kill();
    await stopped;
  }
  rmSync(copy, { recursive: true, force: true });
}
if (failures.length > 0) {
  console.error(`Pages that do not open on a built server: ${failures.join(", ")}`);
  process.exit(1);
}
