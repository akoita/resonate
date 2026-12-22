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
