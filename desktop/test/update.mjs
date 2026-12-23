/**
 * A real update, from one packaged version to the next: builds two versions,
 * installs the older one, lets it find the newer one on a small local feed,
 * asks for the update as the web app's button does, and waits for the newer
 * version to open by itself. Windows (installer) and Linux (AppImage) only;
 * macOS does not install updates of an app without an Apple certificate.
 *
 *   npm run test:update       (Linux without a screen: xvfb-run -a npm run test:update)
 *
 * On Windows it installs Resonate for the current user, so it runs in CI only.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist", "update-test");
const windows = process.platform === "win32";
const OLD = "0.0.1";
const NEW = "0.0.2";

if (windows && !process.env.CI) throw new Error("On Windows this test installs the app; run it in CI.");
if (process.platform === "darwin") throw new Error("macOS can't install updates of an unsigned app.");

const PAGE = `<!doctype html><title>Resonate</title><script>
  const report = (what) => fetch("/report?" + encodeURIComponent(what));
  resonateDesktop.getRuntime().then(({ version }) => report("version " + version));
  const seen = (update) => {
    if (!update || update.status === "none") return;
    report(update.status + " " + update.version + " " + update.percent);
    if (update.status === "available") resonateDesktop.installUpdate();
  };
  resonateDesktop.onUpdate(seen);
  resonateDesktop.getUpdate().then(seen);
</script>`;

const reports = [];
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/report") {
    const what = decodeURIComponent(url.search.slice(1));
    console.log(`app: ${what}`);
    reports.push(what);
    response.end();
  } else if (url.pathname.startsWith("/feed/")) {
    const file = path.join(output, NEW, path.basename(url.pathname));
    if (!fs.existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-length": fs.statSync(file).size });
    fs.createReadStream(file).pipe(response);
  } else {
    response.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  }
});

function run(command, args, env = {}) {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (error || status !== 0) throw error ?? new Error(`${path.basename(command)} ended with ${status}`);
}

function build(version, origin) {
  run(process.execPath, [
    path.join(root, "node_modules", "electron-builder", "cli.js"),
    "--publish", "never",
    ...(windows ? ["--win", "nsis"] : ["--linux", "AppImage"]),
    "--config", "electron-builder.yml",
    `-c.extraMetadata.version=${version}`,
    `-c.directories.output=${path.join(output, version)}`,
    `-c.publish.url=${origin}/feed`,
    "-c.compression=store",
  ]);
}

function find(folder, pattern) {
  const name = fs.readdirSync(folder).find((entry) => pattern.test(entry));
  if (!name) throw new Error(`No ${pattern} in ${folder}`);
  return path.join(folder, name);
}

/** Installs the older version and returns the program to start. */
function install() {
  if (!windows) {
    const app = find(path.join(output, OLD), /\.AppImage$/);
    fs.chmodSync(app, 0o755);
    return app;
  }
  const folder = path.join(process.env.RUNNER_TEMP, "resonate-update-test");
  run(find(path.join(output, OLD), /-setup\.exe$/), ["/S", `/D=${folder}`]);
  return path.join(folder, "Resonate.exe");
}

async function until(what, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!reports.includes(what)) {
    if (reports.some((entry) => entry.startsWith("failed"))) throw new Error("The update failed.");
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  fs.rmSync(output, { recursive: true, force: true });
  run(process.execPath, ["scripts/write-runtime-config.mjs"], { RESONATE_DESKTOP_WEB_URL: origin });
  build(OLD, origin);
  build(NEW, origin);

  const app = install();
  const child = spawn(app, [], { stdio: "inherit", detached: true, env: { ...process.env, ...(windows ? {} : { APPIMAGE_EXTRACT_AND_RUN: "1" }) } });
  child.unref();
  await until(`version ${OLD}`, 60_000);
  await until(`version ${NEW}`, 120_000);
  if (windows) {
    const { status } = spawnSync("reg", ["query", "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "/s", "/f", "Resonate", "/d"]);
    if (status === 0) throw new Error("Resonate is installed for every user, so updates would need an administrator.");
  }
  console.log(`ok  ${OLD} installed ${NEW} and opened it`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
