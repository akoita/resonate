import { Injectable, Logger, BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { EventBus } from '../shared/event_bus';
import { StorageProvider } from '../storage/storage_provider';
import { CatalogService } from '../catalog/catalog.service';
import { LyriaBlockedError, LyriaClient } from './lyria.client';
import {
  CreateGenerationDto,
  CreateGenerationQuoteDto,
  GenerationStatusResponse,
  GenerationMetadata,
  GenerationQuoteResponse,
  GenerationVersionRecord,
  ALL_STEM_TYPES,
  StemAnalysisResult,
  PublishGenerationDto,
  SUPPORTED_GENERATION_DURATIONS,
  SupportedGenerationDuration,
} from './generation.dto';
import {
  resolveTargetSectionTimeSpan,
  sanitizeGenerationMetadataForClient,
  type LyriaSongPlan,
} from './lyria-song-plan';
import { prisma } from '../../db/prisma';
import { toPrismaBytes } from '../../db/bytes';
import { validateArtworkUpload } from '../shared/artwork-validation';
import { GenerationCreditsService } from '../credits/generation-credits.service';
import { writeStructuredLog } from '../shared/structured_logging';
import { estimateGenerationCostUsd, inferColdStart } from './generation-cost-model';
import { randomUUID } from 'crypto';
import { UPLOAD_RIGHTS_POLICY_VERSION } from '../rights/upload-rights-policy';
import type { Prisma } from '@prisma/client';
import { AI_DISCLOSURE_VERSION } from '../catalog/ai-disclosure.policy';
import { aiGeneratedInfoComment } from '../remix/remix-watermark';
import { hasArtistManagementAccess } from '../management/management-access';
import {
  DEFAULT_LYRIA_RATE_LIMIT,
  LEDGER_REASON,
  METERED_ACTIONS,
  METERED_WINDOW_HOUR_MS,
  resolveRateLimit,
} from '../credits/metered-actions';

// Default limit, window and env override key live in the metered-action registry
// (#1422) so the Usage & Billing surface and this enforcer cannot drift.
const RATE_LIMIT_WINDOW_MS =
  resolveRateLimit('lyria')?.windowMs ?? METERED_WINDOW_HOUR_MS;
const AI_GENERATION_RIGHTS_SOURCE = 'ai_generation';
const AI_GENERATION_RIGHTS_ACTOR = 'system:ai-generation';
const AI_GENERATION_RIGHTS_REASON =
  'Resonate generated this release and recorded system provenance automatically. Marketplace access uses the platform AI-generated-work policy rather than creator proof-of-control evidence.';

interface RateLimitEntry {
  timestamps: number[];
}

export interface GenerationJobResult {
  trackId: string;
  releaseId: string;
}

/**
 * Google GenAI SDK surfaces API errors by stringifying the full response body
 * into Error.message, including provider URLs and quota metric names. Strip
 * that for user-facing events so the /create page doesn't render raw JSON.
 * The original message is still logged server-side for debugging.
 */
export function normalizeGenerationErrorMessage(error: unknown): string {
  const raw = typeof error === 'string' ? error : (error as { message?: string } | null)?.message ?? '';
  // Provider content blocks (#2990): never echo the provider's reason code.
  if (/^Lyria prompt was blocked\b/.test(raw)) {
    return 'The prompt was rejected by the generation provider. Try rephrasing it.';
  }
  if (/^Lyria output was blocked\b/.test(raw)) {
    return 'The provider withheld this result because it was too close to existing material or broke its content rules. Try a different direction.';
  }
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const status = parsed?.error?.status;
      const code = parsed?.error?.code;
      if (status === 'RESOURCE_EXHAUSTED' || code === 429) {
        return 'Generation is temporarily rate-limited. Please try again in a few minutes.';
      }
      if (status === 'INVALID_ARGUMENT' || code === 400) {
        return 'The prompt was rejected by the generation provider. Try rephrasing it.';
      }
      if (
        status === 'PERMISSION_DENIED' ||
        status === 'UNAUTHENTICATED' ||
        status === 'NOT_FOUND' ||
        status === 'FAILED_PRECONDITION' ||
        code === 401 ||
        code === 403 ||
        code === 404
      ) {
        return 'The generation provider is not available. Please check the Lyria configuration and try again.';
      }
      return 'Generation failed. Please try again.';
    } catch {
      // Not JSON — fall through to the raw message.
    }
  }
  return raw || 'Generation failed. Please try again.';
}

export function classifyGenerationFailure(error: unknown): string {
  const message = normalizeGenerationErrorMessage(error);
  if (message.includes('rate-limited')) return 'provider_rate_limited';
  if (message.includes('prompt was rejected')) return 'provider_rejected_prompt';
  if (message.includes('provider withheld this result')) return 'provider_blocked_output';
  if (message.includes('provider is not available')) return 'provider_unavailable';
  return 'generation_failed';
}

/**
 * Appends a RIFF LIST INFO chunk to a standard WAV buffer,
 * and repairs any truncated chunk size declarations (e.g. from Lyria).
 */
export function appendRiffInfoChunk(wavBuffer: Buffer, metadata: Record<string, string>): Buffer {
  if (wavBuffer.length < 12 || wavBuffer.toString('utf8', 0, 4) !== 'RIFF' || wavBuffer.toString('utf8', 8, 12) !== 'WAVE') {
    return wavBuffer;
  }

  // First, repair the data chunk size if it's incorrect.
  // Many AI generators allocate a huge buffer and forget to rewrite the size headers.
  let offset = 12;
  let dataChunkOffset = -1;
  while (offset < wavBuffer.length - 8) {
    const chunkId = wavBuffer.toString('utf8', offset, offset + 4);
    let chunkSize = wavBuffer.readUInt32LE(offset + 4);
    
    if (chunkId === 'data') {
      dataChunkOffset = offset;
      // If the data chunk extends beyond EOF, fix it to match actual EOF
      const actualDataSize = wavBuffer.length - offset - 8;
      if (chunkSize > actualDataSize) {
        wavBuffer.writeUInt32LE(actualDataSize, offset + 4);
      }
      break; 
    }
    
    offset += 8 + chunkSize;
    if (chunkSize % 2 !== 0) offset++;
  }

  // Now build the LIST INFO chunk
  const chunks: Buffer[] = [];
  
  for (const [key, value] of Object.entries(metadata)) {
    if (!value) continue;
    const infoMap: Record<string, string> = {
      title: 'INAM',
      artist: 'IART',
      album: 'IPRD',
      comment: 'ICMT',
    };
    const chunkId = infoMap[key];
    if (!chunkId) continue;

    const dataBuf = Buffer.from(value + '\0', 'utf8');
    const isOdd = dataBuf.length % 2 !== 0;
    const paddedBuf = isOdd ? Buffer.concat([dataBuf, Buffer.alloc(1)]) : dataBuf;

    const header = Buffer.alloc(8);
    header.write(chunkId, 0);
    header.writeUInt32LE(dataBuf.length, 4);

    chunks.push(header, paddedBuf);
  }

  let newWav = wavBuffer;
  if (chunks.length > 0) {
    const listData = Buffer.concat(chunks);
    const listHeader = Buffer.alloc(12);
    listHeader.write('LIST', 0);
    listHeader.writeUInt32LE(listData.length + 4, 4);
    listHeader.write('INFO', 8);

    const infoChunk = Buffer.concat([listHeader, listData]);
    newWav = Buffer.concat([wavBuffer, infoChunk]);
  }

  // Finally, rewrite the exact RIFF size for the entire repaired + tagged file
  newWav.writeUInt32LE(newWav.length - 8, 4);

  return newWav;
}

