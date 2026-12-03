"use client";

import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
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

    const loadData = useCallback(async () => {
        setLoading(true);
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
            addToast({ type: "success", title: "Removed", message: "Removed from your library." });
        } catch {
            addToast({ type: "error", title: "Couldn't remove", message: "Please try again." });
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

        if (!confirm(`Delete ${type} "${name}"?`)) return;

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
            title: `Couldn't add to ${playlist.name}`,
            message: "Reload your playlists and try again.",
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
            addToast({ type: "warning", title: "Empty Playlist", message: "This playlist has no tracks." });
            return;
        }

        const playlistTracks = await Promise.all(playlist.trackIds.map(id => getTrack(id)));
        const validTracks = playlistTracks.filter((t): t is LocalTrack => t !== null);
        // Anything unavailable stays in the playlist, but never in the queue (#1793).
        const playable = queueableTracks(validTracks);

        if (playable.length === 0) {
            addToast({
                type: "info",
                title: "Nothing to play right now",
                message: `Every track in "${playlist.name}" is unavailable at the moment. Open the playlist to see why.`,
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
        addToast({ type: "success", title: "Playing Playlist", message: `Started playing "${playlist.name}"` });
    };

    if (loading) {
        return <div className="playlist-loading">Loading playlists...</div>;
    }

    return (
        <div className="playlist-tab">
            {/* Header */}
            <div className="playlist-header">
                {currentFolder && (
                    <Button variant="ghost" onClick={navigateToRoot}>
                        ← Back
                    </Button>
                )}
                <h2 className="playlist-section-title">
                    {currentFolder ? currentFolder.name : "Playlists"}
                </h2>
                <div className="playlist-header-actions">
                    <Button
                        variant="ghost"
                        onClick={() => {
                            setCreateType("folder");
                            setShowCreateModal(true);
                        }}
                    >
                        📁 New Folder
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => {
                            setCreateType("playlist");
                            setShowCreateModal(true);
                        }}
                    >
                        + New Playlist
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
                                    {folderPlaylists.length} playlist
                                    {folderPlaylists.length !== 1 ? "s" : ""}
                                </div>
                                <div className="playlist-card-actions">
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            startEditing(folder.id, folder.name);
                                        }}
                                        title="Rename"
                                    >
                                        ✏️
                                    </button>
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDelete(folder.id, "folder");
                                        }}
                                        title="Delete"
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
                    <h3 className="playlist-subsection-title">Saved playlists</h3>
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
                                title={saved.available ? "Open playlist" : "This playlist is no longer available"}
                            >
                                {saved.available ? (
                                    <div className="playlist-card-artwork playlist-card-cover">
                                        <PlaylistCoverThumb name={saved.name} covers={publicPlaylistCoverUrls(saved.tracks)} />
                                        <span className="pl-card-badge pl-card-badge--on-cover">Saved</span>
                                    </div>
                                ) : (
                                    <>
                                        <div className="playlist-card-icon">🚫</div>
                                        <span className="pl-card-badge">Saved</span>
                                    </>
                                )}
                                <div className="playlist-card-title">{saved.name}</div>
                                <div className="playlist-card-meta">
                                    {saved.available
                                        ? `${saved.ownerDisplayName ? `by ${saved.ownerDisplayName} • ` : ""}${saved.trackCount} track${saved.trackCount !== 1 ? "s" : ""}`
                                        : "Unavailable"}
                                </div>
                                <div className="playlist-card-actions">
                                    <button
                                        className="playlist-action-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void handleRemoveSaved(saved.savedPlaylistId);
                                        }}
                                        title="Remove from library"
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
                <h3 className="playlist-subsection-title">Your playlists</h3>
            )}
            <div className="playlist-grid">
                {visiblePlaylists.length === 0 && folders.length === 0 ? (
                    <div className="playlist-empty">
                        <div className="playlist-empty-icon">🎵</div>
                        <div className="playlist-empty-text">No playlists yet</div>
                        <Button
                            variant="primary"
                            onClick={() => {
                                setCreateType("playlist");
                                setShowCreateModal(true);
                            }}
                        >
                            Create your first playlist
                        </Button>
                    </div>
                ) : (
                    visiblePlaylists.map((playlist) => {
                        const trackCount = playlist.trackIds.length;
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
                                        <span className="pl-card-badge pl-card-badge--on-cover is-public">Public</span>
                                    )}
                                    {isReadOnlyPlaylist(playlist) && (
                                        <span className="pl-card-badge pl-card-badge--on-cover pl-card-badge--resonance" title="Made by Resonance from your year">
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
                                    {trackCount} track{trackCount !== 1 ? "s" : ""}
                                </div>
                                <button
                                    className="playlist-play-hover-btn"
                                    onClick={(e) => handlePlayPlaylist(e, playlist)}
                                    title="Play Playlist"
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
                                            title="Rename"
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
                                        title="Delete"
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
                title={`Create ${createType === "playlist" ? "Playlist" : "Folder"}`}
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
                title={`Rename ${editingId?.startsWith("folder") ? "Folder" : "Playlist"}`}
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
