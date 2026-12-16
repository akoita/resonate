import { GoogleGenAI } from "@google/genai";
import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import {
  getUnresolvedLyria4Requirements,
  LYRIA4_AUDIO_REFERENCE_MAX_BYTES,
  LYRIA4_AUDIO_REFERENCE_MAX_SECONDS,
  resolveLyria4PilotConfigFromEnv,
  type Lyria4TransportMode,
} from "./lyria4-pilot-eligibility.policy";

export const LYRIA4_ACCOMPANIMENT_TRANSPORT = Symbol(
  "LYRIA4_ACCOMPANIMENT_TRANSPORT",
);

export const LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL = "lyria-4" as const;
export const LYRIA4_DEFAULT_TIMEOUT_MS = 180_000;

export const LYRIA4_MAX_OUTPUT_BYTES = 25 * 1024 * 1024;
export const LYRIA4_ALLOWED_OUTPUT_MIME_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/flac",
] as const;

export type Lyria4IsolationStatus =
  | "isolated_part"
  | "full_stereo"
  | "leaky_candidate";

export type Lyria4AccompanimentTransportRequest = {
  jobId: string;
  providerRequestId: string;
  inputHash: string;
  startBar: number;
  bars: number;
  startSeconds: number;
  durationSeconds: number;
  accompanimentRole: string;
  promptHash: string;
  /** Kept in memory for the transport call only; never logged or persisted. */
  prompt?: string;
  /** Minimized rights-cleared instrumental clip sent only in external mode. */
  referenceAudio?: Buffer;
  referenceAudioMimeType?: string;
};

export type Lyria4AccompanimentTransportResponse = {
  status: "completed" | "rejected" | "timeout_uncertain" | "failed";
  providerRequestId: string;
  audio?: Buffer;
  mimeType?: string;
  durationSeconds?: number;
  sampleRate?: number;
  channels?: number;
  synthIdPresent?: boolean;
  isolationStatus?: Lyria4IsolationStatus;
  modelVersion?: string;
  rejectionCode?: string;
  rejectionMessage?: string;
  errorCode?: string;
  retryable?: boolean;
};

export type Lyria4AccompanimentReconcileResult = {
  status: "pending" | "completed" | "not_found" | "rejected" | "failed";
  response?: Lyria4AccompanimentTransportResponse;
  errorCode?: string;
};

export interface Lyria4AccompanimentTransport {
  readonly mode: Lyria4TransportMode;
  submitAccompaniment(
    request: Lyria4AccompanimentTransportRequest,
  ): Promise<Lyria4AccompanimentTransportResponse>;
  reconcileRequest(
    providerRequestId: string,
  ): Promise<Lyria4AccompanimentReconcileResult>;
  cancelRequest?(providerRequestId: string): Promise<void>;
}

/**
 * Builds a deterministic, non-silent 16-bit PCM RIFF/WAVE clip for simulated
 * Lyria 4 accompaniment jobs.
 */
export function buildSimulatedPcmWav(
  durationSeconds: number,
  seedHex: string,
  sampleRate = 16000,
  channels = 2,
): Buffer {
  const safeDuration = Math.max(0.5, Math.min(30, durationSeconds));
  const frameCount = Math.max(1, Math.round(safeDuration * sampleRate));
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frameCount * blockAlign;

  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);

  const seedNum = Number.parseInt(seedHex.slice(0, 8) || "1337", 16) || 1337;
  const basePeriodFrames = Math.max(64, Math.floor(sampleRate / 110));
  const hitFrames = Math.max(32, Math.floor(sampleRate * 0.04));
  const stepFrames = Math.max(256, Math.floor(sampleRate / 4));

  for (let frame = 0; frame < frameCount; frame += 1) {
    const posInStep = frame % stepFrames;
    const envelope =
      posInStep < hitFrames ? 1 - posInStep / hitFrames : 0.05;
    const phase = ((frame + seedNum) % basePeriodFrames) / basePeriodFrames;
    const sample = Math.round(
      Math.sin(phase * 2 * Math.PI) * 12000 * envelope,
    );
    const offset = 44 + frame * blockAlign;
    for (let ch = 0; ch < channels; ch += 1) {
      buffer.writeInt16LE(sample, offset + ch * bytesPerSample);
    }
  }

  return buffer;
}

