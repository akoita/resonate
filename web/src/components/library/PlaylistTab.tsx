"use client";

import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "../ui/Button";
import {
    Playlist,
    PlaylistFolder,
    listPlaylists,
    listFolders,
    createPlaylist,
    createFolder,
    deletePlaylist,
    deleteFolder,
    renamePlaylist,
    renameFolder,
    isReadOnlyPlaylist,
} from "../../lib/playlistStore";
import { LocalTrack, getArtworkUrl } from "../../lib/localLibrary";
import { useToast } from "../ui/Toast";
import { PromptModal } from "../ui/PromptModal";
import { usePlayer } from "../../lib/playerContext";
import { getTrack } from "../../lib/localLibrary";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { useAuth } from "../auth/AuthProvider";
import {
    listSavedPlaylistsAPI,
    removeSavedPlaylistAPI,
    type SavedPlaylistView,
} from "../../lib/api";
import { queueableTracks } from "./trackAvailability";
import { notifySavedPlaylistsChanged, subscribeSavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import { subscribeAccountChangedElsewhere } from "../../lib/accountChanges";
import { offerQueueDrag } from "../../lib/queueDrag";
import {
    COVER_TRACK_SAMPLE,
    PlaylistCoverThumb,
    playlistCoverUrls,
    publicPlaylistCoverUrls,
} from "../catalog/CatalogPlaylistCard";
import {
    applyPlaylistDrop,
    readOnlyDropToast,
    parsePlaylistDropPayload,
    playlistDropForTarget,
    playlistDropToast,
} from "../layout/playlistDrop";

interface PlaylistTabProps {
    tracks: LocalTrack[];
    artworkUrls: Map<string, string>;
    onSelectPlaylist: (playlist: Playlist) => void;
    /** Open a saved (someone else's public) playlist inside the Library. */
    onSelectSavedPlaylist?: (playlistId: string) => void;
}

export function PlaylistTab({
    artworkUrls,
    onSelectPlaylist,
    onSelectSavedPlaylist,
}: PlaylistTabProps) {
    const tPlaylists = useTranslations("Playlists");
    const tLabels = useTranslations("Labels");
    const tSavedPlaylists = useTranslations("SavedPlaylists");
    const tLibraryPage = useTranslations("LibraryPage");
    const tPlaylistDetail = useTranslations("PlaylistDetail");
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [folders, setFolders] = useState<PlaylistFolder[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [createType, setCreateType] = useState<"playlist" | "folder">("playlist");
    const [currentFolder, setCurrentFolder] = useState<PlaylistFolder | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState("");
    const [dragOverId, setDragOverId] = useState<string | null>(null);
    const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylistView[]>([]);
    const { addToast } = useToast();
    const { playQueue } = usePlayer();
    const { token } = useAuth();
    const router = useRouter();

    const loadData = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
        // A refresh nobody asked for keeps the list on screen while it reads.
        if (!quiet) setLoading(true);
        const [allPlaylists, allFolders] = await Promise.all([
            listPlaylists(),
            listFolders(),
        ]);
        setPlaylists(allPlaylists);
        setFolders(allFolders);
        setLoading(false);
    }, []);

    const loadSaved = useCallback(async () => {
        if (!token) {
            setSavedPlaylists([]);
            return;
        }
        try {
            setSavedPlaylists(await listSavedPlaylistsAPI(token));
        } catch {
            setSavedPlaylists([]);
        }
    }, [token]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadData();
        // Made, renamed or removed on another device: the list here follows.
        return subscribeAccountChangedElsewhere("playlists", () => void loadData({ quiet: true }));
    }, [loadData]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadSaved();
        return subscribeSavedPlaylistsChanged(() => void loadSaved());
    }, [loadSaved]);

    const handleRemoveSaved = async (savedPlaylistId: string) => {
        if (!token) return;
        try {
            await removeSavedPlaylistAPI(savedPlaylistId, token);
            setSavedPlaylists((prev) => prev.filter((s) => s.savedPlaylistId !== savedPlaylistId));
            notifySavedPlaylistsChanged();
            addToast({ type: "success", title: tPlaylists("removed"), message: tPlaylists("removedBody") });
        } catch {
            addToast({ type: "error", title: tPlaylists("removeFailed"), message: tPlaylists("tryAgain") });
        }
    };

    // Filter playlists for current view (root or inside folder)
    const visiblePlaylists = useMemo(() => {
        return playlists.filter((p) => p.folderId === (currentFolder?.id ?? null));
    }, [playlists, currentFolder]);

    // Cover art for playlist tracks that aren't in the library's artwork map
    // (e.g. catalog tracks added without saving them): resolved once per id.
    const [trackCovers, setTrackCovers] = useState<Map<string, string | null>>(() => new Map());
    const pendingCoverIds = useRef(new Set<string>());
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        const missing: string[] = [];
        for (const playlist of playlists) {
            for (const trackId of playlist.trackIds.slice(0, COVER_TRACK_SAMPLE)) {
                if (artworkUrls.has(trackId) || trackCovers.has(trackId) || pendingCoverIds.current.has(trackId)) continue;
                pendingCoverIds.current.add(trackId);
                missing.push(trackId);
            }
        }
        if (missing.length === 0) return;

        void Promise.all(
            missing.map(async (trackId): Promise<[string, string | null]> => {
                try {
                    const track = await getTrack(trackId);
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
    }, [playlists, artworkUrls, trackCovers]);

    const getPlaylistCovers = (playlist: Playlist): string[] =>
        playlistCoverUrls(playlist.trackIds, (trackId) => artworkUrls.get(trackId) ?? trackCovers.get(trackId));

    const handleDelete = async (id: string, type: "playlist" | "folder") => {
        const name = type === "playlist"
            ? playlists.find(p => p.id === id)?.name
            : folders.find(f => f.id === id)?.name;

        if (!confirm(tPlaylists("deleteConfirm", { type, name: name ?? "" }))) return;

        if (type === "playlist") {
            await deletePlaylist(id);
        } else {
            await deleteFolder(id, true); // Move playlists to root
        }
        await loadData();
    };

    const handleRename = async (id: string, type: "playlist" | "folder", name = editName) => {
        const trimmedName = name.trim();
        if (!trimmedName) {
            setEditingId(null);
            return;
        }

        if (type === "playlist") {
            await renamePlaylist(id, trimmedName);
        } else {
            await renameFolder(id, trimmedName);
        }

        setEditingId(null);
        setEditName("");
        await loadData();
    };

    const handleDrop = async (e: React.DragEvent, playlist: Playlist) => {
        e.preventDefault();
        setDragOverId(null);

        // A track dragged from another playlist is copied onto this card;
        // reordering happens inside a playlist, not onto its own card.
        const request = playlistDropForTarget(
            parsePlaylistDropPayload(
                e.dataTransfer.getData("application/json") || e.dataTransfer.getData("text/plain"),
            ),
            playlist.id,
        );
        if (!request || request.kind === "reorder") return;

        const failed = () => addToast({
            type: "error",
            title: tPlaylists("addFailed", { name: playlist.name }),
            message: tPlaylists("reloadRetry"),
        });
        try {
            const outcome = await applyPlaylistDrop(playlist.id, request);
            if (!outcome.ok) {
                if (outcome.readOnly) addToast(readOnlyDropToast(playlist.name));
                else failed();
                return;
            }
            addToast(playlistDropToast(outcome.playlist.name || playlist.name, outcome.requested, outcome.added, outcome.title));
            if (outcome.added > 0) await loadData();
        } catch (err) {
            console.error("Drop failed", err);
            failed();
        }
    };

    const startEditing = (id: string, currentName: string) => {
        setEditingId(id);
        setEditName(currentName);
    };

    const navigateToFolder = (folder: PlaylistFolder) => {
        setCurrentFolder(folder);
    };

    const navigateToRoot = () => {
        setCurrentFolder(null);
    };

    const handlePlayPlaylist = async (e: React.MouseEvent, playlist: Playlist) => {
        e.stopPropagation();
        if (playlist.trackIds.length === 0) {
            addToast({ type: "warning", title: tPlaylists("emptyTitle"), message: tPlaylists("emptyBody") });
            return;
        }

        const playlistTracks = await Promise.all(playlist.trackIds.map(id => getTrack(id)));
        const validTracks = playlistTracks.filter((t): t is LocalTrack => t !== null);
        // Anything unavailable stays in the playlist, but never in the queue (#1793).
        const playable = queueableTracks(validTracks);

        if (playable.length === 0) {
            addToast({
                type: "info",
                title: tPlaylists("nothingNow"),
                message: tPlaylists("nothingNowBody", { name: playlist.name }),
            });
            return;
        }

        await playQueue(playable, 0, { playlistId: playlist.id, sourceTrackIds: playlist.trackIds });
        recordProductAnalyticsFromBrowser("playlist.played", {
            source: "library_playlist_tab",
            subjectType: "playlist",
            subjectId: playlist.id,
            payload: {
                playlistId: playlist.id,
                trackCount: playlist.trackIds.length,
                playableTrackCount: playable.length,
            },
        });
        addToast({ type: "success", title: tPlaylists("playing"), message: tPlaylists("playingBody", { name: playlist.name }) });
    };

    if (loading) {
        return <div className="playlist-loading">{tPlaylists("loading")}</div>;
    }

    return (
        <div className="playlist-tab">
            {/* Header */}
            <div className="playlist-header">
                {currentFolder && (
                    <Button variant="ghost" onClick={navigateToRoot}>
                        {tPlaylists("back")}
                    </Button>
                )}
                <h2 className="playlist-section-title">
                    {currentFolder ? currentFolder.name : tPlaylists("title")}
                </h2>
                <div className="playlist-header-actions">
                    <Button
                        variant="ghost"
                        onClick={() => {
                            setCreateType("folder");
                            setShowCreateModal(true);
                        }}
                    >
                        {tPlaylists("newFolderButton")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => {
                            setCreateType("playlist");
                            setShowCreateModal(true);
                        }}
                    >
                        {tPlaylists("newPlaylistButton")}
                    </Button>
                </div>
            </div>

            {/* Folders (only at root level) */}
            {!currentFolder && folders.length > 0 && (
                <div className="playlist-folders">
                    {folders.map((folder) => {
                        const folderPlaylists = playlists.filter(
                            (p) => p.folderId === folder.id
                        );
                        return (
                            <div
                                key={folder.id}
                                className="playlist-card playlist-folder-card"
                                onClick={() => navigateToFolder(folder)}
                            >
                                <div className="playlist-card-icon">📁</div>
                                {editingId === folder.id ? (
                                    <input
                                        type="text"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        onBlur={() => handleRename(folder.id, "folder")}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") handleRename(folder.id, "folder");
                                            if (e.key === "Escape") setEditingId(null);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        autoFocus
                                        className="playlist-card-edit-input"
                                    />
                                ) : (
                                    <div className="playlist-card-title">{folder.name}</div>
                                )}
                                <div className="playlist-card-meta">
                                    {tLabels("count.playlists", { count: folderPlaylists.length })}
                                </div>
                                <div className="playlist-card-actions">
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            startEditing(folder.id, folder.name);
                                        }}
                                        title={tPlaylists("rename")}
                                    >
                                        ✏️
                                    </button>
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDelete(folder.id, "folder");
                                        }}
                                        title={tPlaylists("delete")}
                                    >
                                        🗑️
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Saved (followed) public playlists — root level only */}
            {!currentFolder && savedPlaylists.length > 0 && (
                <div className="playlist-saved-section">
                    <h3 className="playlist-subsection-title">{tPlaylists("savedTitle")}</h3>
                    <div className="playlist-grid">
                        {savedPlaylists.map((saved) => (
                            <div
                                key={saved.savedPlaylistId}
                                className={`playlist-card playlist-saved-card ${saved.available ? "" : "is-unavailable"}`}
                                onClick={() => {
                                    if (!saved.available) return;
                                    if (onSelectSavedPlaylist) onSelectSavedPlaylist(saved.id);
                                    else router.push(`/playlist/${saved.id}`);
                                }}
                                title={saved.available ? tSavedPlaylists("open") : tSavedPlaylists("unavailableTitle")}
                            >
                                {saved.available ? (
                                    <div className="playlist-card-artwork playlist-card-cover">
                                        <PlaylistCoverThumb name={saved.name} covers={publicPlaylistCoverUrls(saved.tracks)} />
                                        <span className="pl-card-badge pl-card-badge--on-cover">{tPlaylists("saved")}</span>
                                    </div>
                                ) : (
                                    <>
                                        <div className="playlist-card-icon">🚫</div>
                                        <span className="pl-card-badge">{tPlaylists("saved")}</span>
                                    </>
                                )}
                                <div className="playlist-card-title">{saved.name}</div>
                                <div className="playlist-card-meta">
                                    {saved.available
                                        ? tPlaylists("savedMeta", { isOwnerDisplayName: (saved.ownerDisplayName) ? "yes" : "no", ownerDisplayName: saved.ownerDisplayName ?? "", trackCount: saved.trackCount })
                                        : tSavedPlaylists("unavailable")}
                                </div>
                                <div className="playlist-card-actions">
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void handleRemoveSaved(saved.savedPlaylistId);
                                        }}
                                        title={tLibraryPage("menu.remove")}
                                    >
                                        🗑️
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Playlists */}
            {!currentFolder && (visiblePlaylists.length > 0 || folders.length > 0) && (
                <h3 className="playlist-subsection-title">{tPlaylists("yoursTitle")}</h3>
            )}
            <div className="playlist-grid">
                {visiblePlaylists.length === 0 && folders.length === 0 ? (
                    <div className="playlist-empty">
                        <div className="playlist-empty-icon">🎵</div>
                        <div className="playlist-empty-text">{tPlaylists("noneYet")}</div>
                        <Button
                            variant="primary"
                            onClick={() => {
                                setCreateType("playlist");
                                setShowCreateModal(true);
                            }}
                        >
                            {tPlaylists("createFirst")}
                        </Button>
                    </div>
                ) : (
                    visiblePlaylists.map((playlist) => {
                        return (
                            <div
                                key={playlist.id}
                                className={`playlist-card ${dragOverId === playlist.id ? "drag-over" : ""}`}
                                onClick={() => onSelectPlaylist(playlist)}
                                // A whole playlist drags into the queue (Session dock, /player).
                                draggable={editingId !== playlist.id}
                                onDragStart={(e) => {
                                    e.dataTransfer.setData("text/plain", playlist.name);
                                    e.dataTransfer.effectAllowed = "copy";
                                    offerQueueDrag(e.dataTransfer, {
                                        title: playlist.name,
                                        resolve: async () => {
                                            const tracks = await Promise.all(playlist.trackIds.map((id) => getTrack(id)));
                                            return queueableTracks(tracks.filter((t): t is LocalTrack => t !== null));
                                        },
                                    });
                                }}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    // Library/catalog drags allow "copy" only.
                                    e.dataTransfer.dropEffect = "copy";
                                    setDragOverId(playlist.id);
                                }}
                                onDragLeave={() => setDragOverId(null)}
                                onDrop={(e) => void handleDrop(e, playlist)}
                            >
                                <div className="playlist-card-artwork playlist-card-cover">
                                    <PlaylistCoverThumb name={playlist.name} covers={getPlaylistCovers(playlist)} />
                                    {playlist.visibility === "public" && (
                                        <span className="pl-card-badge pl-card-badge--on-cover is-public">{tPlaylistDetail("public")}</span>
                                    )}
                                    {isReadOnlyPlaylist(playlist) && (
                                        <span className="pl-card-badge pl-card-badge--on-cover pl-card-badge--resonance" title={tPlaylists("resonanceHint")}>
                                            Resonance
                                        </span>
                                    )}
                                </div>
                                {editingId === playlist.id ? (
                                    <input
                                        type="text"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        onBlur={() => handleRename(playlist.id, "playlist")}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter")
                                                handleRename(playlist.id, "playlist");
                                            if (e.key === "Escape") setEditingId(null);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        autoFocus
                                        className="playlist-card-edit-input"
                                    />
                                ) : (
                                    <div className="playlist-card-title">{playlist.name}</div>
                                )}
                                <div className="playlist-card-meta">
                                    {tLabels("count.tracks", { count: playlist.trackIds.length })}
                                </div>
                                <button
                                    className="playlist-play-hover-btn"
                                    onClick={(e) => handlePlayPlaylist(e, playlist)}
                                    title={tPlaylists("play")}
                                >
                                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                                    </svg>
                                </button>
                                <div className="playlist-card-actions">
                                    {!isReadOnlyPlaylist(playlist) && (
                                        <button
                                            className="playlist-action-btn"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                startEditing(playlist.id, playlist.name);
                                            }}
                                            title={tPlaylists("rename")}
                                        >
                                            ✏️
                                        </button>
                                    )}
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDelete(playlist.id, "playlist");
                                        }}
                                        title={tPlaylists("delete")}
                                    >
                                        🗑️
                                    </button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Create Modal */}
            <PromptModal
                isOpen={showCreateModal}
                title={tPlaylists("createTitle", { isCreateType: (createType === "playlist") ? "yes" : "no" })}
                onConfirm={(name) => {
                    void (async () => {
                        if (createType === "playlist") {
                            await createPlaylist(name, currentFolder?.id ?? null);
                        } else {
                            await createFolder(name);
                        }
                        setShowCreateModal(false);
                        await loadData();
                    })();
                }}
                onCancel={() => setShowCreateModal(false)}
            />

            {/* Rename Modal */}
            <PromptModal
                isOpen={editingId !== null}
                title={tPlaylists("renameTitle", { isStartsWith: (editingId?.startsWith("folder")) ? "yes" : "no" })}
                initialValue={editName}
                onConfirm={(name) => {
                    if (editingId) {
                        void handleRename(
                            editingId,
                            editingId.startsWith("folder") ? "folder" : "playlist",
                            name
                        );
                    }
                }}
                onCancel={() => setEditingId(null)}
            />
        </div>
    );
}
