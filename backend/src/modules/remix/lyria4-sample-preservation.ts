import { createHash } from "crypto";

export type ParsedPcm16Wav = {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  frameCount: number;
  samples: Int16Array;
};

export type SamplePreservationReport = {
  intact: boolean;
  checkedSamples: number;
  mismatchedSamples: number;
  firstMismatchSampleIndex: number | null;
  editStartFrame: number;
  editEndFrame: number;
  fadeFrames: number;
  sourceSha256: string;
  compositeSha256: string;
};

function clampInt16(value: number): number {
  if (value > 32767) return 32767;
  if (value < -32768) return -32768;
  return Math.round(value);
}

/**
 * Parses a 16-bit PCM RIFF/WAVE buffer into frame-aligned samples.
 */
export function parsePcm16Wav(buffer: Buffer): ParsedPcm16Wav {
  if (buffer.length < 44) {
    throw new Error("Invalid WAV buffer: smaller than 44-byte RIFF header");
  }
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("Invalid WAV buffer: missing RIFF/WAVE signature");
  }

  let offset = 12;
  let audioFormat: number | null = null;
  let channels: number | null = null;
  let sampleRate: number | null = null;
  let bitsPerSample: number | null = null;
  let dataStart: number | null = null;
  let dataSize: number | null = null;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(buffer.length, bodyStart + chunkSize);

    if (chunkId === "fmt " && chunkSize >= 16 && bodyEnd - bodyStart >= 16) {
      audioFormat = buffer.readUInt16LE(bodyStart);
      channels = buffer.readUInt16LE(bodyStart + 2);
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataStart = bodyStart;
      dataSize = Math.min(chunkSize, Math.max(0, buffer.length - bodyStart));
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (
    audioFormat !== 1 ||
    !channels ||
    channels <= 0 ||
    !sampleRate ||
    sampleRate <= 0 ||
    bitsPerSample !== 16 ||
    dataStart === null ||
    dataSize === null
  ) {
    throw new Error("Unsupported WAV format: requires 16-bit PCM WAVE");
  }

  const bytesPerFrame = channels * 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const sampleCount = frameCount * channels;
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    samples[i] = buffer.readInt16LE(dataStart + i * 2);
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    frameCount,
    samples,
  };
}

/**
 * Encodes 16-bit interleaved PCM samples into a canonical RIFF/WAVE buffer.
 */
export function encodePcm16Wav(
  samples: Int16Array,
  sampleRate: number,
  channels: number,
): Buffer {
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const out = Buffer.alloc(44 + dataSize);

  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(36 + dataSize, 4);
  out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(byteRate, 28);
  out.writeUInt16LE(blockAlign, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i += 1) {
    out.writeInt16LE(samples[i], 44 + i * 2);
  }
  return out;
}

/**
 * Deterministic simulated reference instrumental PCM WAV for verifying edit
 * isolation before mastering when no source stem PCM file is stored locally.
 */
export function buildReferenceFixturePcmWav(
  durationSeconds: number,
  seedHex: string,
  sampleRate = 16000,
  channels = 2,
): Buffer {
  const frameCount = Math.max(1, Math.round(Math.max(1, durationSeconds) * sampleRate));
  const samples = new Int16Array(frameCount * channels);
  const seedNum = Number.parseInt(seedHex.slice(0, 8) || "2616", 16) || 2616;
  const freqHz = 220 + (seedNum % 110);

  for (let frame = 0; frame < frameCount; frame += 1) {
    const t = frame / sampleRate;
    const sample = clampInt16(Math.sin(2 * Math.PI * freqHz * t) * 7000);
    for (let ch = 0; ch < channels; ch += 1) {
      samples[frame * channels + ch] = sample;
    }
  }
  return encodePcm16Wav(samples, sampleRate, channels);
}

/** Computes linear RMS amplitude over a frame window in `[0, 1]`. */
export function computeRmsLinear(
  samples: Int16Array,
  startFrame: number,
  endFrame: number,
  channels: number,
): number {
  const safeStart = Math.max(0, Math.min(Math.floor(samples.length / channels), startFrame));
  const safeEnd = Math.max(safeStart, Math.min(Math.floor(samples.length / channels), endFrame));
  const totalSamples = (safeEnd - safeStart) * channels;
  if (totalSamples <= 0) return 0;

  let sumSquares = 0;
  for (let i = safeStart * channels; i < safeEnd * channels; i += 1) {
    const normalized = samples[i] / 32768;
    sumSquares += normalized * normalized;
  }
  return Math.sqrt(sumSquares / totalSamples);
}

/**
 * Returns a clamped gain trim in dB so the candidate audition loudness matches
 * the untouched source segment's RMS level.
 */
export function computeLevelMatchGainDb(
  sourceSamples: Int16Array,
  candidateSamples: Int16Array,
  window: { startFrame: number; endFrame: number; channels: number },
  maxAbsDb = 12,
): number {
  const sourceRms = computeRmsLinear(
    sourceSamples,
    window.startFrame,
    window.endFrame,
    window.channels,
  );
  const candidateRms = computeRmsLinear(
    candidateSamples,
    0,
    Math.floor(candidateSamples.length / window.channels),
    window.channels,
  );
  if (sourceRms <= 1e-6 || candidateRms <= 1e-6) {
    return 0;
  }
  const rawDb = 20 * Math.log10(sourceRms / candidateRms);
  const clamped = Math.max(-maxAbsDb, Math.min(maxAbsDb, rawDb));
  return Math.round(clamped * 100) / 100;
}

