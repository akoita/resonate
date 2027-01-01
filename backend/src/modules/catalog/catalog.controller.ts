import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { CatalogService } from "./catalog.service";
import { type StreamableStemRecord } from "./catalog.types";
import { STREAM_CACHE_CONTROL, StreamRenditionService } from "./stream_rendition.service";
import { withPublicStemUris } from "./public_stem_uri";
import { FLOW_MAX_TRACKS, sanitizeFlowTrackIds } from "./track_flow";
import { TrackFlowDto } from "./track-flow.dto";
import { UpdateTrackDescriptorDto } from "./track-descriptor.dto";
import { SetTrackArtistNoteDto } from "./track-artist-note.dto";
import { CreateReleaseDto, UpdateReleaseDto } from "./release.dto";
import { trackDescriptorVocabulary } from "../descriptors/track_descriptor";
import { getArtworkMaxBytes } from "../shared/artwork-validation";
import {
  DiscoveryPopularityService,
  type PopularityWindow,
} from "./discovery-popularity.service";
import { AdminAudit, auditBody, auditRef } from "../admin_audit/admin_audit.interceptor";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";
import type { MaybeSignedInRequest, SignedInRequest } from "../auth/request_user";

/**
 * A cover, or 304 when the browser already has these exact bytes. "no-cache"
 * means it asks every time, so a replaced or withdrawn cover is never shown
 * from a stale copy; the tag spares it downloading an unchanged one again.
 */
function sendArtwork(
  res: Response,
  artwork: { data: Uint8Array; mimeType: string } | null,
): StreamableFile | undefined {
  if (!artwork) {
    res.status(404).send("Artwork not found");
    return undefined;
  }
  res.set({
    "Content-Type": artwork.mimeType,
    "Cache-Control": "no-cache",
    ETag: `"${createHash("sha256").update(artwork.data).digest("base64url")}"`,
  });
  if (res.req.fresh) {
    // Nest sends the empty answer itself (passthrough), so it isn't ended here.
    res.status(304);
    return undefined;
  }
  return new StreamableFile(artwork.data);
}

function parsePopularityWindow(value?: string): PopularityWindow | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "24h" || value === "7d" || value === "30d") return value;
  throw new BadRequestException("window must be one of 24h, 7d, 30d");
}

