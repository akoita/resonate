import {
    BadRequestException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { resolveCreditedArtistName } from "../shared/artist_attribution";
import { EventBus } from "../shared/event_bus";
import { accountChanged } from "../../events/event_types";
import { toAiDisclosureRecord, type AiDisclosureRecord } from "../catalog/ai-disclosure.policy";
import {
    LOCAL_FILE_AVAILABILITY,
    REMOVED_AVAILABILITY,
    classifyTrackAvailability,
    isPlayableAvailability,
    resolveTrackAvailability,
    type TrackAvailability,
} from "../catalog/track-availability";
import { currentCatalogScope, runUnscoped } from "../../db/catalog_scope";

/** What a catalog track needs loaded to become a library row. */
const PLAYLIST_TRACK_INCLUDE = {
    release: { include: { artist: true, artistCredits: { select: { role: true, displayName: true }, orderBy: { sortOrder: "asc" } } } },
} satisfies Prisma.TrackInclude;
type PlaylistCatalogTrack = Prisma.TrackGetPayload<{ include: typeof PLAYLIST_TRACK_INCLUDE }>;

/** A listener's own playlist. */
export const USER_PLAYLIST_KIND = "user";
/** Made by Resonate from a listener's year in review (Resonance). */
export const RESONANCE_PLAYLIST_KIND = "resonance";

/**
 * A playlist Resonate made (a Resonance year) keeps its name and songs: it is a
 * record of that year. The listener can still move it to a folder, share it or
 * delete it.
 */
export function assertEditablePlaylist(
    playlist: { kind: string },
    data: { name?: unknown; trackIds?: unknown },
) {
    if (playlist.kind === USER_PLAYLIST_KIND) return;
    if (data.name !== undefined || data.trackIds !== undefined) {
        throw new ForbiddenException(
            "Resonance made this playlist from your year, so its name and songs can't be changed. You can still move, share or delete it.",
        );
    }
}

export interface QueueCreationContext {
    origin: "player_queue";
    sourceKind: "ad_hoc" | "modified_playlist";
    queueCount: number;
    omittedCount: number;
}

export interface CreatePlaylistInput {
    name: string;
    folderId?: string;
    trackIds?: string[];
    queueContext?: QueueCreationContext;
}

export const PLAYLIST_VISIBILITIES = ["private", "public"] as const;
export type PlaylistVisibility = (typeof PLAYLIST_VISIBILITIES)[number];

/** A single track inside a public playlist, denormalized so any viewer can render and play it. */
export interface PublicPlaylistTrack {
    id: string;
    title: string;
    artist: string | null;
    album: string | null;
    duration: number | null;
    /** Public catalog stream path (no auth), or null for owner-device-only tracks. */
    streamPath: string | null;
    /** Public catalog artwork path (no auth), if known. */
    artworkPath: string | null;
    catalogTrackId: string | null;
    releaseId: string | null;
    /**
     * False when the track cannot be streamed here: a local device file, or a
     * catalog track whose availability is anything but "available".
     */
    playable: boolean;
    /** The catalog track's AI declaration, which the player labels it from. Null for local files. */
    aiDisclosure: AiDisclosureRecord | null;
    /**
     * Why the entry is or is not streamable (#1793). A withdrawn track KEEPS its
     * place in the playlist and is reported as `{ state: "withdrawn" }` — the
     * listener sees what happened instead of finding a hole.
     */
    availability: TrackAvailability;
}

/** A public playlist as seen by anyone (owner identity is intentionally minimal). */
export interface PublicPlaylistView {
    id: string;
    name: string;
    visibility: PlaylistVisibility;
    ownerUserId: string;
    ownerDisplayName: string | null;
    isOwner: boolean;
    isSaved: boolean;
    trackCount: number;
    playableTrackCount: number;
    /**
     * Owner device files left out of `tracks` for this viewer (#2506). Their
     * details stay private; only the count is shared. Always 0 for the owner.
     */
    privateTrackCount: number;
    /**
     * Catalog tracks left out of `tracks` because this viewer's catalog scope
     * is restricted (#2836). They are never named; only the count is shared,
     * so the page can say why the list is shorter. Deleted tracks are not
     * counted. 0 for a viewer who sees the whole catalog.
     */
    restrictedTrackCount: number;
    tracks: PublicPlaylistTrack[];
    createdAt: Date;
    updatedAt: Date;
}

export interface SavedPlaylistView extends PublicPlaylistView {
    savedPlaylistId: string;
    savedAt: Date;
    /** False when the source went private or was deleted after it was saved. */
    available: boolean;
}

/**
 * A compact public-playlist entry for discovery surfaces (global catalog, home
 * snapshot). Deliberately lighter than {@link PublicPlaylistView}: no per-track
 * payload, just enough to render a card and link through to the full viewer.
 */
export interface PublicPlaylistSummary {
    id: string;
    name: string;
    ownerUserId: string;
    ownerDisplayName: string | null;
    /** Tracks still resolvable in the owner's library. */
    trackCount: number;
    /** Subset of trackCount that any listener can actually stream. */
    playableTrackCount: number;
    /** Up to 4 public catalog artwork paths, drawn from playable tracks, for a cover mosaic. */
    coverArtworkPaths: string[];
    createdAt: Date;
    updatedAt: Date;
}

/** How many candidate playlists we resolve covers/counts for, per discovery request. */
const PUBLIC_PLAYLIST_DISCOVERY_MAX = 100;
/** Cover images surfaced per playlist card (a 2×2 mosaic at most). */
const PUBLIC_PLAYLIST_COVER_LIMIT = 4;

@Injectable()
export class PlaylistService {
    constructor(private readonly eventBus?: EventBus) {}

    async createFolder(userId: string, name: string) {
        const folder = await prisma.folder.create({
            data: {
                userId,
                name,
            },
        });
        this.eventBus?.publish(accountChanged(userId, "playlists"));
        return folder;
    }

    async listFolders(userId: string) {
        return prisma.folder.findMany({
            where: { userId },
            include: { playlists: true },
        });
    }

    async updateFolder(userId: string, id: string, name: string) {
        const folder = await prisma.folder.findUnique({ where: { id } });
        if (!folder || folder.userId !== userId) {
            throw new NotFoundException("Folder not found");
        }
        const renamed = await prisma.folder.update({
            where: { id },
            data: { name },
        });
        this.eventBus?.publish(accountChanged(userId, "playlists"));
        return renamed;
    }

    async deleteFolder(userId: string, id: string) {
        const folder = await prisma.folder.findUnique({
            where: { id },
            include: { playlists: true }
        });
        if (!folder || folder.userId !== userId) {
            throw new NotFoundException("Folder not found");
        }

        // Dissociate playlists from folder before deleting
        if (folder.playlists.length > 0) {
            await prisma.playlist.updateMany({
                where: { folderId: id },
                data: { folderId: null }
            });
        }

        const removed = await prisma.folder.delete({ where: { id } });
        this.eventBus?.publish(accountChanged(userId, "playlists"));
        return removed;
    }

    /**
     * A playlist is read back through its owner's library rows, so every catalog
     * track in one needs a row. Playing a track does not create it; adding the
     * track to a playlist does. Ids that are not catalog tracks (device files,
     * owned stems) and tracks no longer in the catalogue are left alone.
     */
    private async keepCatalogTracksInLibrary(tx: Prisma.TransactionClient, userId: string, trackIds: string[]) {
        if (trackIds.length === 0) return;
        const tracks = await tx.track.findMany({ where: { id: { in: trackIds } }, include: PLAYLIST_TRACK_INCLUDE });
        await this.keepInLibrary(tx, userId, tracks.filter((track) => {
            const state = classifyTrackAvailability(track).state;
            return state === "available" || state === "withdrawn";
        }));
    }

    private async keepInLibrary(tx: Prisma.TransactionClient, userId: string, tracks: PlaylistCatalogTrack[]) {
        for (const track of tracks) {
            await tx.libraryTrack.upsert({
                where: { userId_catalogTrackId: { userId, catalogTrackId: track.id } },
                create: { userId, catalogTrackId: track.id, source: "remote", title: track.title,
                    artist: resolveCreditedArtistName({
                        trackArtist: track.artist,
                        credits: track.release.artistCredits,
                        primaryArtist: track.release.primaryArtist,
                        accountDisplayName: track.release.artist.displayName,
                    }), album: track.release.title,
                    remoteUrl: catalogPathsFor({ releaseId: track.releaseId, trackId: track.id }).streamPath,
                    remoteArtworkUrl: catalogPathsFor({ releaseId: track.releaseId, trackId: track.id }).artworkPath },
                update: {},
            });
        }
    }

    async createPlaylist(userId: string, data: CreatePlaylistInput) {
        const context = data.queueContext;
        if (context) {
            if (context.origin !== "player_queue" || !["ad_hoc", "modified_playlist"].includes(context.sourceKind)
                || !Number.isSafeInteger(context.queueCount) || context.queueCount < 1
                || !Number.isSafeInteger(context.omittedCount) || context.omittedCount < 0
                || !Array.isArray(data.trackIds) || !data.trackIds.length
                || data.trackIds.some(id => typeof id !== "string" || !id)
                || new Set(data.trackIds).size !== data.trackIds.length
                || data.trackIds.length + context.omittedCount > context.queueCount
                || typeof data.name !== "string" || !data.name.trim()) {
                throw new BadRequestException("Invalid queue snapshot");
            }
            if (data.folderId && !await prisma.folder.findFirst({ where: { id: data.folderId, userId } })) {
                throw new BadRequestException("Folder not found");
            }
        }
        const playlist = await prisma.$transaction(async tx => {
            if (context) {
                // #1793: resolve every requested id, then decide. A track whose
                // release the artist WITHDREW is still saved — the playlist keeps
                // it and reads it back marked withdrawn. Only ids that resolve to
                // nothing, or to something genuinely gone (removed for rights,
                // quarantined, restricted, not published), are rejected.
                const tracks = await tx.track.findMany({
                    where: { id: { in: data.trackIds } },
                    include: PLAYLIST_TRACK_INCLUDE,
                });
                const saveableTracks = tracks.filter((track) => {
                    const state = classifyTrackAvailability(track).state;
                    return state === "available" || state === "withdrawn";
                });
                if (saveableTracks.length !== data.trackIds!.length) {
                    const saveableIds = new Set(saveableTracks.map(track => track.id));
                    throw new BadRequestException({
                        message: "Some tracks are no longer available in the catalogue, so nothing was saved. Remove them and try again; tracks an artist has withdrawn from streaming are kept in place and marked unavailable.",
                        invalidTrackIds: data.trackIds!.filter(id => !saveableIds.has(id)),
                    });
                }
                await this.keepInLibrary(tx, userId, saveableTracks);
            } else {
                await this.keepCatalogTracksInLibrary(tx, userId, data.trackIds ?? []);
            }
            return tx.playlist.create({
                data: {
                    userId,
                    name: data.name,
                    folderId: data.folderId,
                    trackIds: data.trackIds || [],
                },
            });
        });
        this.eventBus?.publish({
            eventName: "playlist.created",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            userId,
            playlistId: playlist.id,
            folderId: playlist.folderId,
            trackCount: playlist.trackIds.length,
            ...(context ? { origin: context.origin, sourceKind: context.sourceKind,
                queueCount: context.queueCount, savedTrackCount: playlist.trackIds.length, omittedCount: context.omittedCount } : {}),
        });
        if (playlist.trackIds.length > 0) {
            this.eventBus?.publish({
                eventName: "playlist.track_added",
                eventVersion: 1,
                occurredAt: new Date().toISOString(),
                userId,
                playlistId: playlist.id,
                trackIds: limitTrackIds(playlist.trackIds),
                addedCount: playlist.trackIds.length,
                trackCount: playlist.trackIds.length,
            });
        }
        return playlist;
    }

    async listPlaylists(userId: string, folderId?: string) {
        const playlists = await prisma.playlist.findMany({
            where: {
                userId,
                folderId: folderId === undefined ? undefined : folderId
            },
        });
        // #1793: one batched availability lookup across every playlist, so the
        // owner sees which entries are unavailable instead of losing them.
        const trackAvailability = await this.resolveAvailabilityByPlaylistKey(
            userId,
            Array.from(new Set(playlists.flatMap((playlist) => playlist.trackIds))),
        );
        return playlists.map((playlist) => ({
            ...playlist,
            trackAvailability: pickAvailability(trackAvailability, playlist.trackIds),
        }));
    }

    async getPlaylist(userId: string, id: string) {
        const playlist = await prisma.playlist.findUnique({ where: { id } });
        if (!playlist || playlist.userId !== userId) {
            throw new NotFoundException("Playlist not found");
        }
        return {
            ...playlist,
            trackAvailability: await this.resolveAvailabilityByPlaylistKey(
                userId,
                playlist.trackIds,
            ),
        };
    }

    async updatePlaylist(userId: string, id: string, data: { name?: string; folderId?: string | null; trackIds?: string[]; visibility?: string }) {
        const playlist = await prisma.playlist.findUnique({ where: { id } });
        if (!playlist || playlist.userId !== userId) {
            throw new NotFoundException("Playlist not found");
        }
        assertEditablePlaylist(playlist, data);
        let nextVisibility: PlaylistVisibility | undefined;
        if (data.visibility !== undefined) {
            nextVisibility = normalizeVisibility(data.visibility);
        }
        const known = new Set(playlist.trackIds);
        const addedIds = (data.trackIds ?? []).filter((trackId) => typeof trackId === "string" && !known.has(trackId));
        const updated = await prisma.$transaction(async (tx) => {
            await this.keepCatalogTracksInLibrary(tx, userId, addedIds);
            return tx.playlist.update({
                where: { id },
                data: {
                    name: data.name,
                    folderId: data.folderId,
                    trackIds: data.trackIds,
                    visibility: nextVisibility,
                },
            });
        });

        if (nextVisibility !== undefined && nextVisibility !== playlist.visibility) {
            this.eventBus?.publish({
                eventName: "playlist.visibility_changed",
                eventVersion: 1,
                occurredAt: new Date().toISOString(),
                userId,
                playlistId: updated.id,
                previousVisibility: playlist.visibility,
                nextVisibility,
                trackCount: updated.trackIds.length,
            });
        }

        const changedFields = getChangedFields(playlist, data);
        if (changedFields.length > 0) {
            this.eventBus?.publish({
                eventName: "playlist.updated",
                eventVersion: 1,
                occurredAt: new Date().toISOString(),
                userId,
                playlistId: updated.id,
                folderId: updated.folderId,
                changedFields,
                trackCount: updated.trackIds.length,
            });
        }

        if (data.trackIds) {
            const previousIds = new Set(playlist.trackIds);
            const nextIds = new Set(data.trackIds);
            const addedTrackIds = data.trackIds.filter((trackId) => !previousIds.has(trackId));
            const removedTrackIds = playlist.trackIds.filter((trackId) => !nextIds.has(trackId));
            if (addedTrackIds.length > 0) {
                this.eventBus?.publish({
                    eventName: "playlist.track_added",
                    eventVersion: 1,
                    occurredAt: new Date().toISOString(),
                    userId,
                    playlistId: updated.id,
                    trackIds: limitTrackIds(addedTrackIds),
                    addedCount: addedTrackIds.length,
                    trackCount: updated.trackIds.length,
                });
            }
            if (removedTrackIds.length > 0) {
                this.eventBus?.publish({
                    eventName: "playlist.track_removed",
                    eventVersion: 1,
                    occurredAt: new Date().toISOString(),
                    userId,
                    playlistId: updated.id,
                    trackIds: limitTrackIds(removedTrackIds),
                    removedCount: removedTrackIds.length,
                    trackCount: updated.trackIds.length,
                });
            }
        }

        return updated;
    }

    async deletePlaylist(userId: string, id: string) {
        const playlist = await prisma.playlist.findUnique({ where: { id } });
        if (!playlist || playlist.userId !== userId) {
            throw new NotFoundException("Playlist not found");
        }
        const deleted = await prisma.playlist.delete({ where: { id } });
        this.eventBus?.publish({
            eventName: "playlist.deleted",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            userId,
            playlistId: deleted.id,
            trackCount: deleted.trackIds.length,
        });
        return deleted;
    }

    // ============================================
    // Public playlists
    // ============================================

    /**
     * Resolve a playlist for a (possibly anonymous) viewer.
     *
     * A non-owner may only read a playlist whose visibility is "public"; private
     * playlists are reported as not found so their existence is not leaked. The
     * owner's private organizational data (folderId) is never returned here.
     *
     * Track ids reference the OWNER's LibraryTrack records, so we resolve them
     * server-side into denormalized, streamable entries any viewer can play.
     */
    async getPublicPlaylist(id: string, viewerUserId?: string): Promise<PublicPlaylistView> {
        const playlist = await prisma.playlist.findUnique({
            where: { id },
            include: { user: { select: { id: true, artist: { select: { displayName: true } } } } },
        });

        const isOwner = Boolean(playlist && viewerUserId && playlist.userId === viewerUserId);
        if (!playlist || (playlist.visibility !== "public" && !isOwner)) {
            throw new NotFoundException("Playlist not found");
        }

        const { tracks, privateTrackCount, restrictedTrackCount } = await this.resolvePublicTracks(playlist.userId, playlist.trackIds, {
            includeLocalFiles: isOwner,
        });

        let isSaved = false;
        if (viewerUserId && !isOwner) {
            const saved = await prisma.savedPlaylist.findUnique({
                where: { userId_sourcePlaylistId: { userId: viewerUserId, sourcePlaylistId: id } },
                select: { id: true },
            });
            isSaved = Boolean(saved);
        }

        return {
            id: playlist.id,
            name: playlist.name,
            visibility: playlist.visibility as PlaylistVisibility,
            ownerUserId: playlist.userId,
            ownerDisplayName: playlist.user?.artist?.displayName ?? null,
            isOwner,
            isSaved,
            trackCount: tracks.length,
            playableTrackCount: tracks.filter((t) => t.playable).length,
            privateTrackCount,
            restrictedTrackCount,
            tracks,
            createdAt: playlist.createdAt,
            updatedAt: playlist.updatedAt,
        };
    }

    /**
     * Build streamable public track entries from the owner's LibraryTrack
     * records, preserving order.
     *
     * A device file is the owner's private data — its tags, its name, the fact
     * it exists — and nobody else can play it. For any viewer but the owner it
     * is left out and only counted (#2506).
     */
    private async resolvePublicTracks(
        ownerUserId: string,
        trackIds: string[],
        options: { includeLocalFiles: boolean },
    ): Promise<{ tracks: PublicPlaylistTrack[]; privateTrackCount: number; restrictedTrackCount: number }> {
        if (trackIds.length === 0) return { tracks: [], privateTrackCount: 0, restrictedTrackCount: 0 };
        // A playlist stores the frontend track id, which for catalog tracks is the
        // catalog track id, not the per-user LibraryTrack uuid. Resolve the owner's
        // rows by either, scoped to the owner so another user's row never matches.
        const records = await prisma.libraryTrack.findMany({
            where: {
                userId: ownerUserId,
                OR: [{ id: { in: trackIds } }, { clientKey: { in: trackIds } }, { catalogTrackId: { in: trackIds } }],
            },
        });
        const byKey = indexLibraryTracksByPlaylistKey(records);

        // One batched availability lookup for every catalog track referenced here
        // (#1793) — never one query per entry.
        const catalogIds = records
            .map((record) => extractCatalogRefs(record).trackId ?? record.catalogTrackId)
            .filter((id): id is string => Boolean(id));
        const [availabilityByCatalogId, disclosures] = await Promise.all([
            resolveTrackAvailability(catalogIds),
            prisma.track.findMany({
                where: { id: { in: catalogIds } },
                select: {
                    id: true,
                    aiDisclosureLevel: true,
                    aiContributionFacets: true,
                    aiDisclosureSource: true,
                    aiDisclosureVersion: true,
                    aiDeclaredAt: true,
                },
            }),
        ]);
        const disclosureByCatalogId = new Map(
            disclosures.map(({ id, ...track }) => [id, toAiDisclosureRecord(track)]),
        );

        const resolved: PublicPlaylistTrack[] = [];
        const seenRecordIds = new Set<string>();
        let privateTrackCount = 0;
        const hiddenCatalogIds = new Set<string>();
        for (const trackId of trackIds) {
            const record = byKey.get(trackId);
            if (!record) continue; // track removed from owner's library; skip silently
            if (seenRecordIds.has(record.id)) continue; // already emitted via its other key
            seenRecordIds.add(record.id);
            if (record.source === "local" && !options.includeLocalFiles) {
                privateTrackCount += 1;
                continue;
            }
            const refs = extractCatalogRefs(record);
            const { streamPath, artworkPath } = catalogPathsFor(refs);
            const catalogTrackId = refs.trackId ?? record.catalogTrackId ?? null;
            const availability = availabilityFor(catalogTrackId, availabilityByCatalogId);
            if (hiddenFromViewer(catalogTrackId, availability)) {
                if (catalogTrackId) hiddenCatalogIds.add(catalogTrackId);
                continue;
            }
            resolved.push({
                id: record.clientKey ?? record.id,
                title: record.title,
                artist: record.artist ?? null,
                album: record.album ?? null,
                duration: record.duration ?? null,
                streamPath,
                artworkPath,
                catalogTrackId,
                releaseId: refs.releaseId ?? null,
                playable: Boolean(streamPath) && isPlayableAvailability(availability),
                aiDisclosure: (catalogTrackId && disclosureByCatalogId.get(catalogTrackId)) || null,
                availability,
            });
        }
        // The scoped lookup cannot tell a restricted track from a deleted one.
        // Count only those that still exist, by id alone and outside the
        // viewer's scope, so nobody is told to ask for access to nothing.
        const restrictedTrackCount = hiddenCatalogIds.size === 0
            ? 0
            // Awaited inside: a Prisma query only runs when it is awaited, and
            // it must run while the unscoped store is the current one.
            : await runUnscoped(async () => await prisma.track.count({ where: { id: { in: [...hiddenCatalogIds] } } }));
        return { tracks: resolved, privateTrackCount, restrictedTrackCount };
    }

    /**
     * Availability of every catalog track a playlist references, keyed by the id
     * as the playlist stores it (LibraryTrack uuid or catalog track id), so an
     * owner-facing view can mark an entry unavailable without dropping it (#1793).
     */
    private async resolveAvailabilityByPlaylistKey(
        ownerUserId: string,
        trackIds: string[],
    ): Promise<Record<string, TrackAvailability>> {
        if (trackIds.length === 0) return {};
        const records = await prisma.libraryTrack.findMany({
            where: {
                userId: ownerUserId,
                OR: [{ id: { in: trackIds } }, { clientKey: { in: trackIds } }, { catalogTrackId: { in: trackIds } }],
            },
            select: {
                id: true,
                source: true,
                clientKey: true,
                catalogTrackId: true,
                remoteUrl: true,
                remoteArtworkUrl: true,
                previewUrl: true,
            },
        });
        const availabilityByCatalogId = await resolveTrackAvailability(
            records
                .map((record) => extractCatalogRefs(record).trackId)
                .filter((id): id is string => Boolean(id)),
        );
        const byPlaylistKey: Record<string, TrackAvailability> = {};
        for (const record of records) {
            const catalogTrackId =
                extractCatalogRefs(record).trackId;
            const availability = availabilityFor(catalogTrackId, availabilityByCatalogId);
            byPlaylistKey[record.id] = availability;
            if (record.clientKey) byPlaylistKey[record.clientKey] = availability;
            if (record.catalogTrackId) byPlaylistKey[record.catalogTrackId] = availability;
        }
        for (const trackId of trackIds) {
            // A playlist id nothing in the owner's library resolves: report it
            // rather than silently omitting the key.
            if (!byPlaylistKey[trackId]) byPlaylistKey[trackId] = REMOVED_AVAILABILITY;
        }
        return byPlaylistKey;
    }

    /**
     * List public playlists for discovery surfaces (global catalog, home snapshot).
     *
     * Only playlists that are `public` AND have at least one playable
     * (catalog-backed) track are surfaced — a global discovery surface should
     * never present an empty playlist or one made entirely of owner-device files
     * nobody else can stream. Results are ordered most-recently-updated first.
     *
     * Covers and counts for every candidate are resolved with a single batched
     * LibraryTrack query (no per-playlist round trips).
     */
    async listPublicPlaylists(options?: { limit?: number; query?: string }): Promise<PublicPlaylistSummary[]> {
        const limit = clampLimit(options?.limit, 50);
        // #2671: the top-bar search narrows the same feed by name, so its
        // results follow the same playable-track rule.
        const name = options?.query?.trim();
        // Over-fetch candidates because some will be dropped for having no
        // playable track; cap the work regardless of the requested limit.
        const candidateTake = Math.min(limit * 4, PUBLIC_PLAYLIST_DISCOVERY_MAX);
        const candidates = await prisma.playlist.findMany({
            where: {
                visibility: "public",
                ...(name ? { name: { contains: name, mode: "insensitive" as const } } : {}),
            },
            orderBy: { updatedAt: "desc" },
            take: candidateTake,
            include: { user: { select: { artist: { select: { displayName: true } } } } },
        });
        if (candidates.length === 0) return [];

        // Single batched lookup over every referenced track id. A playlist stores
        // the frontend track id, which for catalog tracks is the catalog track id
        // (not the per-user LibraryTrack uuid), so match on either. Rows are then
        // keyed by (ownerUserId + id|catalogTrackId) so a playlist only resolves
        // ITS OWN owner's rows — never another user's row that shares a catalog id.
        const allTrackIds = Array.from(new Set(candidates.flatMap((p) => p.trackIds)));
        const records = allTrackIds.length
            ? await prisma.libraryTrack.findMany({
                where: {
                    OR: [
                        { id: { in: allTrackIds } },
                        { clientKey: { in: allTrackIds } },
                        { catalogTrackId: { in: allTrackIds } },
                    ],
                },
            })
            : [];
        // #1793: a withdrawn (or otherwise unavailable) track is not playable, so
        // it must not inflate a discovery card's playable count. One batched query.
        const availabilityByCatalogId = await resolveTrackAvailability(
            records
                .map((record) => extractCatalogRefs(record).trackId)
                .filter((id): id is string => Boolean(id)),
        );
        // ownerUserId -> (id | catalogTrackId) -> row, so a playlist only resolves
        // ITS OWN owner's rows — never another user's row that shares a catalog id.
        const byOwner = new Map<string, Map<string, (typeof records)[number]>>();
        for (const r of records) {
            let owned = byOwner.get(r.userId);
            if (!owned) {
                owned = new Map();
                byOwner.set(r.userId, owned);
            }
            owned.set(r.id, r);
            if (r.clientKey) owned.set(r.clientKey, r);
            if (r.catalogTrackId) owned.set(r.catalogTrackId, r);
        }

        const summaries: PublicPlaylistSummary[] = [];
        for (const playlist of candidates) {
            const ownerTracks = byOwner.get(playlist.userId);
            let trackCount = 0;
            let playableTrackCount = 0;
            const coverArtworkPaths: string[] = [];
            const seenRecordIds = new Set<string>();
            for (const trackId of playlist.trackIds) {
                const record = ownerTracks?.get(trackId);
                if (!record) continue; // not in the owner's library (removed, or never theirs)
                if (seenRecordIds.has(record.id)) continue; // already counted via its other key
                seenRecordIds.add(record.id);
                if (record.source === "local") continue; // the owner's private device file (#2506)
                const refs = extractCatalogRefs(record);
                if (hiddenFromViewer(refs.trackId ?? record.catalogTrackId ?? null,
                    availabilityFor(refs.trackId ?? record.catalogTrackId ?? null, availabilityByCatalogId))) continue;
                trackCount += 1;
                const { streamPath, artworkPath } = catalogPathsFor(refs);
                if (!streamPath) continue; // local-only file: visible to owner, not streamable here
                const availability = availabilityFor(
                    refs.trackId ?? record.catalogTrackId ?? null,
                    availabilityByCatalogId,
                );
                if (!isPlayableAvailability(availability)) continue; // withdrawn or gone
                playableTrackCount += 1;
                if (
                    artworkPath &&
                    coverArtworkPaths.length < PUBLIC_PLAYLIST_COVER_LIMIT &&
                    !coverArtworkPaths.includes(artworkPath)
                ) {
                    coverArtworkPaths.push(artworkPath);
                }
            }
            if (playableTrackCount === 0) continue; // never surface dead-end playlists

            summaries.push({
                id: playlist.id,
                name: playlist.name,
                ownerUserId: playlist.userId,
                ownerDisplayName: playlist.user?.artist?.displayName ?? null,
                trackCount,
                playableTrackCount,
                coverArtworkPaths,
                createdAt: playlist.createdAt,
                updatedAt: playlist.updatedAt,
            });
            if (summaries.length >= limit) break;
        }
        return summaries;
    }

    // ============================================
    // Saved playlists (library references)
    // ============================================

    /** Save (follow) another user's public playlist into the viewer's library. */
    async savePlaylist(userId: string, sourcePlaylistId: string): Promise<SavedPlaylistView> {
        const source = await prisma.playlist.findUnique({ where: { id: sourcePlaylistId } });
        if (!source) {
            throw new NotFoundException("Playlist not found");
        }
        if (source.userId === userId) {
            throw new BadRequestException("You already own this playlist.");
        }
        if (source.visibility !== "public") {
            throw new ForbiddenException("This playlist is private.");
        }

        const saved = await prisma.savedPlaylist.upsert({
            where: { userId_sourcePlaylistId: { userId, sourcePlaylistId } },
            update: {},
            create: { userId, sourcePlaylistId },
        });

        this.eventBus?.publish({
            eventName: "playlist.saved_to_library",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            userId,
            savedPlaylistId: saved.id,
            sourcePlaylistId,
            sourceUserId: source.userId,
        });

        const view = await this.getPublicPlaylist(sourcePlaylistId, userId);
        return { ...view, savedPlaylistId: saved.id, savedAt: saved.createdAt, available: true };
    }

    /** List the viewer's saved playlists, re-resolved live so owner edits propagate. */
    async listSavedPlaylists(userId: string): Promise<SavedPlaylistView[]> {
        const saved = await prisma.savedPlaylist.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });

        const views: SavedPlaylistView[] = [];
        for (const entry of saved) {
            try {
                const view = await this.getPublicPlaylist(entry.sourcePlaylistId, userId);
                views.push({ ...view, savedPlaylistId: entry.id, savedAt: entry.createdAt, available: true });
            } catch {
                // Source went private or was deleted: surface as unavailable, never crash.
                views.push({
                    id: entry.sourcePlaylistId,
                    name: "Unavailable playlist",
                    visibility: "private",
                    ownerUserId: "",
                    ownerDisplayName: null,
                    isOwner: false,
                    isSaved: true,
                    trackCount: 0,
                    playableTrackCount: 0,
                    privateTrackCount: 0,
                    restrictedTrackCount: 0,
                    tracks: [],
                    createdAt: entry.createdAt,
                    updatedAt: entry.createdAt,
                    savedPlaylistId: entry.id,
                    savedAt: entry.createdAt,
                    available: false,
                });
            }
        }
        return views;
    }

    /** Remove a saved playlist from the viewer's library. */
    async removeSavedPlaylist(userId: string, savedPlaylistId: string): Promise<{ removed: boolean }> {
        const entry = await prisma.savedPlaylist.findUnique({ where: { id: savedPlaylistId } });
        if (!entry || entry.userId !== userId) {
            throw new NotFoundException("Saved playlist not found");
        }
        await prisma.savedPlaylist.delete({ where: { id: savedPlaylistId } });
        this.eventBus?.publish({
            eventName: "playlist.removed_from_library",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            userId,
            savedPlaylistId,
            sourcePlaylistId: entry.sourcePlaylistId,
        });
        return { removed: true };
    }
}

