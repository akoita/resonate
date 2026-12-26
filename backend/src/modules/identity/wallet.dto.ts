import { Type } from "class-transformer";
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from "class-validator";

/**
 * Wallet bodies (#2197). Type checks only: ownership (`assertOwnWalletOrAdmin`),
 * provider names, thresholds and amounts stay with the controller and services.
 * `fund` and `budget` write the number straight into the wallet row, so a string
 * there used to concatenate or fail inside Prisma instead of answering `400`.
 */
export class FundWalletDto {
  @IsString()
  userId!: string;

  @IsNumber()
  amountUsd!: number;
}

export class SetWalletBudgetDto {
  @IsString()
  userId!: string;

  @IsNumber()
  monthlyCapUsd!: number;

  @IsOptional()
  @IsBoolean()
  resetSpent?: boolean;
}

export class SetWalletProviderDto {
  @IsString()
  userId!: string;

  @IsString()
  provider!: "local" | "erc4337";
}

export class RefreshWalletDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  provider?: "local" | "erc4337";
}

export class ConfigurePaymasterDto {
  @IsNumber()
  sponsorMaxUsd!: number;

  @IsString()
  paymasterAddress!: string;
}

export class ResetPaymasterDto {
  @IsString()
  userId!: string;
}
