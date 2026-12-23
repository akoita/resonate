const { playbackItems } = require("./menu.cjs");
const { COMMANDS } = require("./window-policy.cjs");

/**
 * What the system shows for Resonate outside its window: the taskbar preview,
 * the badge on the icon and the right-click list on Windows, the Dock menu on
 * macOS, and the window's title everywhere. The page reports what is playing.
 */

const MAX_TEXT = 200;
const MAX_RECENT = 6;
const COMMAND_ARGUMENT = "--resonate-command=";
const OPEN_ARGUMENT = "--resonate-open=";

const TOMATO = [255, 107, 74]; // --r-play in the web app: sound, and nothing else
const GREY = [115, 115, 115];
const WHITE = [255, 255, 255];
const BLACK = [23, 23, 23];

const NOTHING_PLAYING = Object.freeze({
  title: "", artist: "", playing: false, canPrevious: false, canNext: false, cover: null,
});

function cleanText(value) {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_TEXT);
}

function cleanArea(value) {
  const numbers = [value?.x, value?.y, value?.width, value?.height];
  if (!numbers.every((number) => Number.isFinite(number) && number >= 0 && number < 20_000)) return null;
  const [x, y, width, height] = numbers;
  return width >= 1 && height >= 1 ? { x, y, width, height } : null;
}

/** The page's report, reduced to what the shell uses. */
function parseNowPlaying(value) {
  const title = cleanText(value?.title);
  if (!title) return NOTHING_PLAYING;
  return {
    title,
    artist: cleanText(value.artist),
    playing: value.playing === true,
    canPrevious: value.canPrevious === true,
    canNext: value.canNext === true,
    cover: cleanArea(value.cover),
  };
}

/** A page of the app as an encoded path, or null for anything else. */
function appPath(value, webOrigin) {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 500) return null;
  try {
    const url = new URL(value, webOrigin);
    // Encoded, so it can't hold a space or a double quote that would split the
    // shortcut's command line.
    const path = url.pathname + url.search;
    return url.origin === webOrigin && !path.startsWith("//") ? path : null;
  } catch {
    return null;
  }
}

function parseRecent(value, webOrigin) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_RECENT)
    .map((item) => ({ title: cleanText(item?.title), path: appPath(item?.path, webOrigin) }))
    .filter((item) => item.title && item.path);
}

/** What a shortcut asked for when it started the program, or null. */
function parseLaunch(argv, webOrigin) {
  for (const argument of argv) {
    if (argument.startsWith(COMMAND_ARGUMENT)) {
      const command = argument.slice(COMMAND_ARGUMENT.length);
      return COMMANDS.includes(command) ? { command } : null;
    }
    if (argument.startsWith(OPEN_ARGUMENT)) {
      const open = appPath(argument.slice(OPEN_ARGUMENT.length), webOrigin);
      return open ? { open } : null;
    }
  }
  return null;
}

function buildJumpList({ recent, removed, program, programArguments }) {
  const task = (title, description, argument) => ({
    type: "task",
    title,
    description,
    program,
    args: [...programArguments, argument].join(" "),
    iconPath: program,
    iconIndex: 0,
  });
  // Windows refuses a list that brings back an item the person removed from it.
  const items = recent
    .map(({ title, path }) => task(title, `Play ${title}`, OPEN_ARGUMENT + path))
    .filter((item) => !removed.includes(item.args));
  const tasks = {
    type: "tasks",
    items: [
      task("Play or pause", "Play or pause the current track", `${COMMAND_ARGUMENT}toggle-play`),
      task("Next track", "Skip to the next track", `${COMMAND_ARGUMENT}next`),
      task("Mini player", "Open or close the mini player", `${COMMAND_ARGUMENT}mini-player`),
    ],
  };
  return items.length ? [{ type: "custom", name: "Jump back in", items }, tasks] : [tasks];
}

class SystemControls {
  constructor({ platform, app, Menu, nativeTheme, icon, program, programArguments = [], send, open }) {
    Object.assign(this, { platform, app, Menu, nativeTheme, icon, program, programArguments, send, open });
    this.win = null;
    this.state = NOTHING_PLAYING;
    this.recent = [];
    this.shown = {};
    this.onTaskbar = false;
    this.hasButtons = false;
    nativeTheme.on("updated", () => this.showButtons());
  }

