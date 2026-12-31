import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ContextMenuItem } from "../ui/ContextMenu";
import {
    Playlist,
    PlaylistFolder,
    listPlaylists,
    listFolders,
    getPlaylist,
    createPlaylist,
    createFolder,
    renamePlaylist,
    renameFolder,
    deletePlaylist,
    deleteFolder,
    reorderTracks,
    removeTrackFromPlaylist,
    syncPlaylists,
    isReadOnlyPlaylist,
} from "../../lib/playlistStore";
import {
    applyPlaylistDrop,
    readOnlyDropToast,
    parsePlaylistDropPayload,
    playlistDropEffect,
    playlistDropForTarget,
    playlistDropToast,
    playlistSourceType,
} from "./playlistDrop";
import { LocalTrack, getArtworkUrl, getTrack } from "../../lib/localLibrary";
import { COVER_TRACK_SAMPLE, PlaylistCoverThumb, playlistCoverUrls } from "../catalog/CatalogPlaylistCard";
import { SavedPlaylistsSection, TrackCover } from "./SavedPlaylistsSection";
import { offerQueueDrag } from "../../lib/queueDrag";
import { queueableTracks } from "../library/trackAvailability";
import { useUIStore } from "../../lib/uiStore";
import { useToast } from "../ui/Toast";
import { PromptModal } from "../ui/PromptModal";
import { FeatureTip } from "../ui/FeatureTip";
import { ContextMenu } from "../ui/ContextMenu";
import { usePlayer } from "../../lib/playerContext";
import { useQueueActions } from "../../lib/useQueueActions";
import type { QueueFeedbackMode } from "../../lib/queueFeedback";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { subscribeAccountChangedElsewhere } from "../../lib/accountChanges";
import { AddToQueueIcon, DeleteIcon, PlayNextIcon, RemoveIcon, RenameIcon } from "../ui/MenuIcons";

interface GlobalPlaylistPanelProps {
    isOpen: boolean;
    onClose: () => void;
    /**
     * "drawer" (default) slides in from the right; "embedded" is the Session
     * Dock's Playlists tab: same list and actions, laid out by the dock.
     */
    variant?: "drawer" | "embedded";
    /** Drawer only: open when a drag lingers at the right edge of the window. */
    autoOpenOnEdge?: boolean;
}

