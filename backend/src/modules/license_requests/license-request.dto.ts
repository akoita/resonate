import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import {
  LICENSE_REQUEST_ANSWERS,
  LICENSE_REQUEST_CONTACT_MAX,
  LICENSE_REQUEST_KINDS,
  LICENSE_REQUEST_MEDIA_MAX,
  LICENSE_REQUEST_NAME_MAX,
  LICENSE_REQUEST_PROJECT_MAX,
  LICENSE_REQUEST_REPLY_MAX,
  type LicenseRequestAnswer,
  type LicenseRequestKind,
} from "./license-request.service";

/** Ask the artist of a track for a use that has no fixed price (#3133). */
export class CreateLicenseRequestDto {
  @IsString()
  @MaxLength(64)
  trackId!: string;

  @IsIn([...LICENSE_REQUEST_KINDS])
  kind!: LicenseRequestKind;

  @IsString()
  @MaxLength(LICENSE_REQUEST_NAME_MAX)
  requesterName!: string;

  @IsString()
  @MaxLength(LICENSE_REQUEST_PROJECT_MAX)
  project!: string;

  @IsOptional()
  @IsString()
  @MaxLength(LICENSE_REQUEST_MEDIA_MAX)
  media?: string;

  @IsOptional()
  @IsString()
  @MaxLength(LICENSE_REQUEST_CONTACT_MAX)
  contact?: string;
}

/** The artist's answer on one request (#3133). */
export class AnswerLicenseRequestDto {
  @IsIn([...LICENSE_REQUEST_ANSWERS])
  answer!: LicenseRequestAnswer;

  @IsOptional()
  @IsString()
  @MaxLength(LICENSE_REQUEST_REPLY_MAX)
  reply?: string;
}
