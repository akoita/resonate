// @source-guard: reads source files from disk, so CI runs it on every backend change
// (.github/scripts/select-backend-tests.sh).
/**
 * Guard: listener- and agent-facing code names the CREDITED artist (#2849).
 *
 * The release's `artist` relation is the uploading or managing account. Its
 * `displayName` is an account label ("Bouba"), not the artist a track is by
 * ("Booba"). Every surface resolves the credited artist through
 * `modules/shared/artist_attribution.ts`, which may use the account label only
 * as the last resort (`accountDisplayName:`).
 *
 * This test fails when code reads `release.artist.displayName` anywhere else.
 * Screens that really mean the account (admin, ownership, duplicate checks)
 * are listed below with a reason. An entry that no longer matches anything
 * fails too, so the list stays honest.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

const MODULES_DIR = join(__dirname, "..", "modules");

const UPLOADER_NAME_READ = /release\??\.artist\??\.displayName/;
/** The one allowed use: the value of the resolver's `accountDisplayName:` last resort. */
const RESOLVER_FALLBACK = /accountDisplayName\s*:\s*[\w?.]*release\??\.artist\??\.displayName/g;

/** Files allowed to read the account label directly, and why. */
const ALLOWED: Record<string, string> = {
  "catalog/catalog.service.ts":
    "The artist note suggestion receives the account label next to the credited name",
  "catalog/catalog-track-details.ts":
    "About this track receives the account label separately; track_about.ts shows it only when nothing is credited and uses it to link the account's own profile",
  "catalog/ai-disclosure-attestation.ts":
    "AI disclosure attestation review lists the account that declared the release",
  "fingerprint/fingerprint.service.ts":
    "Duplicate-upload checks compare uploading accounts, not credits",
  "discovery_journal/discovery_journal.service.ts":
    "A hidden-artist signal also matches the account label, so hiding is never weaker",
  "recommendations/recommendations.service.ts":
    "Candidates keep the account label as the established hide and diversity key; creditedArtistName carries the credit (#2316)",
  "recommendations/embedding_seeds.ts":
    "Seed suppression checks every name a listener may have hidden, the account label included",
  "catalog_access/catalog_access.service.ts":
    "The admin list of a restricted artist's releases names the uploading account in its own column, next to the credited artist (#3163)",
  "mcp/mcp_artist_credit.ts":
    "artistHideKeys matches a listener's hide against the account label too, as the DJ does; the key is never shown, named or linked",
  "analytics/analytics_catalog_metadata.service.ts":
    "Analytics keeps the managing account as its own field (managerArtistName), next to the credited name",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith(".ts") && !name.endsWith(".spec.ts") ? [path] : [];
  });
}

function directReads(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const path of sourceFiles(MODULES_DIR)) {
    const file = relative(MODULES_DIR, path).split("\\").join("/");
    readFileSync(path, "utf8")
      .split("\n")
      .forEach((line, index) => {
        // Passing the label to the resolver as its last resort is the rule;
        // any other read on the same line still counts.
        if (!UPLOADER_NAME_READ.test(line.replace(RESOLVER_FALLBACK, ""))) return;
        const lines = found.get(file) ?? [];
        lines.push(`${file}:${index + 1}: ${line.trim()}`);
        found.set(file, lines);
      });
  }
  return found;
}

describe("credited artist guard (#2849)", () => {
  const reads = directReads();

  it("reads the uploading account's name only through the shared resolver", () => {
    const offending = [...reads.entries()]
      .filter(([file]) => !(file in ALLOWED))
      .flatMap(([, lines]) => lines);
    expect(offending).toEqual([]);
  });

  it("lists only files that still read the account label", () => {
    const stale = Object.keys(ALLOWED).filter((file) => !reads.has(file));
    expect(stale).toEqual([]);
  });
});
