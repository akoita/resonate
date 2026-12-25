import { describe, expect, it } from "vitest";
import { appOfferFor, detectTouchDevice } from "./appInstall";

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

const base = { maxTouchPoints: 0, insideApp: false, canInstall: false };

describe("which app to offer a visitor (#3117)", () => {
  it("offers a computer the desktop app, even where the browser could install the web app", () => {
    expect(appOfferFor({ ...base, userAgent: WINDOWS })).toEqual({ kind: "desktop", system: "windows" });
    expect(appOfferFor({ ...base, userAgent: WINDOWS, canInstall: true })).toEqual({ kind: "desktop", system: "windows" });
    expect(appOfferFor({ ...base, userAgent: MAC })).toEqual({ kind: "desktop", system: "mac" });
  });

  it("offers a phone or tablet the home screen: one button where the browser can, steps elsewhere", () => {
    expect(appOfferFor({ ...base, userAgent: ANDROID, maxTouchPoints: 5, canInstall: true })).toEqual({ kind: "install" });
    expect(appOfferFor({ ...base, userAgent: ANDROID, maxTouchPoints: 5 })).toEqual({ kind: "homeScreen", device: "android" });
    expect(appOfferFor({ ...base, userAgent: IPHONE, maxTouchPoints: 5 })).toEqual({ kind: "homeScreen", device: "ios" });
  });

  it("reads an iPad, which calls itself a Mac, as a tablet", () => {
    expect(detectTouchDevice(MAC, 5)).toBe("ios");
    expect(detectTouchDevice(MAC, 0)).toBeNull();
    expect(appOfferFor({ ...base, userAgent: MAC, maxTouchPoints: 5 })).toEqual({ kind: "homeScreen", device: "ios" });
  });

  it("offers nothing inside the app, or to a device it doesn't know", () => {
    for (const userAgent of [WINDOWS, IPHONE, ANDROID]) {
      expect(appOfferFor({ ...base, userAgent, insideApp: true, canInstall: true })).toBeNull();
    }
    expect(appOfferFor({ ...base, userAgent: "SmartTV" })).toBeNull();
  });
});
