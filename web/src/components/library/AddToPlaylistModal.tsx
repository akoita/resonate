"use client";

import { useEffect, useState, useMemo } from "react";
import { Button } from "../ui/Button";
import {
    Playlist,
    listPlaylists,
    addTrackRefsToPlaylist,
    addTracksToPlaylist,
    createPlaylist,
    createFolder,
    isReadOnlyPlaylist,
} from "../../lib/playlistStore";
import { LocalTrack } from "../../lib/localLibrary";
import { useToast } from "../ui/Toast";
import { useAuth } from "../auth/AuthProvider";
import { requestCreateAccount } from "../../lib/hostedKernelAccount";
import { PromptModal } from "../ui/PromptModal";

interface AddToPlaylistModalProps {
    tracks: LocalTrack[] | null;
    onClose: () => void;
}

export function AddToPlaylistModal({ tracks, onClose }: AddToPlaylistModalProps) {
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [loading, setLoading] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [namingModal, setNamingModal] = useState<{
        isOpen: boolean;
        title: string;
        type: "playlist" | "folder";
    }>({ isOpen: false, title: "", type: "playlist" });
    const { addToast } = useToast();
    const { token, sessionChecked, login } = useAuth();

    useEffect(() => {
        if (tracks && tracks.length > 0) {
            void listPlaylists().then(setPlaylists);
        }
    }, [tracks]);

    const filteredPlaylists = useMemo(() => {
        // A Resonance year keeps its songs, so it is never an "add to" target.
        return playlists.filter(p => !isReadOnlyPlaylist(p) &&
            p.name.toLowerCase().includes(searchQuery.toLowerCase())
        );
    }, [playlists, searchQuery]);

    const handleAddToPlaylist = async (playlistId: string) => {
        if (!tracks || tracks.length === 0) return;
        setLoading(playlistId);
        try {

            // Skips tracks the playlist already holds under either id (a saved
            // catalog track has a library id and a catalog id).
            const result = await addTrackRefsToPlaylist(playlistId, tracks);

            if (result) {
                const { playlist, added } = result;
                const skipped = tracks.length - added;
                addToast(added === 0
                    ? {
                        type: "info",
                        title: "Already in playlist",
                        message: tracks.length === 1
                            ? `"${tracks[0].title}" is already in ${playlist.name}.`
                            : `Those tracks are already in ${playlist.name}.`,
                    }
                    : {
                        type: "success",
                        title: "Added",
                        message: `${added} track${added > 1 ? "s" : ""} added to ${playlist.name}${skipped > 0 ? ` (${skipped} already there)` : ""}`,
                    });
                onClose();
            } else {
                addToast({ type: "error", title: "Error", message: "Couldn't find that playlist. Sync your playlists and try again." });
            }
        } catch (error) {
            console.error("Failed to add to playlist:", error);
            addToast({ type: "error", title: "Error", message: "Failed to add tracks" });
        } finally {
            setLoading(null);
        }
    };

    const handleCreateNewPlaylist = () => {
        setNamingModal({ isOpen: true, title: "New Playlist", type: "playlist" });
    };

    const handleCreateNewFolder = () => {
        setNamingModal({ isOpen: true, title: "New Folder", type: "folder" });
    };

    const handleNamingConfirm = async (name: string) => {
        if (!name.trim()) return;
        setNamingModal(prev => ({ ...prev, isOpen: false }));

        if (namingModal.type === "playlist") {
            if (!tracks || tracks.length === 0) return;
            try {
                const newPlaylist = await createPlaylist(name);

                const trackIds = tracks.map(t => t.id);
                await addTracksToPlaylist(newPlaylist.id, trackIds);

                addToast({
                    type: "success",
                    title: "Playlist Created",
                    message: `${tracks.length} track${tracks.length > 1 ? "s" : ""} added to "${name}"`,
                });
                onClose();
            } catch (error) {
                console.error("Failed to create playlist:", error);
                addToast({ type: "error", title: "Error", message: "Failed to create playlist" });
            }
        } else {
            try {
                await createFolder(name);
                addToast({ type: "success", title: "Folder Created", message: `Folder "${name}" created` });
                void listPlaylists().then(setPlaylists);
            } catch (error) {
                console.error("Failed to create folder:", error);
                addToast({ type: "error", title: "Error", message: "Failed to create folder" });
            }
        }
    };

    if (!tracks || tracks.length === 0) return null;

    // Playlists live in an account: one made here signed out would stay in this
    // browser, out of reach of the Library page.
    if (sessionChecked && !token) {
        return (
            <div className="playlist-modal-overlay" onClick={onClose}>
                <div
                    className="playlist-modal redesigned"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="playlist-sign-in-title"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="playlist-modal-header">
                        <h3 id="playlist-sign-in-title">Sign in to make playlists</h3>
                        <p className="playlist-modal-sign-in">Playlists are part of your account, so you find them on every device.</p>
                    </div>
                    <div className="playlist-modal-footer playlist-modal-footer--sign-in">
                        <Button variant="primary" autoFocus onClick={() => { onClose(); void login(); }}>Sign in</Button>
                        <Button variant="ghost" onClick={() => { onClose(); requestCreateAccount(); }}>Create account</Button>
                        <Button variant="ghost" onClick={onClose}>Not now</Button>
                    </div>
                </div>
            </div>
        );
    }

    const displayTitle = tracks.length === 1 ? tracks[0].title : `${tracks.length} tracks`;

    return (
        <div className="playlist-modal-overlay" onClick={onClose}>
            <div className="playlist-modal redesigned" onClick={(e) => e.stopPropagation()}>
                <div className="playlist-modal-header">
                    <h3>Add to Playlist</h3>
                    <div className="header-metadata">
                        <span className="metadata-label">Adding:</span>
                        <span className="metadata-value">{displayTitle}</span>
                    </div>

                    <div className="playlist-search-container">
                        <input
                            type="text"
                            placeholder="Search playlists..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="playlist-search-input"
                            autoFocus
                        />
                        <span className="search-icon">🔍</span>
                    </div>
                </div>

                <div className="playlist-modal-top-actions">
                    <button className="quick-action-btn" onClick={handleCreateNewPlaylist}>
                        <span className="btn-icon">✨</span>
                        <span>New Playlist</span>
                    </button>
                    <button className="quick-action-btn" onClick={handleCreateNewFolder}>
                        <span className="btn-icon">📁</span>
                        <span>New Folder</span>
                    </button>
                </div>

                <div className="playlist-modal-list custom-scrollbar">
                    {filteredPlaylists.length === 0 ? (
                        <div className="empty-results">
                            {searchQuery ? `No results for "${searchQuery}"` : "No playlists yet. Choose New Playlist to make your first one."}
                        </div>
                    ) : (
                        filteredPlaylists.map((playlist) => (
                            <button
                                key={playlist.id}
                                className={`playlist-modal-item ${loading === playlist.id ? 'loading' : ''}`}
                                onClick={() => handleAddToPlaylist(playlist.id)}
                                disabled={loading !== null}
                            >
                                <div className="playlist-modal-item-icon">
                                    <span className="icon-glow"></span>
                                    🎶
                                </div>
                                <div className="playlist-modal-item-info">
                                    <span className="playlist-modal-item-name">{playlist.name}</span>
                                    <div className="playlist-modal-item-meta">{playlist.trackIds.length} tracks</div>
                                </div>
                                {loading === playlist.id ? (
                                    <div className="loading-spinner-small"></div>
                                ) : (
                                    <div className="add-action-indicator">+</div>
                                )}
                            </button>
                        ))
                    )}
                </div>

                <div className="playlist-modal-footer">
                    <Button variant="ghost" onClick={onClose} className="w-full">
                        Cancel
                    </Button>
                </div>
            </div>

            <PromptModal
                isOpen={namingModal.isOpen}
                title={namingModal.title}
                placeholder={namingModal.type === "playlist" ? "Playlist name..." : "Folder name..."}
                confirmLabel="Create"
                onConfirm={handleNamingConfirm}
                onCancel={() => setNamingModal(prev => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
}
