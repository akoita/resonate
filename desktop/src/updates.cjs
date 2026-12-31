/**
 * Installs new versions of this shell when the person asks (#781).
 *
 * The feed is the `desktop-latest` release (electron-builder.yml), baked into
 * the package; a page can ask to install an update but never choose one. The
 * downloaded file must match the feed's SHA-512.
 */
const FIRST_CHECK_MS = 10_000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

const LATEST_FILES = "https://github.com/akoita/resonate/releases/download/desktop-latest";

/**
 * How this copy gets a new version: "install" replaces it and restarts;
 * otherwise the address of the file to download. macOS only installs updates
 * of a signed app, and a portable .exe or a .deb can't replace itself.
 */
function updateMethod({ platform, env }) {
  if (platform === "darwin") return `${LATEST_FILES}/Resonate-mac-arm64.dmg`;
  if (platform === "win32") {
    return env.PORTABLE_EXECUTABLE_FILE ? `${LATEST_FILES}/Resonate-win-x64-portable.exe` : "install";
  }
  return env.APPIMAGE ? "install" : `${LATEST_FILES}/Resonate-linux-amd64.deb`;
}

/**
 * State: { status, version, method, percent }. Status goes from "none" to
 * "available", then "downloading" and "restarting", or "failed", from where
 * install() tries again.
 */
class Updates {
  constructor({ updater, method, openExternal, onState, schedule = setTimeout }) {
    this.updater = updater;
    this.method = method;
    this.openExternal = openExternal;
    this.onState = onState;
    this.schedule = schedule;
    this.state = { status: "none", version: null, method: method === "install" ? "install" : "download", percent: 0 };

    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    // The feed keeps no block maps, so a partial download could never work.
    updater.disableDifferentialDownload = true;
    updater.on("update-available", ({ version }) => {
      if (!this.busy()) this.set({ status: "available", version });
    });
    updater.on("download-progress", ({ percent }) => {
      const whole = Math.floor(percent);
      if (this.state.status === "downloading" && whole !== this.state.percent) this.set({ percent: whole });
    });
    updater.on("update-downloaded", () => {
      if (this.state.status !== "downloading") return;
      this.set({ status: "restarting", percent: 100 });
      // No installer window, and open the new version afterwards.
      updater.quitAndInstall(true, true);
    });
    // A failed check is silent: the next one may work. A failed install is not.
    updater.on("error", () => {
      if (this.busy()) this.set({ status: "failed", percent: 0 });
    });
  }

  busy() {
    return this.state.status === "downloading" || this.state.status === "restarting";
  }

  set(change) {
    this.state = { ...this.state, ...change };
    this.onState(this.state);
  }

  start() {
    const check = async () => {
      if (!this.busy()) await this.updater.checkForUpdates().catch(() => {});
      this.schedule(check, CHECK_EVERY_MS);
    };
    this.schedule(check, FIRST_CHECK_MS);
  }

  install() {
    if (this.state.status !== "available" && this.state.status !== "failed") return;
    if (this.method !== "install") {
      this.openExternal(this.method);
      return;
    }
    this.set({ status: "downloading", percent: 0 });
    // Failures also arrive through "error".
    this.updater.downloadUpdate().catch(() => {});
  }
}

module.exports = { FIRST_CHECK_MS, CHECK_EVERY_MS, Updates, updateMethod };
