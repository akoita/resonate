/**
 * Runs the real shell against a small local server and checks what a person
 * would meet: the start screen, a server that is down, recovery, the app page
 * with its bridge, the mini player window, and refused requests.
 *
 *   npm run test:smoke        (Linux without a screen: xvfb-run -a npm run test:smoke)
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow, Menu, shell } = require("electron");

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "resonate-desktop-smoke-"));
app.setPath("userData", profile);

/** What the shell hands to the system browser, instead of opening one here. */
const openedOutside = [];
shell.openExternal = async (url) => void openedOutside.push(url);

let serverStatus = 503;
const server = http.createServer((request, response) => {
  if (request.url === "/leave") {
    response.writeHead(302, { location: "https://elsewhere.invalid/" });
    response.end();
    return;
  }
  response.writeHead(serverStatus, { "content-type": "text/html" });
  response.end("<!doctype html><title>Resonate</title><body>app page</body>");
});

async function until(label, check, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => false);
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function checkMinimized(win, js) {
  await until("the page to hear about minimising", () => js(`heard.includes("minimized")`));
  await js(`window.mini = window.open("about:blank", "resonate-mini-player"); 0`);
  const mini = await until("the mini player beside a minimised window", () =>
    BrowserWindow.getAllWindows().find((other) => other !== win && other.isVisible()));
  assert.equal(win.isMinimized(), true);
  win.restore();
  await until("the page to hear about coming back", () => js(`heard.at(-1) === "restored"`));
  mini.close();
  await until("the mini player to close", () => BrowserWindow.getAllWindows().length === 1);
}

/** The taskbar, the right-click list and minimising, as far as the system lets a test see. */
async function checkSystemControls(win, js, origin) {
  const isWindows = process.platform === "win32";
  const answers = {};
  for (const name of ["setThumbarButtons", "setThumbnailClip", "setOverlayIcon"]) {
    const real = win[name]?.bind(win);
    win[name] = (...args) => void (answers[name] = { args, result: real?.(...args) });
  }
  const setJumpList = app.setJumpList?.bind(app);
  if (isWindows) app.setJumpList = (list) => (answers.setJumpList = setJumpList(list));

  await js(`window.heard = []; resonateDesktop.onCommand((c) => heard.push(c)); resonateDesktop.onOpen((p) => heard.push(p)); 0`);
  const report = (playing) =>
    js(`resonateDesktop.setNowPlaying({ title: "Taama", artist: "Mawa", playing: ${playing}, canPrevious: true, canNext: true, cover: { x: 100, y: 100, width: 300, height: 300 } })`);
  await report(true);
  assert.equal(win.getTitle(), "Taama · Mawa");
  await js(`document.title = "Another page"; 0`);
  await js(`resonateDesktop.setRecent([{ title: "An album", path: "/release/1" }, { title: "Elsewhere", path: "https://elsewhere.invalid" }])`);
  if (isWindows) {
    assert.equal(answers.setThumbarButtons.result, true);
    assert.ok(answers.setThumbarButtons.args[0].every((button) => !button.icon.isEmpty()));
    assert.ok(["ok", "customCategoryAccessDeniedError"].includes(answers.setJumpList), answers.setJumpList);
    answers.setThumbarButtons.args[0][1].click();
    await until("the taskbar button to reach the page", () => js(`heard.includes("toggle-play")`));
  } else {
    assert.equal(answers.setThumbarButtons, undefined);
  }
  assert.equal(win.getTitle(), "Taama · Mawa");

  app.emit("second-instance", {}, ["resonate", "--resonate-command=next"]);
  app.emit("second-instance", {}, ["resonate", "--resonate-open=/release/1"]);
  await until("a shortcut to reach the page", () => js(`heard.includes("next") && heard.includes("/release/1")`));

  win.minimize();
  // A Linux runner without a window manager can't minimise anything.
  const minimized = await until("the window to minimise", () => win.isMinimized(), 5_000).catch(() => false);
  if (minimized) await checkMinimized(win, js);
  else assert.equal(process.platform, "linux");

  await js(`resonateDesktop.setNowPlaying({ title: "" })`);
  assert.equal(win.getTitle(), "Another page");
  assert.equal(win.webContents.getURL(), `${origin}/`);
  console.log(`ok  the song and the system's controls work together${minimized ? ", also minimised" : ""}`);
}

