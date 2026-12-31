import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from "class-validator";
import { FLOW_MAX_TRACKS } from "./track_flow";

/** Body of `POST /catalog/tracks/flow`: the tracks to read flow facts for. */
export class TrackFlowDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(FLOW_MAX_TRACKS)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  trackIds!: string[];
}
