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
import { lookupStemMimeType } from './stem-mime-lookup';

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
     * Decrypt endpoint - provider-agnostic
     * 
     * Required fields:
     * - uri: URL to the encrypted content
     * - authSig: { address, sig, signedMessage }
     * 
     * Optional (for backward compatibility with Lit Protocol):
     * - dataToEncryptHash: Used as metadata for AES provider
     * - accessControlConditions: Legacy Lit Protocol field
     * - metadata: Direct AES metadata (preferred for new clients)
     *
     * Unexpected failures return HTTP 500 with:
     * { "error": "decryption_failed", "message": "Decryption failed." }
     */
    @Post('decrypt')
    @UseGuards(AuthGuard('jwt'))
    async decrypt(
        @Body() body: DecryptRequestDto,
        @Req() req: any,
        @Res({ passthrough: true }) res: Response,
    ) {
        const { uri, metadata, dataToEncryptHash, accessControlConditions, authSig } = body;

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
            this.logger.log(`Received decryption request for URI: ${uri} (provider: ${this.encryptionService.providerName})`);

            // Use metadata directly if provided, otherwise use dataToEncryptHash as metadata
            // For AES provider, dataToEncryptHash contains the AES metadata JSON
            const effectiveMetadata = metadata || dataToEncryptHash || '';

            const decryptedBuffer = await this.encryptionService.decrypt(
                uri,
                effectiveMetadata,
                accessControlConditions || [],
                authSig,
            );

            // Content type follows the stored stem (#1976): official stems are
            // WAV or FLAC. An unknown URI keeps the MP3 default.
            res.set({
                'Content-Type': stemContentType(await lookupStemMimeType(uri)),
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
        @Req() req: any,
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
