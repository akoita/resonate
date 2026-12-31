const { isReachableStatus, retryDelay } = require("./window-policy.cjs");

const PROBE_TIMEOUT_MS = 10_000;

/**
 * Gets the window from the start screen to the web app, and back to the start
 * screen when the app cannot be reached.
 *
 * The server is checked before each load, so a server that is down never puts
 * Chromium's own error page, or a gateway's, in the window.
 *
 * States shown on the start screen: "connecting" and "unreachable".
 */
class Connection {
  constructor({ fetch, loadApp, showStart, onState, setTimer = setTimeout, clearTimer = clearTimeout }) {
    Object.assign(this, { fetch, loadApp, showStart, onState, setTimer, clearTimer });
    this.state = "connecting";
    this.attempt = 0;
    this.timer = null;
    this.checking = false;
    this.stopped = false;
  }

  setState(state) {
    this.state = state;
    this.onState(state);
  }

  async check(targetUrl) {
    try {
      const response = await this.fetch(targetUrl, {
        method: "HEAD",
        cache: "no-store",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      return isReachableStatus(response.status);
    } catch {
      return false;
    }
  }

  /** Check now, then load the app or wait for the next try. */
  async connect(targetUrl) {
    this.targetUrl = targetUrl;
    if (this.checking || this.stopped) return;
    this.clearTimer(this.timer);
    this.timer = null;
    this.checking = true;
    this.setState("connecting");
    const reachable = await this.check(this.targetUrl);
    this.checking = false;
    if (this.stopped) return;
    if (reachable) {
      this.loadApp(this.targetUrl);
      return;
    }
    this.waitAndRetry();
  }

  waitAndRetry() {
    this.setState("unreachable");
    this.clearTimer(this.timer);
    this.timer = this.setTimer(() => void this.connect(this.targetUrl), retryDelay(this.attempt));
    this.attempt += 1;
  }

  /** The app's page arrived: the next problem starts from the shortest wait. */
  loaded() {
    this.attempt = 0;
  }

  /** A page load failed, or a gateway answered with a server error. */
  async lost(targetUrl) {
    if (this.stopped) return;
    this.targetUrl = targetUrl;
    await this.showStart();
    if (!this.stopped) this.waitAndRetry();
  }

  retryNow() {
    this.attempt = 0;
    void this.connect(this.targetUrl);
  }

  stop() {
    this.stopped = true;
    this.clearTimer(this.timer);
  }
}

module.exports = { Connection };
