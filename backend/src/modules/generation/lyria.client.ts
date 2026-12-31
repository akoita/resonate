import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { GoogleAuth } from 'google-auth-library';
import { type SupportedGenerationDuration } from './generation.dto';
import { parseLyriaSongPlan, type LyriaSongPlan } from './lyria-song-plan';

export type GeminiCreateModelId = 'lyria-4' | 'lyria-3-pro-preview';
export type LyriaProviderId = 'lyria-002' | GeminiCreateModelId;

const MAX_EDIT_PARENT_AUDIO_BYTES = 10 * 1024 * 1024;
/**
 * Inline request ceiling for an edit turn (parent audio + its signature).
 * Signatures can reach several MB on five-minute tracks, so the pair is
 * measured together before it is attached.
 */
const MAX_EDIT_INLINE_PAYLOAD_BYTES = 14 * 1024 * 1024;
/** Full songs can take minutes to render; the SDK default is too short. */
const LYRIA_CREATE_TIMEOUT_MS = 300_000;
/** Finish reasons that mean the provider withheld the audio. */
const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'OTHER',
]);

/** The provider withheld audio (prompt, upload or output check). Not billed upstream. */
export class LyriaBlockedError extends Error {
  constructor(
    readonly stage: 'input' | 'output',
    readonly reason: string,
  ) {
    super(
      stage === 'input'
        ? `Lyria prompt was blocked: ${reason}`
        : `Lyria output was blocked: ${reason}`,
    );
    this.name = 'LyriaBlockedError';
  }
}

export interface LyriaGenerationResult {
  audioBytes: Buffer;
  mimeType: string;
  synthIdPresent: boolean;
  seed: number;
  durationSeconds: number;
  sampleRate: number;
  provider: LyriaProviderId;
  lyrics: string[];
  songPlan?: LyriaSongPlan;
  /** Opaque provider continuation signature — kept strictly server-side. */
  continuationSignature?: string;
}

export interface LyriaGenerationParams {
  prompt: string;
  negativePrompt?: string;
  seed?: number;
  durationSeconds?: SupportedGenerationDuration;
  editInstruction?: string;
  targetSection?: string;
  /** `M:SS-M:SS` span of the target section from the prior song plan. */
  targetSectionTimeSpan?: string;
  parentPrompt?: string;
  parentSongPlanText?: string;
  parentAudioBytes?: Buffer;
  parentAudioMimeType?: string;
  parentContinuationSignature?: string;
}

/**
 * Wrapper service for Google AI Lyria music generation.
 *
 * Uses the @google/genai SDK against Vertex AI via ADC when project/location
 * are configured for 30s clips, and routes Create with AI + iterative edits
 * through Gemini v1beta (`LYRIA_CREATE_MODEL`, default `lyria-4`) using
 * `GOOGLE_AI_API_KEY`.
 */
@Injectable()
export class LyriaClient {
  private readonly logger = new Logger(LyriaClient.name);
  private readonly apiClient: GoogleGenAI | null;
  private readonly createModel: GeminiCreateModelId;
  private readonly vertexProject: string;
  private readonly vertexLocation: string;
  private readonly vertexAuth: GoogleAuth | null;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>('GOOGLE_AI_API_KEY', '');
    const configuredModel = (this.configService.get<string>('LYRIA_CREATE_MODEL', 'lyria-4') || 'lyria-4').trim();
    this.createModel = configuredModel === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-4';
    this.vertexProject = this.configService.get<string>('LYRIA_PROJECT_ID', '');
    this.vertexLocation = this.configService.get<string>('LYRIA_LOCATION', '');

