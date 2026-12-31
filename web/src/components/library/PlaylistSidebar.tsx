"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
    Playlist,
    PlaylistFolder,
    listPlaylists,
    listFolders,
    addTrackToPlaylist,
    addTracksByCriteria,
    createFolder,
    createPlaylist,
    renameFolder,
    deleteFolder,
    renamePlaylist,
    deletePlaylist,
    isReadOnlyPlaylist,
} from "../../lib/playlistStore";
import { useToast } from "../ui/Toast";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import { PromptModal } from "../ui/PromptModal";

interface PlaylistSidebarProps {
    onSelectPlaylist: (playlist: Playlist) => void;
    activePlaylistId?: string;
}

export function PlaylistSidebar({
    onSelectPlaylist,
    activePlaylistId,
}: PlaylistSidebarProps) {
    const t = useTranslations("Playlists");
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [folders, setFolders] = useState<PlaylistFolder[]>([]);
    const [dragOverId, setDragOverId] = useState<string | null>(null);
    const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
    const [namingState, setNamingState] = useState<{
        isOpen: boolean;
        title: string;
        type: "folder" | "playlist" | "rename-folder" | "rename-playlist";
        id?: string;
        initialValue?: string;
    }>({ isOpen: false, title: "", type: "folder" });
    const { addToast } = useToast();

    const loadData = async () => {
        const [allP, allF] = await Promise.all([
            listPlaylists(),
            listFolders()
        ]);
        setPlaylists(allP);
        setFolders(allF);
    };

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadData();
        // Paused while the tab is hidden, reloaded once on return (#2436).
        return registerVisibleInterval(() => void loadData(), 3000);
    }, []);

    const toggleFolder = (folderId: string) => {
        setExpandedFolders(prev => {
            const next = new Set(prev);
            if (next.has(folderId)) next.delete(folderId);
            else next.add(folderId);
            return next;
        });
    };

    const handleCreateFolder = () => {
        setNamingState({ isOpen: true, title: t("newFolder"), type: "folder" });
    };

    const handleCreatePlaylist = () => {
        setNamingState({ isOpen: true, title: t("newPlaylist"), type: "playlist" });
    };

    const handleNamingConfirm = async (name: string) => {
        if (!name.trim()) return;
        const currentType = namingState.type;
        setNamingState(prev => ({ ...prev, isOpen: false }));

        try {
            if (currentType === "folder") {
                await createFolder(name);
                addToast({ type: "success", title: t("folderCreated"), message: t("folderCreatedBody", { name }) });
            } else if (currentType === "playlist") {
                await createPlaylist(name);
                addToast({ type: "success", title: t("created"), message: t("createdBody", { name }) });
            } else if (currentType === "rename-folder" && namingState.id) {
                await renameFolder(namingState.id, name);
                addToast({ type: "success", title: t("folderRenamed"), message: t("folderRenamedBody", { name }) });
            } else if (currentType === "rename-playlist" && namingState.id) {
                await renamePlaylist(namingState.id, name);
                addToast({ type: "success", title: t("renamed"), message: t("renamedBody", { name }) });
            }
            await loadData();
        } catch (error) {
            console.error("Action failed:", error);
            addToast({ type: "error", title: t("error"), message: t("actionFailed") });
        }
    };

    const handleRenameFolder = (e: React.MouseEvent, folderId: string, currentName: string) => {
        e.stopPropagation();
        setNamingState({
            isOpen: true,
            title: t("renameFolder"),
            type: "rename-folder",
            id: folderId,
            initialValue: currentName
        });
    };

    const handleDeleteFolder = async (e: React.MouseEvent, folderId: string, name: string) => {
        e.stopPropagation();
        if (confirm(t("deleteFolder", { name }))) {
            await deleteFolder(folderId, true);
            await loadData();
        }
    };

    const handleRenamePlaylist = (e: React.MouseEvent, p: Playlist) => {
        e.stopPropagation();
        setNamingState({
            isOpen: true,
            title: t("renamePlaylist"),
            type: "rename-playlist",
            id: p.id,
            initialValue: p.name
        });
    };

    const handleDeletePlaylist = async (e: React.MouseEvent, p: Playlist) => {
        e.stopPropagation();
        if (confirm(t("deletePlaylist", { name: p.name }))) {
            await deletePlaylist(p.id);
            await loadData();
        }
    };

    const handleDrop = async (e: React.DragEvent, playlistId: string) => {
        e.preventDefault();
        setDragOverId(null);

        try {
            const data = JSON.parse(e.dataTransfer.getData("application/json"));
            let result = null;

            if (data.type === "track") {
                result = await addTrackToPlaylist(playlistId, data.id);
            } else if (data.type === "album") {
                result = await addTracksByCriteria(playlistId, { album: data.name, artist: data.artist });
            } else if (data.type === "artist") {
                result = await addTracksByCriteria(playlistId, { artist: data.name });
            }

            if (result) {
                addToast({
                    type: "success",
                    title: t("tracksAdded"),
                    message: t("tracksAddedBody", { name: result.name }),
                });
                await loadData();
            }
        } catch (err) {
            console.error("Drop failed", err);
        }
    };

    return (
        <div className="playlist-sidebar">
            <div className="sidebar-header">
                <h3 className="sidebar-title">{t("yours")}</h3>
                <div className="sidebar-header-actions">
                    <button className="sidebar-action-btn" onClick={handleCreatePlaylist} title={t("newPlaylist")}>
                        🎶+
                    </button>
                    <button className="sidebar-action-btn" onClick={handleCreateFolder} title={t("newFolder")}>
                        📁+
                    </button>
                </div>
            </div>
            <div className="sidebar-list custom-scrollbar">
                {playlists.length === 0 && folders.length === 0 ? (
                    <div className="sidebar-empty">{t("none")}</div>
                ) : (
                    <>
                        {/* Folders */}
                        {folders.map(folder => {
                            const isExpanded = expandedFolders.has(folder.id);
                            const folderPlaylists = playlists.filter(p => p.folderId === folder.id);

                            return (
                                <div key={folder.id} className="sidebar-folder-group">
                                    <div
                                        className={`sidebar-item sidebar-folder ${isExpanded ? "expanded" : ""}`}
                                        style={{ userSelect: "none" }}
                                        onClick={() => toggleFolder(folder.id)}
                                    >
                                        <span className="sidebar-item-icon">{isExpanded ? "📂" : "📁"}</span>
                                        <span className="sidebar-item-name">{folder.name}</span>
                                        <div className="sidebar-item-actions ml-auto">
                                            <button onClick={(e) => handleRenameFolder(e, folder.id, folder.name)} title={t("rename")}>✏️</button>
                                            <button onClick={(e) => handleDeleteFolder(e, folder.id, folder.name)} title={t("delete")}>🗑️</button>
                                        </div>
                                        <span className="sidebar-item-count">{folderPlaylists.length}</span>
                                    </div>

                                    {isExpanded && (
                                        <div className="sidebar-nested">
                                            {folderPlaylists.map(p => (
                                                <div
                                                    key={p.id}
                                                    className={`sidebar-item sidebar-nested-item ${activePlaylistId === p.id ? "active" : ""} ${dragOverId === p.id ? "drag-over" : ""}`}
                                                    style={{ userSelect: "none" }}
                                                    onClick={() => onSelectPlaylist(p)}
                                                    onDragOver={(e) => {
                                                        e.preventDefault();
                                                        e.dataTransfer.dropEffect = "copy";
                                                        setDragOverId(p.id);
                                                    }}
                                                    onDragLeave={() => setDragOverId(null)}
                                                    onDrop={(e) => handleDrop(e, p.id)}
                                                >
                                                    <span className="sidebar-item-icon">🎶</span>
                                                    <span className="sidebar-item-name">{p.name}</span>
                                                    <div className="sidebar-item-actions ml-auto">
                                                        {!isReadOnlyPlaylist(p) && <button onClick={(e) => handleRenamePlaylist(e, p)} title={t("rename")}>✏️</button>}
                                                        <button onClick={(e) => handleDeletePlaylist(e, p)} title={t("delete")}>🗑️</button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}

                        {/* Root Playlists */}
                        {playlists.filter(p => !p.folderId).map((p) => (
                            <div
                                key={p.id}
                                className={`sidebar-item ${activePlaylistId === p.id ? "active" : ""} ${dragOverId === p.id ? "drag-over" : ""}`}
                                style={{ userSelect: "none" }}
                                onClick={() => onSelectPlaylist(p)}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = "copy";
                                    setDragOverId(p.id);
                                }}
                                onDragLeave={() => setDragOverId(null)}
                                onDrop={(e) => handleDrop(e, p.id)}
                            >
                                <span className="sidebar-item-icon">🎶</span>
                                <span className="sidebar-item-name">{p.name}</span>
                                <div className="sidebar-item-actions ml-auto">
                                    {!isReadOnlyPlaylist(p) && <button onClick={(e) => handleRenamePlaylist(e, p)} title={t("rename")}>✏️</button>}
                                    <button onClick={(e) => handleDeletePlaylist(e, p)} title={t("delete")}>🗑️</button>
                                </div>
                            </div>
                        ))}
                    </>
                )}
            </div>

            <PromptModal
                isOpen={namingState.isOpen}
                title={namingState.title}
                initialValue={namingState.initialValue}
                placeholder={t("enterName")}
                onConfirm={handleNamingConfirm}
                onCancel={() => setNamingState(prev => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
}
