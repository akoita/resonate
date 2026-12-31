import { Type } from "class-transformer";
import { IsNumber, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { SignInEmailProofDto } from "../email/email.dto";
import type { AuthMode } from "./signup_faucet.service";

/**
 * Sign-in bodies (#2197). Type checks only: unknown fields pass through, and
 * the controller keeps the signature, nonce and chain checks. The verify route
 * answers every failure with a 200 `{ status }` body, so these only turn a
 * wrong-typed field into a `400` before any signature work starts.
 */
export class AuthNonceDto {
  @IsString()
  address!: string;
}

export class AuthVerifyDto {
  @IsString()
  address!: string;

  @IsString()
  message!: string;

  @IsString()
  signature!: `0x${string}`;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsString()
  authMode?: AuthMode;

  @IsOptional()
  @IsNumber()
  chainId?: number;

  /** Local dev (31337): EOA that signed; we verify this and issue the token for `address`. */
  @IsOptional()
  @IsString()
  signerAddress?: string;

  /** P-256 public key coordinates for passkey identity continuity. */
  @IsOptional()
  @IsString()
  pubKeyX?: string;

  @IsOptional()
  @IsString()
  pubKeyY?: string;

  /** #2662: the invitation code a new account signs up with, in invitation mode. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  inviteCode?: string;

  /**
   * #2876: for an account opened through the sign-in provider (email code or
   * Google), the provider read that says which address it belongs to. Only
   * used to refuse a second account for an address that already has one.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => SignInEmailProofDto)
  signInEmailProof?: SignInEmailProofDto;
}

/** #2877: record an email sign-in the person's passkey has just approved. */
export class AddEmailSignerDto {
  @IsString()
  @MaxLength(42)
  signerAddress!: string;

  @IsString()
  @MaxLength(64)
  passkeyPubX!: string;

  @IsString()
  @MaxLength(64)
  passkeyPubY!: string;

  @IsString()
  @MaxLength(66)
  passkeyIdHash!: string;

  @IsOptional()
  @IsString()
  @MaxLength(42)
  ownAccountAddress?: string;
}

export class EmailSignerLookupDto {
  @IsString()
  @MaxLength(42)
  signerAddress!: string;
}

/** #2877: record a passkey the account's main key has just installed. */
export class AddPasskeySignerDto {
  @IsString()
  @MaxLength(64)
  pubX!: string;

  @IsString()
  @MaxLength(64)
  pubY!: string;

  @IsString()
  @MaxLength(66)
  idHash!: string;

  @IsString()
  @MaxLength(40)
  issuedAt!: string;

  /** The new passkey's signature over the proof message, through the account. */
  @IsString()
  @MaxLength(8192)
  signature!: string;
}

export class PasskeySignerLookupDto {
  @IsString()
  @MaxLength(64)
  pubKeyX!: string;

  @IsString()
  @MaxLength(64)
  pubKeyY!: string;
}