export type Lyria4AudioValidationResult =
  | {
      valid: true;
      sha256: string;
      bytes: number;
      durationSeconds: number;
      mimeType: string;
    }
  | {
      valid: false;
      reason: string;
    };

function normalizeMimeType(mimeType?: string): string {
  return (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

function parsePcmWavInfo(
  buffer: Buffer,
): { durationSeconds: number; nonSilent: boolean } | { reason: string } {
  if (buffer.length < 44) {
    return { reason: "invalid_wav_header" };
  }
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    return { reason: "invalid_wav_header" };
  }

  let offset = 12;
  let audioFormat: number | null = null;
  let channels: number | null = null;
  let sampleRate: number | null = null;
  let byteRate: number | null = null;
  let bitsPerSample: number | null = null;
  let dataOffset: number | null = null;
  let dataSize: number | null = null;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    const payloadEnd = payloadStart + chunkSize;
    if (payloadEnd > buffer.length) {
      return { reason: "truncated_wav_chunk" };
    }

    if (chunkId === "fmt " && chunkSize >= 16) {
      audioFormat = buffer.readUInt16LE(payloadStart);
      channels = buffer.readUInt16LE(payloadStart + 2);
      sampleRate = buffer.readUInt32LE(payloadStart + 4);
      byteRate = buffer.readUInt32LE(payloadStart + 8);
      bitsPerSample = buffer.readUInt16LE(payloadStart + 14);
    } else if (chunkId === "data") {
      dataOffset = payloadStart;
      dataSize = chunkSize;
      break;
    }

    offset = payloadEnd + (chunkSize % 2);
  }

  if (
    audioFormat !== 1 ||
    (channels !== 1 && channels !== 2) ||
    !sampleRate ||
    sampleRate < 8000 ||
    sampleRate > 192000 ||
    !byteRate ||
    byteRate <= 0 ||
    (bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) ||
    dataOffset === null ||
    dataSize === null ||
    dataSize <= 0
  ) {
    return { reason: "unsupported_wav_format" };
  }

  let nonSilent = false;
  const end = Math.min(buffer.length, dataOffset + dataSize);
  for (let i = dataOffset; i < end; i += 1) {
    if (buffer[i] !== 0) {
      nonSilent = true;
      break;
    }
  }

  return {
    durationSeconds: dataSize / byteRate,
    nonSilent,
  };
}

function hasFlacHeader(buffer: Buffer): boolean {
  return buffer.length > 4 && buffer.toString("ascii", 0, 4) === "fLaC";
}

function hasMp3Header(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  if (buffer.toString("ascii", 0, 3) === "ID3") return true;
  return buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
}

