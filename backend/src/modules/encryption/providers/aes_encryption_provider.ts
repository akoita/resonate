import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto';
import { verifyMessage, getAddress } from 'viem';
import {
    EncryptionProvider,
    type EncryptionContext,
    type EncryptedPayload,
    type DecryptionContext,
} from '../encryption_provider';

interface AesMetadata {
    iv: string;          // Initialization vector (hex)
    authTag: string;     // GCM auth tag (hex)
    keyId: string;       // Key identifier for key rotation support
    ownerAddress: string;
    allowedAddresses: string[];
    version: number;     // Metadata version for future compatibility
}

/**
 * AES-256-GCM Encryption Provider
 * 
 * Server-side encryption using AES-256 in GCM mode.
 * Keys are derived from a master secret + content-specific salt.
 * 
 * Trade-offs:
 * - Centralized: Server holds the keys
 * - Fast: Hardware-accelerated AES
 * - No external dependencies or rate limits
 * 
 * Can be swapped for decentralized provider (Lit, Threshold) later.
 */
@Injectable()
export class AesEncryptionProvider extends EncryptionProvider {
    readonly providerName = 'aes';
    private readonly logger = new Logger(AesEncryptionProvider.name);
    private readonly masterKey: Buffer;
    private readonly keyVersion = 1;

    constructor(private readonly configService: ConfigService) {
        super();

        // Derive master key from secret — NO hardcoded fallback (SBPR-001)
        const secret = this.configService.get<string>('ENCRYPTION_SECRET')
            || this.configService.get<string>('JWT_SECRET');
        if (!secret) {
            throw new Error('ENCRYPTION_SECRET or JWT_SECRET must be set');
        }

        // Use SHA-256 to derive a 32-byte key from the secret
        this.masterKey = createHash('sha256').update(secret).digest();

        this.logger.log('AES-256-GCM Encryption Provider initialized');
    }

    isReady(): boolean {
        return true; // AES is always ready (no external dependencies)
    }

    /**
     * Derive a content-specific key from master key + content ID
     * This allows for key rotation and content-specific access control
     */
    private deriveKey(contentId: string): Buffer {
        const salt = createHash('sha256').update(contentId).digest();
        // HKDF-like derivation: HMAC(masterKey, salt)
        const hmac = createHash('sha256');
        hmac.update(Buffer.concat([this.masterKey, salt]));
        return hmac.digest();
    }

    async encrypt(data: Buffer, context: EncryptionContext): Promise<EncryptedPayload | null> {
        try {
            const key = this.deriveKey(context.contentId);
            const iv = randomBytes(16); // 128-bit IV for GCM

            const cipher = createCipheriv('aes-256-gcm', key, iv);
            const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
            const authTag = cipher.getAuthTag();

            const metadata: AesMetadata = {
                iv: iv.toString('hex'),
                authTag: authTag.toString('hex'),
                keyId: context.contentId,
                ownerAddress: context.ownerAddress.toLowerCase(),
                allowedAddresses: [
                    context.ownerAddress.toLowerCase(),
                    ...(context.allowedAddresses || []).map(a => a.toLowerCase()),
                ],
                version: this.keyVersion,
            };

            this.logger.log(`[AES] Encrypted ${data.length} bytes for content ${context.contentId}`);

            return {
                encryptedData: encrypted,
                metadata: JSON.stringify(metadata),
                provider: 'aes',
            };
        } catch (error: any) {
            this.logger.error(`[AES] Encryption failed: ${error.message}`);
            throw error;
        }
    }

