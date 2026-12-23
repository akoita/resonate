const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, Menu, dialog, ipcMain, nativeImage, nativeTheme, screen, session, shell } = require("electron");
const { Connection } = require("./connection.cjs");
const { createIcon } = require("./icons.cjs");
const { buildMenuTemplate } = require("./menu.cjs");
const { isAllowedNavigation, loadDesktopConfig } = require("./runtime-config.cjs");
const { NOTHING_PLAYING, SystemControls, parseLaunch, parseNowPlaying, parseRecent } = require("./system-controls.cjs");
const { Updates, updateMethod } = require("./updates.cjs");
const {
  MINI_PLAYER_FRAME,
  MINI_PLAYER_SIZE,
  classifyWindowOpen,
  isOpenableExternally,
  isPermissionAllowed,
  isReachableStatus,
  miniPlayerPosition,
  windowSize,
} = require("./window-policy.cjs");

const config = loadDesktopConfig();
const isMac = process.platform === "darwin";
const START_PAGE = path.join(__dirname, "start", "start.html");
const START_URL = pathToFileURL(START_PAGE).href;
/** --r-canvas in the web app (web/src/styles/tokens.css) and start.css. */
const CANVAS = "#171717";
const TITLE_BAR_HEIGHT = 44;
/**
 * A thin strip that moves the window on pages without the app's top bar: the
 * offline page, an error page, or a web app from before it knew this shell.
 */
const DRAG_STRIP_CSS = `
  html:not([data-desktop])::before, html:not(:has(.app-topbar))::before {
    content: ""; position: fixed; inset: 0 0 auto; height: 14px;
    z-index: 2147483647; -webkit-app-region: drag;
  }`;
/** A load that was replaced by another one; not a failure. */
const ERR_ABORTED = -3;

let mainWindow = null;
let connection = null;
let miniPlayer = null;
let updates = null;
let controls = null;
/** The page has reported what is playing, so it also listens to commands. */
let pageReady = false;
/** What a shortcut asked for while the app was still starting. */
let pendingLaunch = null;
/** The Windows installer adds this when it opens the new version. */
let openedByUpdate = process.platform === "win32" && process.argv.includes("--updated");

function openExternalSafely(targetUrl) {
  if (isOpenableExternally(targetUrl)) shell.openExternal(targetUrl);
}

/** The app's top bar is the title bar; the system only draws its buttons. */
function titleBarOptions() {
  return {
    titleBarStyle: "hidden",
    titleBarOverlay: isMac
      ? { height: TITLE_BAR_HEIGHT }
      : { color: "#00000000", symbolColor: "#D4D4D4", height: TITLE_BAR_HEIGHT },
    ...(isMac ? { trafficLightPosition: { x: 14, y: 15 } } : {}),
  };
}

function baseWindowOptions() {
  return {
    ...windowSize(screen.getPrimaryDisplay().workArea),
    minWidth: 1024,
    minHeight: 640,
    title: "Resonate",
    backgroundColor: CANVAS,
    ...(process.platform === "linux" ? { icon: path.join(__dirname, "start", "icon.png") } : {}),
    ...titleBarOptions(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Media keys and menus start playback without a click in the page.
      autoplayPolicy: "no-user-gesture-required",
      preload: path.join(__dirname, "preload.cjs"),
    },
  };
}

function miniPlayerOptions() {
  const display = screen.getDisplayMatching(mainWindow?.getBounds() ?? { x: 0, y: 0, width: 1, height: 1 });
  return {
    name: "mini-player",
    windowStatePersistence: { bounds: true, displayMode: false },
    ...MINI_PLAYER_SIZE,
    minWidth: MINI_PLAYER_SIZE.width,
    minHeight: MINI_PLAYER_SIZE.height,
    ...miniPlayerPosition(display.workArea),
    title: "Resonate mini player",
    backgroundColor: CANVAS,
    frame: false,
    titleBarStyle: "default",
    titleBarOverlay: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    // Opened by minimising: it must not take the keyboard from the next app.
    show: !mainWindow?.isMinimized(),
  };
}