function resolveEditWindowFrames(
  source: ParsedPcm16Wav,
  options: { startSeconds: number; durationSeconds: number; fadeSeconds?: number },
): { editStartFrame: number; editEndFrame: number; fadeFrames: number } {
  const editStartFrame = Math.max(
    0,
    Math.min(source.frameCount, Math.round(options.startSeconds * source.sampleRate)),
  );
  const editEndFrame = Math.max(
    editStartFrame,
    Math.min(
      source.frameCount,
      Math.round((options.startSeconds + options.durationSeconds) * source.sampleRate),
    ),
  );
  const requestedFadeFrames = Math.max(
    0,
    Math.round((options.fadeSeconds ?? 0.02) * source.sampleRate),
  );
  const maxHalfWindow = Math.floor((editEndFrame - editStartFrame) / 2);
  const fadeFrames = Math.min(requestedFadeFrames, maxHalfWindow);
  return { editStartFrame, editEndFrame, fadeFrames };
}

/**
 * Composites an isolated accompaniment part strictly inside `[startSeconds,
 * startSeconds + durationSeconds)` with linear fades inside the edit bounds,
 * leaving every sample outside the edit window bit-exact identical to `sourceBuffer`.
 */
export function compositeIsolatedAccompaniment(
  sourceBuffer: Buffer,
  partBuffer: Buffer,
  options: {
    startSeconds: number;
    durationSeconds: number;
    fadeSeconds?: number;
    partGainLinear?: number;
  },
): Buffer {
  const source = parsePcm16Wav(sourceBuffer);
  const part = parsePcm16Wav(partBuffer);
  if (part.sampleRate !== source.sampleRate) {
    throw new Error(
      `Sample rate mismatch (${part.sampleRate} vs ${source.sampleRate})`,
    );
  }

  const out = new Int16Array(source.samples);
  const { editStartFrame, editEndFrame, fadeFrames } = resolveEditWindowFrames(
    source,
    options,
  );
  const partGain =
    typeof options.partGainLinear === "number" && Number.isFinite(options.partGainLinear)
      ? Math.max(0, Math.min(4, options.partGainLinear))
      : 1;

  const editFrames = editEndFrame - editStartFrame;
  for (let relFrame = 0; relFrame < editFrames; relFrame += 1) {
    const srcFrame = editStartFrame + relFrame;
    if (relFrame >= part.frameCount) break;

    let env = 1;
    if (fadeFrames > 0) {
      if (relFrame < fadeFrames) {
        env = relFrame / fadeFrames;
      } else if (relFrame >= editFrames - fadeFrames) {
        env = Math.max(0, (editFrames - 1 - relFrame) / fadeFrames);
      }
    }

    for (let ch = 0; ch < source.channels; ch += 1) {
      const partCh = Math.min(ch, part.channels - 1);
      const srcVal = source.samples[srcFrame * source.channels + ch];
      const partVal = part.samples[relFrame * part.channels + partCh];
      out[srcFrame * source.channels + ch] = clampInt16(
        srcVal + partVal * partGain * env,
      );
    }
  }

  return encodePcm16Wav(out, source.sampleRate, source.channels);
}

/**
 * Verifies that every sample strictly outside `[editStart - fade, editEnd + fade)`
 * is bit-exact unchanged between the original source and composited output before
 * mastering.
 */
export function verifyUnchangedSamplesOutsideEditFades(
  sourceBuffer: Buffer,
  compositeBuffer: Buffer,
  options: {
    startSeconds: number;
    durationSeconds: number;
    fadeSeconds?: number;
  },
): SamplePreservationReport {
  const source = parsePcm16Wav(sourceBuffer);
  const composite = parsePcm16Wav(compositeBuffer);
  const sourceSha256 = createHash("sha256").update(sourceBuffer).digest("hex");
  const compositeSha256 = createHash("sha256")
    .update(compositeBuffer)
    .digest("hex");

  const { editStartFrame, editEndFrame, fadeFrames } = resolveEditWindowFrames(
    source,
    options,
  );

  if (
    source.sampleRate !== composite.sampleRate ||
    source.channels !== composite.channels ||
    source.frameCount !== composite.frameCount
  ) {
    return {
      intact: false,
      checkedSamples: source.samples.length,
      mismatchedSamples: Math.abs(
        source.samples.length - composite.samples.length,
      ) || 1,
      firstMismatchSampleIndex: 0,
      editStartFrame,
      editEndFrame,
      fadeFrames,
      sourceSha256,
      compositeSha256,
    };
  }

  const protectedStart = Math.max(0, editStartFrame - fadeFrames);
  const protectedEnd = Math.min(source.frameCount, editEndFrame + fadeFrames);

  let checkedSamples = 0;
  let mismatchedSamples = 0;
  let firstMismatchSampleIndex: number | null = null;

  for (let frame = 0; frame < source.frameCount; frame += 1) {
    if (frame >= protectedStart && frame < protectedEnd) {
      continue;
    }
    for (let ch = 0; ch < source.channels; ch += 1) {
      const idx = frame * source.channels + ch;
      checkedSamples += 1;
      if (source.samples[idx] !== composite.samples[idx]) {
        mismatchedSamples += 1;
        if (firstMismatchSampleIndex === null) {
          firstMismatchSampleIndex = idx;
        }
      }
    }
  }

  return {
    intact: mismatchedSamples === 0,
    checkedSamples,
    mismatchedSamples,
    firstMismatchSampleIndex,
    editStartFrame,
    editEndFrame,
    fadeFrames,
    sourceSha256,
    compositeSha256,
  };
}
