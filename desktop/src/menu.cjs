/**
 * The application menu. macOS shows it at the top of the screen; Windows and
 * Linux have no visible menu bar (the app's top bar is the title bar), but the
 * keyboard shortcuts work everywhere.
 */
function playbackItems(send) {
  return [
    { label: "Play or Pause", click: () => send("toggle-play") },
    { label: "Next Track", click: () => send("next") },
    { label: "Previous Track", click: () => send("previous") },
  ];
}

function buildMenuTemplate({ isMac, devTools, send, reload, goBack, goForward }) {
  return [
    ...(isMac ? [{ role: "appMenu" }] : []),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Reload", accelerator: "CmdOrCtrl+R", click: reload },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(devTools ? [{ role: "toggleDevTools" }] : []),
      ],
    },
    {
      label: "Go",
      submenu: [
        { label: "Back", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: goBack },
        { label: "Forward", accelerator: isMac ? "Cmd+]" : "Alt+Right", click: goForward },
      ],
    },
    {
      label: "Playback",
      submenu: [
        ...playbackItems(send),
        { type: "separator" },
        { label: "Mini Player", accelerator: "CmdOrCtrl+Shift+M", click: () => send("mini-player") },
      ],
    },
    { role: "windowMenu" },
  ];
}

module.exports = { buildMenuTemplate, playbackItems };