export function GlobalPlaylistPanel({ isOpen, onClose, variant = "drawer", autoOpenOnEdge = true }: GlobalPlaylistPanelProps) {
    const t = useTranslations("PlaylistPanel");
    const tPlayer = useTranslations("Player");
    const embedded = variant === "embedded";
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [folders, setFolders] = useState<PlaylistFolder[]>([]);
    const playlistListRef = useRef<HTMLDivElement | null>(null);
    const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
    const [expandedPlaylists, setExpandedPlaylists] = useState<Set<string>>(new Set());
    const [playlistTracks, setPlaylistTracks] = useState<Map<string, LocalTrack[]>>(new Map());
    const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
    const [dragOverId, setDragOverId] = useState<string | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const { addToast } = useToast();
    const { togglePlaylistPanel } = useUIStore();
    const { playQueue, currentTrack } = usePlayer();
    const queueActions = useQueueActions();
    const [isSyncing, setIsSyncing] = useState(false);
    // Cover art by track id (null: the track has none), for the playlist
    // mosaics and the small covers on track rows.
    const [trackCovers, setTrackCovers] = useState<Map<string, string | null>>(() => new Map());
    const pendingCoverIds = useRef(new Set<string>());
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    // Keyboard shortcut: Ctrl+J / Cmd+J to toggle (owned by the drawer, which is always mounted)
    useEffect(() => {
        if (embedded) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            // Check for Ctrl+J or Cmd+J
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
                e.preventDefault();
                togglePlaylistPanel();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [embedded, togglePlaylistPanel]);

    // Auto-open playlist panel when dragging near right edge
    const { openPlaylistPanel } = useUIStore();
    useEffect(() => {
        if (embedded || !autoOpenOnEdge) return;
        let openTimeout: ReturnType<typeof setTimeout> | null = null;
        const handleGlobalDragOver = (e: DragEvent) => {
            if (e.clientX > window.innerWidth - 60 && !isOpen) {
                if (!openTimeout) {
                    openTimeout = setTimeout(() => {
                        openPlaylistPanel();
                        openTimeout = null;
                    }, 400); // 400ms delay to avoid accidental opens
                }
            } else if (openTimeout) {
                clearTimeout(openTimeout);
                openTimeout = null;
            }
        };
        window.addEventListener('dragover', handleGlobalDragOver);
        return () => {
            window.removeEventListener('dragover', handleGlobalDragOver);
            if (openTimeout) clearTimeout(openTimeout);
        };
    }, [autoOpenOnEdge, embedded, isOpen, openPlaylistPanel]);

    // UX States
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
    const [modalState, setModalState] = useState<{
        type: 'create-playlist' | 'create-folder' | 'rename-playlist' | 'rename-folder';
        isOpen: boolean;
        targetId?: string;
        initialValue?: string;
    }>({ type: 'create-playlist', isOpen: false });

    // Load data
    const refreshLibrary = async () => {
        const [p, f] = await Promise.all([listPlaylists(), listFolders()]);
        setPlaylists(p);
        setFolders(f);
    };

    const handleSync = async () => {
        setIsSyncing(true);
        try {
            await syncPlaylists();
            await refreshLibrary();
            addToast({ type: "success", title: t("syncedTitle"), message: t("syncedMessage") });
        } catch {
            addToast({ type: "error", title: t("syncFailedTitle"), message: t("syncFailedMessage") });
        } finally {
            setIsSyncing(false);
        }
    };

    useEffect(() => {
        if (!isOpen) return;
        refreshLibrary();
        // Changed on another device while the panel is open: it follows.
        return subscribeAccountChangedElsewhere("playlists", () => void refreshLibrary());
    }, [isOpen]);

    // Resolve covers for each playlist's leading tracks (its mosaic) and for
    // every track of an expanded playlist, once per track id.
    useEffect(() => {
        const wanted = new Set<string>();
        // Tracks already loaded for an expanded playlist need no second lookup.
        const loaded = new Map<string, LocalTrack>();
        for (const p of playlists) for (const id of p.trackIds.slice(0, COVER_TRACK_SAMPLE)) wanted.add(id);
        for (const id of expandedPlaylists) {
            for (const track of playlistTracks.get(id) ?? []) {
                wanted.add(track.id);
                loaded.set(track.id, track);
            }
        }
        const missing = [...wanted].filter((id) => !trackCovers.has(id) && !pendingCoverIds.current.has(id));
        if (missing.length === 0) return;
        for (const id of missing) pendingCoverIds.current.add(id);
        // Not cancelled when the inputs change: a newer run skips the ids in
        // flight, so this batch must still land.
        void Promise.all(
            missing.map(async (trackId): Promise<[string, string | null]> => {
                try {
                    const track = loaded.get(trackId) ?? await getTrack(trackId);
                    return [trackId, track ? await getArtworkUrl(track) : null];
                } catch {
                    return [trackId, null];
                }
            }),
        ).then((entries) => {
            for (const [trackId] of entries) pendingCoverIds.current.delete(trackId);
            if (!mounted.current) return;
            setTrackCovers((prev) => {
                const next = new Map(prev);
                for (const [trackId, url] of entries) next.set(trackId, url);
                return next;
            });
        });
    }, [playlists, expandedPlaylists, playlistTracks, trackCovers]);

    // -- Handlers --

    const handleCreatePlaylist = async (name: string) => {
        await createPlaylist(name);
        addToast({ type: "success", title: t("playlistCreatedTitle"), message: t("createdMessage", { name }) });
        refreshLibrary();
        setModalState(prev => ({ ...prev, isOpen: false }));
    };

    const handleCreateFolder = async (name: string) => {
        await createFolder(name);
        addToast({ type: "success", title: t("folderCreatedTitle"), message: t("createdMessage", { name }) });
        refreshLibrary();
        setModalState(prev => ({ ...prev, isOpen: false }));
    };

    const handleRenamePlaylist = async (name: string) => {
        if (!modalState.targetId) return;
        await renamePlaylist(modalState.targetId, name);
        refreshLibrary();
        setModalState(prev => ({ ...prev, isOpen: false }));
    };

    const handleRenameFolder = async (name: string) => {
        if (!modalState.targetId) return;
        await renameFolder(modalState.targetId, name);
        refreshLibrary();
        setModalState(prev => ({ ...prev, isOpen: false }));
    };

    const handleDeletePlaylist = async (id: string, name: string) => {
        if (confirm(t("confirmDeletePlaylist", { name }))) {
            await deletePlaylist(id);
            refreshLibrary();
            addToast({ type: "success", title: t("deletedTitle"), message: t("playlistDeleted") });
        }
    };

    const handleDeleteFolder = async (id: string, name: string) => {
        if (confirm(t("confirmDeleteFolder", { name }))) {
            await deleteFolder(id, true);
            refreshLibrary();
            addToast({ type: "success", title: t("deletedTitle"), message: t("folderDeleted") });
        }
    };

    // -- Context Menus --

    /** Queue a whole playlist from the sidebar, loading its tracks if they aren't cached. */
    const queuePlaylist = async (p: Playlist, mode: QueueFeedbackMode) => {
        let tracks = playlistTracks.get(p.id);
        if (!tracks?.length) {
            const playlist = await getPlaylist(p.id);
            const resolved = await Promise.all((playlist?.trackIds ?? []).map(id => getTrack(id)));
            tracks = resolved.filter((track): track is LocalTrack => track !== null);
        }
        if (!tracks.length) {
            addToast({ type: "warning", title: t("emptyPlaylistTitle"), message: t("emptyPlaylistMessage") });
            return;
        }
        queueActions.queue(tracks, mode);
    };

    const showPlaylistMenu = (e: React.MouseEvent, p: Playlist) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                { label: t("playNext"), icon: <PlayNextIcon />, onClick: () => { void queuePlaylist(p, "next"); } },
                { label: t("addToQueue"), icon: <AddToQueueIcon />, onClick: () => { void queuePlaylist(p, "queue"); } },
                { separator: true, label: "", onClick: () => { } },
                ...(isReadOnlyPlaylist(p) ? [] : [{ label: t("rename"), icon: <RenameIcon />, onClick: () => setModalState({ type: 'rename-playlist', isOpen: true, targetId: p.id, initialValue: p.name }) }]),
                { label: t("delete"), icon: <DeleteIcon />, variant: "destructive", onClick: () => handleDeletePlaylist(p.id, p.name) },
            ]
        });
    };

    const showFolderMenu = (e: React.MouseEvent, f: PlaylistFolder) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                { label: t("rename"), icon: <RenameIcon />, onClick: () => setModalState({ type: 'rename-folder', isOpen: true, targetId: f.id, initialValue: f.name }) },
                { label: t("delete"), icon: <DeleteIcon />, variant: "destructive", onClick: () => handleDeleteFolder(f.id, f.name) },
            ]
        });
    };

    const showTrackMenu = (e: React.MouseEvent, p: Playlist, track: LocalTrack) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                ...queueActions.contextMenuItems(track),
                { separator: true, label: "", onClick: () => { } },
                ...(isReadOnlyPlaylist(p) ? [] : [{ label: t("removeFromPlaylist"), icon: <RemoveIcon />, variant: "destructive" as const, onClick: () => handleRemoveTrack(p.id, track.id) }]),
            ]
        });
    };

    const handleRemoveTrack = async (playlistId: string, trackId: string) => {
        await removeTrackFromPlaylist(playlistId, trackId);
        await refreshPlaylistTracks(playlistId);
        refreshLibrary();
        addToast({ type: "success", title: t("removedTitle"), message: t("removedMessage") });
    };

    const toggleFolder = (folderId: string) => {
        setExpandedFolders(prev => {
            const next = new Set(prev);
            if (next.has(folderId)) next.delete(folderId);
            else next.add(folderId);
            return next;
        });
    };

    const togglePlaylist = async (playlistId: string) => {
        const isExpanding = !expandedPlaylists.has(playlistId);

        setExpandedPlaylists(prev => {
            const next = new Set(prev);
            if (next.has(playlistId)) next.delete(playlistId);
            else next.add(playlistId);
            return next;
        });

        if (isExpanding && !playlistTracks.has(playlistId)) {
            await refreshPlaylistTracks(playlistId);
        }
    };

    const refreshPlaylistTracks = async (playlistId: string) => {
        const p = await getPlaylist(playlistId);
        if (p) {
            const tracks = await Promise.all(p.trackIds.map(id => getTrack(id)));
            const validTracks = tracks.filter((track): track is LocalTrack => track !== null);
            setPlaylistTracks(prev => {
                const next = new Map(prev);
                next.set(playlistId, validTracks);
                return next;
            });
        }
    };

    const handlePlayPlaylist = async (p: Playlist) => {
        const tracks = playlistTracks.get(p.id);
        if (tracks && tracks.length > 0) {
            await playQueue(tracks, 0, { playlistId: p.id, sourceTrackIds: p.trackIds });
            reportPlaylistPlayed(p.id, p.trackIds.length, tracks.length, "global_playlist_panel");
            addToast({ type: "success", title: t("playingTitle"), message: t("playingMessage", { name: p.name }) });
        } else {
            // Load if not in cache
            const playlist = await getPlaylist(p.id);
            if (playlist && playlist.trackIds.length > 0) {
                const tracksToPlay = await Promise.all(playlist.trackIds.map(id => getTrack(id)));
                const valid = tracksToPlay.filter((track): track is LocalTrack => track !== null);
                await playQueue(valid, 0, { playlistId: playlist.id, sourceTrackIds: playlist.trackIds });
                reportPlaylistPlayed(playlist.id, playlist.trackIds.length, valid.length, "global_playlist_panel");
                addToast({ type: "success", title: t("playingTitle"), message: t("playingMessage", { name: p.name }) });
            } else {
                addToast({ type: "warning", title: t("emptyPlaylistTitle"), message: t("emptyPlaylistMessage") });
            }
        }
    };

    const reportPlaylistPlayed = (
        playlistId: string,
        trackCount: number,
        playableTrackCount: number,
        source: string,
    ) => {
        recordProductAnalyticsFromBrowser("playlist.played", {
            source,
            subjectType: "playlist",
            subjectId: playlistId,
            payload: {
                playlistId,
                trackCount,
                playableTrackCount,
            },
        });
    };

    const handlePlayTrack = async (playlistId: string, trackId: string) => {
        const tracks = playlistTracks.get(playlistId);
        if (tracks) {
            const idx = tracks.findIndex(t => t.id === trackId);
            if (idx !== -1) {
                await playQueue(tracks, idx, { playlistId, sourceTrackIds: playlists.find(p => p.id === playlistId)?.trackIds });
            }
        }
    };

    const handleReorder = async (playlistId: string, fromIndex: number, toIndex: number) => {
        if (fromIndex === toIndex) return;
        const playlist = playlists.find(p => p.id === playlistId);
        if (!playlist || isReadOnlyPlaylist(playlist)) return;

        const newTrackIds = [...playlist.trackIds];
        const [movedTrackId] = newTrackIds.splice(fromIndex, 1);

        // Adjust toIndex if it's after fromIndex
        const adjustedToIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
        newTrackIds.splice(adjustedToIndex, 0, movedTrackId);

        await reorderTracks(playlistId, newTrackIds);
        await refreshPlaylistTracks(playlistId);
    };

    // -- Drag and Drop --

    const handleDrop = async (e: React.DragEvent, playlistId: string, index?: number) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverId(null);
        setDragOverIndex(null);

        const request = playlistDropForTarget(
            parsePlaylistDropPayload(
                e.dataTransfer.getData("application/json") || e.dataTransfer.getData("text/plain"),
            ),
            playlistId,
        );
        if (!request) return;

        if (request.kind === "reorder") {
            await handleReorder(playlistId, request.index, index ?? 0);
            return;
        }

        const playlistName = playlists.find(p => p.id === playlistId)?.name || t("fallbackName");
        const failed = () => addToast({
            type: "error",
            title: t("addFailedTitle", { name: playlistName }),
            message: t("addFailedMessage"),
        });

        try {
            const outcome = await applyPlaylistDrop(playlistId, request, index);
            if (!outcome.ok) {
                if (outcome.readOnly) addToast(readOnlyDropToast(playlistName));
                else failed();
                return;
            }
            addToast(playlistDropToast(outcome.playlist.name || playlistName, outcome.requested, outcome.added, outcome.title));
            if (outcome.added > 0) {
                await refreshPlaylistTracks(playlistId);
                void refreshLibrary();
            }
        } catch (err) {
            console.error("Drop failed", err);
            failed();
        }
    };

    const renderPlaylist = (p: Playlist, isNested: boolean) => {
        const isExpanded = expandedPlaylists.has(p.id);
        const tracks = playlistTracks.get(p.id) || [];

        return (
            <div key={p.id} className="gpp-playlist-group">
                <div
                    className={`gpp-item ${isNested ? "nested" : ""} ${isExpanded ? "expanded" : ""} ${dragOverId === p.id ? "drag-over" : ""}`}
                    style={{ userSelect: "none" }}
                    onClick={() => togglePlaylist(p.id)}
                    // A whole playlist drags into the Session Dock's queue.
                    draggable
                    onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", p.name);
                        e.dataTransfer.effectAllowed = "copy";
                        offerQueueDrag(e.dataTransfer, {
                            title: p.name,
                            resolve: async () => {
                                const playlist = await getPlaylist(p.id);
                                const tracks = await Promise.all((playlist?.trackIds ?? []).map((id) => getTrack(id)));
                                // Unavailable tracks stay in the playlist, never in the queue (#1793).
                                return queueableTracks(tracks.filter((track): track is LocalTrack => track !== null));
                            },
                        });
                    }}
                    onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = playlistDropEffect(e.dataTransfer.effectAllowed, { types: e.dataTransfer.types, playlistId: p.id });
                        setDragOverId(p.id);
                        setDragOverIndex(null);
                    }}
                    onDragLeave={() => setDragOverId(null)}
                    onDrop={(e) => void handleDrop(e, p.id)}
                    onContextMenu={(e) => showPlaylistMenu(e, p)}
                >
                    <span className={`gpp-chevron ${isExpanded ? "rotated" : ""}`}>
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="9 18 15 12 9 6" />
                        </svg>
                    </span>
                    <span className="gpp-cover">
                        <PlaylistCoverThumb
                            name={p.name}
                            covers={playlistCoverUrls(p.trackIds, (id) => trackCovers.get(id))}
                        />
                    </span>
                    <span className="gpp-name-block">
                        <span className="gpp-name">{p.name}</span>
                        <span className="gpp-meta">{t("trackCount", { count: p.trackIds.length })}</span>
                    </span>

                    <div className="gpp-item-actions">
                        <button
                            className="gpp-play-btn"
                            onClick={(e) => {
                                e.stopPropagation();
                                handlePlayPlaylist(p);
                            }}
                            title={t("playPlaylist")}
                        >
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"></polygon>
                            </svg>
                        </button>
                    </div>

                </div>

                {isExpanded && (
                    <div
                        className="gpp-tracks-list"
                        // Gaps and the "Empty" row append to the playlist; the
                        // track rows below handle positional drops themselves.
                        onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = playlistDropEffect(e.dataTransfer.effectAllowed, { types: e.dataTransfer.types, playlistId: p.id });
                            setDragOverId(p.id);
                            setDragOverIndex(null);
                        }}
                        onDrop={(e) => void handleDrop(e, p.id)}
                    >
                        {tracks.length === 0 ? (
                            <div className="gpp-track-item empty">{t("empty")}</div>
                        ) : (
                            tracks.map((track, idx) => (
                                <div
                                    key={`${track.id}-${idx}`}
                                    draggable
                                    className={`gpp-track-item ${currentTrack?.id === track.id ? "playing" : ""} ${draggingTrackId === track.id ? "dragging" : ""} ${dragOverId === p.id && dragOverIndex === idx ? "drag-before" : ""} ${dragOverId === p.id && dragOverIndex === idx + 1 && idx === tracks.length - 1 ? "drag-after" : ""}`}
                                    onClick={() => handlePlayTrack(p.id, track.id)}
                                    onContextMenu={(e) => showTrackMenu(e, p, track)}
                                    onDragStart={(e) => {
                                        e.stopPropagation();
                                        setDraggingTrackId(track.id);
                                        const payload = JSON.stringify({ type: "reorder-track", playlistId: p.id, trackId: track.id, index: idx });
                                        e.dataTransfer.setData("application/json", payload);
                                        e.dataTransfer.setData("text/plain", payload);
                                        e.dataTransfer.setData(playlistSourceType(p.id), track.id);
                                        // Or into the Session Dock's queue.
                                        offerQueueDrag(e.dataTransfer, { title: track.title, resolve: () => [track] });
                                        // Move within this playlist, copy onto another one.
                                        e.dataTransfer.effectAllowed = "copyMove";
                                    }}
                                    onDragEnd={(e) => {
                                        e.stopPropagation();
                                        setDraggingTrackId(null);
                                        setDragOverId(null);
                                        setDragOverIndex(null);
                                    }}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        // Library/catalog drags only allow "copy"; advertising
                                        // "move" here made the browser refuse them.
                                        e.dataTransfer.dropEffect = playlistDropEffect(e.dataTransfer.effectAllowed, { types: e.dataTransfer.types, playlistId: p.id });
                                        setDragOverId(p.id);
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        const midpoint = rect.top + rect.height / 2;
                                        if (e.clientY < midpoint) {
                                            setDragOverIndex(idx);
                                        } else {
                                            setDragOverIndex(idx + 1);
                                        }
                                    }}
                                    onDrop={(e) => {
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        const midpoint = rect.top + rect.height / 2;
                                        // handleDrop reorders same-playlist drags and
                                        // inserts everything else at this position.
                                        void handleDrop(e, p.id, e.clientY < midpoint ? idx : idx + 1);
                                    }}
                                >
                                    <div className="gpp-track-drag-handle">
                                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <circle cx="9" cy="12" r="1" />
                                            <circle cx="9" cy="5" r="1" />
                                            <circle cx="9" cy="19" r="1" />
                                            <circle cx="15" cy="12" r="1" />
                                            <circle cx="15" cy="5" r="1" />
                                            <circle cx="15" cy="19" r="1" />
                                        </svg>
                                    </div>
                                    <TrackCover url={trackCovers.get(track.id)} />
                                    <div className="gpp-track-info">
                                        <span className="gpp-track-name">{track.title}</span>
                                        <span className="gpp-track-artist">{track.artist || tPlayer("unknownArtist")}</span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        );
    };

    const Root = embedded ? "div" : "aside";
    return (
        <Root
            id={embedded ? "session-dock-playlists" : "global-playlist-panel"}
            className={embedded ? "global-playlist-panel global-playlist-panel--embedded" : `global-playlist-panel ${isOpen ? 'open' : ''}`}
            aria-label={embedded ? undefined : t("panelLabel")}
            aria-hidden={embedded ? undefined : !isOpen}
            inert={embedded ? undefined : !isOpen}
        >
            <div className="gpp-header">
                {embedded ? <span className="gpp-subtitle">{t("dropHint")}</span> : <h3>{t("heading")}</h3>}
                <div className="gpp-actions">
                    <button
                        type="button"
                        className="gpp-action-btn"
                        onClick={() => setModalState({ type: 'create-playlist', isOpen: true })}
                        aria-label={t("newPlaylistLabel")}
                        title={t("newPlaylistTitle")}
                    >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19"></line>
                            <line x1="5" y1="12" x2="19" y2="12"></line>
                        </svg>
                    </button>
                    <button
                        type="button"
                        className={`gpp-action-btn ${isSyncing ? "animate-spin" : ""}`}
                        onClick={handleSync}
                        disabled={isSyncing}
                        aria-label={t("syncLabel")}
                        title={t("syncTitle")}
                    >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M23 4v6h-6"></path>
                            <path d="M1 20v-6h6"></path>
                            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                        </svg>
                    </button>
                    <button
                        type="button"
                        className="gpp-action-btn"
                        onClick={() => setModalState({ type: 'create-folder', isOpen: true })}
                        aria-label={t("newFolderLabel")}
                        title={t("newFolderTitle")}
                    >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                            <line x1="12" y1="11" x2="12" y2="17"></line>
                            <line x1="9" y1="14" x2="15" y2="14"></line>
                        </svg>
                    </button>
                    {embedded ? null : (
                        <button type="button" className="gpp-close" onClick={onClose} aria-label={t("closePanel")}>&times;</button>
                    )}
                </div>
            </div>

            <div className="gpp-content">
                {playlists.length === 0 && folders.length === 0 && (
                    <div className="gpp-empty">
                        <p>{t("noPlaylists")}</p>
                        <button className="gpp-create-btn" onClick={() => setModalState({ type: 'create-playlist', isOpen: true })}>
                            {t("createFirst")}
                        </button>
                    </div>
                )}

                <FeatureTip
                    tipId="drag-to-playlist"
                    anchorRef={playlistListRef}
                    eligible={isOpen && playlists.length > 0}
                    placement="inside"
                />
                {(playlists.length > 0 || folders.length > 0) && (
                    <h4 className="gpp-section-title">{t("sectionTitle")}</h4>
                )}
                <div className="gpp-list" ref={playlistListRef}>
                    {/* Folders */}
                    {folders.map((folder) => {
                        const isExpanded = expandedFolders.has(folder.id);
                        const folderPlaylists = playlists.filter(p => p.folderId === folder.id);

                        return (
                            <div key={folder.id} className="gpp-folder-group" onContextMenu={(e) => showFolderMenu(e, folder)}>
                                <div
                                    className={`gpp-folder-item ${isExpanded ? "expanded" : ""}`}
                                    style={{ userSelect: "none" }}
                                    onClick={() => toggleFolder(folder.id)}
                                    // A folder is not a drop target (tracks live in its
                                    // playlists); hovering it during a drag opens it so
                                    // the playlists inside can take the drop.
                                    onDragEnter={() => {
                                        setExpandedFolders(prev => prev.has(folder.id) ? prev : new Set(prev).add(folder.id));
                                    }}
                                >
                                    <span className={`gpp-chevron ${isExpanded ? "rotated" : ""}`}>
                                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="9 18 15 12 9 6" />
                                        </svg>
                                    </span>
                                    <span className="gpp-icon">
                                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                                        </svg>
                                    </span>
                                    <span className="gpp-name">{folder.name}</span>
                                    <span className="gpp-count">{folderPlaylists.length}</span>
                                </div>

                                {isExpanded && folderPlaylists.map((p) => renderPlaylist(p, true))}
                            </div>
                        );
                    })}

                    {/* Root Playlists */}
                    {playlists.filter(p => !p.folderId).map((p) => renderPlaylist(p, false))}
                </div>

                <SavedPlaylistsSection isOpen={isOpen} />
            </div>

            {contextMenu && (
                <ContextMenu
                    x={contextMenu.x}
                    y={contextMenu.y}
                    items={contextMenu.items}
                    onClose={() => setContextMenu(null)}
                />
            )}

            <PromptModal
                isOpen={modalState.isOpen}
                title={
                    modalState.type === 'create-playlist' ? t("newPlaylistTitle") :
                        modalState.type === 'create-folder' ? t("newFolderTitle") :
                            modalState.type === 'rename-playlist' ? t("renamePlaylist") :
                                t("renameFolder")
                }
                initialValue={modalState.initialValue}
                onConfirm={(val) => {
                    if (modalState.type === 'create-playlist') handleCreatePlaylist(val);
                    if (modalState.type === 'create-folder') handleCreateFolder(val);
                    if (modalState.type === 'rename-playlist') handleRenamePlaylist(val);
                    if (modalState.type === 'rename-folder') handleRenameFolder(val);
                }}
                onCancel={() => setModalState(prev => ({ ...prev, isOpen: false }))}
            />
        </Root>
    );
}