/** Availability of one catalog id, defaulting a library row with no catalog ref to "local file". */
/**
 * #2836: a playlist lists its owner's library rows, which keep their own copy
 * of title and artist. While the viewer's catalog scope is restricted, a
 * catalog track the scoped availability lookup could not find is left out, so
 * a public playlist never names a restricted track. (A track that was really
 * removed is dropped too, only while restriction is on.)
 */
function hiddenFromViewer(catalogTrackId: string | null, availability: TrackAvailability): boolean {
    return Boolean(catalogTrackId) && availability.state === "unavailable" && availability.reason === "removed"
        && currentCatalogScope()?.restricted === true;
}

function availabilityFor(
    catalogTrackId: string | null,
    byCatalogId: Map<string, TrackAvailability>,
): TrackAvailability {
    if (!catalogTrackId) return LOCAL_FILE_AVAILABILITY;
    return byCatalogId.get(catalogTrackId) ?? REMOVED_AVAILABILITY;
}

/** Narrow a batched availability map down to the keys one playlist actually stores. */
function pickAvailability(
    byPlaylistKey: Record<string, TrackAvailability>,
    trackIds: string[],
): Record<string, TrackAvailability> {
    const picked: Record<string, TrackAvailability> = {};
    for (const trackId of trackIds) {
        picked[trackId] = byPlaylistKey[trackId] ?? REMOVED_AVAILABILITY;
    }
    return picked;
}