@Injectable()
export class GenerationService {
  private readonly logger = new Logger(GenerationService.name);
  private readonly rateLimits = new Map<string, RateLimitEntry>();
  private readonly maxPerHour: number;

  constructor(
    private readonly eventBus: EventBus,
    private readonly storageProvider: StorageProvider,
    private readonly catalogService: CatalogService,
    private readonly lyriaClient: LyriaClient,
    private readonly configService: ConfigService,
    @InjectQueue('generation') private readonly generationQueue: Queue,
    private readonly credits: GenerationCreditsService,
  ) {
    // STRIKE_RATE_LIMIT (registry `envKey`) overrides the registry default (50/hr).
    const lyriaLimit = METERED_ACTIONS.lyria.rateLimit;
    const configured = lyriaLimit
      ? this.configService.get<string | number>(lyriaLimit.envKey)
      : undefined;
    this.maxPerHour = resolveRateLimit('lyria', configured)?.limit ?? DEFAULT_LYRIA_RATE_LIMIT;
  }

  /**
   * HTTP entry point for `POST /generation/create` (#1888). A client-supplied
   * `artistId` must be an artist profile the caller owns; otherwise any user
   * could publish an AI release under someone else's profile. The check lives
   * here rather than in `createGeneration` because internal agent callers pass
   * the platform agent artist id directly, and it runs before the credit debit
   * so a rejected request is never charged or enqueued.
   */
  async createGenerationForCaller(dto: CreateGenerationDto, userId: string): Promise<{ jobId: string }> {
    if (dto.artistId && !(await this.callerMayGenerateAs(userId, dto.artistId))) {
      throw new ForbiddenException('artistId must be your own artist profile');
    }
    if (dto.parentTrackId) {
      await this.assertOwnedParentGenerationTrack(userId, dto.parentTrackId);
      if (!dto.editInstruction?.trim() && !dto.prompt.trim()) {
        throw new BadRequestException('editInstruction or prompt is required when editing a version');
      }
    }
    return this.createGeneration(dto, userId);
  }

  /**
   * Explicit pre-generation / pre-edit credit quote (#2990).
   */
  async quoteGenerationForCaller(
    dto: CreateGenerationQuoteDto,
    userId: string,
  ): Promise<GenerationQuoteResponse> {
    let parentDuration: SupportedGenerationDuration | undefined;
    if (dto.parentTrackId) {
      const parent = await this.assertOwnedParentGenerationTrack(userId, dto.parentTrackId);
      const rawDur = (parent.meta.durationSeconds as number | undefined) ?? 30;
      if ((SUPPORTED_GENERATION_DURATIONS as readonly number[]).includes(rawDur)) {
        parentDuration = rawDur as SupportedGenerationDuration;
      }
    }

    const durationSeconds: SupportedGenerationDuration =
      dto.durationSeconds ??
      parentDuration ??
      (METERED_ACTIONS.lyria.cost.defaultDurationSeconds as SupportedGenerationDuration);
    const costCents = this.credits.costForDurationCents(durationSeconds);
    const balance = await this.credits.getBalance(userId);
    const remainingBalanceCents = balance.spendableCents ?? balance.balanceCents;

    const configuredModel =
      (
        this.lyriaClient as unknown as {
          getConfiguredCreateModel?: () => 'lyria-4' | 'lyria-3-pro-preview';
        }
      ).getConfiguredCreateModel?.() ?? 'lyria-4';

    const hasVertex30sDefault =
      !dto.parentTrackId &&
      durationSeconds === 30 &&
      Boolean(
        this.configService.get<string>('LYRIA_PROJECT_ID', '') &&
          this.configService.get<string>('LYRIA_LOCATION', ''),
      );

    return {
      provider: hasVertex30sDefault ? 'lyria-002' : configuredModel,
      durationSeconds,
      costCents,
      replayCostCents: 0,
      isEditTurn: Boolean(dto.parentTrackId),
      targetSection: dto.targetSection?.trim() || null,
      remainingBalanceCents,
      sufficientBalance: remainingBalanceCents >= costCents,
      aiDisclosureLevel: 'ALL',
    };
  }

  private async assertOwnedParentGenerationTrack(userId: string, parentTrackId: string) {
    const track = await prisma.track.findUnique({
      where: { id: parentTrackId },
      include: {
        release: {
          select: {
            id: true,
            artistId: true,
            type: true,
          },
        },
        stems: {
          where: { type: 'master', isCurrent: true },
          take: 1,
          select: { uri: true, mimeType: true, data: true },
        },
      },
    });
    if (!track || !track.release || track.release.type !== 'ai_generated') {
      throw new NotFoundException('Parent generated track not found');
    }
    if (!(await this.callerMayGenerateAs(userId, track.release.artistId))) {
      throw new ForbiddenException('You can only edit your own AI-generated tracks');
    }
    const meta = sanitizeGenerationMetadataForClient(
      ((track.generationMetadata as Record<string, unknown> | null) ?? {}),
    );
    const rawMeta = (track.generationMetadata as Partial<GenerationMetadata> | null) ?? {};
    return {
      track,
      artistId: track.release.artistId,
      meta,
      rawMeta,
      masterStem: track.stems[0] ?? null,
    };
  }

  /**
   * The caller may generate as the artist the job processor would auto-resolve
   * for them (`Artist.userId`), or as an artist they own via management.
   * Accepting the legacy owner keeps an explicit `artistId` consistent with the
   * omitted-`artistId` path after a management transfer.
   */
  private async callerMayGenerateAs(userId: string, artistId: string): Promise<boolean> {
    const artist = await prisma.artist.findUnique({ where: { id: artistId }, select: { userId: true } });
    if (!artist) return false;
    if (artist.userId && artist.userId.toLowerCase() === userId.toLowerCase()) return true;
    return hasArtistManagementAccess(userId, artistId, 'profile_owner');
  }

