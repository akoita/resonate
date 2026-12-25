import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { RequireSurface } from "../product_surfaces/product_surface.guard";
import { hours, minutes, trackByUser } from "../shared/rate_limits";
import { PERSONAL_UPLOAD_MAX_ARTWORK_BYTES, PERSONAL_UPLOAD_PART_BYTES } from "./personal_upload.config";
import { StartPersonalUploadDto } from "./personal_upload.dto";
import { PersonalUploadService } from "./personal_upload.service";

/**
 * A listener's own music, sent once and played on all their devices. Every
 * route is scoped to the signed-in account except the two file routes, which
 * media elements call without a session and which check a signed link instead.
 */
@Controller("library/uploads")
export class PersonalUploadController {
  constructor(private readonly uploads: PersonalUploadService) {}

  @UseGuards(AuthGuard("jwt"))
  @Get()
  overview(@Req() req: Request) {
    return this.uploads.overview(userIdOf(req));
  }

  @UseGuards(AuthGuard("jwt"))
  @RequireSurface("personalUploads")
  @Throttle({ default: { limit: 600, ttl: hours(1), getTracker: trackByUser } })
  @Post()
  start(@Req() req: Request, @Body() body: StartPersonalUploadDto) {
    return this.uploads.start(userIdOf(req), body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 240, ttl: minutes(1), getTracker: trackByUser } })
  @Put(":id/parts/:index")
  async part(@Req() req: Request, @Param("id") id: string, @Param("index", ParseIntPipe) index: number) {
    return this.uploads.receivePart(userIdOf(req), id, index, await readBody(req, PERSONAL_UPLOAD_PART_BYTES));
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 120, ttl: minutes(1), getTracker: trackByUser } })
  @Put(":id/artwork")
  async artwork(@Req() req: Request, @Param("id") id: string, @Headers("content-type") mimeType?: string) {
    return this.uploads.setArtwork(
      userIdOf(req),
      id,
      await readBody(req, PERSONAL_UPLOAD_MAX_ARTWORK_BYTES),
      mimeType,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Post(":id/complete")
  @HttpCode(200)
  complete(@Req() req: Request, @Param("id") id: string) {
    return this.uploads.complete(userIdOf(req), id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Delete(":id")
  @HttpCode(204)
  remove(@Req() req: Request, @Param("id") id: string) {
    return this.uploads.remove(userIdOf(req), id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 120, ttl: minutes(1), getTracker: trackByUser } })
  @Get(":id/link")
  link(@Req() req: Request, @Param("id") id: string) {
    return this.uploads.audioLink(userIdOf(req), id);
  }

  @Get(":id/audio")
  audio(
    @Param("id") id: string,
    @Query("t") token: unknown,
    @Headers("range") range: string | undefined,
    @Res() res: Response,
  ) {
    return this.uploads.sendAudio(id, token, range, res);
  }

  @Get(":id/artwork")
  artworkFile(@Param("id") id: string, @Query("t") token: unknown, @Res() res: Response) {
    return this.uploads.sendArtwork(id, token, res);
  }
}

function userIdOf(req: Request): string {
  return (req as unknown as { user: { userId: string } }).user.userId;
}

/** Reads a binary body without trusting its declared length. */
export async function readBody(req: Request, maxBytes: number): Promise<Buffer> {
  if (Number(req.headers["content-length"] ?? 0) > maxBytes) throw new PayloadTooLargeException();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new PayloadTooLargeException();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks, size);
}