async function run() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  process.env.RESONATE_DESKTOP_WEB_URL = origin;
  require("../src/main.cjs");

  const win = await until("the main window", () => BrowserWindow.getAllWindows()[0]);
  const js = (code) => win.webContents.executeJavaScript(code, true);

  await until("the unreachable message", () => js(`document.body.dataset.state === "unreachable"`));
  assert.match(await js(`document.getElementById("title").textContent`), /Resonate/);
  assert.equal(await js("typeof window.resonateDesktop"), "undefined");
  console.log("ok  a server that is down is explained");

  serverStatus = 200;
  await js(`document.getElementById("retry").click()`);
  await until("the app page", () => win.webContents.getURL() === `${origin}/` && js(`document.body.textContent === "app page"`));
  assert.equal(await js("resonateDesktop.platform"), process.platform);
  assert.equal((await js("resonateDesktop.getRuntime()")).webOrigin, origin);
  assert.equal(await js("typeof require"), "undefined");
  assert.equal(win.webContents.navigationHistory.canGoBack(), false);
  await until("a way to move the window on a page without the top bar", () =>
    js(`getComputedStyle(document.documentElement, "::before").getPropertyValue("-webkit-app-region") === "drag"`));
  console.log("ok  Try again opens the app, with the bridge and no way back to the start screen");

  await js(`window.mini = window.open("about:blank", "resonate-mini-player"); mini.document.body.textContent = "mini"; 0`);
  const mini = await until("the mini player", () => BrowserWindow.getAllWindows().find((other) => other !== win));
  await until("the mini player to stay on top", () => mini.isAlwaysOnTop());
  assert.deepEqual(mini.getSize(), [360, 120]);
  await js("mini.close()");
  await until("the mini player to close", () => BrowserWindow.getAllWindows().length === 1);
  console.log("ok  the mini player opens on top and closes");

  await checkSystemControls(win, js, origin);

  await js(`window.open("about:blank", "resonate-mini-player"); 0`);
  const second = await until("the mini player again", () => BrowserWindow.getAllWindows().find((other) => other !== win));
  second.focus();
  const menuItems = Menu.getApplicationMenu().items.flatMap((item) => item.submenu?.items ?? []);
  menuItems.find((item) => item.label === "Reload").click();
  await until("the mini player to go with its page", () => BrowserWindow.getAllWindows().length === 1);
  await until("the reloaded page", () => js(`document.body.textContent === "app page"`));
  console.log("ok  Reload reloads the app, and the mini player closes with its page");

  assert.equal(await js(`window.open("file:///", "x") === null`), true);
  assert.equal(await js(`window.open("https://elsewhere.invalid", "resonate-mini-player") === null`), true);
  assert.deepEqual(openedOutside, []);
  console.log("ok  other windows are refused");

  await js(`location.href = "/leave"; 0`);
  await until("the redirect to go to the system browser", () => openedOutside.length > 0);
  assert.deepEqual(openedOutside, ["https://elsewhere.invalid/"]);
  assert.equal(win.webContents.getURL(), `${origin}/`);
  assert.equal(await js("document.body.textContent"), "app page");
  console.log("ok  a redirect cannot take the window to another site");

  serverStatus = 502;
  win.webContents.reload();
  await until("the start screen again", () => js(`document.body.dataset.state === "unreachable"`));
  serverStatus = 200;
  await until("recovery without a click", () => win.webContents.getURL() === `${origin}/`);
  console.log("ok  the app comes back by itself");
}

app.whenReady().then(run).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
