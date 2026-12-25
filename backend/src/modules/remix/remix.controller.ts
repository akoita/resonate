import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { Response } from "express";
import { RemixService } from "./remix.service";
import { CreateLegacyRemixDto } from "./remix-legacy.dto";
import { RemixEligibilityService } from "./remix-eligibility.service";
import {
  RemixProjectService,
  type RemixProjectStemUpdate,
  REMIX_EXPORT_VARIANTS,
  type RemixExportVariant,
} from "./remix-project.service";
import { RemixWorkerPrewarmService } from "./remix-worker-prewarm.service";
import {
  RemixGenerationProviderError,
  validateRemixGenerationConstraints,
  type RemixGenerationConstraints,
  type RemixGenerationErrorCode,
} from "./remix-generation.provider";
import { GeneratePartsDto } from "./remix-parts.dto";
import {
  CreateRemixProjectDto,
  ExportRemixDraftDto,
  UpdateRemixProjectDto,
} from "./remix-project.dto";
import { RemixApprovalService } from "./remix-approval.service";
import {
  DecideRemixApprovalDto,
  RequestRemixApprovalDto,
} from "./remix-approval.dto";
import { Lyria4AccompanimentJobService } from "./lyria4-accompaniment-job.service";
import {
  CreateLyria4QuoteDto,
  EnqueueLyria4JobDto,
  UpdateLyria4JobDecisionDto,
  VerifyLyria4PreservationDto,
} from "./lyria4-pilot.dto";

const GENERATION_ERROR_STATUS: Record<RemixGenerationErrorCode, number> = {
  provider_disabled: 503,
  provider_unavailable: 503,
  invalid_input: 400,
  provider_rejected: 422,
};

@Controller("remix")
export class RemixController {
  constructor(
    private readonly remixService: RemixService,
    private readonly eligibilityService: RemixEligibilityService,
    private readonly projectService: RemixProjectService,
    private readonly workerPrewarmService: RemixWorkerPrewarmService,
    private readonly approvalService: RemixApprovalService,
    @Optional() private readonly lyria4JobService?: Lyria4AccompanimentJobService,
  ) {}

