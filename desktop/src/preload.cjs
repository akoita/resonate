const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, listener) {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

if (window.location.protocol === "file:") {
  // The shell's own start screen (src/start/).
  contextBridge.exposeInMainWorld("resonateStart", {
    getState: () => ipcRenderer.invoke("resonate-desktop:connection-state"),
    onState: (listener) => subscribe("resonate-desktop:connection", listener),
    retry: () => ipcRenderer.invoke("resonate-desktop:retry"),
  });
} else {
  contextBridge.exposeInMainWorld("resonateDesktop", {
    // Read synchronously by the web app before its first paint.
    platform: process.platform,
    // What this shell can do, so the deployed web app and an older or newer
    // installed shell can meet.
    features: ["title-bar", "mini-player", "commands", "updates"],
    getRuntime: () => ipcRenderer.invoke("resonate-desktop:get-runtime"),
    selectAudioFiles: () =>
      ipcRenderer.invoke("resonate-desktop:select-audio-files"),
    showMainWindow: () => ipcRenderer.invoke("resonate-desktop:show-main-window"),
    onCommand: (listener) => subscribe("resonate-desktop:command", listener),
    getUpdate: () => ipcRenderer.invoke("resonate-desktop:update-state"),
    onUpdate: (listener) => subscribe("resonate-desktop:update", listener),
    installUpdate: () => ipcRenderer.invoke("resonate-desktop:install-update"),
  });
}
