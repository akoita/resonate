"use client";

import { useEffect, useState, useMemo } from "react";
import { useTranslations } from "next-intl";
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
import { PromptModal } from "../ui/PromptModal";

interface AddToPlaylistModalProps {
    tracks: LocalTrack[] | null;
    onClose: () => void;
}

export function AddToPlaylistModal({ tracks, onClose }: AddToPlaylistModalProps) {
    const tAddToPlaylist = useTranslations("AddToPlaylist");
    const tLibraryPage = useTranslations("LibraryPage");
    const tLabels = useTranslations("Labels");
    const tCommon = useTranslations("Common");
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [loading, setLoading] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [namingModal, setNamingModal] = useState<{
        isOpen: boolean;
        title: string;
        type: "playlist" | "folder";
    }>({ isOpen: false, title: "", type: "playlist" });
    const { addToast } = useToast();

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
                        title: tAddToPlaylist("already"),
                        message: tracks.length === 1
                            ? tAddToPlaylist("alreadyOne", { title: tracks[0].title, name: playlist.name })
                            : tAddToPlaylist("alreadyMany", { name: playlist.name }),
                    }
                    : {
                        type: "success",
                        title: tAddToPlaylist("added"),
                        message: tAddToPlaylist("addedBody", { added, name: playlist.name, skipped }),
                    });
                onClose();
            } else {
                addToast({ type: "error", title: tAddToPlaylist("error"), message: tAddToPlaylist("notFound") });
            }
        } catch (error) {
            console.error("Failed to add to playlist:", error);
            addToast({ type: "error", title: tAddToPlaylist("error"), message: tAddToPlaylist("addFailed") });
        } finally {
            setLoading(null);
        }
    };

    const handleCreateNewPlaylist = () => {
        setNamingModal({ isOpen: true, title: tAddToPlaylist("newPlaylist"), type: "playlist" });
    };

    const handleCreateNewFolder = () => {
        setNamingModal({ isOpen: true, title: tAddToPlaylist("newFolder"), type: "folder" });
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
                    title: tAddToPlaylist("created"),
                    message: tAddToPlaylist("createdBody", { count: tracks.length, name }),
                });
                onClose();
            } catch (error) {
                console.error("Failed to create playlist:", error);
                addToast({ type: "error", title: tAddToPlaylist("error"), message: tAddToPlaylist("createFailed") });
            }
        } else {
            try {
                await createFolder(name);
                addToast({ type: "success", title: tAddToPlaylist("folderCreated"), message: tAddToPlaylist("folderCreatedBody", { name }) });
                void listPlaylists().then(setPlaylists);
            } catch (error) {
                console.error("Failed to create folder:", error);
                addToast({ type: "error", title: tAddToPlaylist("error"), message: tAddToPlaylist("folderFailed") });
            }
        }
    };

    if (!tracks || tracks.length === 0) return null;

    const displayTitle = tracks.length === 1 ? tracks[0].title : `${tracks.length} tracks`;

    return (
        <div className="playlist-modal-overlay" onClick={onClose}>
            <div className="playlist-modal redesigned" onClick={(e) => e.stopPropagation()}>
                <div className="playlist-modal-header">
                    <h3>{tAddToPlaylist("title")}</h3>
                    <div className="header-metadata">
                        <span className="metadata-label">{tAddToPlaylist("adding")}</span>
                        <span className="metadata-value">{displayTitle}</span>
                    </div>

                    <div className="playlist-search-container">
                        <input
                            type="text"
                            placeholder={tAddToPlaylist("search")}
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
                        <span>{tAddToPlaylist("newPlaylist")}</span>
                    </button>
                    <button className="quick-action-btn" onClick={handleCreateNewFolder}>
                        <span className="btn-icon">📁</span>
                        <span>{tAddToPlaylist("newFolder")}</span>
                    </button>
                </div>

                <div className="playlist-modal-list custom-scrollbar">
                    {filteredPlaylists.length === 0 ? (
                        <div className="empty-results">
                            {searchQuery ? tLibraryPage("noResults", { searchQuery }) : tAddToPlaylist("none")}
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
                                    <div className="playlist-modal-item-meta">{tLabels("count.tracks", { count: playlist.trackIds.length })}</div>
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
                        {tCommon("cancel")}
                    </Button>
                </div>
            </div>

            <PromptModal
                isOpen={namingModal.isOpen}
                title={namingModal.title}
                placeholder={namingModal.type === "playlist" ? tAddToPlaylist("playlistName") : tAddToPlaylist("folderName")}
                onConfirm={handleNamingConfirm}
                onCancel={() => setNamingModal(prev => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
}
