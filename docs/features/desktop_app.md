# Desktop App

Status: `partial`

## Audience

- listeners who want Resonate as a native desktop music app
- artists uploading and managing releases from a desktop environment
- developers validating packaged app behavior before release

## Value

The desktop app reuses the existing `web/` experience inside a native shell,
giving Resonate a path to Windows, macOS, and Linux packaging without forking
product screens.

## Current Capability

- Root-level `desktop/` package using Electron and electron-builder
- local development against the existing Next.js app
- environment-driven shell URL configuration
- generated packaged runtime config for double-click QA builds
- tag-triggered and manually-triggered GitHub Actions release artifacts
- a Download page (`/download`, linked in the footer): one button for the
  visitor's own computer, the others one tap away, and what to do the first time
  the app opens. Files come straight from the newest preview; hidden with the
  `desktopApp` surface and inside the desktop app
- **Install app** in the web app's top bar on a computer, and in the menu on a
  phone or tablet, both leading to the Download page (#3117). A page can't ask
  whether the desktop app is installed, so the entry stays in browsers and is
  never shown inside the desktop app or the web app opened from a home screen.
  On a phone or tablet the Download page explains how to add Resonate to the
  home screen, with one button where the browser can do it itself
- updates: the app looks for a newer version when it starts and every four hours,
  and offers **Update**. It then downloads it, installs it and restarts
  (Windows installer, Linux AppImage). A Mac app, a portable `.exe` and a `.deb`
  can't replace themselves, so there the button downloads the new file
- the Windows installer asks nothing: it installs for the current user, so
  neither the install nor an update needs an administrator's permission. A copy
  of 0.1.7 or earlier installed "for anyone who uses this computer" still asks at
  every update; uninstalling it and installing again ends that
- About Resonate shows the installed app's version beside the web app's
- one surface: no system title bar or menu strip. The web app's top bar moves
  the window, holds Back and Forward, and leaves room for the system's own
  window buttons
- a start screen (English and French) that explains when Resonate can't be
  reached, retries by itself and offers Try again
- a mini player: a small window that stays on top of other apps, with the
  cover, play or pause, previous, next and seek
- outside the window (`desktop/src/system-controls.cjs`):
  - every system: the window's title is the song and its artist
  - Windows: previous, play or pause and next under the taskbar preview; on
    Windows 10 it also zooms in on the cover (or on the player bar's track on
    other pages); a play or pause badge on the icon; a right-click list with Play or pause, Next
    track, Mini player and "Jump back in", which opens and plays recent music.
    The list also works while the app is closed
  - macOS: the same in the Dock menu
  - Linux: the shortcuts, without recent music, on the `.deb`'s launcher
- Settings › Desktop app: open the mini player when the window is minimised
  during a song, and close it on return. Off by default
- opens at a size that fits the screen (up to 1920 x 1200), then remembers the
  size and position the person chose; opening the app twice shows the
  window that is already open
- menu and keyboard: Back, Forward, Reload, zoom, full screen, and Mini Player
  (Ctrl/Cmd+Shift+M)
- external navigation opens in the system browser
- downloads prompt for a save location
- narrow preload bridge for runtime detection and future native file picker
  adapters
- packaging scripts for Windows, macOS, and Linux targets

## How To Use

```bash
cd web && npm ci --legacy-peer-deps
cd ../desktop && npm ci
npm run dev
```

Build a local unpacked app:

```bash
cd desktop
npm run package:dir
```

Build an unpacked app that opens staging when double-clicked:

```bash
cd desktop
RESONATE_DESKTOP_WEB_URL=https://staging.resonate.pydes.xyz npm run package:dir
```

Build downloadable installers from GitHub Actions:

1. Open the `Desktop Release Artifacts` workflow.
2. Run it manually for `all`, `windows`, `macos`, or `linux`.
3. Provide `desktop_web_url` when the build should open a deployed environment.
4. Download the uploaded artifacts from the workflow run.

For testers, the `Desktop Preview` workflow then publishes those files as a
GitHub pre-release with direct downloads. See
[Publish A Desktop Preview](../operations/release_process.md#publish-a-desktop-preview).

The artifacts workflow also runs automatically when `v*` tags are pushed.
Tag builds require the `DESKTOP_WEB_URL` repository variable.

## Configuration

Desktop-specific environment variables:

- `RESONATE_DESKTOP_WEB_URL`
- `RESONATE_DESKTOP_START_WEB`
- `RESONATE_DESKTOP_ALLOWED_ORIGINS`
- `RESONATE_DESKTOP_DEVTOOLS`

Frontend API, wallet, chain, RPC, and x402 values still come from the existing
`web/` environment variables.

Packaging scripts write the desktop variables into ignored
`desktop/generated/runtime-config.json` before electron-builder runs. Runtime
environment variables still override the bundled config.

## The mini player in a browser

The web app offers the same mini player in browsers that have Document
Picture-in-Picture (Chrome and Edge on a computer). Elsewhere the button is not
shown. The page keeps the playback; the small window only draws the controls.

## Remaining

- hands-on QA on Windows and macOS (CI runs the smoke test on all three)
- code signing and notarization. Until then an update is only checked against
  the feed's SHA-512, and macOS can't update by itself
- passkey sign-in checks per system; email sign-in does not depend on them

## Known limits

- Windows 11 ignores the zoom, for every app (`ITaskbarList3::SetThumbnailClip`),
  and shows the whole window. Showing only the cover there needs native code
  (`DwmSetIconicThumbnail`), which Electron doesn't offer.
- Windows keeps a minimised window's last picture. When the track changes
  meanwhile, the Windows 10 preview goes back to that whole picture instead of zooming in
  on an old cover; the title, badge and buttons are always current.
- Shortcuts, tooltips and menus outside the page are in English.

## Verification

```bash
cd desktop
npm run lint
npm test
npm run test:smoke   # opens real windows; Linux without a screen: xvfb-run -a
npm run test:update  # updates a packaged app for real; Windows (CI) and Linux
npm run package:dir
```

Use the manual checklist in `docs/qa/desktop_app_checklist.md` for OS QA.

## Related

- [Desktop app architecture](../architecture/desktop_app.md)
- [Desktop app QA checklist](../qa/desktop_app_checklist.md)
- [Environment variables](../deployment/environment.md)
- [Issue #781](https://github.com/akoita/resonate/issues/781)
- `web/src/lib/desktopDownloads.ts`: the files the Download page offers
- `web/src/lib/appInstall.ts`: what to offer a visitor (desktop app, home screen, nothing)
- [Issue #3117](https://github.com/akoita/resonate/issues/3117): Install app in the top bar and the menu
- [Issue #3046](https://github.com/akoita/resonate/issues/3046): one surface, start screen, mini player