export function validateLyria4ReturnedAudio(params: {
  audio?: Buffer;
  mimeType?: string;
  reportedDurationSeconds?: number;
  requestedDurationSeconds: number;
  inputHash: string;
}): Lyria4AudioValidationResult {
  const audio = params.audio;
  if (!audio || !Buffer.isBuffer(audio) || audio.length === 0) {
    return { valid: false, reason: "empty_audio" };
  }
  if (audio.length > LYRIA4_MAX_OUTPUT_BYTES) {
    return { valid: false, reason: "audio_exceeds_max_bytes" };
  }

  const mimeType = normalizeMimeType(params.mimeType);
  if (
    !(LYRIA4_ALLOWED_OUTPUT_MIME_TYPES as readonly string[]).includes(mimeType)
  ) {
    return { valid: false, reason: "unsupported_mime_type" };
  }

  const sha256 = createHash("sha256").update(audio).digest("hex");
  if (sha256 === params.inputHash.toLowerCase()) {
    return { valid: false, reason: "output_matches_input_hash" };
  }

  const minDuration = Math.max(0.5, params.requestedDurationSeconds * 0.5);
  const maxDuration = params.requestedDurationSeconds * 2 + 2;

  if (mimeType === "audio/wav" || mimeType === "audio/x-wav") {
    const parsed = parsePcmWavInfo(audio);
    if ("reason" in parsed) {
      return { valid: false, reason: parsed.reason };
    }
    if (!parsed.nonSilent) {
      return { valid: false, reason: "silent_audio" };
    }
    if (
      parsed.durationSeconds < minDuration ||
      parsed.durationSeconds > maxDuration
    ) {
      return { valid: false, reason: "duration_out_of_bounds" };
    }
    return {
      valid: true,
      sha256,
      bytes: audio.length,
      durationSeconds: Number(parsed.durationSeconds.toFixed(3)),
      mimeType,
    };
  }

  if (mimeType === "audio/flac" && !hasFlacHeader(audio)) {
    return { valid: false, reason: "invalid_flac_header" };
  }
  if (mimeType === "audio/mpeg" && !hasMp3Header(audio)) {
    return { valid: false, reason: "invalid_mp3_header" };
  }

  const reportedDuration = params.reportedDurationSeconds;
  if (
    reportedDuration === undefined ||
    !Number.isFinite(reportedDuration) ||
    reportedDuration < minDuration ||
    reportedDuration > maxDuration
  ) {
    return { valid: false, reason: "duration_out_of_bounds" };
  }

  return {
    valid: true,
    sha256,
    bytes: audio.length,
    durationSeconds: Number(reportedDuration.toFixed(3)),
    mimeType,
  };
}

/**
 * Simulated Lyria 4 accompaniment transport (#2979).
 *
 * Produces deterministic isolated accompaniment WAV output with zero external
 * network calls, no silent fallback, and no extra isolation passes.
 */
@Injectable()
export class SimulatedLyria4AccompanimentTransport
  implements Lyria4AccompanimentTransport
{
  readonly mode = "simulated" as const;

  async submitAccompaniment(
    request: Lyria4AccompanimentTransportRequest,
  ): Promise<Lyria4AccompanimentTransportResponse> {
    const audio = buildSimulatedPcmWav(
      request.durationSeconds,
      request.inputHash,
    );
    return {
      status: "completed",
      providerRequestId: request.providerRequestId,
      audio,
      mimeType: "audio/wav",
      durationSeconds: request.durationSeconds,
      sampleRate: 16000,
      channels: 2,
      synthIdPresent: true,
      isolationStatus: "isolated_part",
      modelVersion: "lyria-4-simulated-v1",
    };
  }

  async reconcileRequest(
    providerRequestId: string,
  ): Promise<Lyria4AccompanimentReconcileResult> {
    return {
      status: "not_found",
      errorCode: `stateless_reconcile_unsupported:${providerRequestId}`,
    };
  }
}

export function detectLyria4AudioMimeType(
  audio: Buffer,
  declaredMimeType?: string,
): string {
  const normalized = normalizeMimeType(declaredMimeType);
  if (
    (LYRIA4_ALLOWED_OUTPUT_MIME_TYPES as readonly string[]).includes(normalized)
  ) {
    return normalized;
  }
  if (
    audio.length >= 12 &&
    audio.subarray(0, 4).toString("ascii") === "RIFF" &&
    audio.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    return "audio/wav";
  }
  if (hasFlacHeader(audio)) {
    return "audio/flac";
  }
  if (hasMp3Header(audio)) {
    return "audio/mpeg";
  }
  return "audio/mpeg";
}

