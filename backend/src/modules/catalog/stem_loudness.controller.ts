import { Controller, Get, NotFoundException, Param, Res } from "@nestjs/common";
import type { Response } from "express";
import { STREAM_CACHE_CONTROL } from "./stream_rendition.service";
import { StemLoudnessService, type TrackLoudness } from "./stem_loudness.service";

@Controller("catalog/tracks")
export class StemLoudnessController {
  constructor(private readonly loudness: StemLoudnessService) {}

  /**
   * GET /catalog/tracks/:trackId/loudness: how loud each part of the song is
   * over time, for anyone who may stream it. 404 when they may not, or while
   * nothing is measured yet.
   */
  @Get(":trackId/loudness")
  async getTrackLoudness(
    @Param("trackId") trackId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TrackLoudness> {
    const loudness = await this.loudness.forTrack(trackId);
    if (!loudness) throw new NotFoundException("No loudness for this track");
    res.set({ "Cache-Control": STREAM_CACHE_CONTROL });
    return loudness;
  }
}
