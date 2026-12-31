import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, Min } from "class-validator";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** `POST /plays/start` (#3012). */
export class StartPlayDto {
  @IsString()
  @Matches(ID_PATTERN)
  trackId!: string;

  @IsOptional()
  @IsIn(["listener", "external_agent", "ai_dj"])
  initiator?: string;

  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  playbackCommandId?: string;
}

/** `POST /plays/finish` (#3012). */
export class FinishPlayDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,64}$/)
  playToken!: string;

  @IsNumber()
  @Min(0)
  @Max(24 * 60 * 60)
  listenedSeconds!: number;
}
