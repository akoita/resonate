import { Injectable } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import type { AnalyticsFactRow } from "./analytics_warehouse";

/**
 * Artists inside the DJ (#2799): do artists add notes and intros, and do
 * listeners keep intros on? For the admin-only AI DJ quality dashboard.
 *
 * - Catalog: the share of playable tracks (published release, clean content,
 *   processed) with an active note and with an active intro, and how many of
 *   those notes started from the drafting assistant versus by hand.
 * - Listening: `agent.artist_intro` events. Intros that finished, were skipped
 *   or failed, the skip rate, and how often listeners turned intros off or on.
 *   "Turned off" is shown against the browser sessions that heard an intro.
 *
 * Counts only: no titles, note text, track ids or listeners in the result.
 */

export type ArtistVoiceCatalogCounts = {
  playableTracks: number;
  withNote: number;
  withIntro: number;
  notesAssisted: number;
  notesByHand: number;
};

export type ArtistVoiceQualityReport = {
  status: "ok" | "no_data" | "unavailable";
  catalog: ArtistVoiceCatalogCounts & { noteShare: number | null; introShare: number | null };
  intros: {
    finished: number;
    skipped: number;
    failed: number;
    skipRate: number | null;
    /** Browser sessions that heard at least one intro. */
    sessionsWithIntro: number;
    turnedOff: number;
    turnedOn: number;
    turnedOffShare: number | null;
  };
};

const ARTIST_INTRO = "agent.artist_intro";

function share(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

const EMPTY_CATALOG: ArtistVoiceCatalogCounts = { playableTracks: 0, withNote: 0, withIntro: 0, notesAssisted: 0, notesByHand: 0 };

export function buildArtistVoiceQualityReport(
  facts: readonly AnalyticsFactRow[],
  catalog: ArtistVoiceCatalogCounts | null,
): ArtistVoiceQualityReport {
  const intros = { finished: 0, skipped: 0, failed: 0, turnedOff: 0, turnedOn: 0 };
  const sessions = new Set<string>();
  for (const fact of facts) {
    if (fact.dimensions.eventName !== ARTIST_INTRO) continue;
    const action = fact.dimensions.action;
    const count = Number.isFinite(fact.count) && fact.count > 0 ? fact.count : 1;
    const sessionId = typeof fact.dimensions.sessionId === "string" ? fact.dimensions.sessionId : null;
    if (action === "finished" || action === "skipped" || action === "failed") {
      intros[action] += count;
      if (sessionId) sessions.add(sessionId);
    } else if (action === "turned_off") {
      intros.turnedOff += count;
    } else if (action === "turned_on") {
      intros.turnedOn += count;
    }
  }
  const counts = catalog ?? EMPTY_CATALOG;
  const heard = intros.finished + intros.skipped;
  const hasData = counts.playableTracks > 0 || heard + intros.failed + intros.turnedOff + intros.turnedOn > 0;
  return {
    status: catalog === null ? "unavailable" : hasData ? "ok" : "no_data",
    catalog: {
      ...counts,
      noteShare: share(counts.withNote, counts.playableTracks),
      introShare: share(counts.withIntro, counts.playableTracks),
    },
    intros: {
      ...intros,
      skipRate: share(intros.skipped, heard),
      sessionsWithIntro: sessions.size,
      turnedOffShare: share(intros.turnedOff, sessions.size),
    },
  };
}

/** Catalog counts from the database; a failure leaves the rest of the dashboard intact. */
@Injectable()
export class ArtistVoiceCatalogSource {
  /** Counts over the whole catalog, or one artist's releases when `artistId` is given. */
  async getCounts(scope: { artistId?: string } = {}): Promise<ArtistVoiceCatalogCounts> {
    const playable = {
      contentStatus: "clean",
      processingStatus: "complete",
      release: { status: "published", withdrawnAt: null, ...(scope.artistId ? { artistId: scope.artistId } : {}) },
    } as const;
    const [playableTracks, withNote, withIntro, notesAssisted, notesByHand] = await Promise.all([
      prisma.track.count({ where: playable }),
      prisma.track.count({ where: { ...playable, artistNote: { is: { status: "active" } } } }),
      prisma.track.count({ where: { ...playable, artistIntro: { is: { status: "active" } } } }),
      prisma.track.count({ where: { ...playable, artistNote: { is: { status: "active", assisted: true } } } }),
      prisma.track.count({ where: { ...playable, artistNote: { is: { status: "active", assisted: false } } } }),
    ]);
    return { playableTracks, withNote, withIntro, notesAssisted, notesByHand };
  }
}
