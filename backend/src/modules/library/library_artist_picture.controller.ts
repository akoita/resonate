import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { IsString, MaxLength, MinLength } from "class-validator";
import type { Request, Response } from "express";
import { minutes, trackByUser } from "../shared/rate_limits";
import { LibraryArtistPictureService } from "./library_artist_picture.service";
import { PERSONAL_UPLOAD_MAX_ARTWORK_BYTES } from "./personal_upload.config";
import { readBody } from "./personal_upload.controller";

export class RenameLibraryArtistPictureDto {
  @IsString() @MinLength(1) @MaxLength(200)
  from!: string;

  @IsString() @MinLength(1) @MaxLength(200)
  to!: string;
}

/**
 * Pictures a listener chose for the artists of their own music (#3081). Every
 * route is scoped to the signed-in account except the file route, which an
 * image element calls without a session and which checks a signed link.
 */
@Controller("library/artist-pictures")
export class LibraryArtistPictureController {
  constructor(private readonly pictures: LibraryArtistPictureService) {}

  @UseGuards(AuthGuard("jwt"))
  @Get()
  list(@Req() req: Request) {
    return this.pictures.list(userIdOf(req));
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
  @Put()
  async set(@Req() req: Request, @Query("name") name: unknown, @Headers("content-type") mimeType?: string) {
    return this.pictures.set(userIdOf(req), name, await readBody(req, PERSONAL_UPLOAD_MAX_ARTWORK_BYTES), mimeType);
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
  @Post("rename")
  @HttpCode(200)
  async rename(@Req() req: Request, @Body() body: RenameLibraryArtistPictureDto) {
    return { picture: await this.pictures.rename(userIdOf(req), body.from, body.to) };
  }

  @UseGuards(AuthGuard("jwt"))
  @Delete()
  @HttpCode(204)
  remove(@Req() req: Request, @Query("name") name: unknown) {
    return this.pictures.remove(userIdOf(req), name);
  }

  @Get(":id/file")
  file(@Param("id") id: string, @Query("t") token: unknown, @Res() res: Response) {
    return this.pictures.sendFile(id, token, res);
  }
}

function userIdOf(req: Request): string {
  return (req as unknown as { user: { userId: string } }).user.userId;
}
