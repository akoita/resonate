const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { Connection } = require("../src/connection.cjs");
const { buildMenuTemplate } = require("../src/menu.cjs");
const { loadDesktopConfig } = require("../src/runtime-config.cjs");
const policy = require("../src/window-policy.cjs");

const APP = "https://app.example.test";
const config = loadDesktopConfig({ RESONATE_DESKTOP_WEB_URL: APP }, {});

describe("windows the web app may open", () => {
  const classify = (url, frameName = "", openerUrl = `${APP}/library`) =>
    policy.classifyWindowOpen({ url, frameName, openerUrl }, config);

  it("opens the mini player only as an empty window of the app", () => {
    assert.equal(classify("about:blank", policy.MINI_PLAYER_FRAME), "mini-player");
    assert.equal(classify("", policy.MINI_PLAYER_FRAME), "mini-player");
    assert.equal(classify("https://evil.test", policy.MINI_PLAYER_FRAME), "deny");
    assert.equal(classify("about:blank", policy.MINI_PLAYER_FRAME, "https://evil.test"), "deny");
  });

  it("keeps the app inside and sends other sites to the system browser", () => {
    assert.equal(classify(`${APP}/help`), "app-window");
    assert.equal(classify("https://elsewhere.test"), "external");
    assert.equal(classify("mailto:a@b.test"), "external");
  });

  it("refuses local files, scripts and look-alike origins", () => {
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "about:blank", "not a url"]) {
      assert.equal(classify(url), "deny", url);
    }
    assert.equal(classify("https://app.example.test.evil.test"), "external");
  });
});

it("grants permissions to the app's origin only", () => {
  assert.equal(policy.isPermissionAllowed(`${APP}/player`, config), true);
  assert.equal(policy.isPermissionAllowed("https://evil.test/", config), false);
  assert.equal(policy.isPermissionAllowed("", config), false);
});

it("places the mini player inside the screen's free area", () => {
  assert.deepEqual(policy.miniPlayerPosition({ x: 0, y: 25, width: 1440, height: 800 }), { x: 1056, y: 681 });
  assert.deepEqual(policy.miniPlayerPosition({ x: -1920, y: 0, width: 1920, height: 1040 }), { x: -384, y: 896 });
});

it("opens a window that fits the screen and uses a large one", () => {
  assert.deepEqual(policy.windowSize({ width: 1920, height: 1040 }), { width: 1766, height: 957 });
  assert.deepEqual(policy.windowSize({ width: 3840, height: 2100 }), { width: 1920, height: 1200 });
  assert.deepEqual(policy.windowSize({ width: 1280, height: 680 }), { width: 1178, height: 640 });
  assert.deepEqual(policy.windowSize({ width: 960, height: 600 }), { width: 960, height: 600 });
});

describe("Connection", () => {
  function setup(answers) {
    const log = [];
    const timers = [];
    const link = new Connection({
      fetch: async () => {
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return { status: answer };
      },
      loadApp: (url) => log.push(`load ${url}`),
      showStart: async () => log.push("start"),
      onState: (state) => log.push(state),
      setTimer: (run, delay) => timers.push({ run, delay }),
      clearTimer: () => {},
    });
    return { link, log, timers };
  }

  it("loads the app once the server answers", async () => {
    const { link, log } = setup([200]);
    await link.connect(APP);
    assert.deepEqual(log, ["connecting", `load ${APP}`]);
  });

  it("explains a server that is down, waits longer each time, then recovers", async () => {
    const { link, log, timers } = setup([503, new Error("offline"), 200]);
    await link.connect(APP);
    assert.equal(link.state, "unreachable");
    await link.connect(APP);
    assert.deepEqual(timers.map((t) => t.delay), [2_000, 3_000]);
    await link.connect(APP);
    assert.equal(log.at(-1), `load ${APP}`);
  });

  it("returns to the start screen and to the same page when the app is lost", async () => {
    const { link, log } = setup([200]);
    await link.lost(`${APP}/library`);
    assert.deepEqual(log, ["start", "unreachable"]);
    await link.connect(link.targetUrl);
    assert.equal(log.at(-1), `load ${APP}/library`);
  });

  it("does nothing once its window is closed", async () => {
    const { link, log, timers } = setup([503]);
    link.stop();
    await link.connect(APP);
    await link.lost(APP);
    assert.deepEqual([log, timers], [[], []]);
  });
});

