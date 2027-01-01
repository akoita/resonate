import { CreateArtistProfileDto } from "./artist.dto";
import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Patch,
    Post,
    Query,
    Request,
    Res,
    StreamableFile,
    UploadedFile,
    UseGuards,
    UseInterceptors,
    Param,
    Logger,
    NotFoundException,
    Optional,
    ServiceUnavailableException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { Throttle } from "@nestjs/throttler";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { getArtworkMaxBytes } from "../shared/artwork-validation";
import { hours, trackByUser } from "../shared/rate_limits";
import { ArtistService } from "./artist.service";
import { ArtistEnrichmentService } from "./artist-enrichment.service";
import { InvitationsService } from "../invitations/invitations.service";
import { AdminAudit, auditBody, auditCode, auditRef } from "../admin_audit/admin_audit.interceptor";
import type { SignedInRequest } from "../auth/request_user";

const ARTIST_ENRICHMENT_THROTTLE = {
    default: {
        limit: 10,
        ttl: hours(1),
        getTracker: trackByUser,
    },
} as const;

const ARTIST_IMAGE_THROTTLE = {
    default: {
        limit: 30,
        ttl: hours(1),
        getTracker: trackByUser,
    },
} as const;

/** The profile as its owner sees it, without where the picture file is stored. */
function ownerView<T extends object | null | undefined>(artist: T) {
    if (!artist) return artist;
    const { imageStorageUri: _uri, imageMimeType: _mime, ...view } = artist as Record<string, unknown>;
    return view;
}

@Controller("artists")
export class ArtistController {
    private readonly logger = new Logger(ArtistController.name);

    constructor(
        private readonly artistService: ArtistService,
        @Optional() private readonly artistEnrichmentService?: ArtistEnrichmentService,
        @Optional() private readonly invitations?: InvitationsService,
    ) { }

    @UseGuards(AuthGuard("jwt"))
    @Get("me")
    async getMe(@Request() req: SignedInRequest) {
        return ownerView(await this.artistService.getProfile(req.user.userId));
    }

    // Declared before `@Get(":id")` so "search" is matched as a literal route
    // rather than being captured as an artist id param.
    @UseGuards(AuthGuard("jwt"))
    @Get("search")
    search(@Query("q") q?: string, @Query("limit") limit?: string) {
        const parsedLimit = limit ? Number.parseInt(limit, 10) : undefined;
        return this.artistService.searchByName(
            q ?? "",
            parsedLimit !== undefined && Number.isFinite(parsedLimit) ? parsedLimit : undefined,
        );
    }

    @UseGuards(AuthGuard("jwt"))
    @Get("claims/me")
    getMyClaims(@Request() req: SignedInRequest) {
        return this.artistService.getMyClaims(req.user.userId);
    }

    @UseGuards(AuthGuard("jwt"))
    @Get(":id/settings")
    getSettings(@Request() req: SignedInRequest, @Param("id") id: string) {
        return this.artistService.getSettings(req.user.userId, id);
    }

    @UseGuards(AuthGuard("jwt"))
    @Patch(":id/settings")
    updateSettings(
        @Request() req: SignedInRequest,
        @Param("id") id: string,
        @Body() body: { remixConsent?: unknown; uploadsFor?: unknown },
    ) {
        return this.artistService.updateSettings(req.user.userId, id, body);
    }

    @UseGuards(AuthGuard("jwt"))
    @Patch(":id")
    async updateProfile(
        @Request() req: SignedInRequest,
        @Param("id") id: string,
        @Body()
        body: {
            imageUrl?: unknown;
            summary?: unknown;
            socialLinks?: unknown;
            website?: unknown;
        },
    ) {
        return ownerView(await this.artistService.updateProfile(req.user.userId, id, body));
    }

    /** #3031: the artist's own picture, as a file instead of a web address. */
    @Throttle(ARTIST_IMAGE_THROTTLE)
    @UseGuards(AuthGuard("jwt"))
    @HttpCode(HttpStatus.OK)
    @Post(":id/image")
    @UseInterceptors(FileInterceptor("image", { limits: { fileSize: getArtworkMaxBytes(), files: 1 } }))
    async uploadImage(
        @Request() req: SignedInRequest,
        @Param("id") id: string,
        @UploadedFile() image?: Express.Multer.File,
    ) {
        return ownerView(await this.artistService.uploadImage(req.user.userId, id, image));
    }

