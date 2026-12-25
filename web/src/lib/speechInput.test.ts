import { describe, expect, it } from "vitest";
import { SPEECH_ERROR_KEYS, speechErrorOf, speechRecognitionOf, transcriptOf } from "./speechInput";
import { testTranslator } from "../i18n/testTranslator";

class FakeRecognition {}

describe("voice input for Ask the DJ (#2774)", () => {
  it("uses the browser's speech recognition, prefixed or not, and nothing else", () => {
    expect(speechRecognitionOf({ SpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    expect(speechRecognitionOf({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    // Unsupported browsers (Firefox today) and the server: no button.
    expect(speechRecognitionOf({})).toBeNull();
    expect(speechRecognitionOf({ SpeechRecognition: "nope" })).toBeNull();
    expect(speechRecognitionOf(undefined)).toBeNull();
  });

  it("joins what was heard into one line, capped to what the box takes", () => {
    const results = [
      Object.assign([{ transcript: "who is " }], { isFinal: true }),
      Object.assign([{ transcript: " this  track" }], { isFinal: false }),
    ];
    expect(transcriptOf({ results }, 200)).toBe("who is this track");
    expect(transcriptOf({ results }, 6)).toBe("who is");
    expect(transcriptOf({ results: [] }, 200)).toBe("");
    const unspaced = [Object.assign([{ transcript: "who is" }], { isFinal: true }), Object.assign([{ transcript: "this" }], { isFinal: true })];
    expect(transcriptOf({ results: unspaced }, 200)).toBe("who is this");
  });

  it("explains a blocked microphone, silence and other failures, and ignores a stop", () => {
    expect(speechErrorOf("not-allowed")).toBe("denied");
    expect(speechErrorOf("service-not-allowed")).toBe("denied");
    expect(speechErrorOf("no-speech")).toBe("no_speech");
    expect(speechErrorOf("network")).toBe("unavailable");
    expect(speechErrorOf("aborted")).toBeNull();
    expect(testTranslator("Dj")(SPEECH_ERROR_KEYS.denied)).toMatch(/type instead/);
  });
});
