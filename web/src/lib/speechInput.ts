/**
 * Optional voice input for "Ask the DJ" (#2774), on the browser's own speech recognition.
 *
 * Only where the browser has it (`SpeechRecognition`, or the prefixed `webkitSpeechRecognition`
 * in Chromium and Safari); everywhere else the microphone button is not shown. The browser
 * turns speech into text, which lands in the box for the listener to check and send: nothing
 * is sent automatically, and Resonate never receives audio. Depending on the browser, its maker's
 * speech service may do the recognition, which the permission wording says.
 */

/** The slice of the Web Speech API this feature uses. */
export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface SpeechResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type SpeechWindow = {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

/** The browser's speech recognition, or null where there is none. */
export function speechRecognitionOf(win: unknown = typeof window === "undefined" ? undefined : window): SpeechRecognitionConstructor | null {
  if (!win || typeof win !== "object") return null;
  const candidate = (win as SpeechWindow).SpeechRecognition ?? (win as SpeechWindow).webkitSpeechRecognition;
  return typeof candidate === "function" ? candidate : null;
}

/** Everything heard so far, final and interim, as one line no longer than `maxLength`. */
export function transcriptOf(event: SpeechResultEventLike, maxLength: number): string {
  const parts: string[] = [];
  for (let index = 0; index < event.results.length; index += 1) {
    parts.push(event.results[index]?.[0]?.transcript ?? "");
  }
  // Some engines start later results with a space and some do not.
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export type SpeechInputError = "denied" | "no_speech" | "unavailable";

/** Browser error codes, in the listener's terms. */
export function speechErrorOf(code: string): SpeechInputError | null {
  if (code === "aborted") return null;
  if (code === "not-allowed" || code === "service-not-allowed") return "denied";
  if (code === "no-speech") return "no_speech";
  return "unavailable";
}

export const SPEECH_ERROR_TEXT: Record<SpeechInputError, string> = {
  denied: "The microphone is blocked for this site. You can allow it in your browser's site settings, or type instead.",
  no_speech: "I didn't hear anything. Try again, or type instead.",
  unavailable: "Voice input isn't working in this browser right now. You can type instead.",
};
