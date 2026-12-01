"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../auth/AuthProvider";
import { usePlayer } from "../../lib/playerContext";
import { useQueueActions } from "../../lib/useQueueActions";
import { useToast } from "../ui/Toast";
import { ContextMenu, type ContextMenuItem } from "../ui/ContextMenu";
import { AddToQueueIcon, PlayNextIcon, RemoveIcon } from "../ui/MenuIcons";
import { PlaylistCoverThumb, publicPlaylistCoverUrls } from "../catalog/CatalogPlaylistCard";
import { API_BASE, listSavedPlaylistsAPI, removeSavedPlaylistAPI, type SavedPlaylistView } from "../../lib/api";
import { publicPlaylistTrackToLocal } from "../../lib/publicPlaylistTracks";
import { queueableTracks } from "../library/trackAvailability";
import { offerQueueDrag } from "../../lib/queueDrag";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { notifySavedPlaylistsChanged, subscribeSavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import type { QueueFeedbackMode } from "../../lib/queueFeedback";

/**
 * Playlists the listener saved from other people, listed under their own in
 * the Playlists panel. They play, queue and drag into the queue like any
 * playlist, but they are not drop targets: tracks can only be added to a
 * playlist you own.
 */
export function SavedPlaylistsSection({ isOpen }: { isOpen: boolean }) {
    const { token, sessionChecked } = useAuth();
    const { playQueue, currentTrack } = usePlayer();
    const queueActions = useQueueActions();
    const { addToast } = useToast();
    const router = useRouter();
    const [saved, setSaved] = useState<SavedPlaylistView[]>([]);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

    const load = useCallback(async () => {
        if (!token) {
            setSaved([]);
            return;
        }
        try {
            setSaved(await listSavedPlaylistsAPI(token));
        } catch {
            // Keep what is shown; the next open or change retries.
        }
    }, [token]);

    useEffect(() => {
        if (!isOpen || !sessionChecked) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        return subscribeSavedPlaylistsChanged(() => void load());
    }, [isOpen, load, sessionChecked]);

    if (saved.length === 0) return null;

    const playableOf = (s: SavedPlaylistView) => queueableTracks(s.tracks).map(publicPlaylistTrackToLocal);

    const play = (s: SavedPlaylistView, trackId?: string) => {
        const tracks = playableOf(s);
        if (tracks.length === 0) {
            addToast({ type: "warning", title: "Nothing to play", message: "None of this playlist's tracks can be played right now." });
            return;
        }
        const index = trackId ? Math.max(0, tracks.findIndex((t) => t.id === trackId)) : 0;
        void playQueue(tracks, index, { playlistId: s.id, publicPlaylist: true, sourceTrackIds: s.tracks.map((t) => t.id) });
        if (!trackId) {
            recordProductAnalyticsFromBrowser("playlist.played", {
                source: "global_playlist_panel_saved",
                subjectType: "playlist",
                subjectId: s.id,
                payload: { playlistId: s.id, trackCount: s.trackCount, playableTrackCount: tracks.length },
            });
        }
    };

    const queue = (s: SavedPlaylistView, mode: QueueFeedbackMode) => {
        const tracks = playableOf(s);
        if (tracks.length === 0) {
            addToast({ type: "warning", title: "Nothing to queue", message: "None of this playlist's tracks can be played right now." });
            return;
        }
        queueActions.queue(tracks, mode);
    };

    const open = (s: SavedPlaylistView) => router.push(`/library?tab=playlists&saved=${encodeURIComponent(s.id)}`);

    const remove = async (s: SavedPlaylistView) => {
        if (!token) return;
        try {
            await removeSavedPlaylistAPI(s.savedPlaylistId, token);
            setSaved((prev) => prev.filter((p) => p.savedPlaylistId !== s.savedPlaylistId));
            notifySavedPlaylistsChanged();
            addToast({ type: "success", title: "Removed", message: `“${s.name}” is no longer in your library.` });
        } catch {
            addToast({ type: "error", title: "Couldn't remove", message: "Please try again." });
        }
    };

    const toggle = (id: string) =>
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const showMenu = (e: React.MouseEvent, s: SavedPlaylistView) => {
        e.preventDefault();
        e.stopPropagation();
        const removeItem: ContextMenuItem = {
            label: "Remove from library",
            icon: <RemoveIcon />,
            variant: "destructive",
            onClick: () => void remove(s),
        };
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: s.available
                ? [
                    { label: "Play Next", icon: <PlayNextIcon />, onClick: () => queue(s, "next") },
                    { label: "Add to Queue", icon: <AddToQueueIcon />, onClick: () => queue(s, "queue") },
                    { label: "Open playlist", onClick: () => open(s) },
                    { separator: true, label: "", onClick: () => { } },
                    removeItem,
                ]
                : [removeItem],
        });
    };

    return (
        <section className="gpp-section" aria-labelledby="gpp-saved-heading">
            <h4 id="gpp-saved-heading" className="gpp-section-title">
                Saved from others
            </h4>
            <div className="gpp-list">
                {saved.map((s) => {
                    const isExpanded = s.available && expanded.has(s.id);
                    const owner = s.ownerDisplayName?.trim();
                    return (
                        <div key={s.savedPlaylistId} className="gpp-playlist-group">
                            <div
                                className={`gpp-item gpp-item--saved ${isExpanded ? "expanded" : ""} ${s.available ? "" : "is-unavailable"}`}
                                role="button"
                                tabIndex={0}
                                aria-expanded={s.available ? isExpanded : undefined}
                                title={s.available
                                    ? `Saved from ${owner ?? "another listener"}. Only its owner can add tracks.`
                                    : "This playlist is no longer available"}
                                onClick={() => s.available && toggle(s.id)}
                                onKeyDown={(e) => {
                                    if ((e.key === "Enter" || e.key === " ") && s.available) {
                                        e.preventDefault();
                                        toggle(s.id);
                                    }
                                }}
                                draggable={s.available}
                                onDragStart={(e) => {
                                    e.dataTransfer.setData("text/plain", s.name);
                                    e.dataTransfer.effectAllowed = "copy";
                                    offerQueueDrag(e.dataTransfer, { title: s.name, resolve: () => playableOf(s) });
                                }}
                                onContextMenu={(e) => showMenu(e, s)}
                            >
                                <span className={`gpp-chevron ${isExpanded ? "rotated" : ""}`}>
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="9 18 15 12 9 6" />
                                    </svg>
                                </span>
                                <span className="gpp-cover">
                                    <PlaylistCoverThumb name={s.name} covers={s.available ? publicPlaylistCoverUrls(s.tracks) : []} />
                                </span>
                                <span className="gpp-name-block">
                                    <span className="gpp-name">{s.name}</span>
                                    <span className="gpp-meta">
                                        {savedPlaylistMeta(s)}
                                    </span>
                                </span>
                                {s.available && (
                                    <div className="gpp-item-actions">
                                        <button
                                            type="button"
                                            className="gpp-play-btn"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                play(s);
                                            }}
                                            aria-label={`Play ${s.name}`}
                                            title="Play playlist"
                                        >
                                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                                                <polygon points="5 3 19 12 5 21 5 3"></polygon>
                                            </svg>
                                        </button>
                                    </div>
                                )}
                            </div>

                            {isExpanded && (
                                <div className="gpp-tracks-list">
                                    {s.tracks.length === 0 ? (
                                        <div className="gpp-track-item empty">Empty</div>
                                    ) : (
                                        s.tracks.map((track, idx) => {
                                            const cover = track.artworkPath ? `${API_BASE}${track.artworkPath}` : null;
                                            return (
                                                <div
                                                    key={`${track.id}-${idx}`}
                                                    className={`gpp-track-item gpp-track-item--saved ${currentTrack?.id === track.id ? "playing" : ""} ${track.playable ? "" : "is-unavailable"}`}
                                                    draggable={track.playable}
                                                    onClick={() => track.playable && play(s, track.id)}
                                                    onContextMenu={(e) => {
                                                        if (!track.playable) return;
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        setContextMenu({
                                                            x: e.clientX,
                                                            y: e.clientY,
                                                            items: queueActions.contextMenuItems(publicPlaylistTrackToLocal(track)),
                                                        });
                                                    }}
                                                    onDragStart={(e) => {
                                                        e.stopPropagation();
                                                        e.dataTransfer.setData("text/plain", track.title);
                                                        e.dataTransfer.effectAllowed = "copy";
                                                        offerQueueDrag(e.dataTransfer, { title: track.title, resolve: () => [publicPlaylistTrackToLocal(track)] });
                                                    }}
                                                    title={track.playable ? undefined : "Can't be played right now"}
                                                >
                                                    <TrackCover url={cover} />
                                                    <div className="gpp-track-info">
                                                        <span className="gpp-track-name">{track.title}</span>
                                                        <span className="gpp-track-artist">{track.artist || "Unknown Artist"}</span>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {contextMenu && (
                <ContextMenu x={contextMenu.x} y={contextMenu.y} items={contextMenu.items} onClose={() => setContextMenu(null)} />
            )}
        </section>
    );
}

/** The line under a saved playlist's name: whose it is and how long. */
export function savedPlaylistMeta(s: Pick<SavedPlaylistView, "available" | "ownerDisplayName" | "trackCount">): string {
    if (!s.available) return "Unavailable";
    const owner = s.ownerDisplayName?.trim();
    const count = s.trackCount === 1 ? "1 track" : `${s.trackCount} tracks`;
    return `${owner ? `by ${owner}` : "Public playlist"} · ${count}`;
}

/** A track's small cover in the Playlists panel, or a note glyph without one. */
export function TrackCover({ url }: { url: string | null | undefined }) {
    if (url) {
        return (
            <span
                className="gpp-track-cover"
                aria-hidden
                style={{ "--cover": `url(${JSON.stringify(url)})` } as CSSProperties}
            />
        );
    }
    return (
        <span className="gpp-track-cover gpp-track-cover--empty" aria-hidden>
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18V5l12-2v13"></path>
                <circle cx="6" cy="18" r="3"></circle>
                <circle cx="18" cy="16" r="3"></circle>
            </svg>
        </span>
    );
}
