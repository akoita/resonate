import { Injectable, Optional } from "@nestjs/common";
import { playlistCatalogIds } from "./mcp_playlist_tracks";
import { prisma } from "../../db/prisma";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { AI_PROMOTIONAL_ELIGIBILITY_WHERE } from "../catalog/ai-disclosure.policy";
import { hasSignal, readTasteMemoryPolicy, type TasteMemoryPolicy } from "../recommendations/taste_memory.service";
import { PlaybackIntentsService } from "../sessions/playback_intents.service";
import { genreOrDescriptorMatchesRequest } from "../recommendations/genre_families";
import type { McpErrorCode } from "./mcp.constants";
import { CREDITED_RELEASE_SELECT, creditedArtist, type CreditedArtist } from "./mcp_artist_credit";

/**
 * Focus sessions an assistant starts for a signed-in listener (#2824): "a
 * 50-minute focus set, no vocals". The set holds public, playable catalog
 * tracks only, chosen from their measured descriptors, never generated
 * filler. It plays on the listener's own Resonate after they confirm once,
 * and its plays follow the assistant play check (#2812).
 *
 * The set follows the rules the listener's own AI DJ follows ("How your DJ
 * picks"): no fully AI-generated tracks, explicit tracks only when the
 * listener turned them on for their DJ, and nothing they hid from their taste.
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
/** Tracks of a release or playlist seed read for its families. */
const FOCUS_SEED_TRACKS_MAX = 50;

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
  /** The release's genre label, as the artist typed it. */
  genre?: string | null;
  /** The release's mood tags, as the artist typed them. */
  moods?: string[];
  /** Every name and id the track's artists go by: each credit, the track's artist text, the release account. */
  artistKeys?: string[];
};

/** What the listener already decided for their AI DJ; a focus set follows it too. */
export type FocusListenerRules = {
  /** "Include explicit tracks" on the listener's DJ; off by default. */
  allowExplicit: boolean;
  /** Genres, moods and artists the listener hid from their taste. */
  hidden: TasteMemoryPolicy["hidden"];
};

/**
 * Drops the tracks a listener hid (by genre, mood or artist), as their DJ
 * does. A genre or mood asked for in this request wins over an older hide of
 * that same genre or mood: what the listener says now comes first.
 */
export function withoutHidden(
  candidates: FocusCandidate[],
  hidden: TasteMemoryPolicy["hidden"],
  asked: { genre?: string | null; mood?: string | null } = {},
): FocusCandidate[] {
  if (hidden.size === 0) return candidates;
  const same = (a?: string | null, b?: string | null) =>
    Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
  return candidates.filter((track) => {
    const artists = [track.artistName, track.artistId, ...(track.artistKeys ?? [])];
    if (artists.some((artist) => hasSignal(hidden, "artist", artist))) return false;
    // "rap" asked now reaches a track labelled Hip-Hop, exactly as the picker matches it.
    const askedNow = Boolean(asked.genre) && genreOrDescriptorMatchesRequest(track.genre, track.families, asked.genre);
    if (!askedNow && hasSignal(hidden, "genre", track.genre)) return false;
    return !(track.moods ?? []).some((mood) => !same(mood, asked.mood) && hasSignal(hidden, "mood", mood));
  });
}

export type FocusPick = { trackId: string; title: string; artist: string | null; reason: string };

export type FocusChoices = {
  minutes: number;
  energy?: FocusEnergy | null;
  vocals: boolean;
  /** Families of the seed tracks; picks that share them come first. */
  seedFamilies?: string[];
  /** Only tracks of this genre or genre family ("world", "hip-hop"). */
  genre?: string | null;
  /** Tracks tagged with this mood come first ("calm", "uplifting"). */
  mood?: string | null;
  /** What the seed was, for the pick reasons. */
  seedLabel?: string;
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
  const genre = choices.genre?.trim() || null;
  const mood = choices.mood?.trim().toLowerCase() || null;
  const matching = candidates.filter((track) => {
    if (!choices.vocals && track.vocal !== "instrumental") return false;
    if (choices.energy && track.energyBand !== choices.energy) return false;
    if (genre && !genreOrDescriptorMatchesRequest(track.genre, track.families, genre)) return false;
    return true;
  });
  const ranked = matching
    .map((track) => ({
      track,
      shared: track.families.filter((f) => seed.has(f.toLowerCase())),
      moodMatch: Boolean(mood && (track.moods ?? []).some((m) => m.trim().toLowerCase() === mood)),
      tie: random(),
    }))
    .sort(
      (a, b) => Number(b.moodMatch) - Number(a.moodMatch) || b.shared.length - a.shared.length || a.tie - b.tie,
    );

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
    const [{ track, shared, moodMatch }] = pending.splice(index, 1);
    const key = artistKey(track);
    perArtist.set(key, (perArtist.get(key) ?? 0) + 1);
    lastArtist = key;
    seconds += track.durationSeconds && track.durationSeconds > 0 ? track.durationSeconds : ASSUMED_TRACK_SECONDS;
    picks.push({
      trackId: track.id,
      title: track.title,
      artist: track.artistName,
      reason: pickReason(track, choices, shared, moodMatch),
    });
  }
  return picks;
}

