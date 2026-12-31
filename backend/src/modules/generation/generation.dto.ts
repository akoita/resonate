import { IsString, IsOptional, IsNumber, IsInt, IsNotEmpty, MaxLength, Min, Max, IsIn } from 'class-validator';
import type { LyriaSongPlan } from './lyria-song-plan';

export const SUPPORTED_GENERATION_DURATIONS = [30, 60, 120, 180, 240, 300] as const;
export type SupportedGenerationDuration = typeof SUPPORTED_GENERATION_DURATIONS[number];

export class CreateGenerationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  prompt!: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  negativePrompt?: string;

  @IsInt()
  @IsOptional()
  @Min(0)
  @Max(2147483647)
  seed?: number;

  @IsNumber()
  @IsOptional()
  @IsIn(SUPPORTED_GENERATION_DURATIONS)
  durationSeconds?: SupportedGenerationDuration;

  /**
   * Artist profile to publish under. Optional: when omitted the job processor
   * uses the caller's own profile, or creates a creator profile for a listener
   * (#3000). When set over HTTP it must be
   * an artist the caller owns (GenerationService.createGenerationForCaller).
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  artistId?: string;

  /** Parent AI-generated track ID when branching an iterative edit (#2990). */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  parentTrackId?: string;

  /** Natural-language edit directive when refining an existing generated track (#2990). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  editInstruction?: string;

  /** Selected section label / timestamp range from the song plan (#2990). */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetSection?: string;
}

export class CreateGenerationQuoteDto {
  @IsNumber()
  @IsOptional()
  @IsIn(SUPPORTED_GENERATION_DURATIONS)
  durationSeconds?: SupportedGenerationDuration;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  parentTrackId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetSection?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  editInstruction?: string;
}

export interface GenerationQuoteResponse {
  provider: 'lyria-002' | 'lyria-3-pro-preview' | 'lyria-4';
  durationSeconds: SupportedGenerationDuration;
  costCents: number;
  replayCostCents: 0;
  isEditTurn: boolean;
  targetSection: string | null;
  remainingBalanceCents: number;
  sufficientBalance: boolean;
  aiDisclosureLevel: 'ALL';
}

export interface GenerationStatusResponse {
  jobId: string;
  status: 'queued' | 'generating' | 'storing' | 'finalizing' | 'completed' | 'failed';
  trackId?: string;
  releaseId?: string;
  error?: string;
  createdAt?: string;
  provider?: 'lyria-002' | 'lyria-3-pro-preview' | 'lyria-4';
  songPlan?: LyriaSongPlan;
  parentTrackId?: string | null;
  rootTrackId?: string | null;
  versionNumber?: number;
  editInstruction?: string | null;
  targetSection?: string | null;
  durationSeconds?: number;
  costCents?: number;
}

export interface GenerationVersionRecord {
  releaseId: string;
  trackId: string;
  artistId: string;
  versionNumber: number;
  parentTrackId: string | null;
  rootTrackId: string;
  provider: string;
  title: string;
  prompt: string;
  negativePrompt: string | null;
  editInstruction: string | null;
  targetSection: string | null;
  songPlan: LyriaSongPlan | null;
  durationSeconds: number;
  costCents: number;
  generatedAt: string;
  audioUri: string;
  aiDisclosureLevel: 'ALL';
}

export interface GenerationMetadata {
  jobId?: string;
  provider: 'lyria-002' | 'lyria-3-pro-preview' | 'lyria-4';
  prompt: string;
  negativePrompt?: string;
  seed: number;
  generatedAt: string;
  synthIdPresent: boolean;
  durationSeconds: number;
  sampleRate: number;
  cost: number;
  quotedCostCents?: number;
  songPlan?: LyriaSongPlan;
  parentTrackId?: string;
  rootTrackId?: string;
  versionNumber?: number;
  editInstruction?: string;
  targetSection?: string;
  /**
   * Storage location of the provider's opaque continuation signature for this
   * version. Server-side only; stripped before returning to clients.
   */
  continuationSignatureUri?: string;
  /** @deprecated Inline signature written before it moved to object storage. */
  continuationSignature?: string;
}

/**
 * All stem types recognized by the platform.
 * Demucs produces: vocals, drums, bass, other.
 * Extended set includes piano and guitar (6-stem htdemucs_6s model).
 */
export const ALL_STEM_TYPES = ['vocals', 'drums', 'bass', 'piano', 'guitar', 'other'] as const;
export type StemType = typeof ALL_STEM_TYPES[number];

export class CreateComplementaryDto {
  @IsString()
  @IsNotEmpty()
  trackId!: string;

  @IsString()
  @IsNotEmpty()
  stemType!: string;
}

export class PublishGenerationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  artist!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  genre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsString()
  releaseDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  featuredArtists?: string;
}

export interface StemAnalysisResult {
  trackId: string;
  trackTitle: string;
  releaseGenre?: string;
  presentTypes: string[];
  missingTypes: string[];
  suggestedPrompt: string;
  negativePrompt: string;
}

/** Body of `POST /generation/artwork` (#2197); the controller trims and rejects an empty prompt. */
export class GenerateArtworkDto {
  @IsString()
  prompt!: string;
}