  /**
   * Create a new generation job. Validates rate limit, enqueues BullMQ job, returns jobId.
   */
  async createGeneration(dto: CreateGenerationDto, userId: string): Promise<{ jobId: string }> {
    // Check rate limit
    this.enforceRateLimit(userId);

    const jobId = randomUUID();
    const durationSeconds =
      dto.durationSeconds ?? METERED_ACTIONS.lyria.cost.defaultDurationSeconds;

    // #1334 generation-credit meter: charge the user's prepaid balance before
    // the job is enqueued. A zero/insufficient balance throws
    // InsufficientCreditsException (HTTP 402) here, so the generation never
    // starts. The debit runs after the rate-limit check so an over-limit
    // request is never charged.
    const costCents = this.credits.costForDurationCents(durationSeconds);
    await this.credits.debit(userId, costCents, LEDGER_REASON.lyriaGeneration, jobId, 'lyria');

    try {
      await this.generationQueue.add('generate', {
        jobId,
        userId,
        artistId: dto.artistId,
        prompt: dto.prompt,
        negativePrompt: dto.negativePrompt,
        seed: dto.seed,
        durationSeconds,
        parentTrackId: dto.parentTrackId,
        editInstruction: dto.editInstruction?.trim() || undefined,
        targetSection: dto.targetSection?.trim() || undefined,
        quotedCostCents: costCents,
      }, {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });
    } catch (enqueueError) {
      // The charge is only justified once the work is queued; a failed enqueue
      // returns the credits so the user is never charged for a no-op.
      await this.credits
        .markGenerationEnqueueFailed(userId, jobId)
        .catch((outcomeError) =>
          this.logger.error(
            `Failed to persist enqueue failure for job ${jobId}: ${outcomeError?.message ?? outcomeError}`,
          ),
        );
      await this.credits
        .refund(userId, costCents, 'enqueue_failed_refund', jobId)
        .catch((refundError) =>
          this.logger.error(
            `Failed to refund ${costCents}¢ after enqueue failure for job ${jobId}: ${refundError?.message ?? refundError}`,
          ),
        );
      throw enqueueError;
    }

    this.eventBus.publish({
      eventName: 'generation.started',
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      jobId,
      userId,
      prompt: dto.prompt,
    });

    this.logger.log(`Generation job ${jobId} enqueued for user ${userId}`);
    return { jobId };
  }

  async markGenerationAttemptStarted(
    data: { jobId?: string; userId?: string },
    attemptNumber: number,
  ): Promise<void> {
    if (!data.jobId || !data.userId) {
      throw new Error('Generation job is missing its durable outcome identity');
    }
    await this.credits.markGenerationAttemptStarted(data.userId, data.jobId, attemptNumber);
  }

  /**
   * #1334: return the debited credits when a generation job terminally fails
   * (all BullMQ retries exhausted). Idempotent per jobId, so a re-delivery or a
   * double-call never double-refunds. Called by the GenerationProcessor on the
   * final failed attempt. Best-effort: a refund failure is logged, not thrown,
   * so it never masks the original job error.
   */
  async refundFailedGenerationJob(data: {
    jobId?: string;
    userId?: string;
    durationSeconds?: number;
  }, attemptCount: number, failure: unknown): Promise<void> {
    if (!data?.userId || !data?.jobId) {
      return;
    }
    const costCents = this.credits.costForDurationCents(data.durationSeconds ?? 30);
    try {
      await this.credits.markGenerationTerminalFailure(
        data.userId,
        data.jobId,
        attemptCount,
        classifyGenerationFailure(failure),
      );
      await this.credits.refund(data.userId, costCents, 'job_failed_refund', data.jobId);
    } catch (error: any) {
      this.logger.error(
        `Failed to refund ${costCents}¢ for terminally failed job ${data.jobId}: ${error?.message ?? error}`,
      );
      // #1778: a swallowed refund failure is a user silently keeping a charge
      // for work that never happened. Stay best-effort — throwing here would
      // mask the original job error — but leave a structured line an operator
      // can alert on and reconcile from, rather than a log message nobody
      // reads. Matches the x402.refund_due_stale pattern; the iac log-based
      // metric parses jsonPayload.event.
      writeStructuredLog({
        level: "error",
        event: "generation.credit_refund_failed",
        message: "Generation credit refund failed after terminal job failure",
        jobId: data.jobId,
        costCents,
        reason: error?.message ?? String(error),
      });
    }
  }