  private requireLyria4JobService(): Lyria4AccompanimentJobService {
    if (!this.lyria4JobService) {
      throw new NotFoundException("Lyria 4 pilot job service is not wired.");
    }
    return this.lyria4JobService;
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("eligibility")
  checkEligibility(
    @Req() req: any,
    @Query("trackId") trackId?: string,
    @Query("stemIds") stemIds?: string,
    /** Mashups (#2560): the second source; each stem is checked against its own track. */
    @Query("secondaryTrackId") secondaryTrackId?: string,
    /**
     * #2682: the caller's own project. Its sources and current draft version
     * are used, so an artist's approval of that version counts.
     */
    @Query("projectId") projectId?: string,
  ) {
    this.workerPrewarmService.prewarm();
    if (projectId?.trim()) {
      return this.projectService.getProjectEligibility(
        req.user.userId,
        projectId.trim(),
      );
    }
    if (!trackId) {
      throw new BadRequestException("trackId query parameter is required");
    }
    const parsedStemIds = stemIds
      ? stemIds
          .split(",")
          .map((stemId) => stemId.trim())
          .filter(Boolean)
      : undefined;
    if (secondaryTrackId?.trim()) {
      return this.eligibilityService.checkSourcesEligibility({
        userId: req.user.userId,
        sourceTrackId: trackId,
        secondarySourceTrackId: secondaryTrackId.trim(),
        stemIds: parsedStemIds ?? [],
      });
    }
    return this.eligibilityService.checkEligibility({
      userId: req.user.userId,
      trackId,
      stemIds: parsedStemIds,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects")
  createProject(
    @Req() req: any,
    @Body() body: CreateRemixProjectDto,
  ) {
    return this.projectService.createProject({
      userId: req.user.userId,
      sourceTrackId: body.sourceTrackId,
      stemIds: body.stemIds,
      title: body.title,
      mode: body.mode,
      prompt: body.prompt,
    });
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects")
  listProjects(@Req() req: any) {
    return this.projectService.listProjects(req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/draft-audio")
  async getDraftAudio(
    @Req() req: any,
    @Param("id") id: string,
    @Headers("range") range: string,
    @Res() res: Response,
    /** Archived version key (#1320); absent = the current draft. */
    @Query("jobId") jobId?: string,
  ) {
    const audio = await this.projectService.getDraftAudio(
      req.user.userId,
      id,
      jobId,
    );
    this.sendAudioResponse(audio, range, res);
  }

  /**
   * Deletes an archived draft version and its stored audio (#1910).
   * Owner-only (identity from the JWT); published projects 409; the current
   * draft and unknown versions 404. Returns the updated project read shape.
   */
  @UseGuards(AuthGuard("jwt"))
  @Delete("projects/:id/drafts/:jobId")
  deleteDraftVersion(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
  ) {
    return this.projectService.deleteDraftVersion(req.user.userId, id, jobId);
  }

  /** Tracks the owner can pair with this draft as the second source (#2560). */
  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/mashup-candidates")
  listMashupCandidates(
    @Req() req: any,
    @Param("id") id: string,
    @Query("q") q?: string,
  ) {
    return this.projectService.listMashupCandidates(req.user.userId, id, q);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id")
  getProject(@Req() req: any, @Param("id") id: string) {
    this.workerPrewarmService.prewarm();
    return this.projectService.getProject(req.user.userId, id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Patch("projects/:id")
  updateProject(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: UpdateRemixProjectDto,
  ) {
    return this.projectService.updateProject(req.user.userId, id, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/generate")
  async generateDraft(
    @Req() req: any,
    @Param("id") id: string,
    @Body()
    body: {
      constraints?: RemixGenerationConstraints;
      retry?: boolean;
      force?: boolean;
      /** Targeted per-stem operation (#1316); validated in the service. */
      stemTransform?: { kind: "replace_stem" | "add_layer"; stemId?: string };
      /** #2550: also render pre-master stems (stem_mix, Pro). */
      renderStems?: boolean;
    } = {},
  ) {
    if (
      body?.renderStems !== undefined &&
      typeof body.renderStems !== "boolean"
    ) {
      throw new BadRequestException("renderStems must be a boolean");
    }
    // Bounds before any project/provider work (#1162): out-of-range
    // durations or tempos must never reach a paid provider.
    const constraintProblems = validateRemixGenerationConstraints(
      body?.constraints,
    );
    if (constraintProblems.length > 0) {
      throw new BadRequestException({
        message: "Invalid generation constraints",
        problems: constraintProblems,
      });
    }
    try {
      return await this.projectService.generateDraft(req.user.userId, id, {
        constraints: body?.constraints,
        retry: body?.retry,
        force: body?.force,
        ...(body?.renderStems === true ? { renderStems: true } : {}),
        // Only the documented fields pass through; the service validates
        // kind/stemId against the live project.
        ...(body?.stemTransform
          ? {
              stemTransform: {
                kind: body.stemTransform.kind,
                ...(body.stemTransform.stemId
                  ? { stemId: body.stemTransform.stemId }
                  : {}),
              },
            }
          : {}),
      });
    } catch (error) {
      if (error instanceof RemixGenerationProviderError) {
        // Normalized provider error contract consumed by the studio panel.
        throw new HttpException(
          {
            code: error.code,
            message: error.message,
            retryable: error.retryable,
          },
          GENERATION_ERROR_STATUS[error.code],
        );
      }
      throw error;
    }
  }

  /**
   * Starts a batch of AI part takes (#1901): 202 with the pending takes and
   * `{ quoteCents }` (takes × the canonical per-30 s generation price).
   * Owner-only (identity from the JWT). Refusals happen before any work:
   * 400 invalid_input / parts_unsupported / part_too_long, 402 insufficient
   * credits, 403 eligibility, 409 no_tempo_grid / take_limit_reached /
   * project_published, 422 prompt_rejected, 429 rate limit, 503
   * provider_disabled.
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/parts/generate")
  @HttpCode(202)
  async generateParts(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: GeneratePartsDto,
  ) {
    try {
      // Only the documented fields pass through.
      return await this.projectService.generatePartTakes(req.user.userId, id, {
        role: body?.role,
        bars: body?.bars,
        style: body?.style,
        takes: body?.takes,
      });
    } catch (error) {
      if (error instanceof RemixGenerationProviderError) {
        throw new HttpException(
          {
            code: error.code,
            message: error.message,
            retryable: error.retryable,
          },
          GENERATION_ERROR_STATUS[error.code],
        );
      }
      throw error;
    }
  }

  /** Streams a completed take's conformed FLAC with range support (#1901). */
  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/parts/takes/:takeId/audio")
  async getPartTakeAudio(
    @Req() req: any,
    @Param("id") id: string,
    @Param("takeId") takeId: string,
    @Headers("range") range: string,
    @Res() res: Response,
  ) {
    const audio = await this.projectService.getPartTakeAudio(
      req.user.userId,
      id,
      takeId,
    );
    this.sendAudioResponse(audio, range, res);
  }

  /**
   * Deletes a take and its audio (#1901). Owner-only; 409 take_in_use when a
   * part names it, 409 take_processing while it is generating.
   */
  @UseGuards(AuthGuard("jwt"))
  @Delete("projects/:id/parts/takes/:takeId")
  deletePartTake(
    @Req() req: any,
    @Param("id") id: string,
    @Param("takeId") takeId: string,
  ) {
    return this.projectService.deletePartTake(req.user.userId, id, takeId);
  }

  /**
   * Publishes a completed draft as a catalog remix release (#1196, E2).
   * Owner-only; eligibility is re-checked server-side at publish time and
   * publish_resonate is enforced on top of `allowed`.
   */
  /** #2682: who must approve this remix and where its current version stands. */
  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/approval")
  getApprovalState(@Req() req: any, @Param("id") id: string) {
    return this.approvalService.projectState(req.user.userId, id);
  }

  /** #2682: ask the source artist(s) to approve the current draft version. */
  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/approval")
  requestApproval(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: RequestRemixApprovalDto,
  ) {
    return this.approvalService.requestApproval(req.user.userId, id, {
      message: body?.message,
    });
  }

  /** #2682: approval requests for the artists this account answers for. */
  @UseGuards(AuthGuard("jwt"))
  @Get("approvals")
  listIncomingApprovals(@Req() req: any, @Query("status") status?: string) {
    return this.approvalService.listIncoming(req.user.userId, status || undefined);
  }

  /** #2682: the exact version the artist is asked about. */
  @UseGuards(AuthGuard("jwt"))
  @Get("approvals/:id/audio")
  async getApprovalAudio(
    @Req() req: any,
    @Param("id") id: string,
    @Headers("range") range: string,
    @Res() res: Response,
  ) {
    const audio = await this.approvalService.previewAudio(req.user.userId, id);
    this.sendAudioResponse(audio, range, res);
  }

  /** #2682: the artist approves or declines one version. */
  @UseGuards(AuthGuard("jwt"))
  @Post("approvals/:id/decision")
  @HttpCode(200)
  decideApproval(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: DecideRemixApprovalDto,
  ) {
    return this.approvalService.decide(req.user.userId, id, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/publish")
  publishProject(@Req() req: any, @Param("id") id: string) {
    return this.projectService.publishProject(req.user.userId, id);
  }

  /**
   * Exports a completed draft as a downloadable file (#1323). Owner-only;
   * eligibility is re-checked server-side at export time and the `export`
   * action (granted by a COMMERCIAL license on the source stems) is enforced
   * on top of `allowed`. Streams the render bytes as an attachment.
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/export")
  async exportDraft(
    @Req() req: any,
    @Param("id") id: string,
    @Res() res: Response,
    @Body() body?: ExportRemixDraftDto,
  ) {
    // #2540: `{ variant: "dj_extended" }` returns a zip with the DJ extended
    // audio and its beat grid + cues sidecar; #2550: `{ variant: "stems" }`
    // streams the draft's pre-master stems as a zip; no body = the draft.
    const variant = body?.variant ?? "draft";
    if (
      typeof variant !== "string" ||
      !(REMIX_EXPORT_VARIANTS as readonly string[]).includes(variant)
    ) {
      throw new BadRequestException(
        `variant must be one of ${REMIX_EXPORT_VARIANTS.join(", ")}`,
      );
    }
    const download = await this.projectService.exportDraft(
      req.user.userId,
      id,
      variant as RemixExportVariant,
    );
    if ("streamed" in download) {
      await this.sendStreamedDownload(download, res);
      return;
    }
    this.sendDownloadResponse(download, res);
  }

  /**
   * Legacy compatibility endpoint. Creates an in-memory remix record for the
   * early event-flow experiment. Durable remix work must use
   * POST /remix/projects; this endpoint is slated for removal with the Remix
   * Studio frontend slices (#894+).
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("create")
  create(
    @Req() req: any,
    @Body() body: CreateLegacyRemixDto,
  ) {
    return this.remixService.createRemix({
      // Creator identity always comes from the JWT, never the request body.
      creatorId: req.user.userId,
      sourceTrackId: body.sourceTrackId,
      stemIds: body.stemIds,
      title: body.title,
    });
  }

  /** Legacy compatibility read for the in-memory remix experiment. */
  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/lyria4/quote")
  @HttpCode(200)
  createLyria4Quote(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: CreateLyria4QuoteDto,
  ) {
    return this.requireLyria4JobService().createQuote(req.user.userId, id, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/lyria4/jobs")
  enqueueLyria4Job(
    @Req() req: any,
    @Param("id") id: string,
    @Body() body: EnqueueLyria4JobDto,
  ) {
    return this.requireLyria4JobService().enqueueJob(req.user.userId, id, body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/lyria4/jobs")
  listLyria4Jobs(@Req() req: any, @Param("id") id: string) {
    return this.requireLyria4JobService().listJobs(req.user.userId, id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/lyria4/jobs/:jobId")
  getLyria4Job(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
  ) {
    return this.requireLyria4JobService().getJob(req.user.userId, id, jobId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Patch("projects/:id/lyria4/jobs/:jobId/decision")
  setLyria4JobDecision(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
    @Body() body: UpdateLyria4JobDecisionDto,
  ) {
    return this.requireLyria4JobService().setJobDecision(
      req.user.userId,
      id,
      jobId,
      body,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/lyria4/jobs/:jobId/verify-preservation")
  @HttpCode(200)
  verifyLyria4JobPreservation(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
    @Body() body: VerifyLyria4PreservationDto,
  ) {
    return this.requireLyria4JobService().verifyPreservationBeforeMaster(
      req.user.userId,
      id,
      jobId,
      body,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/lyria4/jobs/:jobId/cancel")
  @HttpCode(200)
  cancelLyria4Job(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
  ) {
    return this.requireLyria4JobService().cancelJob(req.user.userId, id, jobId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("projects/:id/lyria4/jobs/:jobId/reconcile")
  @HttpCode(200)
  reconcileLyria4Job(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
  ) {
    return this.requireLyria4JobService().reconcileJob(
      req.user.userId,
      id,
      jobId,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("projects/:id/lyria4/jobs/:jobId/audio")
  async getLyria4JobAudio(
    @Req() req: any,
    @Param("id") id: string,
    @Param("jobId") jobId: string,
    @Headers("range") range: string,
    @Res() res: Response,
  ) {
    const audio = await this.requireLyria4JobService().getJobAudio(
      req.user.userId,
      id,
      jobId,
    );
    this.sendAudioResponse(
      { data: audio.buffer, mimeType: audio.mimeType },
      range,
      res,
    );
  }

  /** Legacy compatibility read for the in-memory remix experiment. */
  @UseGuards(AuthGuard("jwt"))
  @Get(":remixId")
  get(@Param("remixId") remixId: string) {
    return this.remixService.getRemix(remixId);
  }

  private sendAudioResponse(
    audio: { data: Buffer; mimeType?: string | null },
    range: string,
    res: Response,
  ) {
    const fileSize = audio.data.length;
    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = Number.parseInt(parts[0], 10);
      const parsedEnd = parts[1] ? Number.parseInt(parts[1], 10) : fileSize - 1;
      if (!Number.isFinite(start) || start >= fileSize) {
        res.status(416).set({ "Content-Range": `bytes */${fileSize}` }).send();
        return;
      }
      const boundedEnd = Number.isFinite(parsedEnd)
        ? Math.min(parsedEnd, fileSize - 1)
        : fileSize - 1;
      if (boundedEnd < start) {
        res.status(416).set({ "Content-Range": `bytes */${fileSize}` }).send();
        return;
      }
      const chunk = audio.data.subarray(start, boundedEnd + 1);
      res.status(206).set({
        "Content-Range": `bytes ${start}-${boundedEnd}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunk.length,
        "Content-Type": audio.mimeType || "audio/mpeg",
        "Cache-Control": "private, no-store",
      });
      res.end(chunk);
      return;
    }

    res.set({
      "Content-Length": fileSize,
      "Content-Type": audio.mimeType || "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    });
    res.end(audio.data);
  }

  /**
   * Writes the export render as a download (#1323): full body, no range, with
   * a Content-Disposition attachment header. The filename is already sanitized
   * by the service; it is wrapped in quotes so a space in the title cannot
   * split the header value.
   */
  /**
   * Streams a large export (#2550) without Content-Length (chunked), one
   * chunk at a time with backpressure, so it is never buffered whole. A
   * failure after the headers went out aborts the connection: the client
   * sees a failed download, never a truncated "complete" zip.
   */
  private async sendStreamedDownload(
    download: {
      mimeType: string;
      filename: string;
      writeTo(write: (chunk: Buffer) => Promise<void>): Promise<void>;
    },
    res: Response,
  ) {
    res.status(200).set({
      "Content-Type": download.mimeType,
      "Content-Disposition": `attachment; filename="${download.filename}"`,
      "Cache-Control": "private, no-store",
    });
    try {
      await download.writeTo(
        (chunk) =>
          new Promise<void>((resolve, reject) => {
            if (res.destroyed) {
              reject(new Error("The client closed the download."));
              return;
            }
            if (res.write(chunk)) resolve();
            else {
              res.once("drain", () => resolve());
              res.once("close", () =>
                reject(new Error("The client closed the download.")),
              );
            }
          }),
      );
      res.end();
    } catch {
      res.destroy();
    }
  }

  private sendDownloadResponse(
    download: { data: Buffer; mimeType: string; filename: string },
    res: Response,
  ) {
    res.set({
      "Content-Length": download.data.length,
      "Content-Type": download.mimeType || "audio/mpeg",
      "Content-Disposition": `attachment; filename="${download.filename}"`,
      "Cache-Control": "private, no-store",
    });
    res.end(download.data);
  }
}
