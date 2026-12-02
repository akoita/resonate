import { Injectable, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { PlaybackIntentsService } from "../sessions/playback_intents.service";
import type { McpErrorCode } from "./mcp.constants";

/**
 * Focus sessions an assistant starts for a signed-in listener (#2824): "a
 * 50-minute focus set, no vocals". The set holds public, playable catalog
 * tracks only, chosen from their measured descriptors, never generated
 * filler. It plays on the listener's own Resonate after they confirm once,
 * and its plays follow the assistant play check (#2812).
 */

export const FOCUS_MINUTES_MIN = 10;
export const FOCUS_MINUTES_MAX = 180;
/** Same cap as playback.play: one confirmation covers at most this many tracks. */
export const FOCUS_TRACKS_MAX = 25;
/** Never more than this many tracks by one artist in a set. */
export const FOCUS_TRACKS_PER_ARTIST_MAX = 2;
/** Used for a track whose length is not measured yet. */
const ASSUMED_TRACK_SECONDS = 210;
const CANDIDATES_MAX = 400;

export type FocusEnergy = "low" | "medium" | "high";
export type FocusState = "waiting_for_listener" | "playing" | "declined" | "ended";
export type FocusEndReason = "finished" | "declined" | "stopped_by_listener" | "ended_by_assistant" | "replaced";

export type FocusCandidate = {
  id: string;
  title: string;
  artistName: string | null;
  artistId: string | null;
  durationSeconds: number | null;
  energyBand: string | null;
  vocal: string | null;
  families: string[];
};

export type FocusPick = { trackId: string; title: string; artist: string | null; reason: string };

export type FocusChoices = {
  minutes: number;
  energy?: FocusEnergy | null;
  vocals: boolean;
  /** Families of the seed track; picks that share them come first. */
  seedFamilies?: string[];
};

/** A focus session as the tools and the web banner show it. */
export type FocusSessionView = {
  id: string;
  state: FocusState;
  minutes: number;
  energy: FocusEnergy | null;
  vocals: boolean;
  trackCount: number;
  trackIds: string[];
  startedAt: string;
  endsAt: string;
  minutesLeft: number;
  endReason: string | null;
  artists: Array<{ artistId: string | null; name: string; trackCount: number; url: string | null }>;
};

/** A focus session failure, answered as an MCP tool error by the tool layer. */
export class FocusSessionError extends Error {
  constructor(
    readonly code: McpErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Picks the set: only tracks that match the energy and vocals choices, those
 * sharing the seed's families first, at most two per artist and never the same
 * artist twice in a row, until the asked length is filled. Every pick says why
 * it is there. `random` only shuffles equal candidates, for variety.
 */
export function pickFocusSet(
  candidates: FocusCandidate[],
  choices: FocusChoices,
  random: () => number = Math.random,
): FocusPick[] {
  const seed = new Set((choices.seedFamilies ?? []).map((f) => f.toLowerCase()));
  const matching = candidates.filter((track) => {
    if (!choices.vocals && track.vocal !== "instrumental") return false;
    if (choices.energy && track.energyBand !== choices.energy) return false;
    return true;
  });
  const ranked = matching
    .map((track) => ({
      track,
      shared: track.families.filter((f) => seed.has(f.toLowerCase())),
      tie: random(),
    }))
    .sort((a, b) => b.shared.length - a.shared.length || a.tie - b.tie);

  const targetSeconds = choices.minutes * 60;
  const perArtist = new Map<string, number>();
  const picks: FocusPick[] = [];
  let seconds = 0;
  let lastArtist: string | null = null;
  const pending = [...ranked];

  while (seconds < targetSeconds && picks.length < FOCUS_TRACKS_MAX && pending.length > 0) {
    const index = pending.findIndex(({ track }) => {
      const key = artistKey(track);
      return (perArtist.get(key) ?? 0) < FOCUS_TRACKS_PER_ARTIST_MAX && key !== lastArtist;
    });
    if (index < 0) break;
    const [{ track, shared }] = pending.splice(index, 1);
    const key = artistKey(track);
    perArtist.set(key, (perArtist.get(key) ?? 0) + 1);
    lastArtist = key;
    seconds += track.durationSeconds && track.durationSeconds > 0 ? track.durationSeconds : ASSUMED_TRACK_SECONDS;
    picks.push({
      trackId: track.id,
      title: track.title,
      artist: track.artistName,
      reason: pickReason(track, choices, shared),
    });
  }
  return picks;
}

function artistKey(track: FocusCandidate) {
  return track.artistId ?? `name:${(track.artistName ?? track.id).toLowerCase()}`;
}

function pickReason(track: FocusCandidate, choices: FocusChoices, shared: string[]) {
  const parts: string[] = [];
  if (!choices.vocals) parts.push("instrumental");
  if (choices.energy) parts.push(`${choices.energy} energy`);
  if (shared.length > 0) parts.push(`shares ${shared.slice(0, 2).join(" and ")} with your seed track`);
  if (parts.length === 0) parts.push("public track from the Resonate catalog");
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

type SessionRow = {
  id: string;
  userId: string;
  commandId: string | null;
  trackIds: string[];
  minutes: number;
  energy: string | null;
  vocals: boolean;
  status: string;
  endReason: string | null;
  startedAt: Date;
  endsAt: Date;
  endedAt: Date | null;
};

@Injectable()
export class FocusSessionsService {
  constructor(@Optional() private readonly playbackIntents?: PlaybackIntentsService) {}

  /**
   * Builds the set and asks the listener's open Resonate to play it. A session
   * already running for this listener ends as "replaced". Nothing is recorded
   * when no player is open or no track matches.
   */
  async start(
    userId: string,
    clientId: string,
    choices: FocusChoices & { seedTrackId?: string; random?: () => number },
    artistUrl: (artistId: string) => string | null = () => null,
  ): Promise<{ session: FocusSessionView; picks: FocusPick[] }> {
    const intents = this.playbackIntents;
    if (!intents) throw new FocusSessionError("INTERNAL_ERROR", "Focus sessions are not available on this server.");
    const minutes = Math.round(choices.minutes);
    if (!Number.isFinite(minutes) || minutes < FOCUS_MINUTES_MIN || minutes > FOCUS_MINUTES_MAX) {
      throw new FocusSessionError(
        "INVALID_REQUEST",
        `A focus session lasts between ${FOCUS_MINUTES_MIN} and ${FOCUS_MINUTES_MAX} minutes.`,
      );
    }

    let seedFamilies: string[] = [];
    if (choices.seedTrackId) {
      const seed = await prisma.track.findFirst({
        where: { AND: [PLAYABLE_TRACK_WHERE, { id: choices.seedTrackId }] },
        select: { descriptor: { select: { families: true } } },
      });
      if (!seed) {
        throw new FocusSessionError("RESOURCE_UNAVAILABLE", "The seed track is not available on Resonate. Try another one or start without it.");
      }
      seedFamilies = seed.descriptor?.families ?? [];
    }

    const picks = pickFocusSet(
      await this.candidates(choices),
      { minutes, energy: choices.energy ?? null, vocals: choices.vocals, seedFamilies },
      choices.random,
    );
    if (picks.length === 0) {
      throw new FocusSessionError(
        "RESOURCE_UNAVAILABLE",
        "No public tracks on Resonate match those choices yet. Try another energy, or allow vocals. Nothing was played.",
      );
    }

    const command = intents.requestPlay(userId, {
      trackIds: picks.map((pick) => pick.trackId),
      source: "resonate_catalog",
      initiator: "external_agent",
      agentOriginated: true,
    });
    if (command.outcome === "no_active_device") {
      throw new FocusSessionError(
        "NO_ACTIVE_DEVICE",
        "No active device: open Resonate and sign in on the device you want to listen on, then ask again. Nothing was played.",
      );
    }
    if (command.outcome === "blocked_by_policy" || command.outcome === "unavailable") {
      throw new FocusSessionError("NOT_ALLOWED", "Resonate did not allow this play request.");
    }

    const now = new Date();
    const client = clientId.slice(0, 200);
    const row = await prisma.$transaction(async (tx) => {
      await tx.assistantFocusSession.updateMany({
        where: { userId, status: "active" },
        data: { status: "ended", endReason: "replaced", endedAt: now },
      });
      // Held out of payouts until the listener confirms (#2812, ADR-TE-9.4).
      await tx.assistantPlayCheck.create({
        data: { commandId: command.commandId, userId, clientId: client, trackCount: picks.length },
      });
      return tx.assistantFocusSession.create({
        data: {
          userId,
          clientId: client,
          commandId: command.commandId,
          trackIds: picks.map((pick) => pick.trackId),
          minutes,
          energy: choices.energy ?? null,
          vocals: choices.vocals,
          startedAt: now,
          endsAt: new Date(now.getTime() + minutes * 60_000),
        },
      });
    });
    return { session: await this.view(row, artistUrl), picks };
  }

  /** The listener's latest focus session, brought up to date; null when there is none. */
  async current(userId: string, artistUrl: (artistId: string) => string | null = () => null) {
    const row = await prisma.assistantFocusSession.findFirst({
      where: { userId },
      orderBy: { startedAt: "desc" },
    });
    if (!row) return null;
    return this.view(await this.refresh(row), artistUrl);
  }

  /**
   * Ends the listener's session (the given one, or the running one). Ending a
   * session that already ended returns it unchanged.
   */
  async end(
    userId: string,
    reason: Extract<FocusEndReason, "stopped_by_listener" | "ended_by_assistant">,
    sessionId?: string,
    artistUrl: (artistId: string) => string | null = () => null,
  ) {
    const row = await prisma.assistantFocusSession.findFirst({
      where: sessionId ? { id: sessionId, userId } : { userId },
      orderBy: { startedAt: "desc" },
    });
    if (!row) throw new FocusSessionError("RESOURCE_NOT_FOUND", "There is no focus session to end.");
    const fresh = await this.refresh(row);
    if (fresh.status !== "active") return this.view(fresh, artistUrl);
    const ended = await prisma.assistantFocusSession.update({
      where: { id: fresh.id },
      data: { status: "ended", endReason: reason, endedAt: new Date() },
    });
    return this.view(ended, artistUrl);
  }

  /** Ends a session whose time is up, or whose play the listener declined. */
  private async refresh(row: SessionRow): Promise<SessionRow> {
    if (row.status !== "active") return row;
    const check = row.commandId
      ? await prisma.assistantPlayCheck.findUnique({ where: { commandId: row.commandId }, select: { status: true } })
      : null;
    let endReason: FocusEndReason | null = null;
    if (check?.status === "failed") endReason = "declined";
    else if (row.endsAt.getTime() <= Date.now()) endReason = "finished";
    if (!endReason) return row;
    return prisma.assistantFocusSession.update({
      where: { id: row.id },
      data: { status: "ended", endReason, endedAt: endReason === "finished" ? row.endsAt : new Date() },
    });
  }

  private async view(row: SessionRow, artistUrl: (artistId: string) => string | null): Promise<FocusSessionView> {
    let state: FocusState;
    if (row.status !== "active") {
      state = row.endReason === "declined" ? "declined" : "ended";
    } else {
      const check = row.commandId
        ? await prisma.assistantPlayCheck.findUnique({ where: { commandId: row.commandId }, select: { status: true } })
        : null;
      state = check?.status === "passed" ? "playing" : "waiting_for_listener";
    }
    const tracks = await prisma.track.findMany({
      where: { id: { in: row.trackIds } },
      select: { id: true, artist: true, release: { select: { artistId: true, artist: { select: { displayName: true } } } } },
    });
    const artists = new Map<string, FocusSessionView["artists"][number]>();
    for (const track of tracks) {
      const name = track.artist ?? track.release.artist?.displayName ?? "Unknown artist";
      const artistId = track.release.artistId ?? null;
      const key = artistId ?? `name:${name}`;
      const entry = artists.get(key) ?? { artistId, name, trackCount: 0, url: artistId ? artistUrl(artistId) : null };
      entry.trackCount += 1;
      artists.set(key, entry);
    }
    const left = row.status === "active" ? Math.max(0, Math.ceil((row.endsAt.getTime() - Date.now()) / 60_000)) : 0;
    return {
      id: row.id,
      state,
      minutes: row.minutes,
      energy: isEnergy(row.energy) ? row.energy : null,
      vocals: row.vocals,
      trackCount: row.trackIds.length,
      trackIds: row.trackIds,
      startedAt: row.startedAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      minutesLeft: left,
      endReason: row.endReason,
      artists: Array.from(artists.values()),
    };
  }

  private async candidates(choices: FocusChoices): Promise<FocusCandidate[]> {
    const descriptor: Record<string, unknown> = {};
    if (!choices.vocals) descriptor.vocal = "instrumental";
    if (choices.energy) descriptor.energyBand = choices.energy;
    const rows = await prisma.track.findMany({
      where: {
        AND: [
          PLAYABLE_TRACK_WHERE,
          // Artists who turned off "Allow my music in assistant focus sessions" (#2826).
          { release: { is: { artist: { is: { assistantFocusUse: { not: "disabled" } } } } } },
          ...(Object.keys(descriptor).length ? [{ descriptor: { is: descriptor } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATES_MAX,
      select: {
        id: true,
        title: true,
        artist: true,
        release: { select: { artistId: true, artist: { select: { displayName: true } } } },
        descriptor: { select: { energyBand: true, vocal: true, families: true } },
        stems: {
          where: { isCurrent: true, type: { in: ["original", "master", "ORIGINAL", "MASTER"] } },
          select: { durationSeconds: true },
          take: 1,
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      artistName: row.artist ?? row.release.artist?.displayName ?? null,
      artistId: row.release.artistId ?? null,
      durationSeconds: row.stems[0]?.durationSeconds ?? null,
      energyBand: row.descriptor?.energyBand ?? null,
      vocal: row.descriptor?.vocal ?? null,
      families: row.descriptor?.families ?? [],
    }));
  }
}

function isEnergy(value: string | null): value is FocusEnergy {
  return value === "low" || value === "medium" || value === "high";
}