  /**
   * Process a generation job: call Lyria → store audio → create DB records → broadcast.
   * Called by the GenerationProcessor.
   */
  async processGenerationJob(data: {
    jobId: string;
    userId: string;
    artistId?: string;
    prompt: string;
    negativePrompt?: string;
    seed?: number;
    durationSeconds?: SupportedGenerationDuration;
    parentTrackId?: string;
    editInstruction?: string;
    targetSection?: string;
    quotedCostCents?: number;
  }): Promise<GenerationJobResult> {
    const {
      jobId,
      userId,
      prompt,
      negativePrompt,
      seed,
      durationSeconds = 30,
      parentTrackId,
      editInstruction,
      targetSection,
      quotedCostCents,
    } = data;
    let { artistId } = data;

    const durableOutcome = await prisma.generationJobOutcome.findUnique({ where: { jobId } });
    if (durableOutcome?.status === 'completed' && durableOutcome.trackId && durableOutcome.releaseId) {
      return { trackId: durableOutcome.trackId, releaseId: durableOutcome.releaseId };
    }
    if (durableOutcome?.status === 'terminal_failed' || durableOutcome?.status === 'enqueue_failed') {
      throw new Error(`Generation job ${jobId} is already terminal`);
    }

    // Auto-resolve artistId from userId if not provided
    if (!artistId) {
      let artist = await prisma.artist.findFirst({ where: { userId } });
      if (!artist) {
        artist = await prisma.artist.create({
          data: { userId, displayName: 'AI Creator', payoutAddress: userId },
        });
        this.logger.log(`[Generation] Auto-created artist ${artist.id} for user ${userId}`);
      }
      artistId = artist.id;
    }

      // #1421 realized-cost telemetry
      let parentPrompt: string | undefined;
      let parentSongPlanText: string | undefined;
      let parentAudioBytes: Buffer | undefined;
      let parentAudioMimeType: string | undefined;
      let parentContinuationSignature: string | undefined;
      let targetSectionTimeSpan: string | undefined;
      let resolvedRootTrackId: string | undefined;
      let nextVersionNumber = 1;

      if (parentTrackId) {
        const parentTrack = await prisma.track.findUnique({
          where: { id: parentTrackId },
          include: {
            release: { select: { artistId: true, type: true } },
            stems: {
              where: { type: 'master', isCurrent: true },
              take: 1,
              select: { uri: true, mimeType: true, data: true },
            },
          },
        });
        if (parentTrack?.release?.type === 'ai_generated') {
          if (!artistId) {
            artistId = parentTrack.release.artistId;
          }
          const parentMeta = (parentTrack.generationMetadata as Partial<GenerationMetadata> | null) ?? {};
          parentPrompt = parentMeta.prompt;
          parentSongPlanText = parentMeta.songPlan?.rawText;
          parentContinuationSignature = await this.loadContinuationSignature(parentMeta);
          targetSectionTimeSpan = resolveTargetSectionTimeSpan(
            parentMeta.songPlan,
            targetSection,
          );
          resolvedRootTrackId = parentMeta.rootTrackId || parentTrack.id;

          const siblingReleases = await prisma.release.findMany({
            where: { artistId: parentTrack.release.artistId, type: 'ai_generated' },
            select: { tracks: { select: { id: true, generationMetadata: true } } },
          });
          let maxVersion = parentMeta.versionNumber ?? 1;
          for (const siblingRelease of siblingReleases) {
            for (const siblingTrack of siblingRelease.tracks) {
              const sibMeta = (siblingTrack.generationMetadata as Partial<GenerationMetadata> | null) ?? {};
              if (
                siblingTrack.id === resolvedRootTrackId ||
                sibMeta.rootTrackId === resolvedRootTrackId
              ) {
                const v = typeof sibMeta.versionNumber === 'number' ? sibMeta.versionNumber : 1;
                if (v > maxVersion) maxVersion = v;
              }
            }
          }
          nextVersionNumber = maxVersion + 1;

          const parentStem = parentTrack.stems[0];
          if (parentStem) {
            if (parentStem.data) {
              parentAudioBytes = Buffer.isBuffer(parentStem.data)
                ? parentStem.data
                : Buffer.from(parentStem.data);
              parentAudioMimeType = parentStem.mimeType || undefined;
            } else if (parentStem.uri && !parentStem.uri.startsWith('mock://')) {
              const downloaded = await this.storageProvider.download(parentStem.uri).catch(() => null);
              if (downloaded) {
                parentAudioBytes = downloaded;
                parentAudioMimeType = parentStem.mimeType || undefined;
              }
            }
          }
        }
      }

    // #1421 realized-cost telemetry: measure the provider wall-clock so a
    // settled generation (success or a failure after the provider was called)
    // can record its realized cost. Declared outside the try so the catch can
    // report a provider-call failure's wall-clock too.
    let providerCallStarted = false;
    let providerStartedAt = 0;
    let providerWallClockMs: number | null = null;

    try {
      // Phase 1: Generate audio
      this.eventBus.publish({
        eventName: 'generation.progress',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId,
        phase: 'generating',
      });

      providerStartedAt = Date.now();
      providerCallStarted = true;
      const result = await this.lyriaClient.generate({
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
      });
      providerWallClockMs = Date.now() - providerStartedAt;

      // Phase 2: Store audio
      this.eventBus.publish({
        eventName: 'generation.progress',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId,
        phase: 'storing',
      });

      const audioMimeType = result.mimeType || 'audio/mpeg';
      let finalAudioBytes = result.audioBytes;
      if (audioMimeType === 'audio/wav') {
        try {
          finalAudioBytes = appendRiffInfoChunk(result.audioBytes, {
            title: prompt.substring(0, 120),
            artist: 'AI (Lyria)',
            album: 'Resonate',
            // Machine-readable AI marking next to the provider's own mark.
            comment: aiGeneratedInfoComment(),
          });
        } catch (tagError) {
          this.logger.warn(`Failed to inject RIFF chunks into WAV for job ${jobId}: ${tagError}`);
        }
      }

      const filename = `generated-${jobId}${this.audioExtensionForMimeType(audioMimeType)}`;
      const storageResult = await this.storageProvider.upload(finalAudioBytes, filename, audioMimeType);

      // The continuation signature can run to several MB on long tracks, so it
      // lives in object storage beside the audio, never in the track row.
      let continuationSignatureUri: string | undefined;
      if (result.continuationSignature) {
        try {
          const stored = await this.storageProvider.upload(
            Buffer.from(result.continuationSignature, 'utf8'),
            `generated-${jobId}.continuation`,
            'application/octet-stream',
          );
          continuationSignatureUri = stored.uri;
        } catch (signatureError) {
          // Later edits fall back to audio-reference refinement.
          this.logger.warn(
            `Could not store the continuation signature for job ${jobId} (error=${
              signatureError instanceof Error ? signatureError.name : 'unknown'
            })`,
          );
        }
      }

      // Phase 3: Create DB records
      this.eventBus.publish({
        eventName: 'generation.progress',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId,
        phase: 'finalizing',
      });

      const generationMetadata: GenerationMetadata = {
        jobId,
        provider: result.provider,
        prompt,
        negativePrompt,
        seed: result.seed,
        generatedAt: new Date().toISOString(),
        synthIdPresent: result.synthIdPresent,
        durationSeconds: result.durationSeconds,
        sampleRate: result.sampleRate,
        cost: this.calculateGenerationCost(result.durationSeconds, result.provider),
        ...(quotedCostCents !== undefined ? { quotedCostCents } : {}),
        ...(result.songPlan ? { songPlan: result.songPlan } : {}),
        ...(parentTrackId ? { parentTrackId } : {}),
        ...(resolvedRootTrackId ? { rootTrackId: resolvedRootTrackId } : {}),
        versionNumber: nextVersionNumber,
        ...(editInstruction ? { editInstruction } : {}),
        ...(targetSection ? { targetSection } : {}),
        ...(continuationSignatureUri ? { continuationSignatureUri } : {}),
      };

      // Create Release + Track via Prisma
      const release = await prisma.$transaction(async (tx) => {
        const createdRelease = await tx.release.create({
          data: {
            artistId,
            title: `AI Generated: ${prompt.substring(0, 80)}`,
            status: 'ready',
            type: 'ai_generated',
            tracks: {
              create: {
                title: prompt.substring(0, 120),
                processingStatus: 'complete',
                generationMetadata: generationMetadata as any,
                aiDisclosureLevel: 'ALL',
                aiContributionFacets: [],
                aiDisclosureSource: 'resonate_native',
                aiDisclosureVersion: AI_DISCLOSURE_VERSION,
                aiDeclaredAt: new Date(generationMetadata.generatedAt),
                rightsRoute: 'STANDARD_ESCROW',
                rightsFlags: [],
                rightsReason: AI_GENERATION_RIGHTS_REASON,
                rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
                rightsEvaluatedAt: new Date(),
                stems: {
                  create: {
                    type: 'master',
                    uri: storageResult.uri,
                    storageProvider: storageResult.provider,
                    data: storageResult.provider === 'local' ? toPrismaBytes(finalAudioBytes) : undefined,
                    durationSeconds: result.durationSeconds,
                    mimeType: audioMimeType,
                  },
                },
              },
            },
            rightsRoute: 'STANDARD_ESCROW',
            rightsFlags: [],
            rightsReason: AI_GENERATION_RIGHTS_REASON,
            rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
            rightsSourceType: AI_GENERATION_RIGHTS_SOURCE,
            rightsEvaluatedAt: new Date(),
          },
          include: { tracks: true },
        });

        await this.recordAiGenerationRightsProvenance(tx, {
          releaseId: createdRelease.id,
          artistId,
          trackId: createdRelease.tracks[0].id,
          title: createdRelease.tracks[0].title,
          prompt,
          provider: generationMetadata.provider,
          generatedAt: generationMetadata.generatedAt,
          synthIdPresent: generationMetadata.synthIdPresent,
          seed: generationMetadata.seed,
          durationSeconds: generationMetadata.durationSeconds,
          userId,
        });

        const outcome = await tx.generationJobOutcome.updateMany({
          where: { jobId, userId, status: { in: ['queued', 'in_flight'] } },
          data: {
            status: 'completed',
            trackId: createdRelease.tracks[0].id,
            releaseId: createdRelease.id,
            completedAt: new Date(),
            terminalAt: new Date(),
            failureCode: null,
          },
        });
        if (outcome.count !== 1) {
          throw new Error(`Could not persist completion for generation job ${jobId}`);
        }

        return createdRelease;
      });

      const trackId = release.tracks[0].id;

      // Phase 4: Broadcast completion
      this.eventBus.publish({
        eventName: 'generation.completed',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId,
        userId,
        trackId,
        releaseId: release.id,
      });
      this.eventBus.publish({
        eventName: 'catalog.ai_disclosure_recorded',
        eventVersion: 1,
        occurredAt: generationMetadata.generatedAt,
        releaseId: release.id,
        trackId,
        level: 'ALL',
        source: 'resonate_native',
        facets: [],
      });

      // #1421: realized-cost telemetry for the completed generation.
      await this.recordGenerationCost({
        jobId,
        userId,
        path: result.provider,
        durationSeconds: result.durationSeconds,
        wallClockMs: providerWallClockMs ?? Date.now() - providerStartedAt,
        estimatedCostUsd: generationMetadata.cost,
        sellPriceCents: this.credits.costForDurationCents(durationSeconds),
      });

      this.logger.log(`Generation job ${jobId} completed: track=${trackId}, release=${release.id}`);
      return { trackId, releaseId: release.id };
    } catch (error: any) {
      this.logger.error(`Generation job ${jobId} failed: ${error?.message || error}`);

      this.eventBus.publish({
        eventName: 'generation.failed',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId,
        userId,
        error: normalizeGenerationErrorMessage(error),
      });

      // #1421: record realized cost for a failure that happened after the
      // provider call was entered — cold-start/provider failures still incur
      // GPU/API cost worth reconciling. The exact Lyria variant is unknown on
      // failure, so the baseline path key is used (both variants default to the
      // same rate). Best-effort and isolated: never masks the original error.
      // A provider content block is not billed upstream, so it records no cost.
      if (providerCallStarted && !(error instanceof LyriaBlockedError)) {
        const wallClockMs = providerWallClockMs ?? Date.now() - providerStartedAt;
        const failurePath = 'lyria-002';
        await this.recordGenerationCost({
          jobId,
          userId,
          path: failurePath,
          durationSeconds,
          wallClockMs,
          estimatedCostUsd: estimateGenerationCostUsd(failurePath, durationSeconds),
          sellPriceCents: this.credits.costForDurationCents(durationSeconds),
        });
      }

      throw error; // Let BullMQ handle retries
    }
  }

