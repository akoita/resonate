import { Logger } from "@nestjs/common";
import { execFile } from "child_process";
import { open, stat, truncate } from "fs/promises";
import { join } from "path";
import { promisify } from "util";
import { PERSONAL_UPLOAD_MAX_TRACK_SECONDS } from "./personal_upload.config";

const execFileAsync = promisify(execFile);

const BITRATE_KBPS = 192;
const PROBE_TIMEOUT_MS = 30_000;
const ENCODE_TIMEOUT_MS = 15 * 60_000;

/**
 * The only containers ffmpeg may open for a listener's file. Without this
 * list, a text playlist renamed to `.mp3` would be read as one, and could
 * point ffmpeg at local files or at other servers.
 */
const INPUT_FORMATS = "mp3,mov,aac,flac,wav,w64,aiff,ogg,asf";
const INPUT_GUARD = ["-protocol_whitelist", "file", "-format_whitelist", INPUT_FORMATS];

const AUDIO_CODECS = /^(mp3|aac|alac|flac|vorbis|opus|wmav1|wmav2|wmapro|wmalossless|pcm_[a-z0-9]+)$/;

export type UnplayableReason = "not_audio" | "unsupported" | "too_long";

/** The file itself is the problem: trying again would give the same answer. */
export class UnplayableFileError extends Error {
  constructor(readonly reason: UnplayableReason) {
    super(`personal upload refused: ${reason}`);
    this.name = "UnplayableFileError";
  }
}

export type PreparedAudio = {
  path: string;
  durationSeconds: number;
  bytes: number;
  /** How the copy sounds (`fingerprintAudio`); null when it could not be read. */
  fingerprint?: string | null;
};

type AudioProbe = { codec: string; channels: number; bitrate: number | null; seconds: number | null };

async function probeAudio(path: string): Promise<AudioProbe> {
  let stdout: string;
  try {
    ({ stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v", "error",
        ...INPUT_GUARD,
        "-select_streams", "a:0",
        "-show_entries", "stream=codec_name,channels,bit_rate:format=duration,bit_rate",
        "-of", "json",
        `file:${path}`,
      ],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
    ));
  } catch (err) {
    throw toFileError(err, "not_audio");
  }
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_name?: string; channels?: number; bit_rate?: string }>;
    format?: { duration?: string; bit_rate?: string };
  };
  const stream = parsed.streams?.[0];
  if (!stream?.codec_name) throw new UnplayableFileError("not_audio");
  const seconds = Number(parsed.format?.duration);
  const bitrate = Number(stream.bit_rate ?? parsed.format?.bit_rate);
  return {
    codec: stream.codec_name,
    channels: stream.channels ?? 2,
    bitrate: Number.isFinite(bitrate) && bitrate > 0 ? bitrate : null,
    seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
  };
}

/**
 * ffmpeg refusing the content is final; a missing program, a full disk or a
 * timeout is ours, and the sweep tries again.
 */
function toFileError(err: unknown, reason: UnplayableReason): Error {
  const failure = err as { code?: unknown; killed?: boolean; stderr?: string };
  const ranAndRefused = typeof failure.code === "number" && !failure.killed;
  if (ranAndRefused && !/No space left|Cannot allocate/i.test(failure.stderr ?? "")) {
    return new UnplayableFileError(reason);
  }
  return err instanceof Error ? err : new Error(String(err));
}

const SCAN_BYTES = 1024 * 1024;
/** Tag blocks ffmpeg would carry along as if they were sound when it copies an MP3. */
const EMBEDDED_TAG_MARKS = ["APETAGEX", "LYRICSBEGIN", "LYRICS200", "TAG+"];

/**
 * Cuts the common ID3v1 tag off the end of an MP3. Returns false when other
 * tag blocks are inside: encoding the file again is what removes those.
 */
async function removeEndTags(path: string): Promise<boolean> {
  const { size } = await stat(path);
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(SCAN_BYTES + 16);
    for (let at = 0; at < size; at += SCAN_BYTES) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, at);
      const block = buffer.subarray(0, bytesRead);
      if (EMBEDDED_TAG_MARKS.some((mark) => block.includes(mark, 0, "latin1"))) return false;
    }
    const tail = Buffer.alloc(3);
    if (size > 128) await file.read(tail, 0, 3, size - 128);
    if (tail.toString("latin1") !== "TAG") return true;
  } finally {
    await file.close();
  }
  await truncate(path, size - 128);
  return true;
}