function getChangedFields(
    playlist: { name: string; folderId: string | null; trackIds: string[]; visibility: string },
    data: { name?: string; folderId?: string | null; trackIds?: string[]; visibility?: string },
) {
    const fields: string[] = [];
    if (data.name !== undefined && data.name !== playlist.name) fields.push("name");
    if (data.folderId !== undefined && data.folderId !== playlist.folderId) fields.push("folder");
    if (data.trackIds !== undefined && !sameStringArray(data.trackIds, playlist.trackIds)) fields.push("tracks");
    if (data.visibility !== undefined && normalizeVisibility(data.visibility) !== playlist.visibility) fields.push("visibility");
    return fields;
}

function normalizeVisibility(value: string): PlaylistVisibility {
    const normalized = String(value).trim().toLowerCase();
    if (!(PLAYLIST_VISIBILITIES as readonly string[]).includes(normalized)) {
        throw new BadRequestException(
            `Invalid playlist visibility "${value}". Allowed: ${PLAYLIST_VISIBILITIES.join(", ")}.`,
        );
    }
    return normalized as PlaylistVisibility;
}

function sameStringArray(left: string[], right: string[]) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

function limitTrackIds(trackIds: string[]) {
    return trackIds.slice(0, 100);
}

function clampLimit(value: number | undefined, fallback: number): number {
    if (value === undefined || !Number.isFinite(value)) return fallback;
    return Math.max(1, Math.min(PUBLIC_PLAYLIST_DISCOVERY_MAX, Math.floor(value)));
}