/** Same rules for every window, including the ones the web app opens. */
app.on("web-contents-created", (_created, contents) => {
  contents.setWindowOpenHandler(({ url, frameName }) => {
    const openerUrl = contents.getURL();
    switch (classifyWindowOpen({ url, frameName, openerUrl }, config)) {
      case "mini-player":
        return { action: "allow", overrideBrowserWindowOptions: miniPlayerOptions() };
      case "app-window":
        return { action: "allow", overrideBrowserWindowOptions: baseWindowOptions() };
      case "external":
        openExternalSafely(url);
        return { action: "deny" };
      default:
        return { action: "deny" };
    }
  });

  contents.on("did-create-window", (win, { frameName }) => {
    if (frameName !== MINI_PLAYER_FRAME) return;
    miniPlayer = win;
    if (mainWindow?.isMinimized()) win.showInactive();
    // The page that draws the mini player is gone after a reload.
    const closeWithPage = () => win.destroy();
    contents.once("did-navigate", closeWithPage);
    win.once("closed", () => {
      contents.off("did-navigate", closeWithPage);
      if (miniPlayer === win) miniPlayer = null;
    });
  });

  const keepInApp = (event) => {
    if (!event.isMainFrame || isAllowedNavigation(event.url, config)) return;
    event.preventDefault();
    openExternalSafely(event.url);
  };
  contents.on("will-navigate", keepInApp);
  // A server's redirect does not go through will-navigate.
  contents.on("will-redirect", keepInApp);
});

function sendToApp(channel, value) {
  if (!mainWindow) return;
  if (!isAllowedNavigation(mainWindow.webContents.getURL(), config)) return;
  mainWindow.webContents.send(channel, value);
}

function sendCommand(command) {
  sendToApp("resonate-desktop:command", command);
}

function openInApp(path) {
  showMainWindow();
  sendToApp("resonate-desktop:open", path);
}

/** Does what a shortcut asked for, once the page can. */
function runLaunch(launch) {
  if (!pageReady) {
    pendingLaunch = launch;
    if (!mainWindow) createMainWindow();
  } else if (launch.open) {
    openInApp(launch.open);
  } else {
    sendCommand(launch.command);
  }
}

function setNowPlaying(state) {
  pageReady = true;
  controls?.setNowPlaying(state);
  if (!pendingLaunch) return;
  // The page restores the last track a moment after it starts.
  if (pendingLaunch.command && pendingLaunch.command !== "mini-player" && !state.title) return;
  const launch = pendingLaunch;
  pendingLaunch = null;
  if (launch.command === "toggle-play" && state.playing) return;
  runLaunch(launch);
}

/** Only an installed app updates itself, not one started from source. */
function startUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require("electron-updater");
  updates = new Updates({
    updater: autoUpdater,
    method: updateMethod({ platform: process.platform, env: process.env }),
    openExternal: openExternalSafely,
    onState: (state) => sendToApp("resonate-desktop:update", state),
  });
  updates.start();
}

/** The window a menu item acts on: the mini player has no page of its own. */
function pageWindow() {
  const focused = BrowserWindow.getFocusedWindow();
  return focused && focused !== miniPlayer ? focused : mainWindow;
}

function showMainWindow() {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/**
 * After an update the installer opens the app. When the person is using another
 * app by then, Windows refuses it the focus and marks its taskbar icon red.
 */
function quietlyInFront(win) {
  openedByUpdate = false;
  setTimeout(() => {
    if (win.isDestroyed() || win.isFocused()) return;
    win.moveTop();
    win.flashFrame(false);
  }, 500);
}

function createMainWindow() {
  const win = new BrowserWindow({
    ...baseWindowOptions(),
    // The saved size and position. "main" holds the small first size of 0.1.0 previews.
    name: "main-window",
    windowStatePersistence: true,
    show: false,
  });
  mainWindow = win;
  controls?.attach(win);
  const { webContents } = win;
  let onStartScreen = true;

  win.once("ready-to-show", () => {
    win.show();
    if (openedByUpdate) quietlyInFront(win);
    if (config.openDevTools) webContents.openDevTools({ mode: "detach" });
  });

  const link = new Connection({
    fetch: (url, options) => webContents.session.fetch(url, options),
    // Failures arrive through did-fail-load; the promise only repeats them.
    loadApp: (url) => win.loadURL(url).catch(() => {}),
    showStart: () => {
      onStartScreen = true;
      return win.loadFile(START_PAGE).catch(() => {});
    },
    onState: (state) => {
      if (webContents.getURL() === START_URL) webContents.send("resonate-desktop:connection", state);
    },
  });
  connection = link;

  webContents.on("dom-ready", () => {
    void webContents.insertCSS(DRAG_STRIP_CSS).catch(() => {});
  });
  webContents.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
    if (isMainFrame && code !== ERR_ABORTED && isAllowedNavigation(url, config)) void link.lost(url);
  });
  webContents.on("did-navigate", (_event, url, status) => {
    pageReady = false;
    controls?.setNowPlaying(NOTHING_PLAYING);
    if (!isAllowedNavigation(url, config)) return;
    if (isReachableStatus(status)) {
      // Back must not lead to the start screen.
      if (onStartScreen) webContents.navigationHistory.clear();
      onStartScreen = false;
      link.loaded();
    } else {
      void link.lost(url);
    }
  });

  win.on("minimize", () => sendCommand("minimized"));
  // A window minimised while maximised comes back without "restore" everywhere.
  for (const event of ["restore", "maximize", "show", "focus"]) {
    win.on(event, () => {
      if (!win.isMinimized()) sendCommand("restored");
    });
  }

  win.on("closed", () => {
    link.stop();
    miniPlayer?.destroy();
    if (mainWindow === win) {
      mainWindow = null;
      connection = null;
      pageReady = false;
    }
  });

  void win.loadFile(START_PAGE).then(() => link.connect(config.webUrl)).catch(() => {});
  return win;
}

