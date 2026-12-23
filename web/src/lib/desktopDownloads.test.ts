import { describe, expect, it } from "vitest";
import { DESKTOP_DOWNLOADS, detectDesktopSystem, LINUX_DEB_DOWNLOAD } from "./desktopDownloads";

const UA = {
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0 Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15",
  linux: "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0",
  android: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/150.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
  chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/150.0.0.0 Safari/537.36",
};

describe("detectDesktopSystem", () => {
  it("recognises each kind of computer the app is built for", () => {
    expect(detectDesktopSystem(UA.windows)).toBe("windows");
    expect(detectDesktopSystem(UA.mac)).toBe("mac");
    expect(detectDesktopSystem(UA.linux)).toBe("linux");
  });

  it("offers no installer to phones, tablets and Chromebooks", () => {
    expect(detectDesktopSystem(UA.android)).toBeNull();
    expect(detectDesktopSystem(UA.iphone)).toBeNull();
    expect(detectDesktopSystem(UA.chromebook)).toBeNull();
    expect(detectDesktopSystem(UA.mac, 5)).toBeNull(); // An iPad asking for the desktop site.
    expect(detectDesktopSystem("")).toBeNull();
  });
});

describe("download links", () => {
  it("go straight to a file of the right kind", () => {
    expect(DESKTOP_DOWNLOADS.windows).toMatch(/-setup\.exe$/);
    expect(DESKTOP_DOWNLOADS.mac).toMatch(/\.dmg$/);
    expect(DESKTOP_DOWNLOADS.linux).toMatch(/\.AppImage$/);
    for (const url of [...Object.values(DESKTOP_DOWNLOADS), LINUX_DEB_DOWNLOAD]) {
      expect(url).toMatch(/^https:\/\/github\.com\/akoita\/resonate\/releases\/download\/desktop-latest\/Resonate-/);
    }
  });
});
