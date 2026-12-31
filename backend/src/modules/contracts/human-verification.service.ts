import { BadRequestException, InternalServerErrorException } from "@nestjs/common";
import { isMockHumanVerificationEnabled } from "../trust/verification-semantics";

export type HumanVerificationProvider = "mock" | "passport" | "worldcoin";

type VerificationResult = {
  provider: string;
  status: string;
  verified: boolean;
  score?: number | null;
  threshold?: number | null;
  verifiedAt?: Date | null;
  expiresAt?: Date | null;
  /** World ID only: the person's nullifier for this app and action. */
  nullifier?: string | null;
  details?: unknown;
};

const DEFAULT_GITCOIN_API_URL = "https://api.passport.xyz";
const DEFAULT_WORLD_API_URL = "https://developer.worldcoin.org/api/v2";
const SUPPORTED_PROVIDERS: HumanVerificationProvider[] = ["passport", "worldcoin", "mock"];
/** World ID levels, weakest first. A proof must reach the configured level. */
const WORLD_ID_LEVELS = ["device", "document", "secure_document", "orb"] as const;

export class HumanVerificationService {
  private getProvider() {
    const provider = (process.env.HUMAN_VERIFICATION_PROVIDER || "mock").toLowerCase();
    return SUPPORTED_PROVIDERS.includes(provider as HumanVerificationProvider)
      ? (provider as HumanVerificationProvider)
      : "mock";
  }

  private getTimeoutMs() {
    return Number(process.env.HUMAN_VERIFICATION_TIMEOUT_MS || "10000");
  }

