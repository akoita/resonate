import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Artist links keep going to the wrong profile: a shown artist name linked with
 * a field called `artistId` that is really the release's UPLOADING account
 * (`release.artistId`, a played track's `artistId`, a stem listing's
 * `artistId`). That opens the uploader's empty profile instead of the artist
 * (#1419, and again in Resonance and the AI DJ's Up next).
 *
 * Every place that builds an `/artist/<id>` link is listed here with where its
 * id comes from. A new one fails this test until someone checks that its id is
 * the artist's OWN profile (a resolved credit, or the artist page itself) and
 * adds it below. For a shown credit name use `artistCreditHref`,
 * `playerArtistHref` or `creditedProfileId` from `artistRoutes.ts`.
 */
const REVIEWED: Record<string, string> = {
  "src/components/catalog/CatalogArtistCard.tsx|artistProfileHref(artist.artistId)":
    "Catalog artist rows are grouped by credited identity on the server.",
  "src/components/ui/ArtistAutocomplete.tsx|artistProfileHref(effectivePicked.id)":
    "The artist profile picked from artist search.",
  "src/components/agent/AgentUpNextCard.tsx|artistProfileHref(item.artistId)":
    "UpNextItem.artistId comes from creditedProfileId, never the track's uploader artistId.",
  "src/components/layout/Sidebar.tsx|`/artist/${input.artistProfileId}":
    "The signed-in artist's own profile.",
  "src/components/artist/ArtistClaimCenter.tsx|`/artist/${encodeURIComponent(selected.id)}":
    "The artist profile being claimed.",
  "src/components/home/PopularityRails.tsx|artistProfileHref(a.artistId)":
    "Top artists are counted by credited artist id (resolveCreditedArtistIds).",
  "src/components/resonance/ResonanceCards.tsx|artistProfileHref(artist.artistId)":
    "Listening stats artistId is resolveCreditedArtistId on the server, null without a single credit.",
  "src/components/track/TrackAboutPanel.tsx|artistProfileHref(artist.artistId)":
    "Track about credits link a name only to the credit matched to it.",
  "src/app/listening/page.tsx|`/artist/${artist.artistId}":
    "Listening stats artistId is resolveCreditedArtistId on the server, null without a single credit.",
  "src/app/admin/management-recovery/QueueView.tsx|`/artist/${encodeURIComponent(id)}":
    "Operator view of the profile under recovery.",
  "src/app/admin/artist-claims/QueueView.tsx|`/artist/${encodeURIComponent(claim.artistId)}":
    "Operator view of the claimed profile.",
  "src/app/page.tsx|artistProfileHref(artist.artistId)":
    "The signed-in manager's own managed artist profiles.",
  "src/app/artist/management/page.tsx|`/artist/${encodeURIComponent(artist.id)}":
    "The manager's own managed artist profiles.",
  "src/app/artist/onboarding/page.tsx|`/artist/${encodeURIComponent(artist.id)}":
    "The profile the signed-in artist just created.",
  "src/app/artist/[id]/page.tsx|artistProfileHref(artist.id)":
    "The artist page linking to itself.",
  "src/lib/shows/campaign.ts|artistProfileHref(campaign.artistId)":
    "A show campaign belongs to the artist profile that runs it.",
  "src/components/punchline/PunchlineCollectModule.tsx|`/artist/${encodeURIComponent(drop.artistId)}":
    "Not a name link: it opens the Community tab of the profile that owns the drop, shown only after that same profile's holder room was found (#3131).",
  "src/lib/search.ts|artistProfileHref(artist.id)":
    "Artist search results are artist profiles.",
};

const LINK = /artistProfileHref\([^)]*\)|`\/artist\/\$\{[^}]*\}/g;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("artist profile links", () => {
  const root = join(__dirname, "..", "..");
  const found = sources(join(root, "src"))
    .filter((path) => !path.endsWith(join("lib", "artistRoutes.ts")))
    .flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(LINK)].map((match) => `${relative(root, path)}|${match[0]}`),
    );

  it("only builds artist links from reviewed id sources", () => {
    expect(found.filter((key) => !(key in REVIEWED))).toEqual([]);
  });

  it("never links a release's or played track's uploader artistId", () => {
    const uploader = /(release|track|stem)\??\.artistId/;
    expect(found.filter((key) => uploader.test(key))).toEqual([]);
  });
});
