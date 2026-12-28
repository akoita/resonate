import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { CatalogService } from "../catalog/catalog.service";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { LibraryService } from "../library/library.service";
import { ArtistFollowService } from "../artist_follows/artist_follow.service";
import { PlaylistService } from "../playlist/playlist.service";
import { PlaybackIntentsService } from "../sessions/playback_intents.service";
import { AssistantTasteService } from "../assistant_auth/assistant_taste.service";
import { AnalyticsConsentService, PRODUCT_ANALYTICS_CONSENT_BASIS } from "../analytics/analytics_consent.service";
import { AnalyticsInstrumentationService } from "../analytics/analytics_instrumentation.service";
import { pseudonymousAnalyticsActorId } from "../analytics/analytics_identity";
import { ListeningStatsService } from "../listening_stats/listening_stats.service";
import { YearRecapService } from "../listening_stats/year_recap.service";
import { defaultRecapYear, FIRST_RECAP_YEAR } from "../listening_stats/year_recap.aggregate";
import {
  LISTENING_STATS_WINDOWS,
  type ListeningStatsArtist,
  type ListeningStatsTag,
  type ListeningStatsTrack,
} from "../listening_stats/listening_stats.aggregate";
import {
  FOCUS_MINUTES_MAX,
  FOCUS_MINUTES_MIN,
  FocusSessionError,
  FocusSessionsService,
  type FocusSessionView,
} from "./focus_sessions.service";
import { MCP_ERROR_RECOVERY, type McpErrorCode } from "./mcp.constants";
import { StateReplicationService } from "../shared/state_replication.service";
import { MCP_TOOL_SCOPES } from "./mcp_tool_scopes";
import { lookupArtistAbout } from "./mcp_artist_about";
import {
  ARTIST_ABOUT_OUTPUT,
  ARTIST_FOLLOW_OUTPUT,
  CATALOG_CARD_OUTPUT,
  FOCUS_END_OUTPUT,
  FOCUS_START_OUTPUT,
  FOCUS_STATUS_OUTPUT,
  LIBRARY_PLAYLISTS_OUTPUT,
  LISTENING_STATS_OUTPUT,
  RESONANCE_YEAR_OUTPUT,
  PLAYBACK_DEVICES_OUTPUT,
  PLAYBACK_PLAY_OUTPUT,
  PLAYER_LOAD_OUTPUT,
  PLAYER_STATE_OUTPUT,
  PLAYER_QUEUE_OUTPUT,
  PLAYER_REPORT_OUTPUT,
  PLAYLIST_CARD_OUTPUT,
  PLAYLIST_ADD_TRACKS_OUTPUT,
  PLAYLIST_CREATE_OUTPUT,
  SAVE_TRACK_OUTPUT,
  TASTE_SUMMARY_OUTPUT,
  TRACK_ABOUT_OUTPUT,
} from "./mcp_output_schemas";
import { playlistEntries } from "./mcp_playlist_tracks";
import { MCP_APP_MIME_TYPE, MCP_CARD_RESOURCE_TEMPLATE, MCP_CARD_RESOURCE_URI, cardHtml, cardText, type McpCard, type McpCardLoop } from "./mcp-card";
import { CREDITED_RELEASE_SELECT, catalogArtistLinks, creditedArtist, creditedArtistUrl, type CreditedArtist, type CreditedReleaseFields } from "./mcp_artist_credit";

/** Input bounds for the listener tools. */
const ID_MAX_LENGTH = 100;
const PLAYLIST_NAME_MAX_LENGTH = 100;
const TRACKS_PER_CALL_MAX = 50;
const PLAYLIST_TRACKS_MAX = 500;
const PLAY_TRACKS_MAX = 25;
/** The chat queue holds at most this many tracks, for a few hours (in memory, like the open-player list). */
const CHAT_QUEUE_MAX = 50;
const CHAT_QUEUE_TTL_MS = 6 * 60 * 60 * 1000;
/** Channel on which backend instances share chat queues (#2952). */
const CHAT_QUEUE_CHANNEL = "mcp-chat-queue";

const idSchema = z.string().trim().min(1).max(ID_MAX_LENGTH);
const trackIdsSchema = (max: number) => z.array(idSchema).min(1).max(max);
const LOOP_SECONDS_MAX = 24 * 60 * 60;
const repeatSchema = z
  .enum(["none", "one", "all"])
  .optional()
  .describe("Repeat: one loops the current track, all loops the whole set, none plays once.");
const loopSecondsSchema = (edge: "start" | "end") =>
  z
    .number()
    .min(0)
    .max(LOOP_SECONDS_MAX)
    .optional()
    .describe(`Loop part of a single track: the loop's ${edge}, in seconds from the start of the track. Pass both loopStartSec and loopEndSec.`);

/** A repeat mode and an optional part of one track to loop, checked. */
function loopChoice(
  input: { repeat?: "none" | "one" | "all"; loopStartSec?: number; loopEndSec?: number },
  singleTrack: boolean,
): McpCardLoop | null {
  const { repeat, loopStartSec, loopEndSec } = input;
  const hasSegment = loopStartSec !== undefined || loopEndSec !== undefined;
  if (hasSegment) {
    if (loopStartSec === undefined || loopEndSec === undefined || loopEndSec <= loopStartSec) {
      throw new ListenerToolError("INVALID_REQUEST", "Pass both loopStartSec and loopEndSec, with the end after the start.");
    }
    if (!singleTrack) {
      throw new ListenerToolError("INVALID_REQUEST", "Looping part of a track needs exactly one track.");
    }
  }
  if (!repeat && !hasSegment) return null;
  return {
    repeat: repeat ?? (hasSegment ? "one" : "none"),
    startSec: hasSegment ? loopStartSec! : null,
    endSec: hasSegment ? loopEndSec! : null,
  };
}

function loopLabel(loop: McpCardLoop | null): string {
  if (!loop) return "";
  if (loop.startSec !== null && loop.endSec !== null) return `, looping ${clock(loop.startSec)} to ${clock(loop.endSec)}`;
  if (loop.repeat === "one") return ", on repeat";
  if (loop.repeat === "all") return ", repeating the set";
  return "";
}

/** Why some playlist entries do not play in the chat, or "." when all do. */
function playlistGaps(unavailable: number, local: number): string {
  const parts = [
    ...(unavailable > 0 ? [`${countLabel(unavailable, "track")} no longer public on Resonate`] : []),
    ...(local > 0 ? [`${countLabel(local, "file")} only on your device`] : []),
  ];
  return parts.length ? ` (${parts.join("; ")}).` : ".";
}