  private async fetchJson(
    url: string,
    init?: RequestInit,
    providerLabel = "Verification provider",
  ) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(this.getTimeoutMs()),
      });

      let payload: any = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      return { response, payload };
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new BadRequestException(`${providerLabel} timed out. Please try again.`);
      }
      throw error;
    }
  }

  private isProviderConfigured(provider: HumanVerificationProvider) {
    // The mock passes anyone who knows its token, so it never stands in for a
    // real provider, nor for a misspelled one.
    if (provider === "mock") {
      return isMockHumanVerificationEnabled();
    }

    if (provider === "passport") {
      return Boolean(process.env.GITCOIN_PASSPORT_SCORER_ID && process.env.GITCOIN_PASSPORT_API_KEY);
    }

    return Boolean(process.env.WORLD_ID_APP_ID && process.env.WORLD_ID_ACTION);
  }

  getClientConfig() {
    const availableProviders = SUPPORTED_PROVIDERS.filter((provider) => this.isProviderConfigured(provider));
    const configuredProvider = this.getProvider();

    return {
      availableProviders,
      defaultProvider: this.isProviderConfigured(configuredProvider)
        ? configuredProvider
        : (availableProviders[0] ?? configuredProvider),
    };
  }

  async verify(input: {
    walletAddress: string;
    provider?: string;
    proof?: string;
  }): Promise<VerificationResult> {
    const provider = (input.provider || this.getProvider()).toLowerCase();

    if (provider === "mock") {
      if (!this.isProviderConfigured("mock")) {
        throw new BadRequestException("Mock verification is not enabled in this environment.");
      }

      const expectedProof = process.env.HUMAN_VERIFICATION_MOCK_PROOF || "resonate-human";
      if ((input.proof || "").trim() !== expectedProof) {
        throw new BadRequestException("Mock verification token is invalid.");
      }

      return {
        provider,
        status: "verified",
        verified: true,
        score: 1,
        threshold: 1,
        verifiedAt: new Date(),
      };
    }

    if (provider === "passport") {
      return this.verifyPassport(input.walletAddress);
    }

    if (provider === "worldcoin") {
      return this.verifyWorldcoin(input.walletAddress, input.proof || "");
    }

    throw new BadRequestException(`Unsupported proof-of-humanity provider: ${provider}`);
  }

  private async verifyPassport(walletAddress: string): Promise<VerificationResult> {
    const scorerId = process.env.GITCOIN_PASSPORT_SCORER_ID;
    const apiKey = process.env.GITCOIN_PASSPORT_API_KEY;
    const apiUrl = process.env.GITCOIN_PASSPORT_API_URL || DEFAULT_GITCOIN_API_URL;
    const threshold = Number(process.env.GITCOIN_PASSPORT_THRESHOLD || "20");

    if (!scorerId || !apiKey) {
      throw new BadRequestException("Gitcoin Passport is not configured.");
    }

    const { response, payload } = await this.fetchJson(
      `${apiUrl}/v2/stamps/${encodeURIComponent(scorerId)}/score/${walletAddress.toLowerCase()}`,
      {
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": apiKey,
        },
      },
      "Gitcoin Passport",
    );

    if (!response.ok) {
      throw new BadRequestException(payload?.detail || payload?.message || "Gitcoin Passport verification failed.");
    }

    const score = Number(payload?.score ?? payload?.passport?.score ?? 0);
    const expiresAt = payload?.expiration_date ? new Date(payload.expiration_date) : null;

    return {
      provider: "passport",
      status: score >= threshold ? "verified" : "below_threshold",
      verified: score >= threshold,
      score,
      threshold,
      verifiedAt: score >= threshold ? new Date() : null,
      expiresAt,
      details: payload,
    };
  }

  private async verifyWorldcoin(walletAddress: string, proof: string): Promise<VerificationResult> {
    const appId = process.env.WORLD_ID_APP_ID;
    const action = process.env.WORLD_ID_ACTION;
    const apiUrl = process.env.WORLD_ID_API_URL || DEFAULT_WORLD_API_URL;
    const requiredLevel = (process.env.WORLD_ID_VERIFICATION_LEVEL || "orb").toLowerCase();
    const requiredRank = WORLD_ID_LEVELS.indexOf(requiredLevel as (typeof WORLD_ID_LEVELS)[number]);

    if (!appId || !action || requiredRank < 0) {
      throw new BadRequestException("World ID is not configured.");
    }

    if (!proof.trim()) {
      throw new BadRequestException("World ID proof payload is required.");
    }

    let parsedProof: any;
    try {
      parsedProof = JSON.parse(proof);
    } catch {
      throw new BadRequestException("World ID proof must be valid JSON.");
    }

    const nullifierHash = String(parsedProof?.nullifier_hash ?? parsedProof?.nullifierHash ?? "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{1,64}$/.test(nullifierHash)) {
      throw new BadRequestException("World ID proof must include its nullifier hash.");
    }

    // The proof was made at the level it names; a weaker one than configured is refused.
    const proofLevel = String(
      parsedProof?.verification_level ?? parsedProof?.verificationLevel ?? requiredLevel,
    ).toLowerCase();
    const proofRank = WORLD_ID_LEVELS.indexOf(proofLevel as (typeof WORLD_ID_LEVELS)[number]);
    if (proofRank < requiredRank) {
      throw new BadRequestException(`World ID verification at the ${requiredLevel} level is required.`);
    }

    const { response, payload } = await this.fetchJson(
      `${apiUrl}/verify/${encodeURIComponent(appId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          signal: walletAddress.toLowerCase(),
          proof: parsedProof.proof,
          merkle_root: parsedProof.merkle_root ?? parsedProof.merkleRoot,
          nullifier_hash: nullifierHash,
          verification_level: proofLevel,
        }),
      },
      "World ID",
    );

    if (!response.ok) {
      throw new BadRequestException(payload?.detail || payload?.code || "World ID verification failed.");
    }

    if (payload?.success === false) {
      throw new InternalServerErrorException("World ID verification returned an unsuccessful response.");
    }

    return {
      provider: "worldcoin",
      status: "verified",
      verified: true,
      score: 1,
      threshold: 1,
      verifiedAt: new Date(),
      nullifier: nullifierHash,
      details: payload,
    };
  }
}
