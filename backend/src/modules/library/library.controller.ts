import { Controller, Get, Post, Delete, Body, Param, UseGuards, Req, Query, HttpCode } from "@nestjs/common";
import type { Request } from "express";
import { AuthGuard } from "@nestjs/passport";
import { LibraryService } from "./library.service";
import { Throttle } from "@nestjs/throttler";
import {
    CatalogSwapPairsDto,
    DeleteLibraryTracksDto,
    RestoreOwnFilesDto,
    SaveLibraryTrackDto,
    SaveLibraryTracksDto,
} from "./library.dto";
import { AlbumLookupService } from "./album_lookup.service";
import { CatalogMatchesService } from "./catalog_matches.service";
import { PersonalUploadService } from "./personal_upload.service";
import { minutes, trackByUser } from "../shared/rate_limits";


@Controller("library")
@UseGuards(AuthGuard("jwt"))
export class LibraryController {
    constructor(
        private readonly libraryService: LibraryService,
        private readonly albumLookup: AlbumLookupService,
        private readonly personalUploads: PersonalUploadService,
        private readonly catalogMatches: CatalogMatchesService,
    ) {}

    /**
     * "Look up details" in Edit album (#2538): MusicBrainz releases for an
     * album of the listener's own files. Sends only artist, album and track
     * count, from this server (no account identifier reaches MusicBrainz).
     */
    @Throttle({ default: { limit: 20, ttl: minutes(1), getTracker: trackByUser } })
    @Get("lookup/releases")
    lookupReleases(
        @Query("artist") artist?: string,
        @Query("album") album?: string,
        @Query("tracks") tracks?: string,
    ) {
        return this.albumLookup.search({ artist, album, tracks });
    }

    /** Year, genre and label of the release the listener picked. */
    @Throttle({ default: { limit: 20, ttl: minutes(1), getTracker: trackByUser } })
    @Get("lookup/releases/:id")
    lookupReleaseDetails(@Param("id") id: string) {
        return this.albumLookup.details(id);
    }

    @Post("tracks")
    saveTrack(@Req() req: Request, @Body() body: SaveLibraryTrackDto) {
        return this.libraryService.saveTrack((req as any).user.userId, body);
    }

    @Post("tracks/batch")
    saveTracks(@Req() req: Request, @Body() body: SaveLibraryTracksDto) {
        return this.libraryService.saveTracks((req as any).user.userId, body.tracks);
    }

    @Get("tracks")
    async listTracks(@Req() req: Request, @Query("source") source?: string) {
        const userId = (req as any).user.userId;
        const tracks = await this.personalUploads.annotate(userId, await this.libraryService.listTracks(userId, source));
        return this.catalogMatches.annotate(userId, tracks);
    }

    /** The artist's own releases of songs the listener brought themselves (#3081). */
    @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
    @Get("tracks/catalog-matches")
    listCatalogMatches(@Req() req: Request) {
        return this.catalogMatches.list((req as any).user.userId);
    }

    /**
     * The listener's files whose place an artist's release takes right now
     * (#3180), so a device can follow a playlist or a queue that names the file.
     */
    @Get("tracks/catalog-swaps")
    listCatalogSwaps(@Req() req: Request) {
        return this.catalogMatches.swaps((req as any).user.userId);
    }

    /** Play the artists' releases in place of these files. Nothing is deleted. */
    @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
    @Post("tracks/catalog-swaps")
    @HttpCode(200)
    swapForCatalog(@Req() req: Request, @Body() body: CatalogSwapPairsDto) {
        return this.catalogMatches.swap((req as any).user.userId, body.pairs);
    }

    /** The listener's own files take their place back. */
    @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
    @Post("tracks/catalog-swaps/restore")
    @HttpCode(200)
    restoreOwnFiles(@Req() req: Request, @Body() body: RestoreOwnFilesDto) {
        return this.catalogMatches.restore((req as any).user.userId, body.trackIds);
    }

    /** "Not the same song": these pairs are not suggested again. */
    @Throttle({ default: { limit: 30, ttl: minutes(1), getTracker: trackByUser } })
    @Post("tracks/catalog-matches/decline")
    @HttpCode(200)
    declineCatalogMatches(@Req() req: Request, @Body() body: CatalogSwapPairsDto) {
        return this.catalogMatches.decline((req as any).user.userId, body.pairs);
    }

    @Get("tracks/:id")
    async getTrack(@Req() req: Request, @Param("id") id: string) {
        const userId = (req as any).user.userId;
        const found = await this.personalUploads.annotate(userId, [await this.libraryService.getTrack(userId, id)]);
        const [track] = await this.catalogMatches.annotate(userId, found);
        return track;
    }

    @Delete("tracks/batch")
    @HttpCode(200)
    deleteTracks(@Req() req: Request, @Body() body: DeleteLibraryTracksDto) {
        return this.libraryService.deleteTracks((req as any).user.userId, body.ids);
    }

    @Delete("tracks/local")
    @HttpCode(200)
    clearLocalTracks(@Req() req: Request) {
        return this.libraryService.clearLocalTracks((req as any).user.userId);
    }

    @Delete("tracks/:id")
    deleteTrack(@Req() req: Request, @Param("id") id: string) {
        return this.libraryService.deleteTrack((req as any).user.userId, id);
    }
}
