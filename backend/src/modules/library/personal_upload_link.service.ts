import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "crypto";

export type PersonalUploadLinkKind = "audio" | "artwork" | "artist-picture";

const AUDIO_LINK_SECONDS = 6 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;

/**
 * Short-lived links to one listener's own file. An audio or image element
 * cannot send the session token, so the address itself carries a signature
 * bound to one upload, one kind of file and an end time.
 *
 * Not a JWT on purpose: the session strategy accepts any JWT signed with the
 * session secret. The key is derived from that secret under its own label, so
 * a link can never be used as a session or the other way round.
 */
@Injectable()
export class PersonalUploadLinkService {
  private key: Buffer | null = null;

  constructor(private readonly config: ConfigService) {}

  audioPath(uploadId: string, now: number = Date.now()): { path: string; expiresAt: string } {
    const exp = Math.floor(now / 1000) + AUDIO_LINK_SECONDS;
    return {
      path: `/library/uploads/${uploadId}/audio?t=${this.token("audio", uploadId, exp)}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  /** Ends on a day boundary, so the address stays the same and browsers cache the picture. */
  artworkPath(uploadId: string, version: string, now: number = Date.now()): string {
    const exp = (Math.floor(now / 1000 / DAY_SECONDS) + 2) * DAY_SECONDS;
    return `/library/uploads/${uploadId}/artwork?v=${version}&t=${this.token("artwork", uploadId, exp)}`;
  }

  /** A picture the listener chose for an artist of their own music. Same day-boundary rule. */
  artistPicturePath(pictureId: string, version: string, now: number = Date.now()): string {
    const exp = (Math.floor(now / 1000 / DAY_SECONDS) + 2) * DAY_SECONDS;
    return `/library/artist-pictures/${pictureId}/file?v=${version}&t=${this.token("artist-picture", pictureId, exp)}`;
  }

  verify(kind: PersonalUploadLinkKind, uploadId: string, token: unknown, now: number = Date.now()): boolean {
    if (typeof token !== "string") return false;
    const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!match) return false;
    const exp = Number(match[1]);
    const given = Buffer.from(match[2], "base64url");
    const expected = this.mac(kind, uploadId, exp);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
    return Math.floor(now / 1000) < exp;
  }

  private token(kind: PersonalUploadLinkKind, uploadId: string, exp: number): string {
    return `${exp}.${this.mac(kind, uploadId, exp).toString("base64url")}`;
  }

  private mac(kind: PersonalUploadLinkKind, uploadId: string, exp: number): Buffer {
    return createHmac("sha256", this.signingKey()).update(`${kind}\n${uploadId}\n${exp}`).digest();
  }

  private signingKey(): Buffer {
    if (!this.key) {
      const configured = this.config.get<string>("JWT_SECRET");
      // Same rule as the session JWT (auth.module.ts): no production fallback secret.
      if (!configured && process.env.NODE_ENV === "production") {
        throw new Error("JWT_SECRET must be set in production");
      }
      this.key = createHmac("sha256", configured || "dev-secret")
        .update("resonate:personal-upload-link:v1")
        .digest();
    }
    return this.key;
  }
}
