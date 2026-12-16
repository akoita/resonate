import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class CreateLyria4QuoteDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/i, {
    message: "inputHash must be a 64-character SHA-256 hex digest",
  })
  inputHash!: string;

  @IsInt()
  @Min(1)
  startBar!: number;

  @IsInt()
  @Min(1)
  @Max(16)
  bars!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  startSeconds!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.1)
  @Max(30)
  durationSeconds!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  accompanimentRole!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  prompt!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  stemIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  inputBytes?: number;
}

export class EnqueueLyria4JobDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  quoteId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  quoteSignature!: string;

  @IsString()
  @IsNotEmpty()
  expiresAt!: string;

  @IsInt()
  @Min(1)
  quotedCostCents!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  policyVersion!: string;

  @IsString()
  @IsNotEmpty()
  grantId!: string;

  @IsBoolean()
  userApprovedQuote!: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  idempotencyKey!: string;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/i, {
    message: "inputHash must be a 64-character SHA-256 hex digest",
  })
  inputHash!: string;

  @IsInt()
  @Min(1)
  startBar!: number;

  @IsInt()
  @Min(1)
  @Max(16)
  bars!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  startSeconds!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.1)
  @Max(30)
  durationSeconds!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  accompanimentRole!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  prompt!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  stemIds?: string[];
}

export class UpdateLyria4JobDecisionDto {
  @IsIn(["undecided", "kept", "discarded"])
  decision!: "undecided" | "kept" | "discarded";
}

export class VerifyLyria4PreservationDto {
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(0.5)
  fadeSeconds?: number;
}
