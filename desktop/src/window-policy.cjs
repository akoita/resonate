const { isAllowedNavigation } = require("./runtime-config.cjs");

/** The `window.open` name the web app uses for its mini player. */
const MINI_PLAYER_FRAME = "resonate-mini-player";
const MINI_PLAYER_SIZE = { width: 360, height: 120 };
const MINI_PLAYER_MARGIN = 24;

const RETRY_DELAYS_MS = [2_000, 3_000, 5_000, 10_000, 20_000, 30_000];

/** Playback actions that menus and system shortcuts may send to the web app. */
const COMMANDS = Object.freeze(["toggle-play", "next", "previous", "mini-player"]);

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function isOpenableExternally(targetUrl) {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(targetUrl).protocol);
  } catch {
    return false;
  }
}

/**
 * What to do with a `window.open` or a `target="_blank"` link:
 * the mini player, another Resonate window, the system browser, or nothing.
 */
function classifyWindowOpen({ url, frameName, openerUrl }, config) {
  if (frameName === MINI_PLAYER_FRAME) {
    const blank = url === "" || url === "about:blank";
    return blank && isAllowedNavigation(openerUrl, config) ? "mini-player" : "deny";
  }
  if (isAllowedNavigation(url, config)) return "app-window";
  return isOpenableExternally(url) ? "external" : "deny";
}

/** Only pages of the configured app may be granted a browser permission. */
function isPermissionAllowed(requestingUrl, config) {
  return isAllowedNavigation(requestingUrl, config);
}

/** The server is up when it answers anything but a server error. */
function isReachableStatus(status) {
  return status > 0 && status < 500;
}

function retryDelay(attempt) {
  return RETRY_DELAYS_MS[Math.min(Math.max(attempt, 0), RETRY_DELAYS_MS.length - 1)];
}

/** Bottom right corner of the screen's free area, clear of its edges. */
function miniPlayerPosition(workArea) {
  return {
    x: Math.round(workArea.x + workArea.width - MINI_PLAYER_SIZE.width - MINI_PLAYER_MARGIN),
    y: Math.round(workArea.y + workArea.height - MINI_PLAYER_SIZE.height - MINI_PLAYER_MARGIN),
  };
}

/**
 * The size of a new window: most of the screen's free area, so a large screen
 * shows more, and never more than the screen holds.
 */
function windowSize(workArea) {
  const fit = (free, min, max) => Math.min(free, max, Math.max(min, Math.round(free * 0.92)));
  return { width: fit(workArea.width, 1024, 1920), height: fit(workArea.height, 640, 1200) };
}

module.exports = {
  COMMANDS,
  MINI_PLAYER_FRAME,
  MINI_PLAYER_SIZE,
  classifyWindowOpen,
  isOpenableExternally,
  isPermissionAllowed,
  isReachableStatus,
  miniPlayerPosition,
  retryDelay,
  windowSize,
};