  /**
   * Get the status of a generation job from BullMQ.
   */
  async getStatus(jobId: string): Promise<GenerationStatusResponse> {
    const job = await this.generationQueue.getJob(jobId);

    if (!job) {
      // Job may have been cleaned up by BullMQ after completion — check DB
      const completed = await this.findGeneratedReleaseForJob(jobId);
      if (completed) {
        return await this.buildCompletedStatusResponse(jobId, completed);
      }

      return { jobId, status: 'failed', error: 'Job not found' };
    }

    const state = await job.getState();

    const statusMap: Record<string, GenerationStatusResponse['status']> = {
      waiting: 'queued',
      delayed: 'queued',
      active: 'generating',
      completed: 'completed',
      failed: 'failed',
    };

    const status = statusMap[state] || 'queued';
    const response: GenerationStatusResponse = {
      jobId,
      status,
      createdAt: job.timestamp ? new Date(job.timestamp).toISOString() : undefined,
    };

    if (state === 'completed') {
      const returned = job.returnvalue as Partial<GenerationJobResult> | undefined;
      if (returned?.trackId && returned?.releaseId) {
        return await this.buildCompletedStatusResponse(
          jobId,
          { trackId: returned.trackId, releaseId: returned.releaseId },
          response.createdAt,
        );
      } else {
        const completed = await this.findGeneratedReleaseForJob(jobId);
        if (completed) {
          return await this.buildCompletedStatusResponse(jobId, completed, response.createdAt);
        }
      }
    }

    if (state === 'failed') {
      response.error = normalizeGenerationErrorMessage(job.failedReason || 'Unknown error');
    }

    return response;
  }

  private async buildCompletedStatusResponse(
    jobId: string,
    completed: GenerationJobResult,
    createdAt?: string,
  ): Promise<GenerationStatusResponse> {
    const track = await prisma.track
      .findUnique({
        where: { id: completed.trackId },
        select: { generationMetadata: true },
      })
      .catch(() => null);
    const meta = sanitizeGenerationMetadataForClient(
      (track?.generationMetadata as Record<string, unknown> | null) ?? {},
    ) as Partial<GenerationMetadata>;
    const durationSeconds =
      typeof meta.durationSeconds === 'number' ? meta.durationSeconds : undefined;
    const costCents =
      typeof meta.quotedCostCents === 'number'
        ? meta.quotedCostCents
        : durationSeconds !== undefined
          ? this.credits.costForDurationCents(durationSeconds)
          : undefined;

    return {
      jobId,
      status: 'completed',
      trackId: completed.trackId,
      releaseId: completed.releaseId,
      ...(createdAt ? { createdAt } : {}),
      ...(meta.provider ? { provider: meta.provider } : {}),
      ...(meta.songPlan ? { songPlan: meta.songPlan } : {}),
      parentTrackId: meta.parentTrackId ?? null,
      rootTrackId: meta.rootTrackId ?? completed.trackId,
      versionNumber: typeof meta.versionNumber === 'number' ? meta.versionNumber : 1,
      editInstruction: meta.editInstruction ?? null,
      targetSection: meta.targetSection ?? null,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      ...(costCents !== undefined ? { costCents } : {}),
    };
  }