/**
 * Index an owner's LibraryTrack rows by BOTH id and catalogTrackId, so a playlist
 * entry resolves whether it stored the per-user LibraryTrack uuid or the shared
 * catalog track id (catalog tracks are added to playlists by their catalog id).
 */
function indexLibraryTracksByPlaylistKey<
    T extends { id: string; clientKey: string | null; catalogTrackId: string | null },
>(
    records: T[],
): Map<string, T> {
    const byKey = new Map<string, T>();
    for (const record of records) {
        byKey.set(record.id, record);
        if (record.clientKey) byKey.set(record.clientKey, record);
        if (record.catalogTrackId) byKey.set(record.catalogTrackId, record);
    }
    return byKey;
}

/** Build public, unauthenticated catalog stream/artwork paths from extracted refs. */
export function catalogPathsFor(refs: { releaseId: string | null; trackId: string | null }): {
    streamPath: string | null;
    artworkPath: string | null;
} {
    const streamPath =
        refs.releaseId && refs.trackId
            ? `/catalog/releases/${encodeURIComponent(refs.releaseId)}/tracks/${encodeURIComponent(refs.trackId)}/stream`
            : null;
    const artworkPath = refs.releaseId
        ? `/catalog/releases/${encodeURIComponent(refs.releaseId)}/artwork`
        : null;
    return { streamPath, artworkPath };
}

