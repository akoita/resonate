import { IsIn, IsOptional, IsString } from "class-validator";

export const ARTIST_UPLOADS_FOR = ["own", "managed"] as const;
export type ArtistUploadsFor = (typeof ARTIST_UPLOADS_FOR)[number];

/** Body of `POST /artists` (#2197). Type checks only; both values are written as given. */
export class CreateArtistProfileDto {
  @IsString()
  displayName!: string;

  /** Optional since #3031: artist setup no longer asks for it. */
  @IsOptional()
  @IsString()
  payoutAddress?: string;

  /** Whose music the account uploads. Optional: other clients may not ask. */
  @IsOptional()
  @IsIn(ARTIST_UPLOADS_FOR)
  uploadsFor?: ArtistUploadsFor;
}
