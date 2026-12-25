"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import AuthGate from "../../components/auth/AuthGate";
import { useAuth } from "../../components/auth/AuthProvider";
import { useToast } from "../../components/ui/Toast";
import { useDiscoveryJournal } from "../../hooks/useDiscoveryJournal";
import { useUIStore } from "../../lib/uiStore";
import { saveTrackMetadataAuthenticated, saveTracksMetadata } from "../../lib/localLibrary";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { getDiscoveryAttribution } from "../../lib/discoveryAttribution";
import { usePlayer } from "../../lib/playerContext";
import {
    addedAgoLabel,
    catalogItemToLocalTrack,
    catalogItemToPlayableTrack,
    newFromDiscoveredItems,
    pendingItems,
    saveDeadlineLabel,
} from "../../lib/sonicRadarSummary";
import type { DiscoveryJournalItem, DiscoveryJournalNewReleaseItem, DiscoveryJournalPendingItem } from "../../lib/api";
import SonicRadarActionCard from "./SonicRadarActionCard";
import {
    followUpLabel,
    formatGroupLabel,
    hasJournalItems,
    journalItemToLocalTrack,
    trackCountLabel,
} from "./journal";

type CatalogActionItem = DiscoveryJournalPendingItem | DiscoveryJournalNewReleaseItem;