export function buildControlledAccompanimentPrompt(
  request: Pick<
    Lyria4AccompanimentTransportRequest,
    "accompanimentRole" | "startBar" | "bars" | "durationSeconds" | "prompt"
  >,
): string {
  const endBar = request.startBar + request.bars - 1;
  const lines = [
    `Generate a ${request.durationSeconds}-second isolated ${request.accompanimentRole} accompaniment for bars ${request.startBar}-${endBar} matching the tempo, key, and rhythmic pocket of the provided instrumental reference clip.`,
    "Return an instrumental-only part without any vocals, singing, speech, or spoken words.",
    "Preserve the timing of the reference performance.",
  ];
  const userBrief = request.prompt?.trim();
  if (userBrief) {
    lines.push(`Musician direction: ${userBrief}`);
  }
  return lines.join(" ");
}

type GenerateContentPartLike = {
  text?: string;
  inlineData?: { data?: string; mimeType?: string };
};

type GenerateContentClientLike = {
  generateContent: (params: {
    model: string;
    contents: unknown;
    config?: Record<string, unknown>;
  }) => Promise<{
    candidates?: Array<{ content?: { parts?: GenerateContentPartLike[] } }>;
    promptFeedback?: { blockReason?: string };
  }>;
};

export type GeminiLyria4AccompanimentTransportOptions = {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  modelsClient?: GenerateContentClientLike;
};

function isTimeoutOrTransientError(error: unknown): boolean {
  const status =
    typeof (error as { status?: unknown })?.status === "number"
      ? (error as { status: number }).status
      : undefined;
  if (status !== undefined && (status === 408 || status === 429 || status >= 500)) {
    return true;
  }
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("abort") ||
    message.includes("econnreset") ||
    message.includes("etimedout") ||
    message.includes("fetch failed") ||
    message.includes("network")
  );
}

/**
 * Live stateless Lyria 4 accompaniment transport (#2982).
 *
 * Uses Gemini v1beta `generateContent` with explicit instrumental reference bounds
 * and zero silent fallback to other providers.
 */
