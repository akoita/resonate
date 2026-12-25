import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class StartPersonalUploadDto {
  /** The listener's own library row the file belongs to. */
  @IsString()
  @MaxLength(200)
  trackId!: string;

  @IsInt()
  @Min(0)
  sizeBytes!: number;

  /** As the browser read it. Reserves room until the server measures the file. */
  @IsOptional()
  @IsNumber()
  durationSeconds?: number | null;

  /** The listener confirmed they may keep a personal copy of this music. */
  @IsBoolean()
  rightsConfirmed!: boolean;

  /** The library row was just made for this file, and no device holds the file itself. */
  @IsOptional()
  @IsBoolean()
  newTrack?: boolean;
}