/**
 * Extract catalog release/track ids from a LibraryTrack so we can build public,
 * unauthenticated stream/artwork URLs. Local device-only tracks yield nothing,
 * which marks them non-playable for other listeners.
 */
function extractCatalogRefs(record: {
    source?: string;
    catalogTrackId: string | null;
    remoteUrl: string | null;
    remoteArtworkUrl: string | null;
    previewUrl: string | null;
}): { releaseId: string | null; trackId: string | null } {
    // A device file is never a catalog track, whatever fields it carries (#2505).
    if (record.source === "local") return { releaseId: null, trackId: null };
    let releaseId: string | null = null;
    let trackId: string | null = record.catalogTrackId ?? null;

    for (const value of [record.remoteUrl, record.remoteArtworkUrl, record.previewUrl]) {
        const path = extractPath(value);
        if (!path) continue;
        const streamMatch = path.match(/\/catalog\/(?:me\/)?releases\/([^/]+)\/tracks\/([^/]+)\/stream/);
        if (streamMatch) {
            releaseId = releaseId ?? decodeSegment(streamMatch[1]);
            trackId = trackId ?? decodeSegment(streamMatch[2]);
        }
        const artworkMatch = path.match(/\/catalog\/(?:me\/)?releases\/([^/]+)\/artwork/);
        if (artworkMatch) {
            releaseId = releaseId ?? decodeSegment(artworkMatch[1]);
        }
    }

    return { releaseId, trackId };
}

function extractPath(value: string | null): string {
    if (!value) return "";
    try {
        return new URL(value, "http://resonate.local").pathname;
    } catch {
        return value;
    }
}

function decodeSegment(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}