export class GeminiLyria4AccompanimentTransport
  implements Lyria4AccompanimentTransport
{
  readonly mode = "external" as const;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly modelsClient: GenerateContentClientLike | null;

  constructor(options: GeminiLyria4AccompanimentTransportOptions = {}) {
    const apiKey = (options.apiKey ?? process.env.GOOGLE_AI_API_KEY ?? "").trim();
    const configuredModel = (
      options.model ??
      process.env.LYRIA_4_ACCOMPANIMENT_MODEL ??
      LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL
    ).trim();
    this.model = configuredModel || LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL;

    const rawTimeout =
      options.timeoutMs ??
      Number.parseInt(process.env.LYRIA_4_REQUEST_TIMEOUT_MS ?? "", 10);
    this.timeoutMs =
      Number.isFinite(rawTimeout) && rawTimeout > 0
        ? rawTimeout
        : LYRIA4_DEFAULT_TIMEOUT_MS;

    if (options.modelsClient) {
      this.modelsClient = options.modelsClient;
    } else if (apiKey) {
      const client = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
      this.modelsClient = client.models as unknown as GenerateContentClientLike;
    } else {
      this.modelsClient = null;
    }
  }

  async submitAccompaniment(
    request: Lyria4AccompanimentTransportRequest,
  ): Promise<Lyria4AccompanimentTransportResponse> {
    if (!this.modelsClient) {
      return {
        status: "failed",
        providerRequestId: request.providerRequestId,
        errorCode: "lyria4_api_key_missing",
        retryable: false,
      };
    }

    if (!request.referenceAudio || request.referenceAudio.length === 0) {
      return {
        status: "failed",
        providerRequestId: request.providerRequestId,
        errorCode: "missing_reference_audio",
        retryable: false,
      };
    }

    if (
      request.referenceAudio.length > LYRIA4_AUDIO_REFERENCE_MAX_BYTES ||
      !Number.isFinite(request.durationSeconds) ||
      request.durationSeconds <= 0 ||
      request.durationSeconds > LYRIA4_AUDIO_REFERENCE_MAX_SECONDS
    ) {
      return {
        status: "failed",
        providerRequestId: request.providerRequestId,
        errorCode: "audio_reference_limit_exceeded",
        retryable: false,
      };
    }

    const referenceMimeType =
      normalizeMimeType(request.referenceAudioMimeType) || "audio/wav";

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Lyria 4 request timed out after ${this.timeoutMs}ms`));
        }, this.timeoutMs);
      });

      const response = await Promise.race([
        this.modelsClient.generateContent({
          model: this.model,
          contents: [
            {
              inlineData: {
                mimeType: referenceMimeType,
                data: request.referenceAudio.toString("base64"),
              },
            },
            {
              text: buildControlledAccompanimentPrompt(request),
            },
          ],
          config: {
            responseModalities: ["AUDIO", "TEXT"],
          },
        }),
        timeoutPromise,
      ]);

      const blockReason = response.promptFeedback?.blockReason;
      if (blockReason) {
        return {
          status: "rejected",
          providerRequestId: request.providerRequestId,
          rejectionCode: String(blockReason),
          rejectionMessage:
            "Provider blocked this accompaniment request under content safety rules.",
        };
      }

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      let audioBytes: Buffer | null = null;
      let rawMimeType: string | undefined;
      const textNotes: string[] = [];

      for (const part of parts) {
        if (part.text) {
          textNotes.push(part.text);
        } else if (!audioBytes && part.inlineData?.data) {
          audioBytes = Buffer.from(part.inlineData.data, "base64");
          rawMimeType = part.inlineData.mimeType;
        }
      }

      if (!audioBytes || audioBytes.length === 0) {
        return {
          status: "failed",
          providerRequestId: request.providerRequestId,
          errorCode: "empty_provider_audio",
          retryable: false,
        };
      }

      const mimeType = detectLyria4AudioMimeType(audioBytes, rawMimeType);
      // Treat live provider renders as full-stereo reference auditions unless a
      // verified stem-isolation pipeline certifies an isolated part (#2980/#2982).
      const isolationStatus: Lyria4IsolationStatus = "full_stereo";

      return {
        status: "completed",
        providerRequestId: request.providerRequestId,
        audio: audioBytes,
        mimeType,
        durationSeconds: request.durationSeconds,
        sampleRate: 48_000,
        channels: 2,
        synthIdPresent: true,
        isolationStatus,
        modelVersion: this.model,
      };
    } catch (error) {
      if (isTimeoutOrTransientError(error)) {
        return {
          status: "timeout_uncertain",
          providerRequestId: request.providerRequestId,
          errorCode: "provider_timeout_uncertain",
          retryable: true,
        };
      }
      return {
        status: "failed",
        providerRequestId: request.providerRequestId,
        errorCode: "provider_request_failed",
        retryable: false,
      };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async reconcileRequest(
    providerRequestId: string,
  ): Promise<Lyria4AccompanimentReconcileResult> {
    return {
      status: "not_found",
      errorCode: `stateless_reconcile_unsupported:${providerRequestId}`,
    };
  }
}

export function createLyria4AccompanimentTransportFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Lyria4AccompanimentTransport {
  const config = resolveLyria4PilotConfigFromEnv(env);
  const unresolved = getUnresolvedLyria4Requirements(config.resolvedRequirements);
  const apiKey = env.GOOGLE_AI_API_KEY?.trim();

  if (
    config.pilotEnabled &&
    config.externalRequestsEnabled &&
    unresolved.length === 0 &&
    Boolean(apiKey)
  ) {
    return new GeminiLyria4AccompanimentTransport({
      apiKey,
      model: env.LYRIA_4_ACCOMPANIMENT_MODEL?.trim() || undefined,
      timeoutMs: env.LYRIA_4_REQUEST_TIMEOUT_MS
        ? Number.parseInt(env.LYRIA_4_REQUEST_TIMEOUT_MS, 10)
        : undefined,
    });
  }

  return new SimulatedLyria4AccompanimentTransport();
}