/** The card with the loop the assistant asked for, and the loop in its summary. */
function withLoop<T extends McpCard>(card: T, loop: McpCardLoop | null): T {
  return loop ? { ...card, summary: card.summary.replace(/\.$/, "") + loopLabel(loop) + ".", loop } : card;
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type ToolExtra = { authInfo?: { clientId?: string; scopes?: string[]; extra?: Record<string, unknown> } };
type ToolResult = {
  structuredContent: Record<string, unknown>;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

/** A listener tool's failure, answered as an MCP tool error. */
class ListenerToolError extends Error {
  constructor(
    readonly code: McpErrorCode,
    message: string,
    readonly context?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type PlayableTrack = {
  id: string;
  title: string;
  artist: string | null;
  releaseId: string;
  release: { title: string; genre: string | null } & CreditedReleaseFields;
};

/**
 * Tools an assistant uses for a signed-in listener (#2807, #2808): About this
 * track, save, follow, playlists and play on the listener's open Resonate.
 *
 * Every action goes through the service the web app's route uses, so it keeps
 * the same rules and errors. Nothing here can buy, pay, sign or move funds.
 * Listener content (ids, names, typed text) is never sent to external
 * tracing: a call is only counted, per day, per tool and per assistant.
 */
@Injectable()
export class McpListenerToolsService {
  /** Tracks the listener queued for the card playing in their chat (player.queue), by user. */
  private readonly chatQueues = new Map<string, { trackIds: string[]; updatedAt: number }>();

  private readonly logger = new Logger(McpListenerToolsService.name);

  constructor(
    private readonly catalogService: CatalogService,
    @Optional() private readonly libraryService?: LibraryService,
    @Optional() private readonly artistFollowService?: ArtistFollowService,
    @Optional() private readonly playlistService?: PlaylistService,
    @Optional() private readonly playbackIntents?: PlaybackIntentsService,
    @Optional() private readonly tasteService?: AssistantTasteService,
    @Optional() private readonly focusSessions?: FocusSessionsService,
    @Optional() private readonly analyticsInstrumentation?: AnalyticsInstrumentationService,
    @Optional() private readonly analyticsConsent?: AnalyticsConsentService,
    @Optional() private readonly listeningStats?: ListeningStatsService,
    @Optional() private readonly yearRecaps?: YearRecapService,
    @Optional() private readonly replication?: StateReplicationService,
  ) {
    this.replication?.subscribe(CHAT_QUEUE_CHANNEL, (message) => {
      const change = message as { userId?: unknown; entry?: { trackIds?: unknown; updatedAt?: unknown } | null } | null;
      if (!change || typeof change.userId !== "string") return;
      const entry = change.entry;
      if (!entry || !Array.isArray(entry.trackIds) || typeof entry.updatedAt !== "number") return;
      // The newer change wins: a queue taken here is not brought back by an older copy.
      const current = this.chatQueues.get(change.userId);
      if (current && current.updatedAt > entry.updatedAt) return;
      this.chatQueues.set(change.userId, {
        trackIds: entry.trackIds.filter((id): id is string => typeof id === "string"),
        updatedAt: entry.updatedAt,
      });
    });
  }

  /** Public About this track; registered for everyone, signed in or not. */
  registerPublicTools(server: McpServer) {
    server.registerTool(
      "track.about",
      {
        title: "About This Track",
        description:
          "Sourced facts about a public Resonate track: credits, release, measured tempo, key and energy, the artist's AI-use declaration, the artist's own note when they wrote one, and what the artist allows agents to do with the music (focus sessions, licensing requests, AI use). Each fact names its source. No sign-in needed.",
        inputSchema: { trackId: idSchema.describe("Catalog track id, from catalog.search or a Resonate link.") },
        outputSchema: TRACK_ABOUT_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ trackId }, extra) =>
        this.run("track.about", extra as ToolExtra, { signIn: false }, async () => {
          // Never the listener's DJ pick note: it is theirs, and this tool is public.
          const about = await this.catalogService.getTrackAbout(trackId);
          if (!about) {
            throw new ListenerToolError("RESOURCE_NOT_FOUND", "No public track has that id.");
          }
          const title = about.title.value ?? "This track";
          const artists = (about.artists.value ?? []).map((artist) => artist.name).join(", ");
          const note = about.trackNote.value ? " The artist wrote a note about it." : "";
          return {
            summary: `${title}${artists ? ` by ${artists}` : ""}.${note}`,
            about,
            deeplink: about.release.value ? this.catalogService.buildMcpReleaseDeeplink(about.release.value.id) : null,
            artistChoices: await artistAgentChoices(trackId),
          };
        }),
    );

    server.registerTool(
      "artist.about",
      {
        title: "About This Artist",
        description:
          "A credited artist's public Resonate page: their own profile text, their public releases, and their most listened tracks in the last 30 days (or their newest release when too few people have listened yet). Pass the artistId from catalog.search, or the artist's exact name. No sign-in needed.",
        inputSchema: {
          artistId: idSchema.optional().describe("Artist profile id, from catalog.search (items[].artistId) or a Resonate artist link."),
          name: z.string().trim().min(1).max(ID_MAX_LENGTH).optional().describe("The artist's exact name, when you have no id."),
        },
        outputSchema: ARTIST_ABOUT_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ artistId, name }, extra) =>
        this.run("artist.about", extra as ToolExtra, { signIn: false }, async () => {
          if (!artistId && !name) {
            throw new ListenerToolError("INVALID_REQUEST", "Pass an artistId from catalog.search, or the artist's name.");
          }
          const lookup = await lookupArtistAbout({ artistId, name });
          if ("ambiguous" in lookup) {
            throw new ListenerToolError(
              "INVALID_REQUEST",
              `${lookup.ambiguous.length} artists on Resonate share that name. Pass one artistId.`,
              { candidates: lookup.ambiguous },
            );
          }
          if ("nameMismatch" in lookup) {
            throw new ListenerToolError(
              "INVALID_REQUEST",
              `That artistId belongs to ${lookup.nameMismatch.name}, not the name given. Pass one of them.`,
            );
          }
          if ("notFound" in lookup) {
            throw new ListenerToolError("RESOURCE_NOT_FOUND", "No artist with public music on Resonate matches that.");
          }
          const about = lookup.found;
          const top = about.topTracks.map((track) => track.title).slice(0, 3);
          const best =
            top.length === 0
              ? ""
              : about.topTracksRankedBy === "listeners_30d"
                ? ` Most listened lately: ${top.join(", ")}.`
                : ` Newest release: ${about.releases[0].title}.`;
          return {
            summary: `${about.name}: ${countLabel(about.releaseCount, "public release")} on Resonate.${best}`,
            artistId: about.artistId,
            name: about.name,
            bio: about.summary,
            imageUrl: about.imageUrl,
            website: about.website,
            deeplink: this.catalogService.buildMcpArtistDeeplink(about.artistId),
            releases: about.releases.map((release) => ({
              ...release,
              deeplink: this.catalogService.buildMcpReleaseDeeplink(release.id),
            })),
            releaseCount: about.releaseCount,
            topTracks: about.topTracks,
            topTracksRankedBy: about.topTracksRankedBy,
          };
        }),
    );
  }

  /**
   * The Resonate card (#2809): a track or release shown inside assistants
   * that support MCP Apps, and as plain text with links everywhere else.
   * Public; its Play and Save buttons call the signed-in tools.
   */
  registerCard(server: McpServer) {
    // One answer for the card at its current address and at any earlier one.
    const readCard = async (uri: URL) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: MCP_APP_MIME_TYPE,
          text: cardHtml(),
          _meta: {
            ui: {
              // Images only, from the Resonate API; no scripts, fetches or frames from anywhere else.
              csp: { resourceDomains: [this.catalogService.mcpApiOrigin()] },
              prefersBorder: true,
            },
          },
        },
      ],
    });
    server.registerResource(
      "resonate-card",
      MCP_CARD_RESOURCE_URI,
      {
        title: "Resonate card",
        description: "A track or release card with Play, Save and Support this artist.",
        mimeType: MCP_APP_MIME_TYPE,
      },
      readCard,
    );
    // The card's address changes whenever the card does. An assistant that
    // listed the tools before a release still asks for the address it was
    // given, so every earlier address answers with today's card (#3166).
    // Not listed: `list: undefined` keeps resources/list to the current one.
    server.registerResource(
      "resonate-card-earlier",
      new ResourceTemplate(MCP_CARD_RESOURCE_TEMPLATE, { list: undefined }),
      {
        title: "Resonate card",
        description: "The Resonate card at an address from an earlier version.",
        mimeType: MCP_APP_MIME_TYPE,
      },
      readCard,
    );

    server.registerTool(
      "catalog.card",
      {
        title: "Show Resonate Card",
        description:
          "Plays music in the chat: shows a public Resonate track, release or artist as a player card with Play, Save and a link to support the artist. It answers a request to play something when no device is named (\"play some calm lofi\", \"play here\"), after catalog.search. Pass trackId, releaseId or artistId (an artist card plays their most listened tracks); repeat, or loopStartSec and loopEndSec, loops it. No sign-in needed to show it; Play and Save ask the listener to connect.",
        inputSchema: {
          trackId: idSchema.optional().describe("Catalog track id."),
          releaseId: idSchema.optional().describe("Catalog release id."),
          artistId: idSchema.optional().describe("Artist profile id, from catalog.search or artist.about."),
          repeat: repeatSchema,
          loopStartSec: loopSecondsSchema("start"),
          loopEndSec: loopSecondsSchema("end"),
        },
        outputSchema: CATALOG_CARD_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: {
          ui: { resourceUri: MCP_CARD_RESOURCE_URI },
          // Older MCP Apps hosts read the flat key.
          "ui/resourceUri": MCP_CARD_RESOURCE_URI,
        },
      },
      async ({ trackId, releaseId, artistId, repeat, loopStartSec, loopEndSec }, extra) => {
        const result = await this.run("catalog.card", extra as ToolExtra, { signIn: false }, async () => {
          if ([trackId, releaseId, artistId].filter(Boolean).length !== 1) {
            throw new ListenerToolError("INVALID_REQUEST", "Pass exactly one of trackId, releaseId or artistId.");
          }
          const loop = loopChoice({ repeat, loopStartSec, loopEndSec }, Boolean(trackId));
          const card = trackId
            ? await this.trackCard(trackId)
            : releaseId
              ? await this.releaseCard(releaseId)
              : await this.artistCard(artistId!);
          return withLoop(card, loop);
        });
        if (!result.isError) {
          result.content = [{ type: "text", text: cardText(result.structuredContent as McpCard) }];
        }
        return result;
      },
    );
  }

  private async trackCard(trackId: string): Promise<McpCard> {
    const track = await prisma.track.findFirst({
      where: { AND: [PLAYABLE_TRACK_WHERE, { id: trackId }] },
      select: {
        id: true,
        title: true,
        artist: true,
        aiDisclosureLevel: true,
        release: {
          select: {
            id: true,
            title: true,
            artworkMimeType: true,
            ...CREDITED_RELEASE_SELECT,
          },
        },
      },
    });
    if (!track) throw new ListenerToolError("RESOURCE_NOT_FOUND", "No public track has that id.");
    const credited = creditedArtist(track.artist, track.release);
    const artistName = credited.name;
    return {
      summary: `${track.title}${artistName ? ` by ${artistName}` : ""}, from ${track.release.title}.`,
      kind: "track",
      title: track.title,
      subtitle: track.release.title,
      artist: artistName ? { name: artistName, url: this.artistUrl(credited) } : null,
      artworkUrl: this.catalogService.buildMcpStoredArtworkUrl(track.release),
      deeplink: this.catalogService.buildMcpReleaseDeeplink(track.release.id),
      playTrackIds: [track.id],
      playHereUrl: playHereUrl(this.catalogService.buildMcpReleaseDeeplink(track.release.id), track.id),
      saveTrackId: track.id,
      aiDisclosure: aiDisclosureOf(track.aiDisclosureLevel),
    };
  }

  /** An artist (#2853): their most listened tracks play; the card opens their page. */
  private async artistCard(artistId: string): Promise<McpCard> {
    const lookup = await lookupArtistAbout({ artistId });
    if (!("found" in lookup)) throw new ListenerToolError("RESOURCE_NOT_FOUND", "No artist with public music on Resonate has that id.");
    const about = lookup.found;
    const plays = about.topTracks.map((track) => track.trackId);
    return {
      summary: `${about.name}, ${countLabel(about.releaseCount, "public release")} on Resonate.`,
      kind: "artist",
      title: about.name,
      subtitle: countLabel(about.releaseCount, "release"),
      artist: null,
      // Release artwork only: the card may load images from the Resonate API alone.
      artworkUrl: about.cover ? this.catalogService.buildMcpStoredArtworkUrl(about.cover) : null,
      deeplink: this.catalogService.buildMcpArtistDeeplink(about.artistId),
      playTrackIds: plays,
      playHereUrl: null,
      saveTrackId: null,
      aiDisclosure: null,
    };
  }

  private async releaseCard(releaseId: string): Promise<McpCard> {
    const tracks = await prisma.track.findMany({
      where: { AND: [PLAYABLE_TRACK_WHERE, { releaseId }] },
      orderBy: { position: "asc" },
      take: PLAY_TRACKS_MAX,
      select: {
        id: true,
        release: {
          select: {
            id: true,
            title: true,
            artworkMimeType: true,
            ...CREDITED_RELEASE_SELECT,
          },
        },
      },
    });
    const release = tracks[0]?.release;
    if (!release) throw new ListenerToolError("RESOURCE_NOT_FOUND", "No public release has that id.");
    // The release's credit, not a track's own override.
    const credited = creditedArtist(null, release);
    const artistName = credited.name;
    return {
      summary: `${release.title}${artistName ? ` by ${artistName}` : ""}, ${countLabel(tracks.length, "track")}.`,
      kind: "release",
      title: release.title,
      subtitle: countLabel(tracks.length, "track"),
      artist: artistName ? { name: artistName, url: this.artistUrl(credited) } : null,
      artworkUrl: this.catalogService.buildMcpStoredArtworkUrl(release),
      deeplink: this.catalogService.buildMcpReleaseDeeplink(release.id),
      playTrackIds: tracks.map((t) => t.id),
      playHereUrl: playHereUrl(this.catalogService.buildMcpReleaseDeeplink(release.id)),
      saveTrackId: null,
      aiDisclosure: null,
    };
  }

  private async playlistCard(userId: string, playlistId: string) {
    const { name, trackIds, unavailableCount, localCount, skipped } = await this.playlistTracks(userId, playlistId);
    const tracks = trackIds.length ? await this.playableTracks(trackIds.slice(0, PLAYLIST_TRACKS_MAX)) : [];
    const first = tracks[0];
    const firstRelease = first
      ? await prisma.release.findUnique({ where: { id: first.releaseId }, select: { id: true, artworkMimeType: true } })
      : null;
    const card: McpCard = {
      summary:
        `Your playlist "${name}", ${countLabel(tracks.length, "track")}`
        + playlistGaps(unavailableCount, localCount),
      kind: "playlist",
      title: name,
      subtitle: countLabel(tracks.length, "track"),
      artist: null,
      artworkUrl: firstRelease ? this.catalogService.buildMcpStoredArtworkUrl(firstRelease) : null,
      deeplink: this.catalogService.buildMcpPlaylistDeeplink(playlistId),
      playTrackIds: tracks.slice(0, PLAY_TRACKS_MAX).map((t) => t.id),
      playHereUrl: null,
      saveTrackId: null,
      aiDisclosure: null,
    };
    return { ...card, playlistId, tracks: tracks.map(trackSummary), unavailableCount, localCount, skipped };
  }

  /** Tools that act for a signed-in listener; each needs its scope. */
  registerSignedInTools(server: McpServer) {
    this.registerTasteTool(server);
    this.registerListeningTools(server);
    const writeHints = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
    this.registerFocusTools(server, writeHints);
    this.registerPlayerTools(server, writeHints);
    this.registerPlayerReport(server, writeHints);

    server.registerTool(
      "library.playlists",
      {
        title: "List My Playlists",
        description:
          "List the signed-in listener's own playlists with their track counts. Needs assistant sign-in with the library:read scope.",
        inputSchema: {},
        outputSchema: LIBRARY_PLAYLISTS_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (_args, extra) =>
        this.run("library.playlists", extra as ToolExtra, { signIn: true }, async (userId) => {
          const playlists = await prisma.playlist.findMany({
            where: { userId },
            orderBy: { updatedAt: "desc" },
            take: 50,
            select: { id: true, name: true, trackIds: true, visibility: true, updatedAt: true },
          });
          const items = playlists.map((playlist) => ({
            id: playlist.id,
            name: playlist.name,
            trackCount: playlist.trackIds.length,
            visibility: playlist.visibility,
            updatedAt: playlist.updatedAt.toISOString(),
          }));
          return {
            summary:
              items.length === 0
                ? "You have no playlists yet."
                : `You have ${items.length} playlist${items.length === 1 ? "" : "s"}.`,
            items,
          };
        }),
    );

    server.registerTool(
      "playlist.card",
      {
        title: "Show My Playlist",
        description:
          "Play one of the signed-in listener's playlists in the chat: show it as a player card, and list its public tracks (ids, titles, credited artists). Pass a playlistId from library.playlists. Needs the library:read scope; playing it from the card needs the playback scope.",
        inputSchema: {
          playlistId: idSchema.describe("Id of the listener's playlist, from library.playlists."),
          repeat: repeatSchema,
        },
        outputSchema: PLAYLIST_CARD_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: {
          ui: { resourceUri: MCP_CARD_RESOURCE_URI },
          "ui/resourceUri": MCP_CARD_RESOURCE_URI,
        },
      },
      async ({ playlistId, repeat }, extra) => {
        const result = await this.run("playlist.card", extra as ToolExtra, { signIn: true }, async (userId) =>
          withLoop(await this.playlistCard(userId, playlistId), loopChoice({ repeat }, false)),
        );
        if (!result.isError) {
          const card = result.structuredContent as McpCard & {
            tracks: Array<{ id: string; title: string; artist: string | null }>;
            skipped: Array<{ title: string | null; reason: "not_public" | "device_only" }>;
          };
          const listed = card.tracks
            .slice(0, 10)
            .map((t, i) => `${i + 1}. ${t.title}${t.artist ? ` by ${t.artist}` : ""} (${t.id})`);
          const more = card.tracks.length > 10 ? [`and ${card.tracks.length - 10} more`] : [];
          const skipped = card.skipped.map(
            (s) => `Not in the chat: ${s.title ?? "an untitled entry"} (${s.reason === "device_only" ? "a file only on your device; it plays in your Resonate app" : "no longer public on Resonate"})`,
          );
          result.content = [{ type: "text", text: [cardText(card), ...listed, ...more, ...skipped].join("\n") }];
        }
        return result;
      },
    );

    server.registerTool(
      "library.save_track",
      {
        title: "Save Track To My Library",
        description:
          "Save a public Resonate track to the signed-in listener's library, as the Save button does. Needs the library:write scope.",
        inputSchema: { trackId: idSchema.describe("Catalog track id.") },
        outputSchema: SAVE_TRACK_OUTPUT,
        annotations: { ...writeHints, idempotentHint: true },
      },
      async ({ trackId }, extra) =>
        this.run("library.save_track", extra as ToolExtra, { signIn: true }, async (userId) => {
          const [track] = await this.playableTracks([trackId]);
          await this.saveToLibrary(userId, track);
          return {
            summary: `Saved ${describeTrack(track)} to your library.`,
            track: trackSummary(track),
          };
        }),
    );

    server.registerTool(
      "artist.follow",
      {
        title: "Follow Artist",
        description:
          "Follow a Resonate artist for the signed-in listener, as the Follow button does. Needs the library:write scope.",
        inputSchema: { artistId: idSchema.describe("Resonate artist id, from track.about or a release.") },
        outputSchema: ARTIST_FOLLOW_OUTPUT,
        annotations: { ...writeHints, idempotentHint: true },
      },
      async ({ artistId }, extra) =>
        this.run("artist.follow", extra as ToolExtra, { signIn: true }, async (userId) => {
          const follows = this.require(this.artistFollowService);
          const artist = await prisma.artist.findUnique({ where: { id: artistId }, select: { displayName: true } });
          const status = await follows.follow(userId, artistId, { source: "assistant" });
          return {
            summary: `You now follow ${artist?.displayName ?? "this artist"}.`,
            artistId,
            following: status.following,
          };
        }),
    );

    server.registerTool(
      "playlist.create",
      {
        title: "Create Playlist",
        description:
          "Create a private playlist for the signed-in listener, optionally with public Resonate tracks. Needs the library:write scope.",
        inputSchema: {
          name: z.string().trim().min(1).max(PLAYLIST_NAME_MAX_LENGTH).describe("Playlist name."),
          trackIds: trackIdsSchema(TRACKS_PER_CALL_MAX).optional().describe("Catalog track ids to add, in order."),
        },
        outputSchema: PLAYLIST_CREATE_OUTPUT,
        annotations: { ...writeHints, idempotentHint: false },
      },
      async ({ name, trackIds }, extra) =>
        this.run("playlist.create", extra as ToolExtra, { signIn: true }, async (userId) => {
          const playlists = this.require(this.playlistService);
          const tracks = trackIds?.length ? await this.playableTracks(unique(trackIds)) : [];
          for (const track of tracks) await this.saveToLibrary(userId, track);
          const playlist = await playlists.createPlaylist(userId, { name, trackIds: tracks.map((t) => t.id) });
          return {
            summary: `Created the playlist "${playlist.name}" with ${countLabel(tracks.length, "track")}.`,
            playlist: { id: playlist.id, name: playlist.name, trackCount: playlist.trackIds.length },
          };
        }),
    );

    server.registerTool(
      "playlist.add_tracks",
      {
        title: "Add Tracks To Playlist",
        description:
          "Add public Resonate tracks to the end of one of the signed-in listener's playlists. Tracks already in it are skipped. Needs the library:write scope.",
        inputSchema: {
          playlistId: idSchema.describe("Id of the listener's playlist, from library.playlists or playlist.create."),
          trackIds: trackIdsSchema(TRACKS_PER_CALL_MAX).describe("Catalog track ids to add, in order."),
        },
        outputSchema: PLAYLIST_ADD_TRACKS_OUTPUT,
        annotations: { ...writeHints, idempotentHint: true },
      },
      async ({ playlistId, trackIds }, extra) =>
        this.run("playlist.add_tracks", extra as ToolExtra, { signIn: true }, async (userId) => {
          const playlists = this.require(this.playlistService);
          const existing = await prisma.playlist.findUnique({
            where: { id: playlistId },
            select: { userId: true, trackIds: true },
          });
          if (!existing || existing.userId !== userId) {
            throw new ListenerToolError("RESOURCE_NOT_FOUND", "You have no playlist with that id.");
          }
          const already = new Set(existing.trackIds);
          const fresh = unique(trackIds).filter((id) => !already.has(id));
          if (existing.trackIds.length + fresh.length > PLAYLIST_TRACKS_MAX) {
            throw new ListenerToolError(
              "INVALID_REQUEST",
              `A playlist holds at most ${PLAYLIST_TRACKS_MAX} tracks through an assistant.`,
            );
          }
          const tracks = fresh.length ? await this.playableTracks(fresh) : [];
          for (const track of tracks) await this.saveToLibrary(userId, track);
          const updated = tracks.length
            ? await playlists.updatePlaylist(userId, playlistId, {
                trackIds: [...existing.trackIds, ...tracks.map((t) => t.id)],
              })
            : null;
          const skipped = trackIds.length - tracks.length;
          return {
            summary:
              `Added ${countLabel(tracks.length, "track")} to your playlist.`
              + (skipped > 0 ? ` ${countLabel(skipped, "track")} ${skipped === 1 ? "was" : "were"} already in it.` : ""),
            playlist: {
              id: playlistId,
              name: updated?.name ?? null,
              trackCount: updated?.trackIds.length ?? existing.trackIds.length,
            },
            addedCount: tracks.length,
          };
        }),
    );

    server.registerTool(
      "playback.devices",
      {
        title: "List My Resonate Players",
        description:
          "List the listener's open Resonate players, so they can choose where music plays (for example the computer they are chatting from, or their phone). Returns a label, whether it is playing, and a deviceId for playback.play. Needs the playback scope.",
        inputSchema: {},
        outputSchema: PLAYBACK_DEVICES_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (_args, extra) =>
        this.run("playback.devices", extra as ToolExtra, { signIn: true }, async (userId) => {
          const devices = this.require(this.playbackIntents).playableDevices(userId);
          const summary =
            devices.length === 0
              ? "No Resonate player is open. Ask the listener to open Resonate on the device they want to listen on, or to use Play here on the card."
              : `${countLabel(devices.length, "open Resonate player")}: ${devices.map((d) => `${d.label}${d.state === "playing" ? " (playing)" : ""}`).join(", ")}.`;
          return { summary, devices };
        }),
    );

    server.registerTool(
      "playback.play",
      {
        title: "Play On My Resonate",
        description:
          "Sends music to another device: plays public tracks, a release or a playlist of the listener on their open Resonate app, when they name a device or the app (\"on my phone\"). Music for the chat itself is catalog.card or playlist.card. Pass trackIds, releaseId or playlistId, and a deviceId from playback.devices when several players are open. repeat, loopStartSec and loopEndSec loop it. The listener confirms on that device. Fails with NO_ACTIVE_DEVICE when none is open. Needs the playback scope.",
        inputSchema: {
          trackIds: trackIdsSchema(PLAY_TRACKS_MAX).optional().describe("Catalog track ids to play, in order."),
          releaseId: idSchema
            .optional()
            .describe("Catalog release id from catalog.search: plays the release's tracks in order."),
          playlistId: idSchema
            .optional()
            .describe("The listener's playlist id from library.playlists: plays its public tracks in order."),
          deviceId: idSchema
            .optional()
            .describe("A player from playback.devices. Leave out to use the listener's open player."),
          repeat: repeatSchema,
          loopStartSec: loopSecondsSchema("start"),
          loopEndSec: loopSecondsSchema("end"),
        },
        outputSchema: PLAYBACK_PLAY_OUTPUT,
        annotations: { ...writeHints, idempotentHint: false },
      },
      async ({ trackIds, releaseId, playlistId, deviceId, repeat, loopStartSec, loopEndSec }, extra) =>
        this.run("playback.play", extra as ToolExtra, { signIn: true }, async (userId) => {
          const intents = this.require(this.playbackIntents);
          const tracks = await this.playableTracks(await this.playSource(userId, { trackIds, releaseId, playlistId }, extra as ToolExtra),
          );
          const loop = loopChoice({ repeat, loopStartSec, loopEndSec }, tracks.length === 1);
          const command = intents.requestPlay(userId, {
            trackIds: tracks.map((t) => t.id),
            deviceId,
            source: "resonate_catalog",
            // Plays an assistant starts carry the agent-intent markers.
            initiator: "external_agent",
            agentOriginated: true,
            // The listener's player names who is asking.
            requesterName: await this.assistantName(extra as ToolExtra),
            ...(loop
              ? {
                  repeat: loop.repeat,
                  ...(loop.startSec !== null && loop.endSec !== null
                    ? { loopStartMs: Math.round(loop.startSec * 1000), loopEndMs: Math.round(loop.endSec * 1000) }
                    : {}),
                }
              : {}),
          });
          if (command.outcome === "no_active_device" && deviceId) {
            throw new ListenerToolError(
              "NO_ACTIVE_DEVICE",
              "That Resonate player is no longer open. Call playback.devices to see the open ones. Nothing was played.",
            );
          }
          if (command.outcome === "no_active_device") {
            throw new ListenerToolError(
              "NO_ACTIVE_DEVICE",
              "No active device: open Resonate and sign in on the device you want to listen on, then ask again. Nothing was played.",
            );
          }
          if (command.outcome === "blocked_by_policy" || command.outcome === "unavailable") {
            throw new ListenerToolError("NOT_ALLOWED", "Resonate did not allow this play request.", {
              reason: command.reason ?? command.outcome,
            });
          }
          // Held out of payouts until its check passes (#2812, ADR-TE-9.4).
          await prisma.assistantPlayCheck.create({
            data: {
              commandId: command.commandId,
              userId,
              clientId: ((extra as ToolExtra).authInfo?.clientId ?? "unknown").slice(0, 200),
              trackCount: tracks.length,
            },
          });
          const onRepeat = loopLabel(loop);
          return {
            summary: command.requiresConfirmation
              ? `Asked you to confirm on your open Resonate before it plays ${countLabel(tracks.length, "track")}${onRepeat}.`
              : `Sent ${countLabel(tracks.length, "track")} to your open Resonate${onRepeat}.`,
            commandId: command.commandId,
            outcome: command.outcome,
            requiresConfirmation: command.requiresConfirmation,
            trackCount: tracks.length,
          };
        }),
    );
  }

  /**
   * Focus sessions (#2824): a set of public tracks for a length, energy and
   * vocals choice, played on the listener's own Resonate after they confirm.
   */
  private registerFocusTools(server: McpServer, writeHints: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean }) {
    const artistUrl = (artist: CreditedArtist) => this.artistUrl(artist);

    server.registerTool(
      "focus.start",
      {
        title: "Start A Focus Session",
        description:
          "Builds a focus or DJ set of public Resonate tracks for a length of time, and optionally a genre, mood, energy, vocals choice, and a track, album or playlist it should sound like, then asks the listener's open Resonate player to play it. For a session or a set by length; a plain request to play something is catalog.search then catalog.card. The listener confirms once on that device; a running session is replaced. Fails with NO_ACTIVE_DEVICE when no player is open. Needs the playback scope.",
        inputSchema: {
          minutes: z.number().int().min(FOCUS_MINUTES_MIN).max(FOCUS_MINUTES_MAX).describe("Length of the session in minutes."),
          energy: z.enum(["low", "medium", "high"]).optional().describe("Energy of the music; any energy when left out."),
          vocals: z.boolean().default(true).describe("false keeps only instrumental tracks."),
          genre: z.string().trim().min(1).max(60).optional().describe("Only tracks of this genre or genre family, for example world, african, hip-hop, jazz."),
          mood: z.string().trim().min(1).max(60).optional().describe("Tracks the artist tagged with this mood come first, for example calm or uplifting."),
          seedTrackId: idSchema.optional().describe("A catalog track the set should sound like (trackId from catalog.search)."),
          seedReleaseId: idSchema.optional().describe("A catalog release (album) the set should sound like (releaseId from catalog.search)."),
          seedPlaylistId: idSchema.optional().describe("One of the listener's playlists the set should sound like (from library.playlists)."),
        },
        outputSchema: FOCUS_START_OUTPUT,
        annotations: { ...writeHints, idempotentHint: false },
      },
      async ({ minutes, energy, vocals, genre, mood, seedTrackId, seedReleaseId, seedPlaylistId }, extra) =>
        this.run("focus.start", extra as ToolExtra, { signIn: true }, async (userId) => {
          const focus = this.require(this.focusSessions);
          if (seedPlaylistId) this.requireLibraryRead(extra as ToolExtra);
          const clientId = (extra as ToolExtra).authInfo?.clientId ?? "unknown";
          const { session, picks } = await focus.start(
            userId,
            clientId,
            { minutes, energy, vocals, genre, mood, seedTrackId, seedReleaseId, seedPlaylistId },
            artistUrl,
          );
          return {
            summary:
              `Built a ${session.minutes}-minute focus set of ${countLabel(picks.length, "track")} by ${countLabel(session.artists.length, "artist")}. `
              + "Confirm on your open Resonate to start it.",
            session: focusView(session),
            picks,
          };
        }),
    );

    server.registerTool(
      "focus.status",
      {
        title: "Check My Focus Session",
        description:
          "The signed-in listener's latest focus session: whether they confirmed it, minutes left, and the artists in the set. Returns a null session when there is none. Needs the playback scope.",
        inputSchema: {},
        outputSchema: FOCUS_STATUS_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (_args, extra) =>
        this.run("focus.status", extra as ToolExtra, { signIn: true }, async (userId) => {
          const session = await this.require(this.focusSessions).current(userId, artistUrl);
          return { summary: focusStatusSummary(session), session: session ? focusView(session) : null };
        }),
    );

    server.registerTool(
      "focus.end",
      {
        title: "End My Focus Session",
        description:
          "End the signed-in listener's focus session and list the artists in the set with links. With playlistName, also saves the set as a private playlist, which needs the library:write scope as well. Music already playing is left to the listener. Needs the playback scope.",
        inputSchema: {
          playlistName: z.string().trim().min(1).max(PLAYLIST_NAME_MAX_LENGTH).optional().describe("Save the set as a private playlist with this name."),
        },
        outputSchema: FOCUS_END_OUTPUT,
        annotations: { ...writeHints, idempotentHint: true },
      },
      async ({ playlistName }, extra) =>
        this.run("focus.end", extra as ToolExtra, { signIn: true }, async (userId) => {
          const focus = this.require(this.focusSessions);
          if (playlistName && !(extra as ToolExtra).authInfo?.scopes?.includes("library:write")) {
            throw new ListenerToolError(
              "NOT_ALLOWED",
              "Saving the set as a playlist needs the library:write scope, which the listener did not allow. The session was not ended.",
            );
          }
          const session = await focus.end(userId, "ended_by_assistant", undefined, artistUrl);
          let playlist: { id: string; name: string; trackCount: number } | null = null;
          if (playlistName) {
            const playable = await prisma.track.findMany({
              where: { AND: [PLAYABLE_TRACK_WHERE, { id: { in: session.trackIds } }] },
              select: { id: true },
            });
            const still = new Set(playable.map((t) => t.id));
            const tracks = session.trackIds.filter((id) => still.has(id));
            const rows = tracks.length ? await this.playableTracks(tracks) : [];
            for (const track of rows) await this.saveToLibrary(userId, track);
            const created = await this.require(this.playlistService).createPlaylist(userId, {
              name: playlistName,
              trackIds: rows.map((t) => t.id),
            });
            playlist = { id: created.id, name: created.name, trackCount: created.trackIds.length };
          }
          const names = session.artists.map((a) => a.name);
          return {
            summary:
              `Focus session ended. Artists in this set: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}.`
              + (playlist ? ` Saved it as the playlist "${playlist.name}".` : ""),
            session: focusView(session),
            playlist,
          };
        }),
    );
  }

  /** The listener's taste summary (#2810), only while they share it with this assistant. */
  /**
   * The listener's own listening stats and Resonance, the year in review
   * (owner ask 2026-12-03). Same numbers as the web pages, read through the
   * same services, so a taste reset or switched-off memory applies here too.
   * Needs listening:read, a separate permission from the taste summary.
   */
  private registerListeningTools(server: McpServer) {
    const readHints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    server.registerTool(
      "resonance.year",
      {
        title: "Show My Resonance",
        description:
          "The signed-in listener's Resonance, their year in review on Resonate, as a card that plays their top songs in the chat and opens the full Resonance page: minutes listened, top artists with their share, top tracks, genres, moods, first play and early discoveries. Pass a year, or leave it out for the current Resonance year. Needs the listening:read scope.",
        inputSchema: {
          year: z.number().int().min(FIRST_RECAP_YEAR).max(2100).optional().describe("Which year; defaults to the current Resonance year."),
        },
        outputSchema: RESONANCE_YEAR_OUTPUT,
        annotations: readHints,
        _meta: { ui: { resourceUri: MCP_CARD_RESOURCE_URI }, "ui/resourceUri": MCP_CARD_RESOURCE_URI },
      },
      async ({ year }, extra) => {
        const result = await this.run("resonance.year", extra as ToolExtra, { signIn: true }, (userId) =>
          this.resonanceCard(userId, year),
        );
        if (!result.isError) {
          const out = result.structuredContent as McpCard & ReturnType<typeof listeningLists>;
          const artists = out.topArtists
            .slice(0, 5)
            .map((a, i) => `${i + 1}. ${a.name} · ${countLabel(a.plays, "play")} · ${Math.round(a.minutes)} min`);
          const tracks = out.topTracks.slice(0, 5).map((t, i) => `${i + 1}. ${t.title} by ${t.artist}`);
          result.content = [
            {
              type: "text",
              text: [cardText(out), ...(artists.length ? ["Top artists (ranked by plays):", ...artists] : []), ...(tracks.length ? ["Top tracks:", ...tracks] : [])].join("\n"),
            },
          ];
        }
        return result;
      },
    );

    server.registerTool(
      "listening.stats",
      {
        title: "My Listening Stats",
        description:
          "The signed-in listener's own listening stats for the last 7, 30, 90 or 365 days: minutes, plays, top artists, top tracks, genres and moods, as on their Your listening page. Needs the listening:read scope.",
        inputSchema: {
          days: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]).default(30).describe("Window in days: 7, 30, 90 or 365."),
        },
        outputSchema: LISTENING_STATS_OUTPUT,
        annotations: readHints,
      },
      async ({ days }, extra) =>
        this.run("listening.stats", extra as ToolExtra, { signIn: true }, async (userId) => {
          const window = (LISTENING_STATS_WINDOWS as readonly number[]).includes(days) ? days : 30;
          const stats = await this.require(this.listeningStats).getStats(userId, {
            windowDays: window as (typeof LISTENING_STATS_WINDOWS)[number],
          });
          const lists = listeningLists(stats.topArtists, stats.topTracks, stats.genres, stats.moods, (a) => this.artistUrl(a));
          const minutes = Math.round(stats.summary.minutes);
          return {
            summary:
              stats.summary.plays === 0
                ? `No plays remembered in the last ${window} days.${stats.recording ? "" : " Resonate is not remembering plays right now (Settings)."}`
                : `In the last ${window} days: ${minutes} minutes, ${countLabel(stats.summary.artists, "artist")}`
                  + (lists.topArtists[0] ? `, most of all ${lists.topArtists[0].name}.` : "."),
            days: window,
            recording: stats.recording,
            listening: listeningSummary(stats.summary),
            ...lists,
          };
        }),
    );
  }

  private async resonanceCard(userId: string, requestedYear?: number) {
    const year = requestedYear ?? defaultRecapYear(new Date());
    const recaps = this.require(this.yearRecaps);
    const [recap, playlist] = await Promise.all([recaps.getRecap(userId, { year }), recaps.getYearPlaylist(userId, year)]);
    if (!recap.years.includes(year)) {
      throw new ListenerToolError("INVALID_REQUEST", `Resonance covers ${recap.years.at(-1)} to ${recap.years[0]}.`);
    }
    const lists = listeningLists(
      recap.listening.topArtists,
      recap.listening.topTracks,
      recap.listening.genres,
      recap.listening.moods,
      (a) => this.artistUrl(a),
    );
    const topArtists = lists.topArtists.map((a, i) => ({ ...a, share: recap.listening.topArtists[i]?.share ?? 0 }));
    // Only songs that can still be streamed go to the player.
    const candidateIds = lists.topTracks.filter((t) => t.available).map((t) => t.trackId);
    const playableRows = candidateIds.length
      ? await prisma.track.findMany({ where: { AND: [PLAYABLE_TRACK_WHERE, { id: { in: candidateIds } }] }, select: { id: true } })
      : [];
    const playable = new Set(playableRows.map((r) => r.id));
    const playTrackIds = candidateIds.filter((id) => playable.has(id)).slice(0, PLAY_TRACKS_MAX);
    const cover = recap.listening.topTracks.find((t) => t.hasUploadedArtwork);
    const minutes = Math.round(recap.listening.minutes);
    const card: McpCard = {
      summary:
        recap.listening.plays === 0
          ? `Your ${year} Resonance is empty so far: no plays remembered.${recap.recording ? "" : " Resonate is not remembering plays right now (Settings)."}`
          : `Your ${year} Resonance: ${minutes} minutes with ${countLabel(recap.listening.artists, "artist")}`
            + (topArtists[0] ? `, most of all ${topArtists[0].name}.` : "."),
      kind: "resonance",
      title: `Your ${year} Resonance`,
      subtitle: recap.listening.plays === 0 ? null : `${minutes} minutes · ${countLabel(recap.listening.artists, "artist")}`,
      artist: null,
      artworkUrl: cover ? this.catalogService.buildMcpStoredArtworkUrl({ id: cover.releaseId, artworkMimeType: "image" }) : null,
      deeplink: this.catalogService.buildMcpResonanceDeeplink(year),
      playTrackIds,
      playHereUrl: null,
      saveTrackId: null,
      aiDisclosure: null,
    };
    return {
      ...card,
      year,
      years: recap.years,
      recording: recap.recording,
      listening: listeningSummary(recap.listening),
      ...lists,
      topArtists,
      firstPlay: recap.firstPlay
        ? { trackId: recap.firstPlay.trackId, title: recap.firstPlay.title, artist: recap.firstPlay.artistName, playedAt: recap.firstPlay.playedAt }
        : null,
      discoveries: recap.earlyEar.picks.map((p) => ({ releaseTitle: p.releaseTitle, artist: p.artistName })),
      playlist: playlist ? { id: playlist.playlistId, url: this.catalogService.buildMcpPlaylistDeeplink(playlist.playlistId) } : null,
    };
  }

  private registerTasteTool(server: McpServer) {
    server.registerTool(
      "taste.summary",
      {
        title: "Read My Taste Summary",
        description:
          "A short summary of the signed-in listener's taste: top genres and moods, energy, and how many new discoveries they came back to this week. No listening history, tracks or other listeners. Needs the taste:read scope, which the listener can switch off per assistant.",
        inputSchema: {},
        outputSchema: TASTE_SUMMARY_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (_args, extra) =>
        this.run("taste.summary", extra as ToolExtra, { signIn: true }, async (userId) => {
          const taste = this.require(this.tasteService);
          const summary = await taste.summaryFor(userId);
          const connectionId = (extra as ToolExtra).authInfo?.extra?.connectionId;
          if (typeof connectionId === "string") await taste.recordRead(connectionId);
          return summary;
        }),
    );
  }

  /**
   * Runs one tool call: checks the listener and scope, maps service errors to
   * MCP tool errors, and counts the call. Never traces inputs or outputs.
   */
  private async run(
    tool: string,
    extra: ToolExtra,
    options: { signIn: boolean },
    body: (userId: string) => Promise<Record<string, unknown>>,
  ): Promise<ToolResult> {
    let result: ToolResult;
    try {
      const userId = options.signIn ? this.listenerFor(extra, tool) : "";
      if (options.signIn && !userId) {
        throw new ListenerToolError(
          "SIGN_IN_REQUIRED",
          `${tool} needs the listener to sign in with the ${MCP_TOOL_SCOPES[tool]} scope.`,
        );
      }
      const structuredContent = await body(userId ?? "");
      result = {
        structuredContent,
        content: [{ type: "text", text: JSON.stringify(structuredContent, null, 2) }],
      };
    } catch (error) {
      result = toolError(toListenerToolError(error, this.logger, tool));
    }
    await this.count(tool, extra.authInfo?.clientId, Boolean(result.isError));
    return result;
  }

  /** A listener's playlists are library data: reading one also needs library:read. */
  private requireLibraryRead(extra: ToolExtra) {
    if (!extra.authInfo?.scopes?.includes("library:read")) {
      throw new ListenerToolError(
        "SIGN_IN_REQUIRED",
        "Using a playlist needs the listener to allow the library:read scope as well.",
      );
    }
  }

  /** The listener of a signed-in call, or null when the call lacks the scope. */
  private listenerFor(extra: ToolExtra, tool: string): string | null {
    const scope = MCP_TOOL_SCOPES[tool];
    const userId = extra.authInfo?.extra?.userId;
    if (!scope || typeof userId !== "string" || !extra.authInfo?.scopes?.includes(scope)) {
      return null;
    }
    return userId;
  }

  /** One row per day, tool and assistant; no listener, track or text. */
  private async count(tool: string, clientId: string | undefined, failed: boolean) {
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const client = (clientId ?? "public").slice(0, 200);
    try {
      await prisma.assistantToolCallCount.upsert({
        where: { day_clientId_tool: { day, clientId: client, tool } },
        create: { day, clientId: client, tool, calls: 1, errors: failed ? 1 : 0 },
        update: { calls: { increment: 1 }, ...(failed ? { errors: { increment: 1 } } : {}) },
      });
    } catch (error) {
      // Counting never fails the call.
      this.logger.warn(`Could not count ${tool} call: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * The in-chat player (owner ask 2026-12-03): the card plays public tracks
   * itself, with no Resonate app open, and reports plays like the web player.
   * The first sound always follows the listener's own click inside the card.
   */
  private registerPlayerTools(
    server: McpServer,
    writeHints: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean },
  ) {
    server.registerTool(
      "player.load",
      {
        title: "Load Tracks Into The In-Chat Player",
        description:
          "Used by the Resonate card to play music inside the chat: returns the public tracks of a release, a listener's playlist, or the given track ids, in order, with their stream addresses. Pass one of trackIds, releaseId or playlistId. Needs the playback scope. To play on a Resonate app instead, use playback.play.",
        inputSchema: {
          trackIds: trackIdsSchema(PLAY_TRACKS_MAX).optional().describe("Catalog track ids, in order."),
          releaseId: idSchema.optional().describe("Catalog release id: its public tracks in order."),
          playlistId: idSchema.optional().describe("The listener's playlist id: its public tracks in order."),
        },
        outputSchema: PLAYER_LOAD_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        // Only the card calls this: hosts that follow MCP Apps hide it from the model.
        _meta: { ui: { visibility: ["app"] } },
      },
      async ({ trackIds, releaseId, playlistId }, extra) =>
        this.run("player.load", extra as ToolExtra, { signIn: true }, async (userId) => {
          const ids = await this.playSource(userId, { trackIds, releaseId, playlistId }, extra as ToolExtra);
          const tracks = await this.playerTracks(ids);
          if (tracks.length === 0) {
            throw new ListenerToolError("RESOURCE_UNAVAILABLE", "None of these tracks can be played on Resonate.");
          }
          return { summary: `Ready to play ${countLabel(tracks.length, "track")} in the chat.`, tracks };
        }),
    );

    server.registerTool(
      "player.queue",
      {
        title: "Add To My Chat Queue",
        description:
          "Add public tracks, a release, or one of the listener's playlists to the queue of the Resonate card playing in this chat: they play after the current song, in order, without a new card. Pass trackIds, releaseId or playlistId. If no card is playing, show one with catalog.card and the listener presses Play; queued tracks follow it. Needs the playback scope.",
        inputSchema: {
          trackIds: trackIdsSchema(PLAY_TRACKS_MAX).optional().describe("Catalog track ids, in order."),
          releaseId: idSchema.optional().describe("Catalog release id: its public tracks in order."),
          playlistId: idSchema.optional().describe("The listener's playlist id: its public tracks in order."),
        },
        outputSchema: PLAYER_QUEUE_OUTPUT,
        annotations: { ...writeHints, idempotentHint: false },
      },
      async ({ trackIds, releaseId, playlistId }, extra) =>
        this.run("player.queue", extra as ToolExtra, { signIn: true }, async (userId) => {
          const tracks = await this.playableTracks(await this.playSource(userId, { trackIds, releaseId, playlistId }, extra as ToolExtra));
          const queued = this.chatQueueFor(userId);
          const room = CHAT_QUEUE_MAX - queued.length;
          if (room <= 0) {
            throw new ListenerToolError("NOT_ALLOWED", `The chat queue already holds ${CHAT_QUEUE_MAX} tracks. Let some play first.`);
          }
          const added = tracks.slice(0, room);
          this.setChatQueue(userId, { trackIds: [...queued, ...added.map((t) => t.id)], updatedAt: Date.now() });
          const names = added.slice(0, 3).map((t) => {
            const credited = creditedArtist(t.artist, t.release);
            return `${t.title}${credited.name ? ` by ${credited.name}` : ""}`;
          });
          const rest = added.length > 3 ? ` and ${countLabel(added.length - 3, "more track")}` : "";
          return {
            summary: `Queued ${names.join(", ")}${rest}. ${added.length === 1 ? "It plays" : "They play"} after the current song in the Resonate card playing in this chat.`,
            queuedCount: queued.length + added.length,
            added: added.map((t) => ({ trackId: t.id, title: t.title, artist: creditedArtist(t.artist, t.release).name })),
          };
        }),
    );

    server.registerTool(
      "player.take_queue",
      {
        title: "Take The Chat Queue",
        description:
          "Used by the Resonate card that is playing: takes the tracks queued for this chat, with their stream addresses, so it plays them next. The queue is empty afterwards. Needs the playback scope.",
        inputSchema: {},
        outputSchema: PLAYER_LOAD_OUTPUT,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        // Only the card calls this: hosts that follow MCP Apps hide it from the model.
        _meta: { ui: { visibility: ["app"] } },
      },
      async (_args, extra) =>
        this.run("player.take_queue", extra as ToolExtra, { signIn: true }, async (userId) => {
          const ids = this.chatQueueFor(userId);
          this.setChatQueue(userId, { trackIds: [], updatedAt: Date.now() });
          const tracks = ids.length ? await this.playerTracks(ids) : [];
          return {
            summary: tracks.length ? `${countLabel(tracks.length, "queued track")} to play next.` : "Nothing is queued.",
            tracks,
          };
        }),
    );
  }

  /** Set or clear a listener's chat queue here and on the other backend instances (#2952). */
  private setChatQueue(userId: string, entry: { trackIds: string[]; updatedAt: number }) {
    this.chatQueues.set(userId, entry);
    this.replication?.publish(CHAT_QUEUE_CHANNEL, { userId, entry });
  }

  /** The tracks queued for the listener's chat card, while they are fresh. */
  private chatQueueFor(userId: string): string[] {
    const entry = this.chatQueues.get(userId);
    if (!entry) return [];
    if (Date.now() - entry.updatedAt > CHAT_QUEUE_TTL_MS) {
      this.chatQueues.delete(userId);
      return [];
    }
    return entry.trackIds;
  }

  /** Public tracks in the given order, with what the card's player needs. */
  private async playerTracks(ids: string[]) {
          const rows = await prisma.track.findMany({
            where: { AND: [PLAYABLE_TRACK_WHERE, { id: { in: ids } }] },
            select: {
              id: true,
              title: true,
              artist: true,
              releaseId: true,
              release: {
                select: {
                  id: true,
                  title: true,
                  artworkMimeType: true,
                  ...CREDITED_RELEASE_SELECT,
                },
              },
            },
          });
          const byId = new Map(rows.map((row) => [row.id, row]));
          const origin = this.catalogService.mcpApiOrigin();
          const tracks = ids.flatMap((id) => {
            const row = byId.get(id);
            if (!row) return [];
            const credited = creditedArtist(row.artist, row.release);
            return [
              {
                trackId: row.id,
                releaseId: row.releaseId,
                artistId: credited.artistId,
                title: row.title,
                artist: credited.name,
                release: row.release.title,
                artworkUrl: this.catalogService.buildMcpStoredArtworkUrl(row.release),
                streamUrl: playerStreamUrl(origin, row.releaseId, row.id),
              },
            ];
          });
          return tracks;
  }

  private registerPlayerReport(
    server: McpServer,
    writeHints: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean },
  ) {
    server.registerTool(
      "player.report",
      {
        title: "Report In-Chat Play",
        description:
          "Used by the Resonate card's in-chat player: records that the listener started, skipped, played through or finished a track, exactly as the Resonate web player does. Only the track, position and duration are sent. Needs the playback scope.",
        inputSchema: {
          trackId: idSchema.describe("The catalog track that played."),
          action: z.enum(["started", "skipped", "played_through", "completed"]).describe("What happened."),
          positionMs: z.number().int().min(0).max(24 * 60 * 60 * 1000).optional().describe("Where playback was."),
          durationMs: z.number().int().min(0).max(24 * 60 * 60 * 1000).optional().describe("Track length."),
          playbackInstanceId: idSchema.optional().describe("One id per time the track was started in the card."),
        },
        outputSchema: PLAYER_REPORT_OUTPUT,
        annotations: { ...writeHints, idempotentHint: false },
        // Only the card calls this: hosts that follow MCP Apps hide it from the model.
        _meta: { ui: { visibility: ["app"] } },
      },
      async ({ trackId, action, positionMs, durationMs, playbackInstanceId }, extra) =>
        this.run("player.report", extra as ToolExtra, { signIn: true }, async (userId) => {
          const instrumentation = this.require(this.analyticsInstrumentation);
          const [track] = await this.playableTracks([trackId]);
          // Same consent gate as the web player's telemetry routes (#1772).
          if (!(await this.analyticsConsent?.isProductAnalyticsAllowed(userId))) {
            return { summary: "Not recorded: this listener has not allowed play statistics.", recorded: false };
          }
          const common = {
            trackId: track.id,
            releaseId: track.releaseId,
            source: ASSISTANT_CARD_PLAYBACK_SOURCE,
            // The listener pressed Play inside the card; the assistant did not pick or start it.
            initiator: "listener" as const,
            agentOriginated: false,
            playbackInstanceId,
            actorId: pseudonymousAnalyticsActorId(userId),
            actorUserId: userId,
            consentBasis: PRODUCT_ANALYTICS_CONSENT_BASIS,
          };
          if (action === "completed") {
            const ratio = durationMs && positionMs !== undefined ? Math.min(1, positionMs / durationMs) : 1;
            await instrumentation.recordPlaybackCompleted({ ...common, completionRatio: ratio, durationMs });
          } else {
            await instrumentation.recordPlaybackLifecycle({ ...common, action, positionMs, durationMs });
          }
          return { summary: "Recorded.", recorded: true };
        }),
    );

    server.registerTool(
      "player.state",
      {
        title: "What My Resonate Is Playing",
        description:
          "Used by the Resonate card: what the listener's open Resonate player (for example their phone or the web app) is playing now, so the card can show it live. Returns nothing when no player is playing a catalog track. Needs the playback scope.",
        inputSchema: {},
        outputSchema: PLAYER_STATE_OUTPUT,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        // Only the card calls this: hosts that follow MCP Apps hide it from the model.
        _meta: { ui: { visibility: ["app"] } },
      },
      async (_args, extra) =>
        this.run("player.state", extra as ToolExtra, { signIn: true }, async (userId) => {
          const now = this.require(this.playbackIntents).nowPlaying(userId);
          const row = now
            ? await prisma.track.findFirst({
                where: { AND: [PLAYABLE_TRACK_WHERE, { id: now.trackId }] },
                select: {
                  title: true,
                  artist: true,
                  release: { select: { id: true, title: true, artworkMimeType: true, ...CREDITED_RELEASE_SELECT } },
                },
              })
            : null;
          if (!now || !row) {
            return { summary: "Nothing is playing on the listener's Resonate players.", nowPlaying: null };
          }
          const credited = creditedArtist(row.artist, row.release);
          const byline = credited.name ? ` by ${credited.name}` : "";
          return {
            summary: `${now.state === "playing" ? "Playing" : "Paused"} on ${now.label.slice(0, 80)}: ${row.title}${byline}.`,
            nowPlaying: {
              deviceLabel: now.label,
              state: now.state,
              trackId: now.trackId,
              title: row.title,
              artist: credited.name,
              release: row.release.title,
              artworkUrl: this.catalogService.buildMcpStoredArtworkUrl(row.release),
            },
          };
        }),
    );
  }

  /** The credited artist's profile, or the catalog page for the credit name. */
  private artistUrl(artist: CreditedArtist): string | null {
    return creditedArtistUrl(artist, catalogArtistLinks(this.catalogService));
  }

  /** The connected assistant's registered name, as the listener approved it. */
  private async assistantName(extra: ToolExtra): Promise<string | undefined> {
    const connectionId = extra.authInfo?.extra?.connectionId;
    if (typeof connectionId !== "string") return undefined;
    const row = await prisma.assistantConnection.findUnique({
      where: { id: connectionId },
      select: { clientName: true },
    });
    return row?.clientName ?? undefined;
  }

  /** The track ids to play: given ids, a release's, or the listener's playlist's. */
  private async playSource(
    userId: string,
    source: { trackIds?: string[]; releaseId?: string; playlistId?: string },
    extra: ToolExtra,
  ): Promise<string[]> {
    const given = [Boolean(source.trackIds?.length), Boolean(source.releaseId), Boolean(source.playlistId)];
    if (given.filter(Boolean).length !== 1) {
      throw new ListenerToolError("INVALID_REQUEST", "Pass exactly one of trackIds, releaseId or playlistId.");
    }
    if (source.releaseId) return this.releaseTrackIds(source.releaseId);
    if (source.playlistId) {
      this.requireLibraryRead(extra);
      const { trackIds } = await this.playlistTracks(userId, source.playlistId);
      if (trackIds.length === 0) {
        throw new ListenerToolError("RESOURCE_UNAVAILABLE", "None of this playlist's tracks can be played on Resonate, so nothing was played.");
      }
      return trackIds.slice(0, PLAY_TRACKS_MAX);
    }
    return unique(source.trackIds!);
  }

  /**
   * The listener's own playlist: its name and its publicly playable track ids,
   * in playlist order. Tracks that are no longer public are counted, not played.
   */
  private async playlistTracks(userId: string, playlistId: string) {
    const playlist = await prisma.playlist.findUnique({
      where: { id: playlistId },
      select: { userId: true, name: true, trackIds: true },
    });
    if (!playlist || playlist.userId !== userId) {
      throw new ListenerToolError("RESOURCE_NOT_FOUND", "You have no playlist with that id.");
    }
    const resolved = await playlistEntries(userId, unique(playlist.trackIds));
    const deviceOnly = resolved.filter((entry) => entry.catalogId === null);
    const ordered = unique(resolved.flatMap((entry) => (entry.catalogId ? [entry.catalogId] : [])));
    const rows = ordered.length
      ? await prisma.track.findMany({
          where: { AND: [PLAYABLE_TRACK_WHERE, { id: { in: ordered } }] },
          select: { id: true },
        })
      : [];
    const playable = new Set(rows.map((row) => row.id));
    const trackIds = ordered.filter((id) => playable.has(id));
    const hiddenIds = ordered.filter((id) => !playable.has(id));
    // Name what is skipped: the title only, never another listener's data.
    const hidden = hiddenIds.length
      ? await prisma.track.findMany({ where: { id: { in: hiddenIds } }, select: { id: true, title: true } })
      : [];
    const hiddenTitle = new Map(hidden.map((row) => [row.id, row.title]));
    const skipped = [
      ...hiddenIds.map((id) => ({ title: hiddenTitle.get(id) ?? null, reason: "not_public" as const })),
      ...deviceOnly.map((entry) => ({ title: entry.deviceTitle, reason: "device_only" as const })),
    ];
    return {
      name: playlist.name,
      trackIds,
      unavailableCount: hiddenIds.length,
      localCount: deviceOnly.length,
      skipped,
    };
  }

  /** A public release's playable track ids, in release order. */
  private async releaseTrackIds(releaseId: string): Promise<string[]> {
    const rows = await prisma.track.findMany({
      where: { AND: [PLAYABLE_TRACK_WHERE, { releaseId }] },
      orderBy: { position: "asc" },
      take: PLAY_TRACKS_MAX,
      select: { id: true },
    });
    if (rows.length === 0) {
      throw new ListenerToolError("RESOURCE_NOT_FOUND", "No public release has that id, so nothing was played.");
    }
    return rows.map((row) => row.id);
  }

  /**
   * The requested catalog tracks, in order, when every one is publicly
   * playable; otherwise nothing is changed and the call names the others.
   */
  private async playableTracks(trackIds: string[]): Promise<PlayableTrack[]> {
    const rows = await prisma.track.findMany({
      where: { AND: [PLAYABLE_TRACK_WHERE, { id: { in: trackIds } }] },
      select: {
        id: true,
        title: true,
        artist: true,
        releaseId: true,
        release: { select: { title: true, genre: true, ...CREDITED_RELEASE_SELECT } },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const missing = trackIds.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      throw new ListenerToolError(
        "RESOURCE_UNAVAILABLE",
        `${countLabel(missing.length, "track")} ${missing.length === 1 ? "is" : "are"} not available to play on Resonate, so nothing was changed.`,
        { unavailableTrackIds: missing },
      );
    }
    return trackIds.map((id) => byId.get(id)!);
  }

  /** Same library row the web app's Save button writes for a catalog track. */
  private async saveToLibrary(userId: string, track: PlayableTrack) {
    const library = this.require(this.libraryService);
    const releaseId = encodeURIComponent(track.releaseId);
    await library.saveTrack(userId, {
      id: track.id,
      source: "remote",
      catalogTrackId: track.id,
      title: track.title,
      artist: creditedArtist(track.artist, track.release).name,
      album: track.release.title,
      genre: track.release.genre,
      remoteUrl: `/catalog/releases/${releaseId}/tracks/${encodeURIComponent(track.id)}/stream`,
      remoteArtworkUrl: `/catalog/releases/${releaseId}/artwork`,
    });
  }

  private require<T>(service: T | undefined): T {
    if (!service) throw new ListenerToolError("INTERNAL_ERROR", "This tool is not available on this server.");
    return service;
  }
}

function toListenerToolError(error: unknown, logger: Logger, tool: string): ListenerToolError {
  if (error instanceof ListenerToolError) return error;
  if (error instanceof FocusSessionError) return new ListenerToolError(error.code, error.message);
  if (error instanceof NotFoundException) {
    return new ListenerToolError("RESOURCE_NOT_FOUND", httpMessage(error));
  }
  if (error instanceof ForbiddenException) {
    return new ListenerToolError("NOT_ALLOWED", httpMessage(error));
  }
  if (error instanceof BadRequestException) {
    return new ListenerToolError("INVALID_REQUEST", httpMessage(error));
  }
  if (error instanceof HttpException && error.getStatus() < 500) {
    return new ListenerToolError("INVALID_REQUEST", httpMessage(error));
  }
  logger.error(`${tool} failed: ${error instanceof Error ? error.message : String(error)}`);
  return new ListenerToolError("INTERNAL_ERROR", "Something went wrong on Resonate's side.");
}

function httpMessage(error: HttpException): string {
  const response = error.getResponse();
  if (typeof response === "string") return response;
  const message = (response as { message?: unknown }).message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.filter((m) => typeof m === "string").join("; ");
  return error.message;
}

function toolError(error: ListenerToolError): ToolResult {
  const structuredContent = {
    code: error.code,
    message: error.message,
    recovery: MCP_ERROR_RECOVERY[error.code],
    ...(error.context ? { context: error.context } : {}),
  };
  return {
    structuredContent,
    content: [{ type: "text", text: JSON.stringify(structuredContent, null, 2) }],
    isError: true,
  };
}

/**
 * What the track's artist allows agents to do (#2826), from their own
 * settings. Unknown values read as the more protective choice.
 */
async function artistAgentChoices(trackId: string) {
  const track = await prisma.track.findUnique({
    where: { id: trackId },
    select: { release: { select: { artist: { select: { assistantFocusUse: true, agentLicensing: true, agentAiUse: true } } } } },
  });
  const artist = track?.release.artist;
  if (!artist) return null;
  return {
    focusSessions: artist.assistantFocusUse === "disabled" ? ("disabled" as const) : ("allowed" as const),
    licensing: artist.agentLicensing === "ask" ? ("ask" as const) : ("disabled" as const),
    aiUse: artist.agentAiUse === "ask" ? ("ask" as const) : ("never" as const),
    source: "artist_settings" as const,
  };
}

/** The session without its track ids: the picks already name the tracks. */
function focusView(session: FocusSessionView) {
  const { trackIds: _trackIds, ...view } = session;
  return view;
}

function focusStatusSummary(session: FocusSessionView | null) {
  if (!session) return "No focus session yet.";
  if (session.state === "waiting_for_listener") return "The focus set is waiting for you to confirm on your open Resonate.";
  if (session.state === "playing") return `Focus session playing: ${session.minutesLeft} min left, ${countLabel(session.trackCount, "track")}.`;
  if (session.state === "declined") return "You declined the last focus session on your Resonate, so nothing played.";
  return "Your last focus session has ended.";
}

function aiDisclosureOf(level: string | null | undefined): McpCard["aiDisclosure"] {
  return level === "NONE" || level === "PARTLY" || level === "ALL" ? level : "UNDECLARED";
}

function unique(ids: string[]) {
  return Array.from(new Set(ids));
}

/**
 * The release page, asked to start playing on the device that opens it: the
 * listener's own click on "Play here" is the go-ahead (no remote command).
 */
export function playHereUrl(releaseDeeplink: string, trackId?: string): string | null {
  try {
    const url = new URL(releaseDeeplink);
    url.searchParams.set("play", "1");
    if (trackId) url.searchParams.set("track", trackId);
    return url.toString();
  } catch {
    return null;
  }
}

/** Plays from the card's in-chat player, kept apart in analytics and audits. */
export const ASSISTANT_CARD_PLAYBACK_SOURCE = "assistant_card";

/** The same public stream the web player uses for a public release. */
export function playerStreamUrl(apiOrigin: string, releaseId: string, trackId: string) {
  return `${apiOrigin.replace(/\/+$/, "")}/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/stream`;
}

function listeningSummary(summary: { plays: number; minutes: number; tracks: number; artists: number; newArtists: number; saves: number }) {
  return {
    plays: summary.plays,
    minutes: Math.round(summary.minutes),
    tracks: summary.tracks,
    artists: summary.artists,
    newArtists: summary.newArtists,
    saves: summary.saves,
  };
}

/** Top lists as assistants get them: names, credited-artist links, no artwork internals. */
function listeningLists(
  artists: ListeningStatsArtist[],
  tracks: ListeningStatsTrack[],
  genres: ListeningStatsTag[],
  moods: ListeningStatsTag[],
  artistUrl: (artist: CreditedArtist) => string | null,
) {
  const tag = (t: ListeningStatsTag) => ({ name: t.name, share: t.share });
  return {
    topArtists: artists.map((a) => ({
      name: a.name,
      minutes: Math.round(a.minutes),
      plays: a.plays,
      url: artistUrl({ name: a.name, artistId: a.artistId }),
    })),
    topTracks: tracks.map((t) => ({
      trackId: t.trackId,
      title: t.title,
      artist: t.artistName,
      releaseId: t.releaseId,
      plays: t.plays,
      minutes: Math.round(t.minutes),
      available: t.available,
    })),
    genres: genres.map(tag),
    moods: moods.map(tag),
  };
}

function countLabel(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function describeTrack(track: PlayableTrack) {
  const artist = creditedArtist(track.artist, track.release).name;
  return `"${track.title}"${artist ? ` by ${artist}` : ""}`;
}

function trackSummary(track: PlayableTrack) {
  return {
    id: track.id,
    title: track.title,
    artist: creditedArtist(track.artist, track.release).name,
    releaseId: track.releaseId,
    releaseTitle: track.release.title,
  };
}