/** Answers only pages of the app (or the start screen), never another site. */
function handleFrom(isTrusted, channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event.senderFrame?.url ?? "")) {
      throw new Error(`${channel} is not available to this page`);
    }
    return handler(event, ...args);
  });
}

function registerIpc() {
  const fromApp = (url) => isAllowedNavigation(url, config);
  const fromStart = (url) => url === START_URL;

  handleFrom(fromApp, "resonate-desktop:get-runtime", () => ({
    platform: process.platform,
    version: app.getVersion(),
    webOrigin: config.webOrigin,
  }));

  handleFrom(fromApp, "resonate-desktop:select-audio-files", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "Audio",
          extensions: ["aif", "aiff", "flac", "m4a", "mp3", "ogg", "wav"],
        },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    return result.canceled ? [] : result.filePaths;
  });

  handleFrom(fromApp, "resonate-desktop:show-main-window", () => showMainWindow());
  // Another Resonate window has a player of its own; the system shows the main one.
  const fromMainWindow = (event) => event.sender === mainWindow?.webContents;
  handleFrom(fromApp, "resonate-desktop:now-playing", (event, value) => {
    if (fromMainWindow(event)) setNowPlaying(parseNowPlaying(value));
  });
  handleFrom(fromApp, "resonate-desktop:recent", (event, value) => {
    if (fromMainWindow(event)) controls?.setRecent(parseRecent(value, config.webOrigin));
  });
  handleFrom(fromApp, "resonate-desktop:update-state", () => updates?.state ?? null);
  handleFrom(fromApp, "resonate-desktop:install-update", () => updates?.install());
  handleFrom(fromStart, "resonate-desktop:connection-state", () => connection?.state ?? "connecting");
  handleFrom(fromStart, "resonate-desktop:retry", () => connection?.retryNow());
}

function configureSession(appSession) {
  appSession.setPermissionRequestHandler((_contents, _permission, callback, details) => {
    callback(isPermissionAllowed(details.requestingUrl, config));
  });
  appSession.setPermissionCheckHandler((_contents, _permission, requestingOrigin) =>
    isPermissionAllowed(requestingOrigin, config),
  );

  appSession.on("will-download", (event, item, contents) => {
    const defaultPath = path.join(app.getPath("downloads"), item.getFilename());
    const options = { defaultPath, buttonLabel: "Save" };
    const parent = contents && BrowserWindow.fromWebContents(contents);
    const savePath = parent
      ? dialog.showSaveDialogSync(parent, options)
      : dialog.showSaveDialogSync(options);

    if (!savePath) {
      item.cancel();
      return;
    }
    item.setSavePath(savePath);
  });
}

app.setName("Resonate");
if (process.platform === "win32") app.setAppUserModelId("app.resonate.desktop");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const launch = parseLaunch(argv, config.webOrigin);
    if (launch) runLaunch(launch);
    else showMainWindow();
  });

  app.whenReady().then(() => {
    configureSession(session.defaultSession);
    registerIpc();

    const history = () => pageWindow()?.webContents.navigationHistory;
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        buildMenuTemplate({
          isMac,
          devTools: config.openDevTools || !app.isPackaged,
          send: sendCommand,
          reload: () => pageWindow()?.webContents.reload(),
          goBack: () => history()?.goBack(),
          goForward: () => history()?.goForward(),
        }),
      ),
    );
    controls = new SystemControls({
      platform: process.platform,
      app,
      Menu,
      nativeTheme,
      icon: (shape, colors) => createIcon(nativeImage, shape, colors),
      // The portable .exe runs from a temporary copy of itself.
      program: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
      programArguments: app.isPackaged ? [] : [`"${app.getAppPath()}"`],
      send: sendCommand,
      open: openInApp,
    });
    controls.showDockMenu();
    pendingLaunch = parseLaunch(process.argv, config.webOrigin);

    createMainWindow();
    startUpdates();
    app.on("activate", showMainWindow);
  });
}

app.on("window-all-closed", () => {
  if (!isMac) app.quit();
});
