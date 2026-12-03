import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import type { AiDisclosureInput } from "./ai-disclosure.policy";
import { RELEASE_STATUSES } from "./catalog_values";

/**
 * Release bodies (#2197). Type checks only. Titles, credits, moods, dates and
 * the AI disclosure keep the service's own rules: `aiDisclosure` is left
 * undecorated because `normalizeAiDisclosureInput` answers its `400`s.
 */
export class ReleaseArtistCreditDto {
  @IsOptional()
  @IsString()
  artistId?: string | null;

  @IsOptional()
  @IsString()
  displayName?: string | null;

  /** The service falls back to "featured" when it is empty or absent. */
  @IsOptional()
  @IsString()
  role!: string;

  @IsOptional()
  @IsNumber()
  sortOrder?: number;
}

export class CreateReleaseTrackDto {
  @IsString()
  title!: string;

  @IsNumber()
  position!: number;

  @IsOptional()
  @IsBoolean()
  explicit?: boolean;

  aiDisclosure!: AiDisclosureInput;
}

export class CreateReleaseDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  primaryArtist?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  featuredArtists?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReleaseArtistCreditDto)
  artistCredits?: ReleaseArtistCreditDto[];

  @IsOptional()
  @IsString()
  genre?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  moods?: string[];

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  releaseDate?: string;

  @IsOptional()
  @IsBoolean()
  explicit?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateReleaseTrackDto)
  tracks?: CreateReleaseTrackDto[];
}

export class UpdateReleaseTrackDto {
  @IsString()
  id!: string;

  aiDisclosure!: AiDisclosureInput;
}

export class UpdateReleaseDto {
  @IsOptional()
  @IsString()
  title?: string;

  /** One of the published release statuses (#2851); anything else is refused. */
  @IsOptional()
  @IsIn(RELEASE_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  primaryArtist?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateReleaseTrackDto)
  tracks?: UpdateReleaseTrackDto[];

  /** Mood tags (#2798): replaces the release's tags. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  moods?: string[];
}
