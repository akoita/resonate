import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { getUploadRightsActions, type UploadRightsRoute } from "./upload-rights-policy";

type RouteHolder = { rightsRoute: string | null; rightsFlags?: Prisma.JsonValue | null };

const hasFlag = (flags: Prisma.JsonValue | null | undefined, flag: string) =>
  Array.isArray(flags) && flags.includes(flag);

/** Where stems are stored, for removing the files of held parts that are dropped. */
let storage: { delete(uri: string): Promise<void> } | null = null;

/** Set once by the service that stores official stems. */
export function setHeldOfficialStemsStorage(provider: { delete(uri: string): Promise<void> } | null): void {
  storage = provider;
}

type Standing = "take" | "hold" | "refuse";

/** One row's say: no route yet or a route that takes stems, the audio-check wait, or anything else. */
function standing(holder: RouteHolder): Standing {
  const route = holder.rightsRoute as UploadRightsRoute | null;
  if (!route || getUploadRightsActions(route).stemGenerationAllowed) return "take";
  return route === "QUARANTINED_REVIEW" && hasFlag(holder.rightsFlags, "AWAITING_AUDIO_CHECK") ? "hold" : "refuse";
}

/**
 * What a release's rights route lets an artist do with their own parts:
 *
 * - `take`: the route takes stems, so a part goes on the release at once;
 * - `hold`: the release only waits for its audio check (an uploader who is not
 *   verified yet), so a part is stored and kept off the release until the
 *   check has passed. Nothing is offered meanwhile;
 * - `refuse`: any other review or block. No new stem, exactly as before.
 *
 * The release and the track each have their say and the stricter one wins, so
 * a release read while its decision is being written (one row cleared, the
 * other still waiting) holds the parts instead of refusing them.
 */
export function officialStemsRightsGate(release: RouteHolder, track: RouteHolder): Standing {
  const both = [standing(release), standing(track)];
  if (both.includes("refuse")) return "refuse";
  return both.includes("hold") ? "hold" : "take";
}

/**
 * Puts the parts that waited for a release's audio check on the release, once
 * its route takes stems. Safe to call after any route change: it does nothing
 * while the release only waits or is under review. Held parts that can no
 * longer go on the release are removed with their files: the release is
 * blocked, the track's audio was replaced since (the parts no longer match
 * it), or the artist has put a part of the same type on the release by hand.
 * Returns how many parts went on the release.
 */
export async function releaseHeldOfficialStems(releaseId: string): Promise<number> {
  const held = await prisma.stem.count({
    where: { heldForAudioCheckAt: { not: null }, track: { releaseId } },
  });
  if (held === 0) return 0;

  const { released, dropped } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${releaseId} FOR UPDATE`;
    const release = await tx.release.findUnique({
      where: { id: releaseId },
      select: {
        rightsRoute: true,
        rightsFlags: true,
        tracks: {
          select: {
            id: true,
            rightsRoute: true,
            rightsFlags: true,
            activeAudioRevision: true,
            pendingAudioRevision: true,
            stems: {
              where: { heldForAudioCheckAt: { not: null }, source: "official" },
              select: { id: true, type: true, uri: true },
            },
          },
        },
      },
    });
    const outcome = { released: 0, dropped: [] as string[] };
    if (!release) return outcome;

    const drop = async (stems: Array<{ id: string; uri: string }>) => {
      if (stems.length === 0) return;
      await tx.stem.deleteMany({ where: { id: { in: stems.map((stem) => stem.id) }, heldForAudioCheckAt: { not: null } } });
      outcome.dropped.push(...stems.map((stem) => stem.uri));
    };

    for (const track of release.tracks) {
      if (track.stems.length === 0) continue;
      if (track.activeAudioRevision || track.pendingAudioRevision) {
        await drop(track.stems);
        continue;
      }
      if (release.rightsRoute === "BLOCKED" || track.rightsRoute === "BLOCKED") {
        await drop(track.stems);
        continue;
      }
      if (officialStemsRightsGate(release, track) !== "take") continue;
      // A part of the same type already on the release (added since, by hand) stays: the newer upload wins.
      const taken = await tx.stem.findMany({
        where: { trackId: track.id, isCurrent: true, source: "official", type: { in: track.stems.map((stem) => stem.type) } },
        select: { type: true },
      });
      const takenTypes = new Set(taken.map((stem) => stem.type));
      const going = track.stems.filter((stem) => !takenTypes.has(stem.type));
      await drop(track.stems.filter((stem) => takenTypes.has(stem.type)));
      if (going.length > 0) {
        await tx.stem.updateMany({
          where: { id: { in: going.map((stem) => stem.id) } },
          data: { isCurrent: true, heldForAudioCheckAt: null },
        });
        outcome.released += going.length;
      }
    }
    return outcome;
  });

  // Never offered, so nobody needs these files.
  for (const uri of dropped) {
    if (!storage) {
      console.warn(`[Rights] A held official stem was dropped without its file being removed: ${uri}`);
      continue;
    }
    await storage.delete(uri).catch((error) => {
      console.warn(`[Rights] The file of a dropped held official stem could not be removed (${uri}):`, error);
    });
  }
  return released;
}