    this.vertexAuth =
      this.vertexProject && this.vertexLocation
        ? new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] })
        : null;
    this.apiClient = apiKey ? new GoogleGenAI({
          apiKey,
          apiVersion: 'v1beta',
          httpOptions: { timeout: LYRIA_CREATE_TIMEOUT_MS },
        }) : null;

    if (this.vertexAuth) {
      this.logger.log(`Configured Lyria client for Vertex AI (${this.vertexProject}/${this.vertexLocation}) via ADC`);
    } else if (this.apiClient) {
      this.logger.warn(`Configured Lyria client (${this.createModel}) with GOOGLE_AI_API_KEY fallback; Vertex AI ADC not enabled`);
    } else {
      this.logger.warn('Lyria client has no Vertex AI config or GOOGLE_AI_API_KEY fallback');
    }
  }

  getConfiguredCreateModel(): GeminiCreateModelId {
    return this.createModel;
  }

  /**
   * Generate music from a text prompt (or iterative section edit) via Lyria.
   */
  async generate(params: LyriaGenerationParams): Promise<LyriaGenerationResult> {
    const { prompt, negativePrompt, seed, durationSeconds = 30, editInstruction } = params;
    const actualSeed = seed ?? Math.floor(Math.random() * 2147483647);
    if (durationSeconds === 30 && !editInstruction?.trim() && this.vertexAuth) {
      try {
        return await this.generateWithVertexLyria2({ prompt, negativePrompt, seed: actualSeed });
      } catch (error) {
        if (!this.apiClient) {
          throw error;
        }

        this.logger.warn(
          `Vertex Lyria 2 failed for 30-second generation; falling back to ${this.createModel}: ${this.describeError(error)}`,
        );
        return this.generateWithGeminiCreateModel({
          ...params,
          seed: actualSeed,
          durationSeconds,
        });
      }
    }

    if (this.apiClient) {
      return this.generateWithGeminiCreateModel({
        ...params,
        seed: actualSeed,
        durationSeconds,
      });
    }

    if (this.vertexAuth) {
      throw new Error(
        'Longer-than-30-second or iterative Lyria generation requires the Gemini API key path; Vertex ADC currently supports 30-second lyria-002 clips only.',
      );
    }

    throw new Error('Lyria generation is not configured');
  }

  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async generateWithGeminiCreateModel(params: {
    prompt: string;
    negativePrompt?: string;
    seed: number;
    durationSeconds: SupportedGenerationDuration;
    editInstruction?: string;
    targetSection?: string;
    targetSectionTimeSpan?: string;
    parentPrompt?: string;
    parentSongPlanText?: string;
    parentAudioBytes?: Buffer;
    parentAudioMimeType?: string;
    parentContinuationSignature?: string;
  }): Promise<LyriaGenerationResult> {
    const {
      prompt,
      negativePrompt,
      seed,
      durationSeconds,
      editInstruction,
      targetSection,
      targetSectionTimeSpan,
      parentPrompt,
      parentSongPlanText,
      parentAudioBytes,
      parentAudioMimeType,
      parentContinuationSignature,
    } = params;

    const isEditTurn = Boolean(editInstruction?.trim());
    const composedPrompt = isEditTurn
      ? this.buildEditPrompt({
          prompt,
          durationSeconds,
          negativePrompt,
          editInstruction: editInstruction!.trim(),
          targetSection,
          targetSectionTimeSpan,
          parentPrompt,
          parentSongPlanText,
        })
      : this.buildPrompt(prompt, durationSeconds, negativePrompt);

    const hasAttachableParentAudio =
      isEditTurn &&
      Buffer.isBuffer(parentAudioBytes) &&
      parentAudioBytes.length > 0 &&
      parentAudioBytes.length <= MAX_EDIT_PARENT_AUDIO_BYTES;

    // A true edit turn hands the provider back its own audio part together
    // with the signature it returned. Without the signature the audio is only
    // a fresh reference, and untouched sections are not guaranteed to survive.
    const signature = parentContinuationSignature?.trim();
    const replaysSignature =
      hasAttachableParentAudio &&
      Boolean(signature) &&
      parentAudioBytes!.length + Buffer.byteLength(signature!, 'utf8') <=
        MAX_EDIT_INLINE_PAYLOAD_BYTES;

    const contents: unknown = hasAttachableParentAudio
      ? [
          {
            inlineData: {
              mimeType: parentAudioMimeType || 'audio/mpeg',
              data: parentAudioBytes!.toString('base64'),
            },
            ...(replaysSignature ? { thoughtSignature: signature } : {}),
          },
          { text: composedPrompt },
        ]
      : composedPrompt;

    this.logger.log(
      `Generating audio with ${this.createModel}: duration=${durationSeconds}s edit=${isEditTurn} signedEdit=${replaysSignature} prompt="${prompt.substring(0, 80)}..." seed=${seed}`,
    );

    const response = await this.apiClient!.models.generateContent({
      model: this.createModel,
      contents: contents as any,
      config: {
        responseModalities: ['AUDIO', 'TEXT'],
      },
    });

    // Blocked requests come back as HTTP 200 with no audio: input blocks on
    // promptFeedback, output and recitation blocks on the candidate.
    const inputBlockReason = response.promptFeedback?.blockReason;
    if (inputBlockReason) {
      throw new LyriaBlockedError('input', String(inputBlockReason));
    }

    const parts = (response.candidates?.[0]?.content?.parts ?? []) as Array<{
      text?: string;
      thoughtSignature?: string;
      inlineData?: { data?: string; mimeType?: string };
    }>;
    const lyrics: string[] = [];
    let audioBytes: Buffer | null = null;
    let mimeType: string | undefined;
    let continuationSignature: string | undefined;

    let fallbackSignature: string | undefined;
    for (const part of parts) {
      if (part.text) {
        lyrics.push(part.text);
        fallbackSignature ??= part.thoughtSignature;
      } else if (!audioBytes && part.inlineData?.data) {
        audioBytes = Buffer.from(part.inlineData.data, 'base64');
        mimeType = part.inlineData.mimeType || mimeType;
        // The signature that matters is the one on the audio part itself.
        continuationSignature = part.thoughtSignature;
      }
    }
    continuationSignature ??= fallbackSignature;

    if (!audioBytes || audioBytes.length === 0) {
      const finishReason = String(response.candidates?.[0]?.finishReason ?? '');
      if (BLOCKED_FINISH_REASONS.has(finishReason)) {
        throw new LyriaBlockedError('output', finishReason);
      }
      throw new Error(`${this.createModel} returned no audio data`);
    }

    const songPlan = parseLyriaSongPlan(lyrics, durationSeconds);

    this.logger.log(
      `Generated ${audioBytes.length} bytes of ${mimeType || 'audio'} via ${this.createModel} (${durationSeconds}s target, ${songPlan.sections.length} planned sections)`,
    );

    return {
      audioBytes,
      mimeType: mimeType || this.detectAudioMimeType(audioBytes),
      synthIdPresent: true, // Lyria always embeds SynthID
      seed,
      durationSeconds,
      sampleRate: this.createModel === 'lyria-4' ? 48_000 : 44_100,
      provider: this.createModel,
      lyrics,
      songPlan,
      continuationSignature,
    };
  }

  private async generateWithVertexLyria2(params: {
    prompt: string;
    negativePrompt?: string;
    seed: number;
  }): Promise<LyriaGenerationResult> {
    const { prompt, negativePrompt, seed } = params;
    this.logger.log(
      `Generating audio with Vertex Lyria 2: duration=30s prompt="${prompt.substring(0, 80)}..." seed=${seed}`,
    );

    const token = await this.vertexAuth!.getAccessToken();
    if (!token) {
      throw new Error('Vertex AI ADC did not provide an access token for Lyria generation');
    }

    const endpoint =
      `https://${this.vertexLocation}-aiplatform.googleapis.com/v1/projects/${this.vertexProject}` +
      `/locations/${this.vertexLocation}/publishers/google/models/lyria-002:predict`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        instances: [
          {
            prompt: prompt.trim(),
            ...(negativePrompt?.trim() ? { negative_prompt: negativePrompt.trim() } : {}),
            seed,
          },
        ],
        parameters: {},
      }),
    });

    if (!response.ok) {
      let errorPayload: unknown = null;
      try {
        errorPayload = await response.json();
      } catch {
        errorPayload = await response.text();
      }
      throw new Error(
        typeof errorPayload === 'string' && errorPayload
          ? errorPayload
          : JSON.stringify(errorPayload),
      );
    }

    const payload = (await response.json()) as {
      predictions?: Array<{
        audioContent?: string;
        bytesBase64Encoded?: string;
        mimeType?: string;
      }>;
    };
    const prediction = payload.predictions?.[0];
    const encodedAudio = prediction?.audioContent || prediction?.bytesBase64Encoded;
    if (!encodedAudio) {
      throw new Error('Vertex Lyria 2 returned no audio data');
    }

    const audioBytes = Buffer.from(encodedAudio, 'base64');
    const mimeType = prediction.mimeType || this.detectAudioMimeType(audioBytes);

    this.logger.log(`Generated ${audioBytes.length} bytes of ${mimeType} via Vertex Lyria 2`);

    return {
      audioBytes,
      mimeType,
      synthIdPresent: true,
      seed,
      durationSeconds: 30,
      sampleRate: 48_000,
      provider: 'lyria-002',
      lyrics: [],
    };
  }

  private buildPrompt(
    prompt: string,
    durationSeconds: SupportedGenerationDuration,
    negativePrompt?: string,
  ): string {
    const durationLabel =
      durationSeconds >= 60
        ? `${durationSeconds / 60}-minute`
        : `${durationSeconds}-second`;

    const parts = [
      `Create a ${durationLabel} track.`,
      prompt.trim(),
      'Include a concise timestamped song plan listing sections (such as [Intro], [Verse], [Chorus], [Bridge], [Outro]) in text alongside the audio.',
    ];

    if (negativePrompt?.trim()) {
      parts.push(`Avoid these elements: ${negativePrompt.trim()}.`);
    }

    return parts.join(' ');
  }

  private buildEditPrompt(params: {
    prompt: string;
    durationSeconds: SupportedGenerationDuration;
    negativePrompt?: string;
    editInstruction: string;
    targetSection?: string;
    targetSectionTimeSpan?: string;
    parentPrompt?: string;
    parentSongPlanText?: string;
  }): string {
    const durationLabel =
      params.durationSeconds >= 60
        ? `${params.durationSeconds / 60}-minute`
        : `${params.durationSeconds}-second`;
    const parts = [
      `Refine this ${durationLabel} track based on the attached prior version audio and song plan.`,
      params.parentPrompt?.trim()
        ? `Original direction: ${params.parentPrompt.trim()}.`
        : '',
      params.parentSongPlanText?.trim()
        ? `Prior song plan:\n${params.parentSongPlanText.trim()}`
        : '',
      params.targetSection?.trim()
        ? `Change only this section: ${params.targetSection.trim()}${
            params.targetSectionTimeSpan?.trim()
              ? ` (${params.targetSectionTimeSpan.trim()})`
              : ''
          }. Leave every other part of the track exactly as it is.`
        : 'Apply the requested refinement across the arrangement.',
      `Edit instruction: ${params.editInstruction}`,
      params.prompt.trim() && params.prompt.trim() !== params.parentPrompt?.trim()
        ? `Updated overall direction: ${params.prompt.trim()}.`
        : '',
      'Include the updated timestamped song plan in text alongside the refined audio.',
      params.negativePrompt?.trim()
        ? `Avoid these elements: ${params.negativePrompt.trim()}.`
        : '',
    ].filter(Boolean);

    return parts.join(' ');
  }

  private detectAudioMimeType(audioBytes: Buffer): string {
    if (
      audioBytes.length >= 12 &&
      audioBytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      audioBytes.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return 'audio/wav';
    }

    if (
      audioBytes.length >= 3 &&
      audioBytes.subarray(0, 3).toString('ascii') === 'ID3'
    ) {
      return 'audio/mpeg';
    }

    if (audioBytes.length >= 2 && audioBytes[0] === 0xff && (audioBytes[1] & 0xe0) === 0xe0) {
      return 'audio/mpeg';
    }

    return 'audio/mpeg';
  }
}
