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

describe("controls outside the window", () => {
  const { EventEmitter } = require("node:events");
  const { drawIcon } = require("../src/icons.cjs");
  const { SystemControls, parseLaunch, parseNowPlaying, parseRecent } = require("../src/system-controls.cjs");
  const song = { title: "Taama", artist: "Mawa", playing: true, canPrevious: false, canNext: true, cover: { x: 10, y: 20, width: 300, height: 300 } };

  function setup({ platform = "win32", jumpList = () => "ok", removed = [] } = {}) {
    const log = [];
    const lists = [];
    const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColorsForSystemIntegratedUI: false });
    const win = Object.assign(new EventEmitter(), {
      webContents: { getTitle: () => "Home", getZoomFactor: () => 1.5 },
      setTitle: (title) => log.push(["title", title]),
      setThumbnailClip: (area) => log.push(["clip", area]),
      setOverlayIcon: (icon, text) => log.push(["badge", icon?.shape ?? null, text]),
      setThumbarButtons: (buttons) => log.push(["buttons", buttons]),
    });
    const sent = [];
    const controls = new SystemControls({
      platform,
      nativeTheme,
      app: {
        getJumpListSettings: () => ({ removedItems: removed }),
        setJumpList: (list) => { lists.push(list); return jumpList(list); },
        dock: { setMenu: (menu) => log.push(["dock", menu]) },
      },
      Menu: { buildFromTemplate: (template) => template },
      icon: (shape, colors) => ({ shape, ...colors }),
      program: "C:\\Resonate.exe",
      send: (command) => sent.push(command),
      open: (path) => sent.push(path),
    });
    controls.attach(win);
    controls.setNowPlaying(parseNowPlaying(undefined));
    win.emit("show");
    const last = (name) => log.findLast((entry) => entry[0] === name);
    return { controls, last, lists, log, nativeTheme, sent, win };
  }

  it("shows the song, its cover, its state and its buttons on Windows", () => {
    const { controls, last, log, nativeTheme, sent, win } = setup();
    controls.setNowPlaying(parseNowPlaying(song));
    assert.equal(last("title")[1], "Taama · Mawa");
    assert.deepEqual(last("clip")[1], { x: 15, y: 30, width: 450, height: 450 });
    assert.deepEqual(last("badge").slice(1), ["play", "Playing"]);
    const buttons = last("buttons")[1];
    assert.deepEqual(buttons.map((button) => [button.tooltip, button.flags[0]]), [["Previous", "disabled"], ["Pause", "enabled"], ["Next", "enabled"]]);
    buttons.forEach((button) => button.click());
    assert.deepEqual(sent, ["previous", "toggle-play", "next"]);

    const calls = log.length;
    controls.setNowPlaying(parseNowPlaying(song));
    assert.equal(log.length, calls, "the same report changes nothing");

    let prevented = false;
    win.emit("page-title-updated", { preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true, "a page's own title doesn't replace the song");

    const light = buttons[1].icon.color;
    nativeTheme.shouldUseDarkColorsForSystemIntegratedUI = true;
    nativeTheme.emit("updated");
    assert.notDeepEqual(last("buttons")[1][1].icon.color, light);
  });

  it("clears everything when nothing is loaded", () => {
    const { controls, last } = setup();
    assert.equal(last("buttons"), undefined, "Windows loses buttons that come too early");
    controls.setNowPlaying(parseNowPlaying(song));
    controls.setNowPlaying(parseNowPlaying({ title: "" }));
    assert.equal(last("title")[1], "Home");
    assert.deepEqual(last("clip")[1], { x: 0, y: 0, width: 0, height: 0 });
    assert.deepEqual(last("badge").slice(1), [null, ""]);
    assert.deepEqual(last("buttons")[1], []);
  });

  it("lists shortcuts and recent music, without what the person removed", () => {
    const recent = parseRecent([{ title: "Album", path: "/release/a b" }, { title: "Gone", path: "/release/c" }], APP);
    const { controls, lists } = setup({ removed: [{ args: "--resonate-open=/release/c" }] });
    controls.setRecent(recent);
    const [music, tasks] = lists[0];
    assert.deepEqual(music.items.map((item) => [item.title, item.args]), [["Album", "--resonate-open=/release/a%20b"]]);
    assert.deepEqual(tasks.items.map((item) => item.title), ["Play or pause", "Next track", "Mini player"]);
    for (const item of tasks.items) assert.ok(policy.COMMANDS.includes(parseLaunch([item.args], APP).command));
    assert.deepEqual(parseLaunch(["C:\\Resonate.exe", music.items[0].args], APP), { open: "/release/a%20b" });
  });

  it("keeps the shortcuts when Windows refuses recent items", () => {
    const { controls, lists } = setup({ jumpList: (list) => (list.length > 1 ? "customCategoryAccessDeniedError" : "ok") });
    controls.setRecent([{ title: "Album", path: "/release/a" }]);
    assert.deepEqual(lists.at(-1).map((category) => category.type), ["tasks"]);
  });

  it("puts the song and recent music in the macOS Dock menu", () => {
    const { controls, last, lists, sent } = setup({ platform: "darwin" });
    controls.setNowPlaying(parseNowPlaying(song));
    controls.setRecent([{ title: "Album", path: "/release/a" }]);
    const menu = last("dock")[1];
    assert.equal(menu[0].label, "Taama · Mawa");
    menu.at(-1).click();
    assert.deepEqual(sent, ["/release/a"]);
    assert.deepEqual([last("buttons"), last("badge"), last("clip"), lists.length], [undefined, undefined, undefined, 0]);
  });

  it("accepts only pages of the app and known commands from outside", () => {
    for (const path of ["https://evil.test/", "//evil.test/", "/\\evil.test/", "javascript:alert(1)", "", 4, null]) {
      assert.deepEqual(parseRecent([{ title: "x", path }], APP), [], String(path));
      assert.equal(parseLaunch([`--resonate-open=${path}`], APP), null, String(path));
    }
    assert.equal(parseLaunch(["--resonate-command=quit"], APP), null);
    assert.equal(parseLaunch(["resonate", "--no-sandbox"], APP), null);
    assert.equal(parseRecent([{ title: "x", path: '/a" --inspect="1' }], APP)[0].path.includes('"'), false);
  });

  it("reduces the page's report to what it can use", () => {
    const state = parseNowPlaying({ title: ` a\n${"b".repeat(500)}`, artist: 3, playing: "yes", cover: { x: NaN, y: 0, width: 1, height: 1 } });
    assert.equal(state.title.length, 200);
    assert.equal(state.title.includes("\n"), false);
    assert.deepEqual([state.artist, state.playing, state.cover], ["", false, null]);
    assert.equal(parseNowPlaying(undefined).title, "");
  });

  it("draws icons in the asked colour, clear outside the shape", () => {
    const size = 16;
    const pixel = (icon, x, y) => [...icon.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
    const play = drawIcon("play", { size, color: [1, 2, 3] });
    assert.deepEqual(pixel(play, 7, 8), [3, 2, 1, 255]);
    assert.deepEqual(pixel(play, 0, 0), [0, 0, 0, 0]);
    const badge = drawIcon("pause", { size, color: [255, 255, 255], disc: [9, 8, 7] });
    assert.deepEqual(pixel(badge, 1, 8), [7, 8, 9, 255]);
  });
});