/**
 * Turns whatever the listener sent into the copy their devices stream: one MP3
 * track with no tags and no pictures (both can hold personal details). An MP3
 * already at or under the streaming bitrate is repackaged without encoding it
 * a second time. The length is measured on the result, never taken from the
 * client or from the file's own claim.
 */
export async function preparePersonalAudio(inputPath: string, directory: string): Promise<PreparedAudio> {
  const source = await probeAudio(inputPath);
  if (!AUDIO_CODECS.test(source.codec)) throw new UnplayableFileError("unsupported");
  if (source.seconds !== null && source.seconds > PERSONAL_UPLOAD_MAX_TRACK_SECONDS + 1) {
    throw new UnplayableFileError("too_long");
  }

  const output = join(directory, "copy.mp3");
  const keepEncoding =
    source.codec === "mp3" &&
    source.bitrate !== null &&
    source.bitrate <= BITRATE_KBPS * 1000 + 500 &&
    (await removeEndTags(inputPath));
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-v", "error",
        "-nostdin",
        "-y",
        ...INPUT_GUARD,
        "-i", `file:${inputPath}`,
        "-map", "0:a:0",
        "-map_metadata", "-1",
        "-map_chapters", "-1",
        // A file whose header hides its real length still stops here.
        "-t", String(PERSONAL_UPLOAD_MAX_TRACK_SECONDS + 5),
        ...(keepEncoding
          ? ["-codec:a", "copy"]
          : ["-codec:a", "libmp3lame", "-b:a", `${BITRATE_KBPS}k`, ...(source.channels > 2 ? ["-ac", "2"] : [])]),
        "-f", "mp3",
        output,
      ],
      { timeout: ENCODE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
    );
  } catch (err) {
    throw toFileError(err, "not_audio");
  }

  const result = await probeAudio(output);
  if (result.seconds === null || result.seconds < 1) throw new UnplayableFileError("not_audio");
  if (result.seconds > PERSONAL_UPLOAD_MAX_TRACK_SECONDS + 1) throw new UnplayableFileError("too_long");
  return {
    path: output,
    durationSeconds: result.seconds,
    bytes: (await stat(output)).size,
    fingerprint: await fingerprintAudio(output),
  };
}

/** As much of a song as the catalog's own fingerprints cover (`fpcalc`'s default). */
const FINGERPRINT_SECONDS = 120;
const FINGERPRINT_TIMEOUT_MS = 60_000;

/**
 * The Chromaprint fingerprint of an MP3 copy, written like the catalog's
 * (`fpcalc -raw`: signed 32-bit values joined by commas) so the two compare
 * (#3180). ffmpeg computes it with the same library. Null when this ffmpeg
 * was built without it or the audio is too short: matching by sound is an
 * extra, never a reason to refuse a file.
 */
export async function fingerprintAudio(path: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffmpeg",
      [
        "-v", "error",
        "-nostdin",
        "-protocol_whitelist", "file,pipe",
        "-format_whitelist", "mp3",
        "-i", `file:${path}`,
        "-map", "0:a:0",
        "-t", String(FINGERPRINT_SECONDS),
        "-f", "chromaprint",
        "-fp_format", "raw",
        "pipe:1",
      ],
      { timeout: FINGERPRINT_TIMEOUT_MS, maxBuffer: 1024 * 1024, encoding: "buffer" },
    );
    const values: number[] = [];
    for (let at = 0; at + 4 <= stdout.length; at += 4) values.push(stdout.readInt32LE(at));
    return values.length > 0 ? values.join(",") : null;
  } catch (err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? "");
    if (!warnedNoChromaprint && /chromaprint/i.test(stderr) && /not (?:found|available)|unknown|unable to (?:find|choose)/i.test(stderr)) {
      warnedNoChromaprint = true;
      new Logger("PersonalUploadAudio").warn(
        "This ffmpeg has no Chromaprint output: listeners' own music is not matched by sound (names and recording codes still are).",
      );
    }
    return null;
  }
}

let warnedNoChromaprint = false;
