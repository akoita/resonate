import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Put,
  Request,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { AdminAudit, auditRef } from "../admin_audit/admin_audit.interceptor";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { parseByteRange } from "../storage/byte_range";
import { TRACK_INTRO_MAX_UPLOAD_BYTES } from "./track_artist_intro";
import { TrackArtistIntroService } from "./track_artist_intro.service";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";
import type { SignedInRequest } from "../auth/request_user";

/** Short and private: a taken-down intro must stop playing at once. */
const INTRO_CACHE_CONTROL = "private, max-age=60";

/** Sends the intro MP3, answering a single byte range as media elements ask. */
export function sendIntroAudio(data: Buffer, range: string | undefined, res: Response) {
  const total = data.length;
  const base = { "Accept-Ranges": "bytes", "Content-Type": "audio/mpeg", "Cache-Control": INTRO_CACHE_CONTROL };
  if (range) {
    const parsed = parseByteRange(range, total);
    if (!parsed) {
      res.status(416).set({ "Content-Range": `bytes */${total}` }).end();
      return;
    }
    res.status(206).set({
      ...base,
      "Content-Range": `bytes ${parsed.start}-${parsed.end}/${total}`,
      "Content-Length": String(parsed.end - parsed.start + 1),
    });
    res.end(data.subarray(parsed.start, parsed.end + 1));
    return;
  }
  res.status(200).set({ ...base, "Content-Length": String(total) });
  res.end(data);
}

/**
 * Artist-recorded intros (#2795). Upload and removal for the people who manage
 * the release, the audio for listeners, and an operator takedown.
 */
@Controller("catalog")
export class TrackArtistIntroController {
  constructor(private readonly intros: TrackArtistIntroService) {}

  /**
   * Save or replace a track's intro: multipart field `intro` (the recording or
   * file) and `ownVoice=true`. Authorization comes first; the own-voice
   * confirmation, type, size and duration are checked by the service.
   */
  @UseGuards(AuthGuard("jwt"))
  @Put("releases/:releaseId/tracks/:trackId/intro")
  @UseInterceptors(FileFieldsInterceptor([{ name: "intro", maxCount: 1 }], {
    limits: { fileSize: TRACK_INTRO_MAX_UPLOAD_BYTES, files: 1, fields: 4 },
  }))
  setIntro(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @UploadedFiles() files: { intro?: Express.Multer.File[] } | undefined,
    @Body("ownVoice") ownVoice: unknown,
    @Request() req: SignedInRequest,
  ) {
    return this.intros.setIntro(releaseId, trackId, req.user.userId, files?.intro?.[0], ownVoice);
  }

  @UseGuards(AuthGuard("jwt"))
  @Delete("releases/:releaseId/tracks/:trackId/intro")
  deleteIntro(@Param("releaseId") releaseId: string, @Param("trackId") trackId: string, @Request() req: SignedInRequest) {
    return this.intros.deleteIntro(releaseId, trackId, req.user.userId);
  }

  /** The intro as the people who manage the release hear it, to check before and after saving. */
  @UseGuards(AuthGuard("jwt"))
  @Get("releases/:releaseId/tracks/:trackId/intro/audio")
  async ownerAudio(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Headers("range") range: string | undefined,
    @Request() req: SignedInRequest,
    @Res() res: Response,
  ) {
    const data = await this.intros.getOwnerAudio(releaseId, trackId, req.user.userId);
    if (!data) throw new NotFoundException("No intro for this track.");
    sendIntroAudio(data, range, res);
  }

  /** The intro for listeners: only an active intro of a publicly playable track. */
  @SkipCatalogScope()
  @Get("tracks/:trackId/intro/audio")
  async publicAudio(@Param("trackId") trackId: string, @Headers("range") range: string | undefined, @Res() res: Response) {
    const data = await this.intros.getPublicAudio(trackId);
    if (!data) throw new NotFoundException("No intro for this track.");
    sendIntroAudio(data, range, res);
  }

  /** Take an intro down after a report: it stops playing everywhere at once. */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Delete("admin/tracks/:trackId/intro")
  @AdminAudit("catalog.artist_intro_removed", (c) => ({ detail: { trackId: auditRef(c.params.trackId) } }))
  removeIntro(@Param("trackId") trackId: string) {
    return this.intros.removeByOperator(trackId);
  }
}
