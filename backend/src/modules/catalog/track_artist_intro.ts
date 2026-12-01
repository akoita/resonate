/**
 * Artist-recorded intros (#2795): the limits and checks for a short spoken
 * intro an artist records in their own voice for one track. Intros are never
 * synthetic or cloned (ADR-TE-8); the uploader confirms that in so many words,
 * and the wording version is stored with the intro.
 *
 * Pure: no database, no network, no process spawning.
 */

export const TRACK_INTRO_MIN_MS = 5_000;
export const TRACK_INTRO_MAX_MS = 20_000;
/** A recording stopped a moment late is still accepted. */
export const TRACK_INTRO_TOLERANCE_MS = 500;
/** Largest upload accepted, before transcoding. 20 s of WAV at 48 kHz stereo is ~3.8 MB. */
export const TRACK_INTRO_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Decoding stops here, so an hour-long file costs no more than this. */
export const TRACK_INTRO_DECODE_LIMIT_SECONDS = 25;
export const TRACK_INTRO_SAMPLE_RATE = 22_050;

/** What a browser recorder or a phone voice memo produces, plus the common audio files. */
export const TRACK_INTRO_UPLOAD_MIME_TYPES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
] as const;

/** The confirmation the artist ticks, versioned so a later wording change stays traceable. */
export const TRACK_INTRO_OWN_VOICE_ATTESTATION = "own-voice/v1";
export const TRACK_INTRO_OWN_VOICE_TEXT =
  "This is my own voice, recorded by me. It is not synthetic, generated or cloned.";

export const TRACK_INTRO_STATUSES = ["active", "removed"] as const;
export type TrackIntroStatus = (typeof TRACK_INTRO_STATUSES)[number];

/** The upload's declared type, without parameters ("audio/webm;codecs=opus" → "audio/webm"). */
export function baseMimeType(mimeType: string | null | undefined): string {
  return (mimeType ?? "").split(";")[0].trim().toLowerCase();
}

export function isAcceptedIntroMimeType(mimeType: string | null | undefined): boolean {
  return (TRACK_INTRO_UPLOAD_MIME_TYPES as readonly string[]).includes(baseMimeType(mimeType));
}

/** True only for the explicit confirmation a form or JSON body can carry. */
export function isOwnVoiceConfirmed(value: unknown): boolean {
  return value === true || value === "true";
}

export type TrackIntroDurationCheck = { ok: true; durationMs: number } | { ok: false; error: string };

/** Duration measured from the decoded audio (16-bit mono PCM at `sampleRate`). */
export function checkIntroDuration(pcmBytes: number, sampleRate = TRACK_INTRO_SAMPLE_RATE): TrackIntroDurationCheck {
  const durationMs = Math.floor((pcmBytes / 2 / sampleRate) * 1000);
  if (durationMs < TRACK_INTRO_MIN_MS) {
    return { ok: false, error: "The intro is too short. Record at least 5 seconds." };
  }
  if (durationMs > TRACK_INTRO_MAX_MS + TRACK_INTRO_TOLERANCE_MS) {
    return { ok: false, error: "The intro is too long. Keep it to 20 seconds." };
  }
  return { ok: true, durationMs: Math.min(durationMs, TRACK_INTRO_MAX_MS) };
}

/** Decode any accepted input to raw mono PCM; nothing else from the file survives. */
export function buildIntroDecodeArgs(inputPath: string, pcmPath: string): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-i", inputPath,
    "-t", String(TRACK_INTRO_DECODE_LIMIT_SECONDS),
    "-vn", "-sn", "-dn",
    "-ac", "1", "-ar", String(TRACK_INTRO_SAMPLE_RATE),
    "-f", "s16le", "-y", pcmPath,
  ];
}

/** Encode the PCM to MP3 at a level that sits with the music, capped at 20 s. */
export function buildIntroEncodeArgs(pcmPath: string, outputPath: string): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-f", "s16le", "-ar", String(TRACK_INTRO_SAMPLE_RATE), "-ac", "1",
    "-i", pcmPath,
    "-t", String(TRACK_INTRO_MAX_MS / 1000),
    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
    "-ar", "44100", "-ac", "1",
    "-c:a", "libmp3lame", "-b:a", "96k",
    "-map_metadata", "-1",
    "-y", outputPath,
  ];
}

/** What the people who manage the release see about a track's intro. */
export type OwnerTrackIntro = {
  status: TrackIntroStatus;
  durationMs: number;
  updatedAt: string;
};

export function ownerTrackIntroView(row: { status: string; durationMs: number; updatedAt: Date }): OwnerTrackIntro {
  return {
    status: row.status === "removed" ? "removed" : "active",
    durationMs: row.durationMs,
    updatedAt: row.updatedAt.toISOString(),
  };
}
