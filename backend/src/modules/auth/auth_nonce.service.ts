import { Injectable, Optional } from "@nestjs/common";
import { randomUUID } from "crypto";
import { RedisCacheService } from "../shared/redis_cache.service";

const KEY_PREFIX = "resonate:auth-nonce:";
/** Long enough for a slow wallet or passkey prompt. */
export const AUTH_NONCE_TTL_SECONDS = 15 * 60;

/**
 * Single-use sign-in challenges, one per key.
 *
 * They live in Redis because the request that asks for a nonce and the one
 * that spends it can reach different backend instances. When Redis does not
 * take a nonce, this instance keeps it in memory instead, so sign-in still
 * works with one instance (local development, a Redis outage). A nonce is only
 * ever in one of the two places: a second copy could be spent twice.
 */
@Injectable()
export class AuthNonceService {
  private readonly local = new Map<string, { nonce: string; expiresAt: number }>();

  constructor(@Optional() private readonly redis?: RedisCacheService) {}

  async issue(address: string): Promise<string> {
    const key = address.toLowerCase();
    const shared = randomUUID();
    if (await this.redis?.setShared(KEY_PREFIX + key, shared, AUTH_NONCE_TTL_SECONDS)) {
      this.local.delete(key);
      return shared;
    }
    // A new value, not `shared`: Redis may have stored that one and lost the reply.
    const nonce = randomUUID();
    this.dropExpired();
    this.local.set(key, { nonce, expiresAt: Date.now() + AUTH_NONCE_TTL_SECONDS * 1000 });
    return nonce;
  }

  /**
   * The outstanding nonce for a key, without consuming it.
   *
   * Exists so a caller that must *rebuild* the challenge text server-side can
   * do it from server state alone (#1771 slice 3b): the account-closure
   * step-up verifies a signature over a message it constructs itself, and
   * would otherwise have to take the nonce back from the client to know which
   * message to construct. Reading is not accepting — every caller still has to
   * {@link consume} the nonce, which is what makes it single-use.
   *
   * Never expose this over HTTP. A route that returned the outstanding nonce
   * for an arbitrary address would hand an attacker half of every challenge.
   */
  async peek(address: string): Promise<string | undefined> {
    const key = address.toLowerCase();
    return this.localNonce(key) ?? (await this.redis?.getShared(KEY_PREFIX + key)) ?? undefined;
  }

  /** Spend a nonce. Always await it: a promise is truthy whatever the answer. */
  async consume(address: string, nonce: string): Promise<boolean> {
    const key = address.toLowerCase();
    if (!nonce) return false;
    if (this.localNonce(key) === nonce) {
      this.local.delete(key);
      return true;
    }
    return (await this.redis?.takeShared(KEY_PREFIX + key, nonce)) ?? false;
  }

  private localNonce(key: string): string | undefined {
    const entry = this.local.get(key);
    return entry && entry.expiresAt > Date.now() ? entry.nonce : undefined;
  }

  private dropExpired() {
    const now = Date.now();
    for (const [key, entry] of this.local) if (entry.expiresAt <= now) this.local.delete(key);
  }
}
