# Desktop App QA Checklist

Issue: [#781](https://github.com/akoita/resonate/issues/781)

Run this checklist for each supported OS before publishing desktop artifacts.

## Common Setup

```bash
npm install -g npm@11.14.1
cd web && npm ci --legacy-peer-deps
cd ../desktop && npm ci
```

## Local Smoke

- `npm run dev` starts or connects to the web app.
- The app window opens at a desktop-sized layout.
- Home, Discover, Player, Library, Marketplace, Upload, Wallet, and AI DJ routes
  render without duplicated desktop-only screens.
- The window has no grey title bar; dragging the top bar moves it, and every
  button in the top bar still clicks.
- The system's window buttons never cover the app's own (also zoomed in, and
  in full screen).
- With the web app stopped, the start screen explains it and recovers alone
  once the web app is back.
- Mini player: opens from the player bar and Ctrl/Cmd+Shift+M, stays on top,
  plays, pauses, skips and seeks; music goes on when it closes.
- With Settings › Desktop app on, minimising during a song opens the mini
  player without taking the keyboard, and coming back closes it.
- Closing and reopening restores the window's size and position.
- External links open in the system browser.
- Downloads ask for a save location.
- File inputs open the native file picker.
- Drag/drop upload behavior matches the web app where supported.
- Audio continues playing when the window loses focus.
- Wallet/passkey flows behave the same as the current web app for the selected
  environment.

## Packaging Smoke

```bash
cd desktop
npm run lint
npm test
npm run test:smoke
npm run package:dir
```

Confirm `desktop/dist/` contains a runnable unpacked app.

## Windows

- `npm run dist:win` produces NSIS and portable artifacts.
- Installer launches, installs for the current user without a question or an
  administrator prompt, and can uninstall cleanly.
- An update installs without an administrator prompt, and the reopened app's
  taskbar icon isn't red.
- Portable artifact launches without installation.
- Taskbar, in the light and the dark Windows theme, open and minimised: the
  preview shows the song's name and three working buttons, and on Windows 10
  zooms in on the cover; the icon
  has a play or pause badge.
- Right-click on the icon: the shortcuts and "Jump back in" work with the app
  open and closed, and the list is empty after signing out.
- Windows SmartScreen/signing status is recorded for the release.

## macOS

- `npm run dist:mac` produces dmg/zip artifacts on a macOS runner or machine.
- App launches after quarantine/signing checks expected for the build type.
- The Dock menu shows the song, the playback controls and "Jump Back In".
- Notarization status is recorded for public release candidates.

## Linux

- `npm run dist:linux` produces AppImage and deb artifacts.
- AppImage launches on the target distro.
- deb installs and removes cleanly.

## Release Notes

Record:

- OS and version
- artifact filename and SHA256
- web origin used by `RESONATE_DESKTOP_WEB_URL`
- known limitations
- signing/notarization status