export default function SonicRadarPage() {
    const tCommon = useTranslations("Common");
    const tJournal = useTranslations("Journal");
    const say = useKnownText();
    const locale = useLocale();
    const { journal, isLoading, error, refetch } = useDiscoveryJournal();
    const router = useRouter();
    const { setTracksToAddToPlaylist } = useUIStore();
    const { token } = useAuth();
    const { addToast } = useToast();
    const { playQueue } = usePlayer();
    const [savingIds, setSavingIds] = useState<string[]>([]);
    const [savedIds, setSavedIds] = useState<string[]>([]);

    const addToPlaylist = async (items: DiscoveryJournalItem[]) => {
        const tracks = items.map(journalItemToLocalTrack);
        // Persist so the playlist can resolve the catalog tracks later.
        try {
            await saveTracksMetadata(tracks, "remote");
        } catch (err) {
            console.warn("[SonicRadar] Failed to save tracks to library:", err);
        }
        setTracksToAddToPlaylist(tracks);
    };

    // Saving adds the track to the library; for a played-through track that also makes it resonate.
    const saveCatalogItem = async (item: CatalogActionItem, savedMessage: string) => {
        if (!token) {
            addToast({ type: "info", title: tJournal("page.signInSave.title"), message: tJournal("page.signInSave.message") });
            return;
        }
        if (savingIds.includes(item.trackId)) return;
        setSavingIds((current) => [...current, item.trackId]);
        try {
            await saveTrackMetadataAuthenticated(catalogItemToLocalTrack(item), token);
            recordProductAnalyticsFromBrowser("library.saved", {
                subjectType: "track",
                subjectId: item.trackId,
                payload: { trackId: item.trackId, ...getDiscoveryAttribution(item.trackId) },
            });
            addToast({ type: "success", title: tJournal("page.saved"), message: savedMessage });
            setSavedIds((current) => [...current, item.trackId]);
            void refetch();
        } catch (err) {
            console.warn("[SonicRadar] Failed to save track:", err);
            addToast({ type: "error", title: tJournal("page.saveFailed"), message: tCommon("pleaseTryAgain") });
        } finally {
            setSavingIds((current) => current.filter((id) => id !== item.trackId));
        }
    };

    // Plays straight from the catalog; nothing is written to the library until the listener saves.
    const playCatalogItem = async (item: CatalogActionItem) => {
        try {
            await playQueue([catalogItemToPlayableTrack(item)], 0);
        } catch (err) {
            console.warn("[SonicRadar] Failed to play track:", err);
            addToast({ type: "error", title: tJournal("page.playFailed"), message: tCommon("pleaseTryAgain") });
        }
    };

    const cardActions = (item: CatalogActionItem, savedMessage: string) => ({
        saving: savingIds.includes(item.trackId),
        onOpen: () => router.push(`/release/${item.releaseId}`),
        onPlay: () => void playCatalogItem(item),
        onSave: () => void saveCatalogItem(item, savedMessage),
    });

    const hasItems = hasJournalItems(journal);
    const visiblePending = pendingItems(journal).filter((item) => !savedIds.includes(item.trackId));
    const hasPending = visiblePending.length > 0;
    const visibleNew = newFromDiscoveredItems(journal).filter((item) => !savedIds.includes(item.trackId));
    const hasNew = visibleNew.length > 0;
    const headline = journal?.headline;

    return (
        <AuthGate title={tJournal("page.signIn")}>
            <main className="sonic-radar-page">
                {/* Hero Section */}
                <section className="sonic-radar-hero">
                    <div className="sonic-radar-hero-bg" />
                    <div className="sonic-radar-hero-content">
                        <div className="sonic-radar-icon">
                            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="2" />
                                <path d="M16.24 7.76a6 6 0 0 1 0 8.49" />
                                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                                <path d="M7.76 16.24a6 6 0 0 1 0-8.49" />
                                <path d="M4.93 19.07a10 10 0 0 1 0-14.14" />
                            </svg>
                        </div>
                        <h1 className="sonic-radar-title">
                            <span className="text-gradient">{tJournal("page.title")}</span>
                        </h1>
                        <p className="sonic-radar-subtitle">
                            {tJournal("page.lead")}
                        </p>
                        {!isLoading && headline && hasItems && (
                            <div className="sonic-radar-stats">
                                <div className="sonic-radar-stat">
                                    <span className="sonic-radar-stat-value">{headline.resonantDiscoveriesThisWeek}</span>
                                    <span className="sonic-radar-stat-label">
                                        {tJournal("page.discoveries", { resonantDiscoveriesThisWeek: headline.resonantDiscoveriesThisWeek })}
                                    </span>
                                </div>
                                <div className="sonic-radar-stat-divider" />
                                <div className="sonic-radar-stat">
                                    <span className="sonic-radar-stat-value">{headline.newArtistsThisWeek}</span>
                                    <span className="sonic-radar-stat-label">
                                        {tJournal("page.newArtists", { newArtistsThisWeek: headline.newArtistsThisWeek })}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </section>

                {/* New from artists you discovered: recent releases from artists that already resonated */}
                {journal && hasNew && (
                    <section className="sonic-radar-pending" aria-labelledby="sonic-radar-new-title">
                        <div className="sonic-radar-pending-header">
                            <h2 id="sonic-radar-new-title">{tJournal("page.fromDiscovered")}</h2>
                            <p>{tJournal("page.fromDiscoveredHint")}</p>
                        </div>
                        <div className="sonic-radar-grid">
                            {visibleNew.map((item) => (
                                <SonicRadarActionCard
                                    key={item.trackId}
                                    title={item.title}
                                    artistName={item.artistName}
                                    artworkUrl={item.artworkUrl}
                                    badges={[{ label: addedAgoLabel(item.addedAt) }, { label: item.reason.text }]}
                                    {...cardActions(item, tJournal("page.inLibrary", { title: item.title }))}
                                />
                            ))}
                        </div>
                    </section>
                )}

                {/* Almost there: played through, one save from resonating */}
                {journal && hasPending && (
                    <section className="sonic-radar-pending" aria-labelledby="sonic-radar-pending-title">
                        <div className="sonic-radar-pending-header">
                            <h2 id="sonic-radar-pending-title">{tJournal("page.almost")}</h2>
                            <p>{tJournal("page.almostHint")}</p>
                        </div>
                        <div className="sonic-radar-grid">
                            {visiblePending.map((item) => (
                                <SonicRadarActionCard
                                    key={item.trackId}
                                    title={item.title}
                                    artistName={item.artistName}
                                    artworkUrl={item.artworkUrl}
                                    badges={[
                                        ...(item.discovery ? [{ label: tJournal("page.newToYou"), tone: "confirmed" as const }] : []),
                                        { label: saveDeadlineLabel(item.followUpBy) },
                                    ]}
                                    {...cardActions(item, tJournal("page.inLibraryAndRadar", { title: item.title }))}
                                />
                            ))}
                        </div>
                    </section>
                )}

                {/* Content */}
                {isLoading && !journal ? (
                    <section className="sonic-radar-loading">
                        <div className="sonic-radar-shimmer-grid">
                            {Array.from({ length: 8 }).map((_, i) => (
                                <div key={i} className="sonic-radar-shimmer-card" />
                            ))}
                        </div>
                    </section>
                ) : error && !journal ? (
                    <section className="sonic-radar-empty">
                        <h2>{tJournal("page.loadFailed")}</h2>
                        <p>{say(error)}</p>
                        <button type="button" className="ui-btn ui-btn-primary" onClick={() => void refetch()}>
                            {tCommon("tryAgain")}
                        </button>
                    </section>
                ) : !hasItems ? (
                    <section className="sonic-radar-empty">
                        <div className="sonic-radar-empty-icon">📡</div>
                        <h2>{tJournal("page.quiet")}</h2>
                        <p>
                            {hasPending
                                ? tJournal("page.quietSave")
                                : tJournal("page.quietNone")}
                        </p>
                        <Link href={AI_DJ_HREF} className="ui-btn ui-btn-primary">
                            {tJournal("page.start")}
                        </Link>
                    </section>
                ) : (
                    <div className="sonic-radar-feed">
                        {journal?.groups.map((group) => (
                            <section key={group.key} className="sonic-radar-group">
                                <div className="sonic-radar-group-header">
                                    <span className="sonic-radar-group-date">{formatGroupLabel(group, tJournal, undefined, locale)}</span>
                                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                        <button
                                            className="sonic-radar-add-playlist-btn"
                                            title={tJournal("page.addGroup")}
                                            onClick={() => void addToPlaylist(group.items)}
                                        >
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5" />
                                                <path d="M18 2h4v4" />
                                                <path d="M15 9l7-7" />
                                            </svg>
                                            {tJournal("page.addToPlaylist")}
                                        </button>
                                        <span className="sonic-radar-group-count">{trackCountLabel(group.items.length, tJournal)}</span>
                                    </div>
                                </div>
                                <div className="sonic-radar-grid">
                                    {group.items.map((item) => (
                                        <div
                                            key={item.trackId}
                                            className="sonic-radar-card"
                                            draggable
                                            onDragStart={(e) => {
                                                const payload = JSON.stringify({
                                                    type: "track",
                                                    id: item.trackId,
                                                    title: item.title,
                                                    artist: item.artistName,
                                                });
                                                e.dataTransfer.setData("application/json", payload);
                                                e.dataTransfer.setData("text/plain", payload);
                                                e.dataTransfer.effectAllowed = "copy";
                                            }}
                                            onClick={() => router.push(`/release/${item.releaseId}`)}
                                            style={{ cursor: "pointer" }}
                                        >
                                            <div className="sonic-radar-card-art">
                                                {item.artworkUrl ? (
                                                    /* eslint-disable-next-line @next/next/no-img-element */
                                                    <img src={item.artworkUrl} alt={item.title} loading="lazy" />
                                                ) : (
                                                    <div className="sonic-radar-card-art-placeholder">
                                                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                                                            <path d="M9 18V5l12-2v13" />
                                                            <circle cx="6" cy="18" r="3" />
                                                            <circle cx="18" cy="16" r="3" />
                                                        </svg>
                                                    </div>
                                                )}
                                                <div className="sonic-radar-card-overlay">
                                                    <div className="sonic-radar-play-icon">
                                                        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                                                            <polygon points="5 3 19 12 5 21 5 3" />
                                                        </svg>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="sonic-radar-card-info">
                                                <span className="sonic-radar-card-title">{item.title}</span>
                                                <span className="sonic-radar-card-artist">{item.artistName}</span>
                                                <div className="sonic-radar-stems">
                                                    {item.discovery && (
                                                        <span className="sonic-radar-stem-badge sonic-radar-stem-badge--confirmed">
                                                            {tJournal("page.newToYou")}
                                                        </span>
                                                    )}
                                                    <span className="sonic-radar-stem-badge">{followUpLabel(item.followUp, tJournal)}</span>
                                                    <span className="sonic-radar-stem-badge" title={tJournal("page.why")}>
                                                        {item.reason.text}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="sonic-radar-card-footer">
                                                {item.nextAction ? (
                                                    <Link
                                                        href={item.nextAction.href}
                                                        className="sonic-radar-add-playlist-btn"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        {item.nextAction.label}
                                                    </Link>
                                                ) : (
                                                    <span />
                                                )}
                                                <button
                                                    className="sonic-radar-card-add-btn"
                                                    title={tJournal("page.addToPlaylistTitle")}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        void addToPlaylist([item]);
                                                    }}
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                )}
            </main>
        </AuthGate>
    );
}
