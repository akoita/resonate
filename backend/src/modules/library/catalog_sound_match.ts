import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { AI_PROMOTIONAL_ELIGIBILITY_WHERE } from "../catalog/ai-disclosure.policy";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { durationWindow, findSameRecording, parseRawFingerprint } from "../fingerprint/fingerprint-similarity";

/**
 * "Also on Resonate" by sound (#3180): a listener's online copy that is the
 * same recording as an artist's release, whatever the file is called.
 *
 * Every release already has a Chromaprint fingerprint from its upload check,
 * and a listener's copy gets one when it is prepared. The comparison runs in
 * the background, a few copies at a time, and each copy is compared with a
 * release once: `soundCheckedTo` remembers how far through the catalog's
 * fingerprints it went, so only releases added since are looked at again.
 *
 * The result stays on the listener's own copy and only they are told.
 * Vision-neutral quality work: it moves no money.
 */

/**
 * Releases whose uploader is known well enough to point listeners to. Anyone
 * can type a famous name on a new upload; a suggestion must not reward that.
 * What Resonate's own tools publish (remixes, generated music) gets the same
 * route whoever made it, so it is left out.
 */
export const SUGGESTED_ROUTES = ["STANDARD_ESCROW", "TRUSTED_FAST_PATH"];
export const TOOL_SOURCES = ["remix_publish", "ai_generated", "ai_generation"];

/** A track of such a release. */
export const SUGGESTED_TRACK_WHERE = {
  release: {
    is: {
      rightsRoute: { in: SUGGESTED_ROUTES },
      NOT: { type: { equals: "remix", mode: "insensitive" } },
      OR: [{ rightsSourceType: null }, { rightsSourceType: { notIn: TOOL_SOURCES } }],
    },
  },
} satisfies Prisma.TrackWhereInput;

/** What can take the place of a listener's file: it plays now, and is not fully AI-generated. */
export const SWAPPABLE_TRACK_WHERE = {
  AND: [PLAYABLE_TRACK_WHERE, AI_PROMOTIONAL_ELIGIBILITY_WHERE, SUGGESTED_TRACK_WHERE],
} satisfies Prisma.TrackWhereInput;

/** Matches looked at again in one pass, in case their release stopped playing. */
const MATCHES_PER_PASS = 500;

/** Catalog fingerprints one copy is compared with in one pass. */
const CANDIDATES_PER_PASS = 300;
/** A copy with no match is compared with newer releases this often. */
const RECHECK_MS = 6 * 60 * 60_000;

/** Compares up to `limit` waiting copies with the catalog. Returns how many it looked at. */
export async function checkUploadSounds(limit: number, now = new Date()): Promise<number> {
  await forgetMatchesThatStoppedPlaying();
  const waiting = await prisma.personalUpload.findMany({
    where: {
      status: "ready",
      libraryTrackId: { not: null },
      fingerprint: { not: null },
      soundMatchTrackId: null,
      OR: [{ soundCheckedAt: null }, { soundCheckedAt: { lt: new Date(now.getTime() - RECHECK_MS) } }],
    },
    select: { id: true, fingerprint: true, durationSeconds: true, soundCheckedTo: true },
    orderBy: [{ soundCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: limit,
  });
  for (const upload of waiting) {
    // Comparing is plain arithmetic: let requests through between two copies.
    await new Promise((resolve) => setImmediate(resolve));
    const own = parseRawFingerprint(upload.fingerprint);
    const window = durationWindow(upload.durationSeconds);
    const candidates = await prisma.audioFingerprint.findMany({
      where: {
        duration: { gte: window.min, lte: window.max },
        // From the last one compared, itself included: several can share its instant.
        ...(upload.soundCheckedTo ? { createdAt: { gte: upload.soundCheckedTo } } : {}),
        // Only what could be offered: a copy is never tied to a release nobody can play.
        track: SWAPPABLE_TRACK_WHERE,
      },
      select: { trackId: true, fingerprint: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: CANDIDATES_PER_PASS,
    });
    const match = candidates.find((candidate) => findSameRecording(own, parseRawFingerprint(candidate.fingerprint)));
    const last = match ?? candidates[candidates.length - 1];
    // More releases of this length are left: the next pass goes on from here.
    const finished = Boolean(match) || candidates.length < CANDIDATES_PER_PASS;
    await prisma.personalUpload.updateMany({
      where: { id: upload.id },
      data: {
        soundMatchTrackId: match?.trackId ?? null,
        ...(last ? { soundCheckedTo: last.createdAt } : {}),
        ...(finished ? { soundCheckedAt: now } : {}),
      },
    });
  }
  return waiting.length;
}

/**
 * A release that was taken down, or stopped being suggestable, frees the
 * copies it matched: they are compared again from the start, so another
 * release of the same recording can be found.
 */
async function forgetMatchesThatStoppedPlaying(): Promise<void> {
  const matched = await prisma.personalUpload.findMany({
    where: { status: "ready", soundMatchTrackId: { not: null } },
    select: { soundMatchTrackId: true },
    distinct: ["soundMatchTrackId"],
    orderBy: { soundCheckedAt: "asc" },
    take: MATCHES_PER_PASS,
  });
  const ids = matched.map((row) => row.soundMatchTrackId!);
  if (ids.length === 0) return;
  const offered = await prisma.track.findMany({
    where: { AND: [{ id: { in: ids } }, SWAPPABLE_TRACK_WHERE] },
    select: { id: true },
  });
  const still = new Set(offered.map((track) => track.id));
  const gone = ids.filter((id) => !still.has(id));
  if (gone.length === 0) return;
  await prisma.personalUpload.updateMany({
    where: { soundMatchTrackId: { in: gone } },
    data: { soundMatchTrackId: null, soundCheckedTo: null, soundCheckedAt: null },
  });
}

/**
 * Whether two known fingerprints are the same recording: true, false, or null
 * when one is missing or too short to say.
 */
export function sameSound(own: string | null | undefined, released: string | null | undefined): boolean | null {
  const [a, b] = [parseRawFingerprint(own), parseRawFingerprint(released)];
  if (a.length < 80 || b.length < 80) return null;
  return findSameRecording(a, b) !== null;
}