@Controller("catalog")
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly discoveryPopularity: DiscoveryPopularityService,
    private readonly renditions: StreamRenditionService,
  ) { }

  /**
   * Public audio delivery (#2661): a listener receives the streaming
   * rendition, never the archive file. Without a rendition the route answers
   * 503 "not ready", except for two kinds of row that never carry an archive a
   * listener could take: encrypted stems (ciphertext) and the local
   * development storage provider. Returns false when the caller should use
   * that legacy path.
   */
  private async servePublicRendition(
    stem: StreamableStemRecord,
    range: string | undefined,
    res: Response,
  ): Promise<boolean> {
    if (!stem.streamUri && (stem.isEncrypted || stem.storageProvider === "local")) {
      return false;
    }
    await this.renditions.sendRendition(stem, range, res);
    return true;
  }

  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Patch("credits/:creditId/identity")
  @AdminAudit("catalog_credit.identity_reviewed", (c) => ({ detail: { creditId: auditRef(c.params.creditId), artistId: auditRef(auditBody(c).artistId) } }))
  reviewCreditIdentity(
    @Param("creditId") creditId: string,
    @Body() body: { artistId?: unknown; note?: unknown },
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.reviewCreditIdentity(
      creditId,
      req.user.userId,
      req.user.role,
      body?.artistId,
      body?.note,
    );
  }

  /**
   * Take an artist's track note down after a report (#2794). The note stops
   * showing everywhere at once; the artist can write a new one.
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin", "operator")
  @Delete("admin/tracks/:trackId/artist-note")
  @AdminAudit("catalog.artist_note_removed", (c) => ({ detail: { trackId: auditRef(c.params.trackId) } }))
  removeTrackArtistNote(@Param("trackId") trackId: string) {
    return this.catalogService.removeTrackArtistNoteByOperator(trackId);
  }

  private sendAudioResponse(
    stem: { data: Buffer; mimeType?: string | null; range?: { start: number; end: number; total: number } },
    range: string,
    res: Response,
  ) {
    if (stem.range) {
      res.status(206).set({
        "Content-Range": `bytes ${stem.range.start}-${stem.range.end}/${stem.range.total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": stem.data.length,
        "Content-Type": stem.mimeType || "audio/mpeg",
        "Cache-Control": STREAM_CACHE_CONTROL,
      });

      res.end(stem.data);
      return;
    }

    const fileSize = stem.data.length;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

      if (start >= fileSize) {
        res.status(416).set({
          "Content-Range": `bytes */${fileSize}`,
        }).send();
        return;
      }

      const chunksize = end - start + 1;
      const file = stem.data.subarray(start, end + 1);

      res.status(206).set({
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunksize,
        "Content-Type": stem.mimeType || "audio/mpeg",
        "Cache-Control": STREAM_CACHE_CONTROL,
      });

      res.end(file);
      return;
    }

    res.set({
      "Content-Length": fileSize,
      "Content-Type": stem.mimeType || "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Cache-Control": STREAM_CACHE_CONTROL,
    });

    res.end(stem.data);
  }

  @SkipCatalogScope()
  @Get("releases/:releaseId/artwork")
  async getReleaseArtwork(@Param("releaseId") releaseId: string, @Res({ passthrough: true }) res: Response) {
    const artwork = await this.catalogService.getReleaseArtwork(releaseId);
    return sendArtwork(res, artwork);
  }

  @SkipCatalogScope()
  @Get("releases/:releaseId/artwork/v:artworkRevision")
  async getVersionedReleaseArtwork(
    @Param("releaseId") releaseId: string,
    @Param("artworkRevision") artworkRevision: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const artwork = await this.catalogService.getReleaseArtwork(releaseId, artworkRevision);
    return sendArtwork(res, artwork);
  }

  @SkipCatalogScope()
  @Get("stems/:stemId/blob")
  async getStemBlob(
    @Param("stemId") stemId: string,
    @Headers("range") range: string,
    @Res() res: Response
  ) {
    const streamable = await this.catalogService.resolvePublicStreamStem(stemId);
    if (streamable && streamable.source !== "official") {
      if (await this.servePublicRendition(streamable, range, res)) return;
    }
    const stem = await this.catalogService.getStemBlob(stemId, { range });
    if (!stem) {
      res.status(404).send("Stem data not found");
      return;
    }

    this.sendAudioResponse(stem, range, res);
  }

  @SkipCatalogScope()
  @Get("releases/:releaseId/tracks/:trackId/stream")
  async getTrackStream(
    @Param("trackId") trackId: string,
    @Headers("range") range: string,
    @Res() res: Response,
  ) {
    const streamable = await this.catalogService.resolveTrackStreamStem(trackId);
    if (streamable && (await this.servePublicRendition(streamable, range, res))) return;
    const streamData = await this.catalogService.getTrackStream(trackId, { range });
    if (!streamData) {
      res.status(404).send("Track audio not found");
      return;
    }

    this.sendAudioResponse(streamData, range, res);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("me/releases/:releaseId/tracks/:trackId/stream")
  async getMyTrackStream(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Headers("range") range: string,
    @Request() req: SignedInRequest,
    @Res() res: Response,
  ) {
    // The owner hears the rendition like everyone else once it exists; until
    // then the authenticated owner path may still play the archive.
    const rendition = await this.catalogService.resolveOwnerTrackRendition(releaseId, trackId, req.user.userId);
    if (rendition) {
      await this.renditions.sendRendition(rendition, range, res);
      return;
    }
    const streamData = await this.catalogService.getTrackStreamForUser(
      releaseId,
      trackId,
      req.user.userId,
      { range },
    );
    if (!streamData) {
      res.status(404).send("Track audio not found");
      return;
    }

    this.sendAudioResponse(streamData, range, res);
  }

  @SkipCatalogScope()
  @Get("stems/:stemId/preview")
  async getStemPreview(
    @Param("stemId") stemId: string,
    @Headers("range") range: string,
    @Res() res: Response
  ) {
    const streamable = await this.catalogService.resolvePublicStreamStem(stemId);
    if (streamable && streamable.source !== "official") {
      if (await this.servePublicRendition(streamable, range, res)) return;
    }
    const stem = await this.catalogService.getStemPreview(stemId, { range });
    this.sendAudioResponse(stem, range, res);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("me")
  listMe(@Request() req: SignedInRequest) {
    return this.catalogService.listByUserId(req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("me/releases/:releaseId")
  getMyRelease(
    @Param("releaseId") releaseId: string,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.getReleaseForUser(releaseId, req.user.userId);
  }

  /**
   * Withdraw a release from streaming (#1793).
   *
   * Owner-scoped: the release id comes from the path, but ownership is resolved
   * from the authenticated user through Artist inside the service — never from
   * the body. Withdrawal stops streaming only; purchases, library entries and
   * playlist references are untouched.
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("me/releases/:releaseId/withdraw")
  @HttpCode(200)
  withdrawRelease(
    @Param("releaseId") releaseId: string,
    @Body() body: { reason?: string } | undefined,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.withdrawRelease(releaseId, req.user.userId, {
      reason: body?.reason,
    });
  }

  /** Restore a withdrawn release to the status it held before withdrawal (#1793). */
  @UseGuards(AuthGuard("jwt"))
  @Post("me/releases/:releaseId/restore")
  @HttpCode(200)
  restoreRelease(
    @Param("releaseId") releaseId: string,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.restoreRelease(releaseId, req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("me/releases/:releaseId/artwork")
  async getMyReleaseArtwork(
    @Param("releaseId") releaseId: string,
    @Request() req: SignedInRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const artwork = await this.catalogService.getReleaseArtworkForUser(
      releaseId,
      req.user.userId,
    );
    return sendArtwork(res, artwork);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("me/releases/:releaseId/artwork/v:artworkRevision")
  async getVersionedMyReleaseArtwork(
    @Param("releaseId") releaseId: string,
    @Param("artworkRevision") artworkRevision: string,
    @Request() req: SignedInRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const artwork = await this.catalogService.getReleaseArtworkForUser(
      releaseId,
      req.user.userId,
      artworkRevision,
    );
    return sendArtwork(res, artwork);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post()
  create(
    @Request() req: SignedInRequest,
    @Body() body: CreateReleaseDto,
  ) {
    return this.catalogService.createRelease({
      ...body,
      userId: req.user.userId,
    });
  }

  @Get("published")
  listPublished(
    @Query("limit") limit?: string,
    @Query("primaryArtist") primaryArtist?: string,
    @Query("includeAiGenerated") includeAiGenerated?: string,
  ) {
    console.log(`[Catalog] Fetching published releases (limit: ${limit}, artist: ${primaryArtist})`);
    const parsedLimit = limit ? Number(limit) : 20;
    return this.catalogService
      .listPublished(Number.isNaN(parsedLimit) ? 20 : parsedLimit, primaryArtist, {
        includeAiGenerated: includeAiGenerated === "true",
      })
      .then(withPublicStemUris);
  }

  @Get("trending")
  getTrending(
    @Query("window") window?: string,
    @Query("genre") genre?: string,
    @Query("limit") limit?: string,
  ) {
    return this.discoveryPopularity.getTrendingTracks({
      window: parsePopularityWindow(window),
      genre,
      limit: limit ? Number(limit) || undefined : undefined,
    });
  }

  @Get("top-artists")
  getTopArtists(
    @Query("window") window?: string,
    @Query("genre") genre?: string,
    @Query("limit") limit?: string,
  ) {
    return this.discoveryPopularity.getTopArtists({
      window: parsePopularityWindow(window),
      genre,
      limit: limit ? Number(limit) || undefined : undefined,
    });
  }

  @Get("releases/:releaseId")
  getRelease(@Param("releaseId") releaseId: string) {
    return this.catalogService.getRelease(releaseId).then(withPublicStemUris);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get("tracks/:trackId/actions")
  getTrackActions(
    @Request() req: MaybeSignedInRequest,
    @Param("trackId") trackId: string,
    @Query("reason") reason?: string | string[],
    @Query("reasons") reasons?: string,
  ) {
    const recommendationReasons = [
      ...(Array.isArray(reason) ? reason : reason ? [reason] : []),
      ...(reasons ? reasons.split(",") : []),
    ];
    return this.catalogService.getPlayerTrackActions(trackId, {
      recommendationReasons,
      userId: req.user?.userId,
    });
  }

  /**
   * Flow facts: measured tempo, key and energy for up to 200 tracks, and the
   * same ids ordered so the list flows. Public facts of public tracks only.
   */
  @Post("tracks/flow")
  @HttpCode(200)
  getTrackFlow(@Body() body: TrackFlowDto) {
    const trackIds = sanitizeFlowTrackIds(body?.trackIds);
    if (!trackIds) {
      throw new BadRequestException(`trackIds must be a list of 1 to ${FLOW_MAX_TRACKS} track ids`);
    }
    return this.catalogService.getTrackFlow(trackIds);
  }

  /**
   * "About this track" (#2771): grounded facts, each with its source. The AI DJ
   * pick note is included only for the signed-in listener it was recorded for.
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Get("tracks/:trackId/about")
  async getTrackAbout(
    @Request() req: MaybeSignedInRequest,
    @Param("trackId") trackId: string,
    @Query("sessionId") sessionId?: string,
  ) {
    const about = await this.catalogService.getTrackAbout(trackId, {
      userId: req.user?.userId,
      sessionId: typeof sessionId === "string" && sessionId.length <= 100 ? sessionId : undefined,
    });
    if (!about) throw new NotFoundException("Track not found");
    return about;
  }

  @Get("tracks/:trackId")
  getTrack(@Param("trackId") trackId: string) {
    return this.catalogService.getTrack(trackId).then(withPublicStemUris);
  }

  @UseGuards(AuthGuard("jwt"))
  @Patch("releases/:releaseId")
  updateRelease(
    @Param("releaseId") releaseId: string,
    @Body() body: UpdateReleaseDto,
    @Request() req: SignedInRequest,
  ) {
    // Owner-scoped: the service verifies release.artist.userId === userId.
    return this.catalogService.updateRelease(releaseId, req.user.userId, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Patch("releases/:releaseId/tracks/:trackId/metadata")
  updateTrackMetadata(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Body() body: unknown,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.updateTrackMetadata(releaseId, trackId, req.user.userId, body);
  }

  /**
   * The vocabulary artists can correct a track's tags from (#2292): genre
   * families and sub-genre labels. Static, public, no personal data.
   */
  @Get("descriptor-vocabulary")
  getDescriptorVocabulary() {
    return trackDescriptorVocabulary();
  }

  /**
   * Correct a track's generated tags (#2292). Authorization is the service's:
   * the release owner or a manager with the track-metadata scope.
   */
  @UseGuards(AuthGuard("jwt"))
  @Put("releases/:releaseId/tracks/:trackId/descriptor")
  updateTrackDescriptor(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Body() body: UpdateTrackDescriptorDto,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.updateTrackDescriptor(releaseId, trackId, req.user.userId, body);
  }

  /**
   * Write or replace the artist's note on a track (#2794). Authorization is
   * the service's: the release owner or a manager with the track-metadata
   * scope. The text is checked after authorization.
   */
  @UseGuards(AuthGuard("jwt"))
  @Put("releases/:releaseId/tracks/:trackId/artist-note")
  setTrackArtistNote(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Body() body: SetTrackArtistNoteDto,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.setTrackArtistNote(releaseId, trackId, req.user.userId, body);
  }

  /**
   * The drafting assistant (#2798): a suggested note and mood tags from stored
   * facts. Nothing is saved; the artist edits or accepts it, then saves with
   * the PUT above (with `assisted: true`).
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("releases/:releaseId/tracks/:trackId/artist-note/draft")
  @HttpCode(200)
  draftTrackArtistNote(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.draftTrackArtistNote(releaseId, trackId, req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Delete("releases/:releaseId/tracks/:trackId/artist-note")
  deleteTrackArtistNote(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.deleteTrackArtistNote(releaseId, trackId, req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Delete("releases/:releaseId")
  deleteRelease(
    @Param("releaseId") releaseId: string,
    @Request() req: SignedInRequest,
  ) {
    return this.catalogService.deleteRelease(releaseId, req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Patch("releases/:releaseId/artwork")
  @UseInterceptors(FileFieldsInterceptor(
    [{ name: 'artwork', maxCount: 1 }],
    { limits: { fileSize: getArtworkMaxBytes() } },
  ))
  async updateArtwork(
    @Param("releaseId") releaseId: string,
    @UploadedFiles() files: { artwork?: Express.Multer.File[] },
    @Request() req: SignedInRequest
  ) {
    const artwork = files.artwork?.[0];
    if (!artwork) throw new BadRequestException("No artwork file provided");
    return this.catalogService.updateReleaseArtwork(releaseId, req.user.userId, {
      buffer: artwork.buffer,
      mimetype: artwork.mimetype
    });
  }

  @Get("artist/:artistId")
  listByArtist(@Param("artistId") artistId: string) {
    return this.catalogService.listByArtist(artistId).then(withPublicStemUris);
  }


  @UseGuards(AuthGuard("jwt"))
  @Get()
  search(
    @Query("q") query?: string,
    @Query("stemType") stemType?: string,
    @Query("hasIpnft") hasIpnft?: string,
    @Query("limit") limit?: string,
  ) {
    const parsedHasIpnft =
      hasIpnft === undefined ? undefined : hasIpnft === "true";
    const parsedLimit = limit ? Number(limit) : 50;
    return this.catalogService.search(query ?? "", {
      stemType,
      hasIpnft: parsedHasIpnft,
      limit: Number.isNaN(parsedLimit) ? 50 : parsedLimit,
    }).then(withPublicStemUris);
  }
}
