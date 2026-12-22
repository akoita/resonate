import { IsOptional, IsString } from "class-validator";

/** Body of `POST /artists` (#2197). Type checks only; both values are written as given. */
export class CreateArtistProfileDto {
  @IsString()
  displayName!: string;

  /** Optional since #3031: artist setup no longer asks for it. */
  @IsOptional()
  @IsString()
  payoutAddress?: string;
}
