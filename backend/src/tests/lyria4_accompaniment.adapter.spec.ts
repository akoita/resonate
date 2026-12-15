import { createHash } from "crypto";
import {
  buildSimulatedPcmWav,
  LYRIA4_MAX_OUTPUT_BYTES,
  SimulatedLyria4AccompanimentTransport,
  validateLyria4ReturnedAudio,
} from "../modules/remix/lyria4-accompaniment.adapter";

const INPUT_HASH = "a".repeat(64);

describe("lyria4-accompaniment.adapter (#2979)", () => {
  it("SimulatedLyria4AccompanimentTransport produces deterministic valid isolated WAV output with zero network calls", async () => {
    const transport = new SimulatedLyria4AccompanimentTransport();
    expect(transport.mode).toBe("simulated");

    const req = {
      jobId: "job-1",
      providerRequestId: "l4r-1",
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      promptHash: "b".repeat(64),
      prompt: "private prompt never logged",
    };

    const first = await transport.submitAccompaniment(req);
    const second = await transport.submitAccompaniment(req);

    expect(first.status).toBe("completed");
    expect(first.synthIdPresent).toBe(true);
    expect(first.isolationStatus).toBe("isolated_part");
    expect(first.mimeType).toBe("audio/wav");
    expect(first.audio).toBeInstanceOf(Buffer);
    expect(first.audio?.equals(second.audio!)).toBe(true);

    const validation = validateLyria4ReturnedAudio({
      audio: first.audio,
      mimeType: first.mimeType,
      requestedDurationSeconds: 16,
      inputHash: INPUT_HASH,
    });
    expect(validation).toMatchObject({
      valid: true,
      mimeType: "audio/wav",
      durationSeconds: 16,
    });
  });

  it("validateLyria4ReturnedAudio accepts valid FLAC and MP3 headers within duration bounds", () => {
    const flac = Buffer.concat([Buffer.from("fLaC"), Buffer.alloc(1024, 1)]);
    expect(
      validateLyria4ReturnedAudio({
        audio: flac,
        mimeType: "audio/flac",
        reportedDurationSeconds: 8,
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toMatchObject({ valid: true, mimeType: "audio/flac", durationSeconds: 8 });

    const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(1024, 2)]);
    expect(
      validateLyria4ReturnedAudio({
        audio: mp3,
        mimeType: "audio/mpeg",
        reportedDurationSeconds: 8,
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toMatchObject({ valid: true, mimeType: "audio/mpeg", durationSeconds: 8 });
  });

  it("rejects empty, oversized, bad-MIME, corrupt, silent, out-of-bounds, and echoed audio", () => {
    expect(
      validateLyria4ReturnedAudio({
        audio: Buffer.alloc(0),
        mimeType: "audio/wav",
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "empty_audio" });

    expect(
      validateLyria4ReturnedAudio({
        audio: Buffer.alloc(LYRIA4_MAX_OUTPUT_BYTES + 1, 1),
        mimeType: "audio/wav",
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "audio_exceeds_max_bytes" });

    const validWav = buildSimulatedPcmWav(8, INPUT_HASH);
    expect(
      validateLyria4ReturnedAudio({
        audio: validWav,
        mimeType: "text/plain",
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "unsupported_mime_type" });

    expect(
      validateLyria4ReturnedAudio({
        audio: Buffer.from("not-a-wav"),
        mimeType: "audio/wav",
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "invalid_wav_header" });

    const silentWav = buildSimulatedPcmWav(8, INPUT_HASH);
    silentWav.fill(0, 44);
    expect(
      validateLyria4ReturnedAudio({
        audio: silentWav,
        mimeType: "audio/wav",
        requestedDurationSeconds: 8,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "silent_audio" });

    expect(
      validateLyria4ReturnedAudio({
        audio: buildSimulatedPcmWav(1, INPUT_HASH),
        mimeType: "audio/wav",
        requestedDurationSeconds: 16,
        inputHash: INPUT_HASH,
      }),
    ).toEqual({ valid: false, reason: "duration_out_of_bounds" });

    const echoedHash = createHash("sha256").update(validWav).digest("hex");
    expect(
      validateLyria4ReturnedAudio({
        audio: validWav,
        mimeType: "audio/wav",
        requestedDurationSeconds: 8,
        inputHash: echoedHash,
      }),
    ).toEqual({ valid: false, reason: "output_matches_input_hash" });
  });
});
