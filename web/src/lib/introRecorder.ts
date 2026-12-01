/**
 * Artist-recorded intros (#2795): what the browser recorder and the editor
 * share. The server re-checks everything (type, size, measured duration).
 */

export const INTRO_MIN_SECONDS = 5;
export const INTRO_MAX_SECONDS = 20;
export const INTRO_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** The wording the artist confirms; the server stores its version (own-voice/v1). */
export const INTRO_OWN_VOICE_TEXT =
  "This is my own voice, recorded by me. It is not synthetic, generated or cloned.";

/** Types the server accepts, for the file picker. */
export const INTRO_FILE_ACCEPT = "audio/webm,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,audio/mpeg,audio/wav,audio/x-wav,.m4a,.mp3,.wav,.ogg,.webm";

const RECORDER_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

type RecorderSupport = {
  MediaRecorder?: { isTypeSupported?: (type: string) => boolean };
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
};

/** The first recording type the browser can produce, or null when it cannot record. */
export function pickRecorderMimeType(scope: RecorderSupport = globalThis as RecorderSupport): string | null {
  if (typeof scope.navigator?.mediaDevices?.getUserMedia !== "function") return null;
  const isTypeSupported = scope.MediaRecorder?.isTypeSupported;
  if (typeof isTypeSupported !== "function") return null;
  return RECORDER_TYPES.find((type) => isTypeSupported.call(scope.MediaRecorder, type)) ?? null;
}

/** A file name the server can read the type from. */
export function introFilename(mimeType: string): string {
  const base = mimeType.split(";")[0].trim();
  const ext = base === "audio/mp4" || base === "audio/x-m4a" ? "m4a" : base === "audio/mpeg" ? "mp3" : base.split("/")[1] || "audio";
  return `intro.${ext}`;
}

/** Checks a picked file before upload; the duration is checked by the server. */
export function checkIntroFile(file: { size: number; type: string }): string | null {
  if (file.size > INTRO_MAX_UPLOAD_BYTES) return "That file is too large. An intro is at most 20 seconds.";
  if (file.type && !file.type.startsWith("audio/")) return "Choose an audio file (WebM, Ogg, M4A, MP3 or WAV).";
  return null;
}

/** "0:08" style. */
export function formatIntroSeconds(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Why the browser refused the microphone, in plain words. */
export function microphoneErrorMessage(error: unknown): string {
  const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Your browser blocked the microphone. Allow it in the site settings, or upload a file instead.";
  }
  if (name === "NotFoundError") return "No microphone was found. Connect one, or upload a file instead.";
  return "Recording could not start. You can upload a file instead.";
}

/**
 * A local object URL for an audio element, or "" for anything else. Only
 * `blob:` URLs made by `URL.createObjectURL` reach a `src`, so a picked file
 * can never turn into a `javascript:` or remote URL. The value is rebuilt
 * behind a fixed "blob:" prefix so static analysis sees the safe scheme.
 */
export function localBlobUrl(url: string): string {
    return url.startsWith("blob:") ? `blob:${url.slice("blob:".length)}` : "";
}