  attach(win) {
    this.win = win;
    this.shown = {};
    this.onTaskbar = false;
    this.hasButtons = false;
    win.on("page-title-updated", (event) => {
      if (this.state.title) event.preventDefault();
    });
    // Buttons set before the window is on the taskbar are lost, and so are all later ones.
    win.once("show", () => {
      this.onTaskbar = true;
      this.showButtons();
    });
    win.on("closed", () => {
      if (this.win === win) this.win = null;
    });
  }

  setNowPlaying(state) {
    this.state = state;
    if (!this.win) return;
    const { title, artist } = state;
    this.once("title", [title, artist], () => {
      this.win.setTitle(title ? [title, artist].filter(Boolean).join(" · ") : this.win.webContents.getTitle() || "Resonate");
      this.showDockMenu();
    });
    if (this.platform !== "win32") return;
    this.once("preview", [state.cover], () => this.win.setThumbnailClip(this.previewArea()));
    this.once("badge", [Boolean(title), state.playing], () => this.showBadge());
    this.once("buttons", [Boolean(title), state.playing, state.canPrevious, state.canNext], () => this.showButtons());
  }

  /** `recent` is kept by Windows while the app is closed. */
  setRecent(recent) {
    this.recent = recent;
    this.once("recent", recent, () => {
      this.showDockMenu();
      if (this.platform === "win32") this.showJumpList();
    });
  }

  once(name, value, show) {
    const key = JSON.stringify(value);
    if (this.shown[name] === key) return;
    this.shown[name] = key;
    show();
  }

  /** An empty area means the whole window. */
  previewArea() {
    const { cover } = this.state;
    if (!cover) return { x: 0, y: 0, width: 0, height: 0 };
    const zoom = this.win.webContents.getZoomFactor();
    const scaled = Object.entries(cover).map(([side, value]) => [side, Math.round(value * zoom)]);
    return Object.fromEntries(scaled);
  }

  showBadge() {
    const { title, playing } = this.state;
    if (!title) {
      this.win.setOverlayIcon(null, "");
      return;
    }
    const badge = this.icon(playing ? "play" : "pause", { color: WHITE, disc: playing ? TOMATO : GREY });
    this.win.setOverlayIcon(badge, playing ? "Playing" : "Paused");
  }

  showButtons() {
    if (this.platform !== "win32" || !this.win || !this.onTaskbar) return;
    const { title, playing, canPrevious, canNext } = this.state;
    if (!title) {
      if (this.hasButtons) this.win.setThumbarButtons([]);
      return;
    }
    this.hasButtons = true;
    const color = this.nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? WHITE : BLACK;
    const button = (shape, tooltip, command, enabled = true) => ({
      icon: this.icon(shape, { color }),
      tooltip,
      // Electron 45 refuses the whole row when a button has the documented "enabled" flag.
      ...(enabled ? {} : { flags: ["disabled"] }),
      click: () => this.send(command),
    });
    this.win.setThumbarButtons([
      button("previous", "Previous", "previous", canPrevious),
      playing ? button("pause", "Pause", "toggle-play") : button("play", "Play", "toggle-play"),
      button("next", "Next", "next", canNext),
    ]);
  }

  showJumpList() {
    const removed = this.app.getJumpListSettings().removedItems.map((item) => item.args);
    const list = buildJumpList({ ...this, removed });
    // Someone can turn recent items off in Windows; the shortcuts still work then.
    if (this.app.setJumpList(list) !== "ok" && list.length > 1) this.app.setJumpList(list.slice(-1));
  }

  showDockMenu() {
    if (this.platform !== "darwin") return;
    const { title, artist } = this.state;
    const separator = { type: "separator" };
    this.app.dock?.setMenu(
      this.Menu.buildFromTemplate([
        ...(title ? [{ label: [title, artist].filter(Boolean).join(" · "), enabled: false }, separator] : []),
        ...playbackItems(this.send),
        { label: "Mini Player", click: () => this.send("mini-player") },
        ...(this.recent.length ? [separator, { label: "Jump Back In", enabled: false }] : []),
        ...this.recent.map(({ title: label, path }) => ({ label, click: () => this.open(path) })),
      ]),
    );
  }
}

module.exports = { NOTHING_PLAYING, SystemControls, buildJumpList, parseLaunch, parseNowPlaying, parseRecent };
