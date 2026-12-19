#!/usr/bin/env node
/**
 * Backend type check (`npm run lint`), with one extra rule for Bun (#3015).
 *
 * Bun runs `src/` directly (`npm run dev`). It strips types one file at a
 * time, so it cannot tell that an imported name is only a type, and with
 * `emitDecoratorMetadata` a type in a decorated constructor becomes a runtime
 * reference that fails to load. Every type-only import therefore needs the
 * `type` modifier (`import { type Foo } from ...`).
 *
 * TypeScript checks exactly that with `verbatimModuleSyntax`, but the option
 * also forbids ESM syntax in a CommonJS project (TS1287, TS1295). This runs
 * one `tsc --noEmit --verbatimModuleSyntax` pass, ignores those two codes and
 * fails on every other error, ordinary type errors included.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsc = createRequire(path.join(backendDir, "package.json")).resolve("typescript/bin/tsc");
const IGNORED = new Set(["TS1287", "TS1295"]);

const run = spawnSync(
  process.execPath,
  [tsc, "-p", "tsconfig.json", "--noEmit", "--verbatimModuleSyntax", "--pretty", "false"],
  { cwd: backendDir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
);
if (run.error) throw run.error;

const reported = [];
let keep = false;
for (const line of `${run.stdout}${run.stderr}`.split(/\r?\n/u)) {
  const code = line.match(/error (TS\d+):/u)?.[1];
  if (code) keep = !IGNORED.has(code);
  if (keep && line.trim()) reported.push(line.replace(/ when 'verbatimModuleSyntax' is enabled/u, ""));
}

if (reported.length) {
  console.error(reported.join("\n"));
  console.error(
    "\nType-only imports need the `type` modifier so Bun can run the sources (see scripts/typecheck.mjs).",
  );
  process.exit(1);
}
if (run.status !== 0 && !`${run.stdout}${run.stderr}`.includes("error TS")) {
  console.error(run.stdout, run.stderr);
  process.exit(run.status ?? 1);
}
