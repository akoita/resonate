import {
    Body,
    Controller,
    ForbiddenException,
    HttpStatus,
    Logger,
    Optional,
    Post,
    Req,
    Res,
    StreamableFile,
    UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { EncryptionService } from './encryption.service';
import { AuthService } from '../auth/auth.service';
import { DecryptRequestDto, DownloadRequestDto } from './encryption.dto';
import {
    deliveryHeldBody,
    earliestHold,
    evaluatePurchaseDeliveries,
    linkConsentToPurchase,
} from '../purchase_consent/purchase_consent_delivery';
import { stemContentType, stemDownloadFileName } from '../shared/stem-media';
import { LICENSE_WITHOUT_FILE_REFUSAL } from '../shared/stem-source';
import { isAesEncryptionMetadata, lookupStemAtUri } from './stem-uri-lookup';
import type { SignedInRequest } from "../auth/request_user";

@Controller('encryption')
export class EncryptionController {
    private readonly logger = new Logger(EncryptionController.name);

    constructor(
        private readonly encryptionService: EncryptionService,
        @Optional() private readonly authService?: AuthService,
    ) { }

    private respondWithOperationFailure(
        operation: 'decrypt' | 'download',
        error: unknown,
        res: Response,
    ): void {
        const diagnostic = error instanceof Error ? error.stack || error.message : undefined;
        this.logger.error(
            `Encryption ${operation} operation failed (provider: ${this.encryptionService.providerName})`,
            diagnostic,
        );

        const responseBody = operation === 'decrypt'
            ? { error: 'decryption_failed', message: 'Decryption failed.' }
            : { error: 'download_failed', message: 'Download failed.' };
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(responseBody);
    }

    /**
     * Decrypt endpoint: plays a stem's encrypted file for its owner or an
     * address on its stored access list.
     *
     * Required fields:
     * - uri: the stem's location, which names the stem
     * - authSig: { address, sig, signedMessage }
     *
     * The request names a stem and proves who asks. The encryption metadata,
     * its access list, the file location and the format all come from the
     * stem's stored row. `metadata`, `dataToEncryptHash` and
     * `accessControlConditions` are still accepted in the body for older
     * clients and are ignored.
     *
     * 404 `stem_not_found` when no stem is stored at `uri`; 409
     * `stem_not_encrypted` when the stem has no encrypted file to decrypt (its
     * audio is served by the catalog routes). Unexpected failures return HTTP
     * 500 with: { "error": "decryption_failed", "message": "Decryption failed." }
     */
    @Post('decrypt')
    @UseGuards(AuthGuard('jwt'))
    async decrypt(
        @Body() body: DecryptRequestDto,
        @Req() req: SignedInRequest,
        @Res({ passthrough: true }) res: Response,
    ) {
        const { uri, authSig } = body;

        // Minimum required: uri and authSig
        if (!uri || !authSig) {
            this.logger.warn(`Invalid decryption request: missing uri or authSig`);
            res.status(HttpStatus.BAD_REQUEST).send('Missing required fields: uri and authSig are required.');
            return;
        }

        const authenticatedUserId = req.user?.userId;
        if (
            typeof authenticatedUserId !== 'string' ||
            typeof authSig.address !== 'string' ||
            !this.authService ||
            !(await this.authService.isAddressForUser(authenticatedUserId, authSig.address))
        ) {
            throw new ForbiddenException('Authenticated identity does not match authSig.address.');
        }

        try {
            const stem = await lookupStemAtUri(uri);
            if (!stem) {
                res.status(HttpStatus.NOT_FOUND).json({ error: 'stem_not_found', message: 'No stem is stored at this location.' });
                return;
            }
            if (!isAesEncryptionMetadata(stem.encryptionMetadata)) {
                res.status(HttpStatus.CONFLICT).json({
                    error: 'stem_not_encrypted',
                    message: 'This stem has no encrypted file to decrypt.',
                });
                return;
            }

            this.logger.log(`Received decryption request for stem ${stem.id} (provider: ${this.encryptionService.providerName})`);

            // Only a wallet signature is accepted from a client: the fields
            // that mark a backend-initiated request never come from a body.
            const callerAuthSig = {
                address: authSig.address,
                sig: typeof authSig.sig === 'string' ? authSig.sig : '',
                signedMessage: typeof authSig.signedMessage === 'string' ? authSig.signedMessage : '',
            };

            const decryptedBuffer = await this.encryptionService.decrypt(
                stem.uri,
                stem.encryptionMetadata,
                [],
                callerAuthSig,
            );

            // Content type follows the stored stem (#1976): official stems are
            // WAV or FLAC.
            res.set({
                'Content-Type': stemContentType(stem.mimeType),
                'Content-Length': decryptedBuffer.length,
            });

            return new StreamableFile(decryptedBuffer);
        } catch (error: unknown) {
            this.respondWithOperationFailure('decrypt', error, res);
        }
    }

    /**
     * Download endpoint with ownership verification
     * 
     * Verifies the caller owns the stem via StemPurchase records,
     * then decrypts and returns the audio file for download.
     * 
     * Required fields:
     * - stemId: The stem ID to download
     * - walletAddress: The wallet address claiming ownership
     *
     * Unexpected failures return HTTP 500 with:
     * { "error": "download_failed", "message": "Download failed." }
     */
    @Post('download')
    @UseGuards(AuthGuard('jwt'))
    async download(
        @Body() body: DownloadRequestDto,
        @Req() req: SignedInRequest,
        @Res({ passthrough: true }) res: Response,
    ) {
        const { stemId, walletAddress } = body;

        if (!stemId || typeof walletAddress !== 'string' || !walletAddress) {
            this.logger.warn(`Invalid download request: missing stemId or walletAddress`);
            res.status(HttpStatus.BAD_REQUEST).send('Missing required fields: stemId and walletAddress are required.');
            return;
        }

        const authenticatedUserId = req.user?.userId;
        if (
            typeof authenticatedUserId !== 'string' ||
            !this.authService ||
            !(await this.authService.isAddressForUser(authenticatedUserId, walletAddress))
        ) {
            throw new ForbiddenException('Authenticated identity does not match walletAddress.');
        }

        try {
            this.logger.log(`Download request for stem ${stemId} by ${walletAddress}`);

            // Verify ownership via StemPurchase
            const { prisma } = await import('../../db/prisma');

            const ownedPurchases = await prisma.stemPurchase.findMany({
                where: {
                    buyerAddress: walletAddress.toLowerCase(),
                    listing: {
                        stem: { id: stemId }
                    }
                },
                orderBy: { purchasedAt: 'asc' },
                include: {
                    listing: {
                        include: {
                            stem: true
                        }
                    }
                }
            });

            if (ownedPurchases.length === 0) {
                this.logger.warn(`Ownership verification failed: ${walletAddress} does not own stem ${stemId}`);
                res.status(HttpStatus.FORBIDDEN).send('You do not own this stem.');
                return;
            }

            // ADR-LD-11 §2 (#3134): a licence of a separated part bought after
            // the rule carries no file. Only purchases that deliver one count.
            const purchases = ownedPurchases.filter((purchase) => purchase.deliversFile);
            if (purchases.length === 0) {
                this.logger.log(`Download of stem ${stemId} refused for ${walletAddress}: licence without file`);
                res.status(HttpStatus.FORBIDDEN).json(LICENSE_WITHOUT_FILE_REFUSAL);
                return;
            }

            // #1776: delivery of a consumer digital purchase starts only against a
            // recorded immediate-delivery consent or once the withdrawal period is
            // over. Any one released purchase of the stem is enough.
            const decisions = await evaluatePurchaseDeliveries(
                authenticatedUserId,
                purchases.map((candidate) => ({
                    surface: 'stem_purchase' as const,
                    subjectId: stemId,
                    purchasedAt: candidate.purchasedAt,
                    refs: [candidate.transactionHash],
                })),
            );
            const heldUntil = earliestHold(decisions);
            if (heldUntil) {
                this.logger.log(`Download of stem ${stemId} held until ${heldUntil.toISOString()} for ${walletAddress}`);
                res.status(HttpStatus.FORBIDDEN).json(deliveryHeldBody(heldUntil));
                return;
            }
            const releasedIndex = decisions.findIndex((decision) => decision.state === 'released');
            const purchase = purchases[releasedIndex];
            const releasedDecision = decisions[releasedIndex];
            if (releasedDecision.state === 'released' && releasedDecision.basis === 'consent') {
                await linkConsentToPurchase(releasedDecision.consentId, { transactionHash: purchase.transactionHash });
            }

            const stem = purchase.listing.stem;
            if (!stem || !stem.uri) {
                this.logger.error(`Stem ${stemId} has no URI`);
                res.status(HttpStatus.NOT_FOUND).send('Stem file not found.');
                return;
            }

            // Fetch the stem content (decryption handled by service if needed)
            const stemUri = stem.uri;
            this.logger.log(`Fetching stem content from: ${stemUri}`);

            // For encrypted stems, use decryption; unencrypted stems use the
            // same bounded source loader without decryption.
            let audioBuffer: Buffer;

            if (stem.encryptionMetadata) {
                // Decrypt the content
                const authSig = {
                    address: walletAddress,
                    sig: 'ownership-verified',
                    signedMessage: 'Download authorized via ownership verification',
                    internalKey: process.env.INTERNAL_SERVICE_KEY,
                };
                audioBuffer = await this.encryptionService.decrypt(
                    stemUri,
                    stem.encryptionMetadata,
                    [],
                    authSig,
                );
            } else {
                // No encryption, but keep the same bounded source boundary.
                audioBuffer = await this.encryptionService.loadSourceBuffer(stemUri);
            }

            // Set response headers for download
            // Name and Content-Type follow the stem's stored format (#1976): a
            // buyer of an official stem receives the lossless file as uploaded.
            const filename = stemDownloadFileName(stem);
            res.set({
                'Content-Type': stemContentType(stem.mimeType),
                'Content-Length': audioBuffer.length,
                'Content-Disposition': `attachment; filename="${filename}"`,
            });

            return new StreamableFile(audioBuffer);
        } catch (error: unknown) {
            this.respondWithOperationFailure('download', error, res);
        }
    }
}
