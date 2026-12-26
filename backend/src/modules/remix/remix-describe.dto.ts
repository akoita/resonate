import { IsString, MaxLength, MinLength } from "class-validator";
import { REMIX_DESCRIBE_MAX_TEXT_LENGTH } from "./remix-describe-reader";

/** A "Describe it" sentence the studio's own parser left partly unread. */
export class ReadRemixDescriptionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(REMIX_DESCRIBE_MAX_TEXT_LENGTH)
  text!: string;
}
