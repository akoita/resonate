import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PersonalUploadLinkService } from "../modules/library/personal_upload_link.service";

const links = new PersonalUploadLinkService(new ConfigService({ JWT_SECRET: "secret" }));
const NOW = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;
const tokenOf = (path: string) => new URL(path, "http://x").searchParams.get("t")!;

describe("PersonalUploadLinkService", () => {
  it("opens one file, of one kind, until it ends", () => {
    const { path, expiresAt } = links.audioPath("a", NOW);
    const token = tokenOf(path);
    expect(expiresAt).toBe(new Date(NOW + 6 * HOUR).toISOString());
    expect(links.verify("audio", "a", token, NOW + 5 * HOUR)).toBe(true);
    expect(links.verify("audio", "a", token, NOW + 6 * HOUR)).toBe(false);
    expect(links.verify("audio", "b", token, NOW)).toBe(false);
    expect(links.verify("artwork", "a", token, NOW)).toBe(false);
  });

  it("refuses a changed end time, another key and anything malformed", () => {
    const token = tokenOf(links.audioPath("a", NOW).path);
    const later = `${Number(token.split(".")[0]) + 1}.${token.split(".")[1]}`;
    expect(links.verify("audio", "a", later, NOW)).toBe(false);
    const other = new PersonalUploadLinkService(new ConfigService({ JWT_SECRET: "other" }));
    expect(other.verify("audio", "a", token, NOW)).toBe(false);
    for (const bad of [undefined, "", "x", ["a"], { t: 1 }, `${token}x`]) {
      expect(links.verify("audio", "a", bad, NOW)).toBe(false);
    }
  });

  it("is not a session token", () => {
    const token = tokenOf(links.audioPath("a", NOW).path);
    expect(() => new JwtService({ secret: "secret" }).verify(token)).toThrow();
  });

  it("keeps a cover's address the same through the day, so it is cached", () => {
    expect(links.artworkPath("a", "v1", NOW)).toBe(links.artworkPath("a", "v1", NOW + 6 * HOUR));
  });
});
