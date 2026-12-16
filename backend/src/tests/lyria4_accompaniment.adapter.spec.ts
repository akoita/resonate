import { createHash } from "crypto";
import {
  buildControlledAccompanimentPrompt,
  buildSimulatedPcmWav,
  createLyria4AccompanimentTransportFromEnv,
  GeminiLyria4AccompanimentTransport,
  LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL,
  LYRIA4_MAX_OUTPUT_BYTES,
  SimulatedLyria4AccompanimentTransport,
  validateLyria4ReturnedAudio,
} from "../modules/remix/lyria4-accompaniment.adapter";
import {
  LYRIA4_AUDIO_REFERENCE_MAX_BYTES,
  LYRIA4_AUDIO_REFERENCE_MAX_SECONDS,
  LYRIA4_PROVIDER_REQUIREMENTS,
} from "../modules/remix/lyria4-pilot-eligibility.policy";

const INPUT_HASH = "a".repeat(64);

function makeBaseRequest(overrides: Partial<{
  durationSeconds: number;
  referenceAudio: Buffer;
  referenceAudioMimeType: string;
}> = {}) {
  return {
    jobId: "job-1",
    providerRequestId: "l4r-1",
    inputHash: INPUT_HASH,
    startBar: 1,
    bars: 8,
    startSeconds: 0,
    durationSeconds: overrides.durationSeconds ?? 16,
    accompanimentRole: "percussion",
    promptHash: "b".repeat(64),
    prompt: "sparse brushed percussion",
    referenceAudio:
      "referenceAudio" in overrides
        ? overrides.referenceAudio
        : buildSimulatedPcmWav(16, INPUT_HASH),
    referenceAudioMimeType: overrides.referenceAudioMimeType ?? "audio/wav",
  };
}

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

  describe("createLyria4AccompanimentTransportFromEnv (#2982)", () => {
    it("defaults to SimulatedLyria4AccompanimentTransport when flags or requirements are off", () => {
      expect(createLyria4AccompanimentTransportFromEnv({}).mode).toBe("simulated");

      expect(
        createLyria4AccompanimentTransportFromEnv({
          LYRIA_4_PILOT_ENABLED: "true",
          LYRIA_4_EXTERNAL_REQUESTS_ENABLED: "true",
          GOOGLE_AI_API_KEY: "test-key",
        }).mode,
      ).toBe("simulated");

      const partialRequirements = LYRIA4_PROVIDER_REQUIREMENTS.slice(0, 5).join(",");
      expect(
        createLyria4AccompanimentTransportFromEnv({
          LYRIA_4_PILOT_ENABLED: "true",
          LYRIA_4_EXTERNAL_REQUESTS_ENABLED: "true",
          LYRIA_4_RESOLVED_REQUIREMENTS: partialRequirements,
          GOOGLE_AI_API_KEY: "test-key",
        }).mode,
      ).toBe("simulated");

      expect(
        createLyria4AccompanimentTransportFromEnv({
          LYRIA_4_PILOT_ENABLED: "true",
          LYRIA_4_EXTERNAL_REQUESTS_ENABLED: "true",
          LYRIA_4_RESOLVED_REQUIREMENTS: LYRIA4_PROVIDER_REQUIREMENTS.join(","),
        }).mode,
      ).toBe("simulated");
    });

    it("selects GeminiLyria4AccompanimentTransport only when pilot, external transfers, all 6 requirements, and GOOGLE_AI_API_KEY are active", () => {
      const transport = createLyria4AccompanimentTransportFromEnv({
        LYRIA_4_PILOT_ENABLED: "true",
        LYRIA_4_EXTERNAL_REQUESTS_ENABLED: "true",
        LYRIA_4_RESOLVED_REQUIREMENTS: LYRIA4_PROVIDER_REQUIREMENTS.join(","),
        GOOGLE_AI_API_KEY: "test-key",
      });

      expect(transport).toBeInstanceOf(GeminiLyria4AccompanimentTransport);
      expect(transport.mode).toBe("external");
    });
  });

  describe("GeminiLyria4AccompanimentTransport (#2982)", () => {
    it("fails closed before calling Gemini when API key, reference audio, or bounds fail", async () => {
      const generateContent = jest.fn();

      const missingKeyTransport = new GeminiLyria4AccompanimentTransport({
        apiKey: "",
      });
      const noKeyRes = await missingKeyTransport.submitAccompaniment(makeBaseRequest());
      expect(noKeyRes).toMatchObject({
        status: "failed",
        errorCode: "lyria4_api_key_missing",
        retryable: false,
      });

      const transport = new GeminiLyria4AccompanimentTransport({
        apiKey: "test-key",
        modelsClient: { generateContent },
      });

      const missingRef = await transport.submitAccompaniment(
        makeBaseRequest({ referenceAudio: undefined }),
      );
      expect(missingRef).toMatchObject({
        status: "failed",
        errorCode: "missing_reference_audio",
        retryable: false,
      });

      const oversizedRef = await transport.submitAccompaniment(
        makeBaseRequest({
          referenceAudio: Buffer.alloc(LYRIA4_AUDIO_REFERENCE_MAX_BYTES + 1, 1),
        }),
      );
      expect(oversizedRef).toMatchObject({
        status: "failed",
        errorCode: "audio_reference_limit_exceeded",
        retryable: false,
      });

      const longDuration = await transport.submitAccompaniment(
        makeBaseRequest({
          durationSeconds: LYRIA4_AUDIO_REFERENCE_MAX_SECONDS + 1,
        }),
      );
      expect(longDuration).toMatchObject({
        status: "failed",
        errorCode: "audio_reference_limit_exceeded",
        retryable: false,
      });

      expect(generateContent).not.toHaveBeenCalled();
    });

    it("submits minimized inline reference audio + controlled prompt and marks output full_stereo for separate audition", async () => {
      const returnedWav = buildSimulatedPcmWav(16, "c".repeat(64), 48_000, 2);
      const generateContent = jest.fn().mockResolvedValue({
        candidates: [
          {
            content: {
              parts: [
                { text: "[Bars 1-8] Brushed percussion accompaniment" },
                {
                  inlineData: {
                    mimeType: "audio/wav",
                    data: returnedWav.toString("base64"),
                  },
                },
              ],
            },
          },
        ],
      });

      const req = makeBaseRequest();
      const transport = new GeminiLyria4AccompanimentTransport({
        apiKey: "test-key",
        modelsClient: { generateContent },
      });

      const res = await transport.submitAccompaniment(req);

      expect(generateContent).toHaveBeenCalledWith({
        model: LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL,
        contents: [
          {
            inlineData: {
              mimeType: "audio/wav",
              data: req.referenceAudio!.toString("base64"),
            },
          },
          {
            text: buildControlledAccompanimentPrompt(req),
          },
        ],
        config: {
          responseModalities: ["AUDIO", "TEXT"],
        },
      });
      expect(res).toMatchObject({
        status: "completed",
        providerRequestId: "l4r-1",
        mimeType: "audio/wav",
        durationSeconds: 16,
        sampleRate: 48_000,
        channels: 2,
        synthIdPresent: true,
        isolationStatus: "full_stereo",
        modelVersion: LYRIA4_DEFAULT_ACCOMPANIMENT_MODEL,
      });
      expect(res.audio?.equals(returnedWav)).toBe(true);
    });

    it("returns rejected on safety blocks, timeout_uncertain on timeouts/5xx, failed on 4xx, and not_found on reconcile", async () => {
      const blockedClient = {
        generateContent: jest.fn().mockResolvedValue({
          promptFeedback: { blockReason: "SAFETY" },
        }),
      };
      const blocked = await new GeminiLyria4AccompanimentTransport({
        apiKey: "k",
        modelsClient: blockedClient,
      }).submitAccompaniment(makeBaseRequest());
      expect(blocked).toMatchObject({
        status: "rejected",
        rejectionCode: "SAFETY",
      });

      const timeoutClient = {
        generateContent: jest.fn().mockImplementation(
          () => new Promise(() => undefined),
        ),
      };
      const timedOut = await new GeminiLyria4AccompanimentTransport({
        apiKey: "k",
        timeoutMs: 15,
        modelsClient: timeoutClient,
      }).submitAccompaniment(makeBaseRequest());
      expect(timedOut).toMatchObject({
        status: "timeout_uncertain",
        errorCode: "provider_timeout_uncertain",
        retryable: true,
      });

      const transientClient = {
        generateContent: jest
          .fn()
          .mockRejectedValue(Object.assign(new Error("Service unavailable"), { status: 503 })),
      };
      const transient = await new GeminiLyria4AccompanimentTransport({
        apiKey: "k",
        modelsClient: transientClient,
      }).submitAccompaniment(makeBaseRequest());
      expect(transient).toMatchObject({
        status: "timeout_uncertain",
        retryable: true,
      });

      const badReqClient = {
        generateContent: jest
          .fn()
          .mockRejectedValue(Object.assign(new Error("Invalid argument"), { status: 400 })),
      };
      const transport = new GeminiLyria4AccompanimentTransport({
        apiKey: "k",
        modelsClient: badReqClient,
      });
      const failed = await transport.submitAccompaniment(makeBaseRequest());
      expect(failed).toMatchObject({
        status: "failed",
        errorCode: "provider_request_failed",
        retryable: false,
      });

      const reconcile = await transport.reconcileRequest("l4r-1");
      expect(reconcile).toEqual({
        status: "not_found",
        errorCode: "stateless_reconcile_unsupported:l4r-1",
      });
    });
  });
});
