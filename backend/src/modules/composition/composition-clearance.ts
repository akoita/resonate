import { prisma } from "../../db/prisma";
import {
  CompositionClearance,
  compositionClearanceRequired,
  evaluateCompositionClearance,
} from "./composition-clearance.policy";

/**
 * Reads the stored composition of each track and returns the first refusal,
 * or `{ cleared: true }` when every track is cleared or the check is off
 * (#3009). For a remix, pass its source tracks: the songs being reused are
 * theirs.
 */
export async function checkCompositionClearance(trackIds: string[]): Promise<CompositionClearance> {
  if (!compositionClearanceRequired()) return { cleared: true };
  const ids = [...new Set(trackIds.filter(Boolean))];
  if (ids.length === 0) return evaluateCompositionClearance(null);
  const rows = await prisma.trackComposition.findMany({
    where: { trackId: { in: ids } },
    select: { trackId: true, coverOrSamples: true, reuseAuthorized: true },
  });
  const byTrack = new Map(rows.map((row) => [row.trackId, row]));
  for (const id of ids) {
    const result = evaluateCompositionClearance(byTrack.get(id) ?? null);
    if (!result.cleared) return result;
  }
  return { cleared: true };
}

/**
 * Clearance for selling one stem: the stem's own track, or for a published
 * remix the tracks it was made from (#3009).
 */
export async function checkCompositionClearanceForStem(stemId: string): Promise<CompositionClearance> {
  if (!compositionClearanceRequired()) return { cleared: true };
  const stem = await prisma.stem.findUnique({
    where: { id: stemId },
    select: {
      trackId: true,
      track: {
        select: {
          release: {
            select: {
              publishedRemixProject: { select: { sourceTrackId: true, secondarySourceTrackId: true } },
            },
          },
        },
      },
    },
  });
  if (!stem) return evaluateCompositionClearance(null);
  const remix = stem.track?.release?.publishedRemixProject;
  return checkCompositionClearance(
    remix ? [remix.sourceTrackId, remix.secondarySourceTrackId ?? ""] : [stem.trackId],
  );
}