    @Get(":id/image")
    async getImage(@Param("id") id: string, @Res({ passthrough: true }) res: Response) {
        const image = await this.artistService.getImage(id);
        if (!image) throw new NotFoundException("Artist picture not found");
        // The address changes with every upload, so a short public cache is safe.
        res.set({ "Content-Type": image.mimeType, "Cache-Control": "public, max-age=3600" });
        return new StreamableFile(image.data);
    }

    @Throttle(ARTIST_ENRICHMENT_THROTTLE)
    @UseGuards(AuthGuard("jwt"))
    @Get(":id/enrichment/candidates")
    async getEnrichmentCandidates(@Request() req: SignedInRequest, @Param("id") id: string) {
        const artist = await this.artistService.authorizeProfileEdit(req.user.userId, id);
        return this.requireArtistEnrichmentService().findCandidates(artist.displayName);
    }

    @Throttle(ARTIST_ENRICHMENT_THROTTLE)
    @UseGuards(AuthGuard("jwt"))
    @HttpCode(HttpStatus.OK)
    @Post(":id/enrichment/suggestions")
    async getEnrichmentSuggestions(
        @Request() req: SignedInRequest,
        @Param("id") id: string,
        @Body() body: { candidateId?: unknown },
    ) {
        const artist = await this.artistService.authorizeProfileEdit(req.user.userId, id);
        const result = await this.requireArtistEnrichmentService().buildSuggestions(body?.candidateId);
        // #2258: remember the resolved ids for the catalog attestation report.
        // Best-effort: the suggestions are the product here, and enrichment
        // repopulates the ids on its next run.
        try {
            await this.artistService.recordEnrichmentMatch(artist.id, result);
        } catch (error) {
            this.logger.warn(
                `Could not store enrichment ids for artist ${artist.id}: ${error instanceof Error ? error.message : "unknown error"}`,
            );
        }
        return result;
    }

    private requireArtistEnrichmentService(): ArtistEnrichmentService {
        if (!this.artistEnrichmentService) {
            throw new ServiceUnavailableException("Artist enrichment is unavailable");
        }
        return this.artistEnrichmentService;
    }

    @Throttle({
        default: {
            limit: 5,
            ttl: hours(1),
            getTracker: trackByUser,
        },
    })
    @UseGuards(AuthGuard("jwt"))
    @Post(":id/claims")
    submitClaim(
        @Request() req: SignedInRequest,
        @Param("id") id: string,
        @Body() body: { evidence?: unknown },
    ) {
        return this.artistService.submitClaim(req.user.userId, id, body.evidence);
    }

    @UseGuards(AuthGuard("jwt"))
    @Get(":id/claims/me")
    getMyClaim(@Request() req: SignedInRequest, @Param("id") id: string) {
        return this.artistService.getMyClaim(req.user.userId, id);
    }

    @UseGuards(AuthGuard("jwt"), RolesGuard)
    @Roles("admin", "operator")
    @Get("claims/pending")
    @AdminAudit("artist_claims.viewed")
    listPendingClaims(@Request() req: SignedInRequest) {
        return this.artistService.listPendingClaims(req.user.role);
    }

    @UseGuards(AuthGuard("jwt"), RolesGuard)
    @Roles("admin", "operator")
    @Patch("claims/:claimId")
    @AdminAudit("artist_claim.reviewed", (c) => ({ detail: { claimId: auditRef(c.params.claimId), decision: auditCode(auditBody(c).decision, ["approve", "reject", "revoke"] as const) } }))
    reviewClaim(
        @Request() req: SignedInRequest,
        @Param("claimId") claimId: string,
        @Body() body: { decision?: unknown; note?: unknown },
    ) {
        return this.artistService.reviewClaim(
            req.user.userId,
            req.user.role,
            claimId,
            body.decision,
            body.note,
        );
    }

    @Get(":id")
    async getById(@Param("id") id: string) {
        const artist = await this.artistService.findById(id);
        if (!artist) {
            throw new NotFoundException(`Artist not found`);
        }
        return {
            id: artist.id,
            displayName: artist.displayName,
            profileType: artist.profileType,
            imageUrl: artist.imageUrl,
            summary: artist.summary,
            socialLinks: artist.socialLinks,
            website: artist.website,
            remixConsent: artist.remixConsent,
            createdAt: artist.createdAt,
            updatedAt: artist.updatedAt,
        };
    }

    @UseGuards(AuthGuard("jwt"))
    @Post()
    async create(
        @Request() req: SignedInRequest,
        @Body() body: CreateArtistProfileDto,
    ) {
        // #2662: in invitation mode only a founding artist may set up a profile.
        await this.invitations?.assertMayBecomeArtist(req.user.userId, req.user.role);
        return ownerView(await this.artistService.createProfile(req.user.userId, body));
    }
}
