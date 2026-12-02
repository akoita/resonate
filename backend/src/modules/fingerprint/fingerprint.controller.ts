import { Controller, Post, Param, Body, Headers, InternalServerErrorException, Logger, UnauthorizedException } from "@nestjs/common";
import { FingerprintService } from "./fingerprint.service";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";

@Controller("ingestion")
export class FingerprintController {
  private readonly logger = new Logger(FingerprintController.name);

  constructor(private readonly fingerprintService: FingerprintService) {}

  /**
   * Receives fingerprint from the Demucs worker and checks for duplicates.
   * Called by the worker BEFORE stem separation begins.
   */
  @SkipCatalogScope()
  @Post("fingerprint/:releaseId/:trackId")
  async receiveFingerprint(
    @Param("releaseId") releaseId: string,
    @Param("trackId") trackId: string,
    @Body()
    body: {
      fingerprint: string;
      fingerprintHash: string;
      duration: number;
      audioRevision?: string;
    },
    @Headers("x-internal-service-key") internalServiceKey?: string,
  ) {
    const configuredInternalKey = process.env.INTERNAL_SERVICE_KEY;
    if (configuredInternalKey && internalServiceKey !== configuredInternalKey) {
      throw new UnauthorizedException("Invalid internal service key");
    }
    if (!configuredInternalKey && process.env.NODE_ENV === "production") {
      throw new InternalServerErrorException("INTERNAL_SERVICE_KEY must be set in production");
    }
    this.logger.log(
      `Fingerprint received for release=${releaseId}, track=${trackId} ` +
      `(hash=${body.fingerprintHash?.slice(0, 16)}...)`,
    );

    const result = await this.fingerprintService.registerFingerprint({
      trackId,
      releaseId,
      fingerprint: body.fingerprint,
      fingerprintHash: body.fingerprintHash,
      duration: body.duration,
      audioRevision: body.audioRevision,
    });

    return result;
  }
}
