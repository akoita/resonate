/**
 * The desktop installers offered on /download. The files are the assets of a
 * GitHub pre-release published by the Desktop Preview workflow; the links
 * start the download directly, so nobody has to visit GitHub.
 *
 * After publishing a new preview, change the two values below.
 */
const PREVIEW_TAG = "desktop-preview-1";
const VERSION = "0.1.0";

const RELEASE_FILES = `https://github.com/akoita/resonate/releases/download/${PREVIEW_TAG}`;

export const DESKTOP_VERSION = VERSION;

export const DESKTOP_SYSTEMS = ["windows", "mac", "linux"] as const;
export type DesktopSystem = (typeof DESKTOP_SYSTEMS)[number];

export const DESKTOP_DOWNLOADS: Record<DesktopSystem, string> = {
  windows: `${RELEASE_FILES}/Resonate-${VERSION}-win-x64-setup.exe`,
  mac: `${RELEASE_FILES}/Resonate-${VERSION}-mac-arm64.dmg`,
  linux: `${RELEASE_FILES}/Resonate-${VERSION}-linux-x86_64.AppImage`,
};

/** Debian and Ubuntu's own format, offered beside the AppImage. */
export const LINUX_DEB_DOWNLOAD = `${RELEASE_FILES}/Resonate-${VERSION}-linux-amd64.deb`;

/**
 * The visitor's computer, or null on a phone, a tablet or anything unknown.
 * An iPad calls itself a Mac; its touch points tell them apart.
 */
export function detectDesktopSystem(userAgent: string, maxTouchPoints = 0): DesktopSystem | null {
  if (/Android|iPhone|iPad|iPod|CrOS|Mobile/i.test(userAgent)) return null;
  if (/Windows NT/i.test(userAgent)) return "windows";
  if (/Macintosh/i.test(userAgent)) return maxTouchPoints > 1 ? null : "mac";
  if (/Linux/i.test(userAgent)) return "linux";
  return null;
}