  /**
   * List version lineage for one AI-generated track owned by the caller (#2990).
   * Replaying any saved version locally is always $0.00.
   */
  async listTrackVersionsForCaller(
    trackId: string,
    userId: string,
  ): Promise<GenerationVersionRecord[]> {
    const target = await this.assertOwnedParentGenerationTrack(userId, trackId);
    const rootTrackId =
      (typeof target.meta.rootTrackId === 'string' && target.meta.rootTrackId) ||
      target.track.id;

    const releases = await prisma.release.findMany({
      where: { artistId: target.artistId, type: 'ai_generated' },
      orderBy: { createdAt: 'asc' },
      include: {
        tracks: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            title: true,
            generationMetadata: true,
            createdAt: true,
          },
        },
      },
    });

    const versions: GenerationVersionRecord[] = [];
    for (const release of releases) {
      for (const track of release.tracks) {
        const meta = sanitizeGenerationMetadataForClient(
          (track.generationMetadata as Record<string, unknown> | null) ?? {},
        ) as Partial<GenerationMetadata>;
        const candidateRoot = meta.rootTrackId || track.id;
        if (track.id !== rootTrackId && candidateRoot !== rootTrackId) {
          continue;
        }
        const durationSeconds = meta.durationSeconds || 30;
        const costCents =
          typeof meta.quotedCostCents === 'number'
            ? meta.quotedCostCents
            : this.credits.costForDurationCents(durationSeconds);
        versions.push({
          releaseId: release.id,
          trackId: track.id,
          artistId: target.artistId,
          versionNumber:
            typeof meta.versionNumber === 'number' ? meta.versionNumber : versions.length + 1,
          parentTrackId: meta.parentTrackId ?? null,
          rootTrackId: candidateRoot,
          provider: meta.provider || 'lyria-4',
          title: track.title,
          prompt: meta.prompt || track.title,
          negativePrompt: meta.negativePrompt ?? null,
          editInstruction: meta.editInstruction ?? null,
          targetSection: meta.targetSection ?? null,
          songPlan: (meta.songPlan as LyriaSongPlan | undefined) ?? null,
          durationSeconds,
          costCents,
          generatedAt: meta.generatedAt || release.createdAt.toISOString(),
          audioUri: `/catalog/releases/${release.id}/tracks/${track.id}/stream`,
          aiDisclosureLevel: 'ALL',
        });
      }
    }

    versions.sort((a, b) =>
      a.versionNumber !== b.versionNumber
        ? a.versionNumber - b.versionNumber
        : a.generatedAt.localeCompare(b.generatedAt),
    );
    return versions;
  }

  private async findGeneratedReleaseForJob(jobId: string): Promise<GenerationJobResult | null> {
    const release = await prisma.release.findFirst({
      where: {
        type: 'ai_generated',
        tracks: { some: { generationMetadata: { path: ['jobId'], equals: jobId } } },
      },
      include: { tracks: { select: { id: true } } },
    }).catch(() => null);

    if (!release || release.tracks.length === 0) {
      return null;
    }

    return {
      trackId: release.tracks[0].id,
      releaseId: release.id,
    };
  }

  /**
   * List AI-generated tracks for the given user.
   */
  async listUserGenerations(userId: string, limit = 50, offset = 0) {
    // Find the user's artist(s)
    const artist = await prisma.artist.findFirst({ where: { userId } });
    if (!artist) return [];

    const releases = await prisma.release.findMany({
      where: { artistId: artist.id, type: 'ai_generated' },
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit,
      include: {
        tracks: {
          include: {
            stems: { where: { type: 'master', isCurrent: true }, take: 1 },
          },
        },
      },
    });

    return releases.flatMap((release) =>
      release.tracks.map((track) => {
        const meta = sanitizeGenerationMetadataForClient(
          (track.generationMetadata as Record<string, unknown> | null) ?? {},
        ) as any;
        return {
          releaseId: release.id,
          trackId: track.id,
          artistId: artist.id,
          title: track.title,
          prompt: meta.prompt || track.title,
          negativePrompt: meta.negativePrompt || null,
          seed: meta.seed ?? null,
          provider: meta.provider || 'lyria-002',
          generatedAt: meta.generatedAt || release.createdAt.toISOString(),
          durationSeconds: meta.durationSeconds || 30,
          cost: meta.cost || this.calculateGenerationCost(meta.durationSeconds || 30, meta.provider),
          audioUri: `/catalog/releases/${release.id}/tracks/${track.id}/stream`,
          songPlan: meta.songPlan ?? null,
          parentTrackId: meta.parentTrackId ?? null,
          rootTrackId: meta.rootTrackId ?? track.id,
          versionNumber: typeof meta.versionNumber === 'number' ? meta.versionNumber : 1,
          editInstruction: meta.editInstruction ?? null,
          targetSection: meta.targetSection ?? null,
          aiDisclosureLevel: 'ALL' as const,
        };
      }),
    );
  }

  /**
   * Get analytics & rate limit status for a user.
   */
  async getAnalytics(userId: string) {
    // ---- total generations & cost ----
    const artist = await prisma.artist.findFirst({ where: { userId } });
    let totalGenerations = 0;
    let totalCost = 0;

    if (artist) {
      const releases = await prisma.release.findMany({
        where: { artistId: artist.id, type: 'ai_generated' },
        include: {
          tracks: {
            select: {
              generationMetadata: true,
            },
          },
        },
      });

      totalGenerations = releases.length;
      totalCost = +releases
        .flatMap((release) => release.tracks)
        .reduce((sum, track) => {
          const meta = (track.generationMetadata as any) || {};
          return sum + (meta.cost || this.calculateGenerationCost(meta.durationSeconds || 30, meta.provider));
        }, 0)
        .toFixed(2);
    }

    // ---- rate limit state ----
    const now = Date.now();
    const entry = this.rateLimits.get(userId);
    let used = 0;
    let resetsAt: string | null = null;

    if (entry) {
      const activeTimestamps = entry.timestamps.filter(
        (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
      );
      used = activeTimestamps.length;
      if (activeTimestamps.length > 0) {
        resetsAt = new Date(
          Math.min(...activeTimestamps) + RATE_LIMIT_WINDOW_MS,
        ).toISOString();
      }
    }

    return {
      totalGenerations,
      totalCost,
      rateLimit: {
        remaining: Math.max(0, this.maxPerHour - used),
        limit: this.maxPerHour,
        resetsAt,
      },
    };
  }

  /**
   * Peek at the per-user rate-limit window WITHOUT recording a hit (#1422).
   *
   * Reads the same in-memory sliding-window state `enforceRateLimit` mutates,
   * but only prunes/reads locally — it never writes back, so calling it is
   * side-effect free and safe to expose to the Usage & Billing aggregation.
   * Mirrors the shape produced inline by `getAnalytics`, but returns `resetsAt`
   * as a Date (the aggregator serialises to ISO).
   */
  getGenerationRateLimitStatus(userId: string): {
    remaining: number;
    limit: number;
    windowMs: number;
    resetsAt: Date | null;
  } {
    const now = Date.now();
    const entry = this.rateLimits.get(userId);
    let used = 0;
    let resetsAt: Date | null = null;

    if (entry) {
      const activeTimestamps = entry.timestamps.filter(
        (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
      );
      used = activeTimestamps.length;
      if (activeTimestamps.length > 0) {
        resetsAt = new Date(Math.min(...activeTimestamps) + RATE_LIMIT_WINDOW_MS);
      }
    }

    return {
      remaining: Math.max(0, this.maxPerHour - used),
      limit: this.maxPerHour,
      windowMs: RATE_LIMIT_WINDOW_MS,
      resetsAt,
    };
  }

  /**
   * Enforce per-user rate limiting (sliding window).
   */
  private enforceRateLimit(userId: string): void {
    const now = Date.now();
    let entry = this.rateLimits.get(userId);

    if (!entry) {
      entry = { timestamps: [] };
      this.rateLimits.set(userId, entry);
    }

    // Remove timestamps outside the window
    entry.timestamps = entry.timestamps.filter(ts => now - ts < RATE_LIMIT_WINDOW_MS);

    if (entry.timestamps.length >= this.maxPerHour) {
      throw new BadRequestException(
        `Rate limit exceeded: maximum ${this.maxPerHour} generations per hour. Try again later.`,
      );
    }

    entry.timestamps.push(now);
  }

  // ---------------------------------------------------------------------------
  // Stem-Aware Generation — #336 subset
  // ---------------------------------------------------------------------------

  /**
   * Analyze a track's existing stems and determine which types are missing.
   * Returns suggested prompt + negative prompt for complementary generation.
   */
  async analyzeTrackStems(trackId: string): Promise<StemAnalysisResult> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      include: {
        stems: { where: { isCurrent: true }, select: { type: true } },
        release: { select: { title: true, genre: true } },
      },
    });

    if (!track) {
      throw new BadRequestException(`Track not found: ${trackId}`);
    }

    // Normalize stem types to lowercase; exclude 'original' which is the full track
    const presentTypes = [...new Set(
      track.stems
        .map(s => s.type.toLowerCase())
        .filter(t => t !== 'original'),
    )];

    const missingTypes = ALL_STEM_TYPES.filter(t => !presentTypes.includes(t));
    const genre = track.release?.genre || 'music';

    // Build a suggested prompt for the first missing stem
    const targetStem = missingTypes[0] || 'other';
    const suggestedPrompt = `${targetStem} stem, ${genre} style, complements existing ${presentTypes.join(', ')} stems`;

    // Negative prompt excludes what's already present
    const negativePrompt = presentTypes.length > 0
      ? presentTypes.map(t => `no ${t}`).join(', ')
      : '';

    return {
      trackId,
      trackTitle: track.title,
      releaseGenre: genre,
      presentTypes,
      missingTypes,
      suggestedPrompt,
      negativePrompt,
    };
  }

  /**
   * Generate a complementary stem for a track.
   * Auto-derives the prompt and negative prompt from existing stems.
   */
  async generateComplementaryStem(
    trackId: string,
    stemType: string,
    userId: string,
  ): Promise<{ jobId: string }> {
    const analysis = await this.analyzeTrackStems(trackId);

    // Validate the requested stem type is actually missing
    if (!analysis.missingTypes.includes(stemType)) {
      throw new BadRequestException(
        `Stem type '${stemType}' already present on track '${analysis.trackTitle}'. ` +
        `Missing types: ${analysis.missingTypes.join(', ') || 'none'}`,
      );
    }

    const genre = analysis.releaseGenre || 'music';
    const prompt = `${stemType} stem, ${genre} style, complements existing ${analysis.presentTypes.join(', ')} stems`;

    // Negative prompt: exclude existing stem types so Lyria doesn't duplicate them
    const negativePrompt = analysis.presentTypes.length > 0
      ? analysis.presentTypes.map(t => `no ${t}`).join(', ')
      : undefined;

    this.logger.log(
      `Generating complementary ${stemType} for track ${trackId} — ` +
      `prompt: "${prompt}", negativePrompt: "${negativePrompt}"`,
    );

    // Use the agent artist ID for complementary generations
    const artistId = process.env.AGENT_ARTIST_ID || 'agent';

    return this.createGeneration(
      { prompt, negativePrompt, artistId, durationSeconds: 30 },
      userId,
    );
  }

  /**
   * #1421: best-effort realized-cost telemetry for a settled generation. Writes
   * a GenerationCostRecord and emits generation.cost_recorded. Fully isolated
   * from the generation outcome — every failure is logged and swallowed so a
   * telemetry error can never fail or refund a generation.
   */
  private async recordGenerationCost(input: {
    jobId: string;
    userId: string;
    path: string;
    durationSeconds: number;
    wallClockMs: number;
    estimatedCostUsd: number;
    sellPriceCents: number;
  }): Promise<void> {
    try {
      const wallClockMs = Math.max(0, Math.round(input.wallClockMs));
      const durationSeconds = Math.max(0, Math.round(input.durationSeconds));
      const coldStart = inferColdStart(input.path, wallClockMs);
      await prisma.generationCostRecord.create({
        data: {
          jobId: input.jobId,
          userId: input.userId,
          path: input.path,
          durationSeconds,
          wallClockMs,
          estimatedCostUsd: input.estimatedCostUsd,
          sellPriceCents: input.sellPriceCents,
          coldStart,
        },
      });
      this.eventBus.publish({
        eventName: 'generation.cost_recorded',
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        jobId: input.jobId,
        userId: input.userId,
        path: input.path,
        durationSeconds,
        wallClockMs,
        estimatedCostUsd: input.estimatedCostUsd,
        sellPriceCents: input.sellPriceCents,
        coldStart,
      });
    } catch (error: any) {
      this.logger.warn(
        `Failed to record generation cost telemetry for job ${input.jobId}: ${error?.message ?? error}`,
      );
    }
  }

  private calculateGenerationCost(durationSeconds: number, provider?: string): number {
    // Behavior-preserving: the per-path cost model defaults to the historical
    // flat $0.06/30s (#1421), so with default config this returns the same
    // value as the previous inline arithmetic for every provider.
    return estimateGenerationCostUsd(provider ?? 'lyria-002', durationSeconds);
  }

  /**
   * Reads a parent version's continuation signature from object storage
   * (or the inline copy older versions carried). Missing is fine: the edit
   * then runs as an audio-reference refinement.
   */
  private async loadContinuationSignature(
    meta: Partial<GenerationMetadata>,
  ): Promise<string | undefined> {
    if (meta.continuationSignatureUri) {
      const stored = await this.storageProvider
        .download(meta.continuationSignatureUri)
        .catch(() => null);
      if (stored && stored.length > 0) return stored.toString('utf8');
    }
    return meta.continuationSignature || undefined;
  }

  private audioExtensionForMimeType(mimeType: string): string {
    switch (mimeType) {
      case 'audio/wav':
        return '.wav';
      case 'audio/mpeg':
        return '.mp3';
      default:
        return '.bin';
    }
  }

  async publishGeneration(
    trackId: string,
    dto: PublishGenerationDto,
    userId: string,
    artworkFile?: Express.Multer.File,
  ) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      include: { release: true },
    });

    if (!track) {
      throw new NotFoundException('Track not found');
    }

    const artist = await prisma.artist.findUnique({ where: { userId } });
    if (!artist || track.release.artistId !== artist.id) {
      throw new UnauthorizedException('Not authorized to publish this track');
    }

    const validatedArtwork = artworkFile
      ? validateArtworkUpload(artworkFile, { field: 'Artwork' })
      : undefined;

    const updatedRelease = await prisma.release.update({
      where: { id: track.releaseId },
      data: {
        title: dto.title,
        primaryArtist: dto.artist,
        genre: dto.genre,
        label: dto.label,
        featuredArtists: dto.featuredArtists,
        releaseDate: dto.releaseDate ? new Date(dto.releaseDate) : undefined,
        status: 'published',
        ...(artworkFile && {
          artworkData: toPrismaBytes(artworkFile.buffer),
          artworkMimeType: validatedArtwork!.mimeType,
          artworkRevision: { increment: 1 },
        }),
      },
      select: {
        id: true,
        artworkMimeType: true,
        artworkRevision: true,
      },
    });

    const disclosureChanged =
      track.aiDisclosureLevel !== 'ALL' ||
      track.aiDisclosureSource !== 'resonate_native';
    const disclosedAt = new Date();
    await prisma.track.update({
      where: { id: trackId },
      data: {
        title: dto.title,
        artist: dto.artist,
        aiDisclosureLevel: 'ALL',
        aiContributionFacets: [],
        aiDisclosureSource: 'resonate_native',
        aiDisclosureVersion: AI_DISCLOSURE_VERSION,
        aiDeclaredAt: disclosedAt,
      },
    });

    await this.ensureAiGenerationRightsProvenance(track.releaseId);

    if (disclosureChanged) {
      this.eventBus.publish({
        eventName: 'catalog.ai_disclosure_recorded',
        eventVersion: 1,
        occurredAt: disclosedAt.toISOString(),
        releaseId: track.releaseId,
        trackId,
        level: 'ALL',
        source: 'resonate_native',
        facets: [],
      });
    }

    return {
      success: true,
      releaseId: track.releaseId,
      artworkRevision: updatedRelease.artworkRevision,
      artworkUrl: updatedRelease.artworkMimeType
        ? `/catalog/releases/${track.releaseId}/artwork/v${updatedRelease.artworkRevision}`
        : null,
    };
  }

  private async ensureAiGenerationRightsProvenance(releaseId: string) {
    await prisma.$transaction(async (tx) => {
      const release = await tx.release.findUnique({
        where: { id: releaseId },
        include: {
          artist: { select: { id: true, userId: true } },
          tracks: {
            select: {
              id: true,
              title: true,
              generationMetadata: true,
            },
          },
        },
      });

      if (!release || release.type !== 'ai_generated') {
        return;
      }

      const generatedTrackIds = release.tracks
        .filter((candidate) => candidate.generationMetadata)
        .map((candidate) => candidate.id);
      const generatedTrack = release.tracks.find((candidate) => candidate.generationMetadata);
      if (!generatedTrack) {
        return;
      }

      const metadata = (generatedTrack.generationMetadata as GenerationMetadata | null) || null;

      await tx.release.update({
        where: { id: release.id },
        data: {
          rightsRoute: 'STANDARD_ESCROW',
          rightsFlags: [],
          rightsReason: AI_GENERATION_RIGHTS_REASON,
          rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
          rightsSourceType: AI_GENERATION_RIGHTS_SOURCE,
          rightsEvaluatedAt: new Date(),
        },
      });

      await tx.track.updateMany({
        where: {
          releaseId: release.id,
          id: { in: generatedTrackIds },
        },
        data: {
          rightsRoute: 'STANDARD_ESCROW',
          rightsFlags: [],
          rightsReason: AI_GENERATION_RIGHTS_REASON,
          rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
          rightsEvaluatedAt: new Date(),
        },
      });

      if (!release.artist.userId) {
        throw new BadRequestException('Generated release manager profile is not attached to a user');
      }

      await this.recordAiGenerationRightsProvenance(tx, {
        releaseId: release.id,
        artistId: release.artist.id,
        trackId: generatedTrack.id,
        title: generatedTrack.title,
        prompt: metadata?.prompt || generatedTrack.title,
        provider: metadata?.provider || 'unknown',
        generatedAt: metadata?.generatedAt || release.createdAt.toISOString(),
        synthIdPresent: Boolean(metadata?.synthIdPresent),
        seed: metadata?.seed,
        durationSeconds: metadata?.durationSeconds,
        userId: release.artist.userId,
      });
    });
  }

  private async recordAiGenerationRightsProvenance(
    tx: Prisma.TransactionClient,
    input: {
      releaseId: string;
      artistId: string;
      trackId: string;
      title: string;
      prompt: string;
      provider: string;
      generatedAt: string;
      synthIdPresent?: boolean;
      seed?: number | null;
      durationSeconds?: number | null;
      userId: string;
    },
  ) {
    const latestRequest = await tx.releaseRightsUpgradeRequest.findFirst({
      where: {
        releaseId: input.releaseId,
      },
      orderBy: { createdAt: 'desc' },
      include: { evidenceBundles: true },
    });
    const existingRequest =
      latestRequest?.requestedByAddress === AI_GENERATION_RIGHTS_ACTOR ? latestRequest : null;

    const request = existingRequest
      ? await tx.releaseRightsUpgradeRequest.update({
          where: { id: existingRequest.id },
          data: {
            status: 'approved_standard_escrow',
            requestedRoute: 'STANDARD_ESCROW',
            currentRouteAtSubmission: 'STANDARD_ESCROW',
            summary: AI_GENERATION_RIGHTS_REASON,
            decisionReason: AI_GENERATION_RIGHTS_REASON,
            reviewedBy: AI_GENERATION_RIGHTS_ACTOR,
            reviewedAt: new Date(),
          },
          include: { evidenceBundles: true },
        })
      : await tx.releaseRightsUpgradeRequest.create({
          data: {
            releaseId: input.releaseId,
            artistId: input.artistId,
            requestedByAddress: AI_GENERATION_RIGHTS_ACTOR,
            status: 'approved_standard_escrow',
            requestedRoute: 'STANDARD_ESCROW',
            currentRouteAtSubmission: 'STANDARD_ESCROW',
            summary: AI_GENERATION_RIGHTS_REASON,
            decisionReason: AI_GENERATION_RIGHTS_REASON,
            reviewedBy: AI_GENERATION_RIGHTS_ACTOR,
            reviewedAt: new Date(),
          },
          include: { evidenceBundles: true },
        });

    if (request.evidenceBundles.some((bundle) => bundle.purpose === 'ops_review')) {
      return;
    }

    await tx.rightsEvidenceBundle.create({
      data: {
        rightsUpgradeRequestId: request.id,
        subjectType: 'release',
        subjectId: input.releaseId,
        submittedByRole: 'system',
        submittedByAddress: AI_GENERATION_RIGHTS_ACTOR,
        purpose: 'ops_review',
        summary: AI_GENERATION_RIGHTS_REASON,
        evidences: {
          create: [
            {
              subjectType: 'release',
              subjectId: input.releaseId,
              submittedByRole: 'system',
              submittedByAddress: AI_GENERATION_RIGHTS_ACTOR,
              kind: 'rights_metadata',
              title: 'Resonate AI generation provenance',
              description:
                `Track "${input.title}" was generated by ${input.provider} through Resonate on ${input.generatedAt}.`,
              sourceLabel: 'Resonate generation service',
              claimedRightsholder: 'Resonate AI generation policy',
              releaseTitle: input.title,
              strength: 'very_high',
              verificationStatus: 'system_generated',
              metadata: {
                source: AI_GENERATION_RIGHTS_SOURCE,
                trackId: input.trackId,
                userId: input.userId,
                prompt: input.prompt,
                provider: input.provider,
                generatedAt: input.generatedAt,
                synthIdPresent: Boolean(input.synthIdPresent),
                seed: input.seed ?? null,
                durationSeconds: input.durationSeconds ?? null,
              },
            },
          ],
        },
      },
    });
  }

  /**
   * Generate cover artwork from a text prompt using Gemini's image generation.
   * Uses the existing GOOGLE_AI_API_KEY.
   */
  async generateArtwork(prompt: string): Promise<{ imageData: string; mimeType: string }> {
    const apiKey = process.env.GOOGLE_AI_API_KEY;
    if (!apiKey) {
      throw new BadRequestException('Image generation not configured — GOOGLE_AI_API_KEY missing');
    }

    const artworkPrompt = `Generate album cover artwork for a music release. Style: modern, vibrant, high quality digital art suitable for a square album cover. Description: ${prompt}`;

    // Use the image-generation-capable model
    const model = 'gemini-2.5-flash-image';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    this.logger.log(`[Artwork] Calling Gemini ${model} with prompt: "${prompt}"`);

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: artworkPrompt }],
        }],
        generationConfig: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      this.logger.error(`Gemini image generation failed: ${response.status} ${errText}`);
      throw new BadRequestException(`Image generation failed: ${response.statusText}`);
    }

    const data = await response.json() as any;

    // Extract the inline image data from the response
    const candidates = data?.candidates;
    if (!candidates?.length) {
      throw new BadRequestException('No image was generated — try a different prompt');
    }

    const parts = candidates[0]?.content?.parts;
    if (!parts?.length) {
      throw new BadRequestException('No image was generated — try a different prompt');
    }

    // Find the image part (inlineData with mimeType starting with "image/")
    const imagePart = parts.find((p: any) => p.inlineData?.mimeType?.startsWith('image/'));
    if (!imagePart) {
      throw new BadRequestException('No image was generated — try rephrasing your prompt');
    }

    return {
      imageData: imagePart.inlineData.data,  // base64 encoded
      mimeType: imagePart.inlineData.mimeType,
    };
  }
}