    async decrypt(encryptedData: Buffer, context: DecryptionContext): Promise<Buffer> {
        try {
            const metadata: AesMetadata = JSON.parse(context.metadata);

            // Verify access before decrypting
            const hasAccess = await this.verifyAccess(context);
            if (!hasAccess) {
                throw new Error('Access denied: User not authorized to decrypt this content');
            }

            const key = this.deriveKey(metadata.keyId);
            const iv = Buffer.from(metadata.iv, 'hex');
            const authTag = Buffer.from(metadata.authTag, 'hex');

            const decipher = createDecipheriv('aes-256-gcm', key, iv);
            decipher.setAuthTag(authTag);

            const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);

            this.logger.log(`[AES] Decrypted ${decrypted.length} bytes for ${context.requesterAddress}`);

            return decrypted;
        } catch (error: any) {
            this.logger.error(`[AES] Decryption failed: ${error.message}`);
            throw error;
        }
    }

    async verifyAccess(context: DecryptionContext): Promise<boolean> {
        try {
            if (!context.authSig) {
                this.logger.warn('[AES] No authSig provided - access denied');
                return false;
            }

            // Internal bypasses gated by INTERNAL_SERVICE_KEY (SBPR-004)
            const internalKey = this.configService.get<string>('INTERNAL_SERVICE_KEY');
            const internalBypassSignatures = new Set([
                'preview-authorized',
                'ownership-verified',
                'x402-payment-verified',
                // Backend-initiated remix render decryption (#1214). The remix
                // worker re-verifies project ownership + current eligibility
                // before it ever reaches this path; the bypass still requires
                // INTERNAL_SERVICE_KEY in every environment.
                'remix-render-authorized',
                // Backend-initiated Punchline clip extraction (#481/#482): the
                // publish flow is owner-scoped and re-runs the rights/
                // eligibility gate before any extraction, and the sentinel is
                // hardcoded server-side (never caller-supplied). Same
                // INTERNAL_SERVICE_KEY gate as the remix render bypass.
                'punchline-clip-authorized',
            ]);
            const isInternalBypass = internalBypassSignatures.has(context.authSig.sig);
            if (internalKey) {
                if (isInternalBypass && (context.authSig as any).internalKey === internalKey) {
                    this.logger.log(`[AES] Access granted for internal ${context.authSig.sig} request`);
                    return true;
                }
            }

            if (
                context.authSig.sig === 'preview-authorized' &&
                context.authSig.address === '0x0000000000000000000000000000000000000000' &&
                !internalKey &&
                this.configService.get<string>('NODE_ENV') !== 'production'
            ) {
                this.logger.warn(
                    '[AES] INTERNAL_SERVICE_KEY is not set; allowing preview bypass in non-production environment',
                );
                return true;
            }

            // Check if requester is the content owner or allowlisted, then verify
            // that the requester actually controls that address.
            if (context.metadata) {
                try {
                    const metadata: AesMetadata = JSON.parse(context.metadata);
                    const requesterAddr = getAddress(context.authSig.address).toLowerCase();
                    const hasAddressEntitlement =
                        metadata.ownerAddress === requesterAddr ||
                        metadata.allowedAddresses?.map(a => a.toLowerCase()).includes(requesterAddr);
                    if (hasAddressEntitlement && await this.verifyAuthSignature(context.authSig)) {
                        this.logger.log(`[AES] Access granted for owner/allowed address: ${context.authSig.address}`);
                        return true;
                    }
                } catch (e) {
                    // metadata parse failure, continue with sig verification
                }
            }

            this.logger.warn(`[AES] Access denied for ${context.authSig.address}`);
            return false;
        } catch (error: any) {
            this.logger.error(`[AES] Access verification failed: ${error.message}`);
            return false;
        }
    }

    private async verifyAuthSignature(authSig: NonNullable<DecryptionContext['authSig']>): Promise<boolean> {
        if (!/^0x[0-9a-fA-F]+$/.test(authSig.sig)) {
            this.logger.debug('[AES] Signature is not valid hex; skipping wallet signature verification');
            return false;
        }

        try {
            const isValidSig = await verifyMessage({
                address: getAddress(authSig.address),
                message: authSig.signedMessage,
                signature: authSig.sig as `0x${string}`,
            });

            if (isValidSig) {
                return true;
            }
        } catch (eoaErr: any) {
            this.logger.debug(`[AES] EOA sig verification failed, trying EIP-1271: ${eoaErr.message}`);
        }

        try {
            const { createPublicClient, http } = await import('viem');
            const viemChains = await import('viem/chains');
            const rpcUrl = this.configService.get<string>('RPC_URL');
            if (!rpcUrl) {
                this.logger.debug('[AES] RPC_URL is not configured; skipping EIP-1271 signature verification');
                return false;
            }
            const chainName = this.configService.get<string>('CHAIN_NAME') || 'sepolia';
            const chain = (viemChains as any)[chainName] || viemChains.sepolia;
            const publicClient = createPublicClient({
                chain,
                transport: http(rpcUrl),
            });

            return publicClient.verifyMessage({
                address: getAddress(authSig.address),
                message: authSig.signedMessage,
                signature: authSig.sig as `0x${string}`,
            });
        } catch (eip1271Err: any) {
            this.logger.debug(`[AES] EIP-1271 verification also failed: ${eip1271Err.message}`);
            return false;
        }
    }
}
