import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

/**
 * Body of `PUT /catalog/releases/:releaseId/tracks/:trackId/artist-note`
 * (#2794). The length bound here is generous: the service normalizes the
 * text (whitespace, invisible characters) and enforces the real limit of
 * 280 characters and the no-links rule after authorizing the caller.
 */
export class SetTrackArtistNoteDto {
  @IsString()
  @MaxLength(2000)
  text!: string;

  /** True when the artist saved a draft from the artist assistant (#2798). */
  @IsOptional()
  @IsBoolean()
  assisted?: boolean;
}
