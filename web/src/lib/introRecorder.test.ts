import { describe, expect, it } from "vitest";
import {
  checkIntroFile,
  formatIntroSeconds,
  introFilename,
  localBlobUrl,
  microphoneErrorMessage,
  pickRecorderMimeType,
} from "./introRecorder";

describe("intro recorder helpers (#2795)", () => {
  it("picks the first type the browser can record, or none", () => {
    const scope = (supported: string[], mic = true) => ({
      navigator: { mediaDevices: mic ? { getUserMedia: () => undefined } : {} },
      MediaRecorder: { isTypeSupported: (type: string) => supported.includes(type) },
    });
    expect(pickRecorderMimeType(scope(["audio/webm;codecs=opus", "audio/mp4"]))).toBe("audio/webm;codecs=opus");
    expect(pickRecorderMimeType(scope(["audio/mp4"]))).toBe("audio/mp4");
    expect(pickRecorderMimeType(scope([]))).toBeNull();
    expect(pickRecorderMimeType(scope(["audio/webm"], false))).toBeNull();
    expect(pickRecorderMimeType({})).toBeNull();
  });

  it("names the file after its type", () => {
    expect(introFilename("audio/webm;codecs=opus")).toBe("intro.webm");
    expect(introFilename("audio/mp4")).toBe("intro.m4a");
    expect(introFilename("audio/ogg")).toBe("intro.ogg");
    expect(introFilename("audio/mpeg")).toBe("intro.mp3");
  });

  it("checks a picked file's size and type", () => {
    expect(checkIntroFile({ size: 1000, type: "audio/mpeg" })).toBeNull();
    expect(checkIntroFile({ size: 1000, type: "" })).toBeNull();
    expect(checkIntroFile({ size: 6 * 1024 * 1024, type: "audio/wav" })).toMatch(/too large/);
    expect(checkIntroFile({ size: 1000, type: "video/mp4" })).toMatch(/audio file/);
  });

  it("formats seconds and explains microphone failures", () => {
    expect(formatIntroSeconds(8_400)).toBe("0:08");
    expect(formatIntroSeconds(20_000)).toBe("0:20");
    expect(microphoneErrorMessage({ name: "NotAllowedError" })).toMatch(/blocked/);
    expect(microphoneErrorMessage({ name: "NotFoundError" })).toMatch(/No microphone/);
    expect(microphoneErrorMessage(new Error("x"))).toMatch(/could not start/);
  });
});

describe("localBlobUrl", () => {
    it("keeps object URLs and drops any other scheme", () => {
        expect(localBlobUrl("blob:http://localhost:3001/abc")).toBe("blob:http://localhost:3001/abc");
        expect(localBlobUrl("javascript:alert(1)")).toBe("");
        expect(localBlobUrl("https://example.com/a.mp3")).toBe("");
    });
});
