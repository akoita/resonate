import { ArrayMaxSize, IsArray, IsObject } from "class-validator";
import { RECENT_PAGES_CAP } from "./listening_recent_pages";

export class SaveRecentPagesDto {
  /** Each entry is checked by `normalizeRecentPage`; a malformed one is skipped. */
  @IsArray()
  @ArrayMaxSize(RECENT_PAGES_CAP)
  @IsObject({ each: true })
  pages!: Record<string, unknown>[];
}