function artistKey(track: FocusCandidate) {
  return track.artistId ?? `name:${(track.artistName ?? track.id).toLowerCase()}`;
}

function pickReason(track: FocusCandidate, choices: FocusChoices, shared: string[], moodMatch = false) {
  const parts: string[] = [];
  const asked = choices.genre?.trim();
  if (asked) {
    const label = track.genre?.trim();
    parts.push(label && label.toLowerCase() !== asked.toLowerCase() ? `${label} (asked for ${asked})` : asked);
  }
  if (!choices.vocals) parts.push("instrumental");
  if (choices.energy) parts.push(`${choices.energy} energy`);
  if (moodMatch && choices.mood) parts.push(`tagged ${choices.mood.trim()} by the artist`);
  if (shared.length > 0) parts.push(`shares ${shared.slice(0, 2).join(" and ")} with ${choices.seedLabel ?? "your seed track"}`);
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
    choices: FocusChoices & {
      seedTrackId?: string;
      seedReleaseId?: string;
      /** The listener's own playlist. */
      seedPlaylistId?: string;
      random?: () => number;
    },
    artistUrl: (artist: CreditedArtist) => string | null = () => null,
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

    const { families: seedFamilies, label: seedLabel } = await this.seed(userId, choices);
    const genre = choices.genre?.trim().slice(0, 60) || null;
    const mood = choices.mood?.trim().slice(0, 60) || null;

    const rules = await this.listenerRules(userId);
    const picks = pickFocusSet(
      withoutHidden(await this.candidates(choices, rules), rules.hidden, { genre, mood }),
      { minutes, energy: choices.energy ?? null, vocals: choices.vocals, seedFamilies, seedLabel, genre, mood },
      choices.random,
    );
    if (picks.length === 0) {
      throw new FocusSessionError(
        "RESOURCE_UNAVAILABLE",
        genre
          ? `No public ${genre} tracks on Resonate match those choices yet. Try another energy, allow vocals, or a broader genre. Nothing was played.`
          : "No public tracks on Resonate match those choices yet. Try another energy, or allow vocals. Nothing was played.",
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
  async current(userId: string, artistUrl: (artist: CreditedArtist) => string | null = () => null) {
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
    artistUrl: (artist: CreditedArtist) => string | null = () => null,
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

  private async view(row: SessionRow, artistUrl: (artist: CreditedArtist) => string | null): Promise<FocusSessionView> {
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
      select: { id: true, artist: true, release: { select: CREDITED_RELEASE_SELECT } },
    });
    const artists = new Map<string, FocusSessionView["artists"][number]>();
    for (const track of tracks) {
      // The credited artist, never the account that uploaded the release.
      const credited = creditedArtist(track.artist, track.release);
      const name = credited.name ?? "Unknown artist";
      const artistId = credited.artistId;
      const key = artistId ?? `name:${name.toLowerCase()}`;
      const entry = artists.get(key) ?? { artistId, name, trackCount: 0, url: credited.name ? artistUrl(credited) : null };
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

  /**
   * The listener's DJ choices that a focus set follows. A failed read falls
   * back to the careful defaults: no explicit tracks, nothing known as hidden.
   */
  private async listenerRules(userId: string): Promise<FocusListenerRules> {
    const [config, policy] = await Promise.all([
      prisma.agentConfig.findUnique({ where: { userId }, select: { allowExplicit: true } }).catch(() => null),
      readTasteMemoryPolicy(userId).catch(() => null),
    ]);
    return { allowExplicit: config?.allowExplicit === true, hidden: policy?.hidden ?? new Map() };
  }

  private async candidates(choices: FocusChoices, rules: FocusListenerRules): Promise<FocusCandidate[]> {
    const descriptor: Record<string, unknown> = {};
    if (!choices.vocals) descriptor.vocal = "instrumental";
    if (choices.energy) descriptor.energyBand = choices.energy;
    const rows = await prisma.track.findMany({
      where: {
        AND: [
          PLAYABLE_TRACK_WHERE,
          // Same as the AI DJ: fully AI-generated music is not picked for a listener.
          AI_PROMOTIONAL_ELIGIBILITY_WHERE,
          ...(rules.allowExplicit ? [] : [{ explicit: false }]),
          // Artists who turned off "Allow my music in assistant focus sessions" (#2826).
          { release: { is: { artist: { is: { assistantFocusUse: { not: "disabled" } } } } } },
          ...(Object.keys(descriptor).length ? [{ descriptor: { is: descriptor } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      // Hides are applied after the read, so read further back when there are some.
      take: rules.hidden.size > 0 ? CANDIDATES_MAX * 3 : CANDIDATES_MAX,
      select: {
        id: true,
        title: true,
        artist: true,
        release: { select: { genre: true, moods: true, artistId: true, ...CREDITED_RELEASE_SELECT } },
        descriptor: { select: { energyBand: true, vocal: true, families: true } },
        stems: {
          where: { isCurrent: true, type: { in: ["original", "master", "ORIGINAL", "MASTER"] } },
          select: { durationSeconds: true },
          take: 1,
        },
      },
    });
    return rows.map((row) => {
      const credited = creditedArtist(row.artist, row.release);
      return {
      id: row.id,
      title: row.title,
      artistName: credited.name,
      artistId: credited.artistId,
      genre: row.release.genre ?? null,
      moods: row.release.moods ?? [],
      artistKeys: [
        ...(row.artist ?? "").split(","),
        ...(credited.name ?? "").split(","),
        row.release.primaryArtist,
        row.release.artist?.displayName,
        row.release.artistId,
        ...row.release.artistCredits.flatMap((credit) => [credit.displayName, credit.artistId]),
      ]
        .map((key) => key?.trim() ?? "")
        .filter(Boolean),
      durationSeconds: row.stems[0]?.durationSeconds ?? null,
      energyBand: row.descriptor?.energyBand ?? null,
      vocal: row.descriptor?.vocal ?? null,
      families: row.descriptor?.families ?? [],
      };
    });
  }

  /**
   * The "sounds like" families from one seed: a track, a release, or one of
   * the listener's own playlists. Picks sharing them come first.
   */
  private async seed(
    userId: string,
    choices: { seedTrackId?: string; seedReleaseId?: string; seedPlaylistId?: string },
  ): Promise<{ families: string[]; label?: string }> {
    const given = [choices.seedTrackId, choices.seedReleaseId, choices.seedPlaylistId].filter(Boolean);
    if (given.length === 0) return { families: [] };
    if (given.length > 1) {
      throw new FocusSessionError("INVALID_REQUEST", "Pass at most one of seedTrackId, seedReleaseId or seedPlaylistId.");
    }
    let where: Record<string, unknown>;
    let label: string;
    if (choices.seedTrackId) {
      where = { id: choices.seedTrackId };
      label = "your seed track";
    } else if (choices.seedReleaseId) {
      where = { releaseId: choices.seedReleaseId };
      label = "your seed album";
    } else {
      const playlist = await prisma.playlist.findUnique({
        where: { id: choices.seedPlaylistId! },
        select: { userId: true, trackIds: true },
      });
      if (!playlist || playlist.userId !== userId) {
        throw new FocusSessionError("RESOURCE_NOT_FOUND", "You have no playlist with that id.");
      }
      const ids = await playlistCatalogIds(userId, playlist.trackIds.slice(0, FOCUS_SEED_TRACKS_MAX));
      where = { id: { in: ids.filter((id): id is string => id !== null) } };
      label = "your playlist";
    }
    const tracks = await prisma.track.findMany({
      where: { AND: [PLAYABLE_TRACK_WHERE, where] },
      take: FOCUS_SEED_TRACKS_MAX,
      select: { descriptor: { select: { families: true } } },
    });
    if (tracks.length === 0) {
      throw new FocusSessionError(
        "RESOURCE_UNAVAILABLE",
        "The seed is not available on Resonate. Try another one or start without it.",
      );
    }
    const families = Array.from(new Set(tracks.flatMap((t) => t.descriptor?.families ?? [])));
    return { families, label };
  }
}

function isEnergy(value: string | null): value is FocusEnergy {
  return value === "low" || value === "medium" || value === "high";
}