it("offers playback and history on every system, developer tools only when asked", () => {
  for (const isMac of [true, false]) {
    const sent = [];
    const template = buildMenuTemplate({ isMac, devTools: false, send: (c) => sent.push(c), goBack() {}, goForward() {} });
    const items = template.find((menu) => menu.label === "Playback").submenu.filter((item) => item.click);
    items.forEach((item) => item.click());
    assert.deepEqual(sent, ["toggle-play", "next", "previous", "mini-player"]);
    assert.ok(sent.every((command) => policy.COMMANDS.includes(command)));
    assert.equal(JSON.stringify(template).includes("toggleDevTools"), false);
    assert.equal(template[0].role === "appMenu", isMac);
  }
});

describe("Updates", () => {
  const { EventEmitter } = require("node:events");
  const { Updates, updateMethod } = require("../src/updates.cjs");

  function setup(method = "install") {
    const log = [];
    const updater = Object.assign(new EventEmitter(), {
      checkForUpdates: async () => log.push("check"),
      downloadUpdate: async () => log.push("download"),
      quitAndInstall: (silent, restart) => log.push(`install ${silent} ${restart}`),
    });
    const timers = [];
    const updates = new Updates({
      updater,
      method,
      openExternal: (url) => log.push(`open ${url}`),
      onState: (state) => log.push(state.status),
      schedule: (run, ms) => timers.push({ run, ms }),
    });
    return { log, updater, updates, timers };
  }

  it("installs and restarts only after the person asks", () => {
    const { log, updater, updates } = setup();
    assert.equal(updater.autoDownload, false);
    updates.install();
    assert.deepEqual(log, []);
    updater.emit("update-available", { version: "0.1.7" });
    assert.equal(updates.state.version, "0.1.7");
    updates.install();
    updates.install();
    updater.emit("update-downloaded");
    assert.deepEqual(log, ["available", "downloading", "download", "restarting", "install true true"]);
  });

  it("offers another try after a failed install, and stays quiet about a failed check", () => {
    const { log, updater, updates } = setup();
    updater.emit("error", new Error("offline"));
    assert.equal(updates.state.status, "none");
    updater.emit("update-available", { version: "0.1.7" });
    updates.install();
    updater.emit("error", new Error("checksum"));
    assert.equal(updates.state.status, "failed");
    updates.install();
    assert.equal(log.filter((entry) => entry === "download").length, 2);
  });

  it("opens the download where the app can't replace itself", () => {
    const url = updateMethod({ platform: "darwin", env: {} });
    const { log, updater, updates } = setup(url);
    updater.emit("update-available", { version: "0.1.7" });
    updates.install();
    assert.deepEqual(log, ["available", `open ${url}`]);
    assert.equal(updates.state.method, "download");
    assert.equal(updateMethod({ platform: "win32", env: {} }), "install");
    assert.match(updateMethod({ platform: "win32", env: { PORTABLE_EXECUTABLE_FILE: "x" } }), /portable\.exe$/);
    assert.equal(updateMethod({ platform: "linux", env: { APPIMAGE: "/a" } }), "install");
    assert.match(updateMethod({ platform: "linux", env: {} }), /\.deb$/);
  });

  it("keeps checking after a check fails", async () => {
    const { log, updater, updates, timers } = setup();
    updater.checkForUpdates = async () => { throw new Error("offline"); };
    updates.start();
    await timers[0].run();
    assert.equal(timers.length, 2);
    assert.deepEqual(log, []);
  });
});
