"use client";

import { Suspense, useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import AuthGate from "../../components/auth/AuthGate";
import { useSearchParams, useRouter } from "next/navigation";
import {
    listTracks,
    deleteTrack,
    deleteTracks,
    getArtworkUrl,
    saveTracksMetadata,
    isLocalFileTrack,
    isOnOtherDevice,
    LocalTrack,
} from "../../lib/localLibrary";
import { getMyGenerations, getGenerationAnalytics, type GenerationListItem, type GenerationAnalytics, API_BASE } from "../../lib/api";

/** Resolve a potentially-relative backend path to a full URL */
function resolveUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (path.startsWith("http")) return path;
  return `${API_BASE}${path}`;
}

import { useAuth } from "../../components/auth/AuthProvider";
import { useZeroDev } from "../../components/auth/ZeroDevProviderClient";
import { type Address } from "viem"; // eslint-disable-line @typescript-eslint/no-unused-vars
import {
    Playlist,
    listPlaylists,
    getPlaylist,
    // removeTrackFromPlaylist,
    // reorderTracks,
    // renamePlaylist,
} from "../../lib/playlistStore";
import { formatDuration } from "../../lib/metadataExtractor";
import {
    isOwnFileTrack,
    LIBRARY_ORIGIN_FILTERS,
    matchesLibraryOriginFilter,
    type LibraryOriginFilter,
} from "../../lib/trackIdentity";
import { useToast } from "../../components/ui/Toast";
import { PunchlineInventory } from "../../components/punchline/PunchlineInventory";
import { listMyPunchlineCollectibles, listMyPunchlineUnlocks, type PunchlineCollectibleItem, type PunchlineUnlockGrantItem } from "../../lib/api";
import {
    TrackUnavailableNote,
    isPlayableEntry,
    queueableTracks,
    resolveAvailability,
} from "../../components/library/trackAvailability";
import { useAutoScan } from "../../lib/useAutoScan";
import { getSettings as getLibrarySettings, updateSettings as updateLibrarySettings } from "../../lib/librarySettings";
import { groupByArtist, groupByAlbum } from "../../lib/libraryGrouping";
import { artistPictureKey, useArtistPictures } from "../../lib/libraryArtists";
import { usePlayer } from "../../lib/playerContext";
import { useQueueActions } from "../../lib/useQueueActions";
import { QueueActionsButton } from "../../components/player/QueueActionsButton";
import { usePlayNow } from "../../components/player/QueueDropLanes";
import { offerQueueDrag } from "../../lib/queueDrag";
import { useUIStore } from "../../lib/uiStore";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { useProductSurfaces } from "../../hooks/useProductSurfaces";
import { RemixCta } from "../../components/remix/RemixCta";
import {
    fetchOwnedCollectionStems,
    groupRemixReadyStemsBySourceTrack,
    isRemixReadyTier,
    isStemLicenseTier,
    matchesStemLicenseFilter,
    STEM_LICENSE_FILTERS,
    STEM_LICENSE_LABELS,
    type StemHolding,
    type StemLicenseFilter,
} from "../../lib/ownedStems";
import { PlaylistTab } from "../../components/library/PlaylistTab";
import { EditLocalDetailsDialog, FileLocationDialog, type EditMode } from "../../components/library/LocalFileDialogs";
import { sortByAlbumPosition } from "../../lib/albumTrackOrder";
import { AlsoOnResonate } from "../../components/library/AlsoOnResonate";
import { AddMusicDialog, OwnFileBadge, PersonalUploadsPanel, usePersonalUploads } from "../../components/library/OwnMusic";
import { canKeepOnThisDeviceOnly, canPutOnline, hasFileToLocate, refreshPersonalUploads, removeOnlineCopies } from "../../lib/personalUploads";
import { subscribeLibraryTracksChanged } from "../../lib/libraryTracksEvents";
import { isReplacedByArtistVersion, withoutReplacedFiles } from "../../lib/catalogSwaps";
import { subscribeAccountChangedElsewhere } from "../../lib/accountChanges";
import { OtherDeviceFilesNotice } from "../../components/library/OtherDeviceFilesNotice";
import { summarizeOtherDeviceFolders } from "../../lib/otherDeviceFolders";
import { PlaylistDetail } from "../../components/library/PlaylistDetail";
import { PublicPlaylistView } from "../../components/library/PublicPlaylistView";
import { ContextMenu, ContextMenuItem } from "../../components/ui/ContextMenu";
import { TrackActionMenu } from "../../components/ui/TrackActionMenu";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ReleaseHeldDeliveryDialog } from "../../components/consent/ReleaseHeldDeliveryDialog";
import { formatHoldDate } from "../../components/consent/deliveryConsent";
import { MarqueeText } from "../../components/ui/MarqueeText";
import { FeatureTip } from "../../components/ui/FeatureTip";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
    libraryAlbumHref,
    libraryAlbumsHref,
    libraryArtistHref,
    libraryArtistsHref,
    publicReleaseHref,
    sharedLibraryReleaseId,
} from "../../lib/artistRoutes";
import { AddToPlaylistIcon, DeleteIcon, DownloadIcon, DeviceOnlyIcon, DevicesIcon, InfoIcon, PlayIcon, StemsIcon } from "../../components/ui/MenuIcons";
import { CollectionPlayButton } from "../../components/player/CollectionPlayButton";
import { stemFileExtension } from "../../lib/stemSource";
import { FULLY_AI_GENERATED } from "../../lib/fullyAiNotForSale";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";
import { activeLocale } from "../../i18n/format";

type ViewTab = "tracks" | "artists" | "albums" | "playlists" | "stems" | "ai_creations" | "moments";

function getRelativeTime(dateStr: string, tLabels: Translator<"Labels">): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return tLabels("age.now");
    if (mins < 60) return tLabels("age.minutes", { count: mins });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return tLabels("age.hours", { count: hrs });
    const days = Math.floor(hrs / 24);
    if (days < 30) return tLabels("age.days", { count: days });
    return new Date(dateStr).toLocaleDateString(activeLocale());
}

function LibraryPageContent() {
    const say = useKnownText();
    /** A name from the file or the artist stays as it is; only our own "Unknown…" stand-ins are worded per language. */
    const shownName = (name: string) => (name.startsWith("Unknown ") ? say(name) : name);
    const tLabels = useTranslations("Labels");
    const tLibraryPage = useTranslations("LibraryPage");
    const tPlayerPage = useTranslations("PlayerPage");
    const tQueue = useTranslations("Queue");
    const tReleasePage = useTranslations("ReleasePage");
    const tDeliveryConsent = useTranslations("DeliveryConsent");
    const router = useRouter();
    const searchParams = useSearchParams();
    const { playQueue, queue, removeFromQueue, currentTrack } = usePlayer();
    const queueActions = useQueueActions();
    const playSelectionNow = usePlayNow();
    const [tracks, setTracks] = useState<LocalTrack[]>([]);
    /** The listener's own files that an artist's release plays in place of. */
    const [replacedFiles, setReplacedFiles] = useState<LocalTrack[]>([]);
    const [loading, setLoading] = useState(true);
    const { addToast } = useToast();
    const autoScan = useAutoScan();
    const [artworkUrls, setArtworkUrls] = useState<Map<string, string>>(new Map());
    // The listener's own files: where one lives, and editing names and covers.
    const [locationTrack, setLocationTrack] = useState<LocalTrack | null>(null);
    const [editRequest, setEditRequest] = useState<{ tracks: LocalTrack[]; mode: EditMode } | null>(null);
    const handleLocalEditsSaved = async (updated: LocalTrack[]) => {
        const byId = new Map(updated.map((t) => [t.id, t]));
        setTracks((previous) => previous.map((t) => byId.get(t.id) ?? t));
        const urls = await Promise.all(updated.map(async (t) => [t.id, await getArtworkUrl(t)] as const));
        setArtworkUrls((previous) => {
            const next = new Map(previous);
            for (const [id, url] of urls) if (url) next.set(id, url);
            return next;
        });
        // Renaming an album moves its files to another album page.
        if (editRequest?.mode === "album" && updated[0]?.album && selectedAlbum) {
            const albumArtist = updated[0].albumArtist || updated[0].artist || "Unknown Artist";
            router.replace(libraryAlbumHref(updated[0].album, albumArtist));
        }
    };
    // Their own music on all their devices (#3081): what to add, and what to take back.
    const tOwn = useTranslations("OwnMusic");
    const { enabled: canAddMusic } = usePersonalUploads();
    const [addMusic, setAddMusic] = useState<{ tracks?: LocalTrack[] } | null>(null);
    const [takeOffline, setTakeOffline] = useState<LocalTrack | null>(null);
    const putOnlineActions = (candidates: LocalTrack[], label: string) => {
        const waiting = canAddMusic ? candidates.filter(canPutOnline) : [];
        return waiting.length > 0
            ? [{ label, icon: <DevicesIcon />, onClick: () => setAddMusic({ tracks: waiting }) }]
            : [];
    };
    const confirmTakeOffline = async () => {
        if (!takeOffline) return;
        try {
            await removeOnlineCopies([takeOffline]);
            addToast({ type: "success", title: takeOffline.title, message: tOwn("takenOffline") });
        } catch {
            addToast({ type: "error", title: takeOffline.title, message: tOwn("takeOfflineFailed") });
        }
        setTakeOffline(null);
    };
    const localFileActions = (track: LocalTrack) => isLocalFileTrack(track)
        ? [
            ...putOnlineActions([track], tOwn("action.putOnline")),
            ...(canKeepOnThisDeviceOnly(track)
                ? [{ label: tOwn("action.takeOffline"), icon: <DeviceOnlyIcon />, onClick: () => setTakeOffline(track) }]
                : []),
            { label: tLibraryPage("menu.editDetails"), icon: "✏️", onClick: () => setEditRequest({ tracks: [track], mode: "track" }) },
            // A song that only plays from its online copy has no file here to locate.
            ...(hasFileToLocate(track)
                ? [{ label: tLibraryPage("menu.fileLocation"), icon: "📁", onClick: () => setLocationTrack(track) }]
                : []),
        ]
        : [];
    const [hoveredArtwork, setHoveredArtwork] = useState<{ url: string; title: string } | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [activeTab, setActiveTab] = useState<ViewTab>("tracks");
    const tabsRef = useRef<HTMLDivElement | null>(null);
    const { isPhone } = useBreakpoint();

    useEffect(() => {
        const container = tabsRef.current;
        if (!container) return;
        const active = container.querySelector<HTMLElement>(".library-tab.active");
        if (active) active.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }, [activeTab]);
    const [selectedAlbum, setSelectedAlbum] = useState<{ name: string; artist: string; releaseId?: string | null } | null>(null);
    const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
    /** A saved public playlist, opened inside the Library like an own one. */
    const [selectedSavedPlaylistId, setSelectedSavedPlaylistId] = useState<string | null>(null);
    const [playlistCount, setPlaylistCount] = useState(0);
    const { setTracksToAddToPlaylist } = useUIStore();
    const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
    const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
    const [removalRequest, setRemovalRequest] = useState<{ tracks: LocalTrack[]; title: string; message: string } | null>(null);
    const lastClickedTrackIdRef = useRef<string | null>(null);
    const trackListRef = useRef<HTMLDivElement | null>(null);
    const { address, token, smartAccountAddress } = useAuth();
    const { surfaces } = useProductSurfaces();
    useZeroDev();
    
    // Remote collection state
    const [ownedStems, setOwnedStems] = useState<LocalTrack[]>([]);
    // Punchline collectible inventory (#487) — owned moments for the Moments tab.
    const [ownedMoments, setOwnedMoments] = useState<PunchlineCollectibleItem[]>([]);
    const [momentUnlocks, setMomentUnlocks] = useState<PunchlineUnlockGrantItem[]>([]);
    const [momentsLoading, setMomentsLoading] = useState(false);
    const [isCollectionLoading, setIsCollectionLoading] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ x: number, y: number, items: ContextMenuItem[] } | null>(null);

    // AI Creations state
    const [aiCreations, setAiCreations] = useState<GenerationListItem[]>([]);
    const [aiCreationsLoading, setAiCreationsLoading] = useState(false);
    const [selectedGeneration, setSelectedGeneration] = useState<GenerationListItem | null>(null);
    const [aiAnalytics, setAiAnalytics] = useState<GenerationAnalytics>({
        totalGenerations: 0,
        totalCost: 0,
        rateLimit: { remaining: 50, limit: 50, resetsAt: null },
    });

    // Unified tracks (Local + Owned Stems), deduplicated by ID
    const unifiedTracks = useMemo(() => {
        const seen = new Set<string>();
        const result: LocalTrack[] = [];
        for (const t of [...tracks, ...ownedStems]) {
            if (!seen.has(t.id)) {
                seen.add(t.id);
                result.push(t);
            }
        }
        return result;
    }, [tracks, ownedStems]);

    const [showStems, setShowStems] = useState(false);
    // Your own files this device cannot reach: hidden by default, or shown
    // greyed out (per device). Adding their folder here makes them play here.
    const [showOtherDeviceTracks, setShowOtherDeviceTracks] = useState(false);
    useEffect(() => {
        let active = true;
        void getLibrarySettings()
            .then((settings) => { if (active) setShowOtherDeviceTracks(settings.showUnreachableFiles); })
            .catch(() => undefined);
        return () => { active = false; };
    }, []);
    const otherDeviceFolders = useMemo(() => summarizeOtherDeviceFolders(unifiedTracks), [unifiedTracks]);
    const handleToggleOtherDeviceTracks = (show: boolean) => {
        setShowOtherDeviceTracks(show);
        void updateLibrarySettings({ showUnreachableFiles: show }).catch(() => undefined);
    };
    // Tracks tab: everything, Resonate tracks, or the listener's own files.
    const [originFilter, setOriginFilter] = useState<LibraryOriginFilter>("all");
    const ownFileCount = useMemo(
        () => unifiedTracks.filter((t) => !t.stemType && isOwnFileTrack(t)).length,
        [unifiedTracks],
    );
    // Library › Stems license filter (#2042)
    const [stemLicenseFilter, setStemLicenseFilter] = useState<StemLicenseFilter>("all");

    // Filtered tracks
    const filteredTracks = useMemo(() => {
        let source = showOtherDeviceTracks ? unifiedTracks : unifiedTracks.filter((t) => !isOnOtherDevice(t));

        // In "Tracks" tab, only show stems if toggle is ON
        if (activeTab === "tracks" && !showStems) {
            source = source.filter(t => !t.stemType); // exclude stems
        }
        if (activeTab === "tracks" && ownFileCount > 0) {
            source = source.filter((t) => matchesLibraryOriginFilter(t, originFilter));
        }
        // In "Stems" tab, only show stems, narrowed by the license filter
        else if (activeTab === "stems") {
            source = ownedStems.filter(t => matchesStemLicenseFilter(t, stemLicenseFilter));
        }

        if (!searchQuery.trim()) return source;
        const q = searchQuery.toLowerCase();
        return source.filter(t =>
            t.title.toLowerCase().includes(q) ||
            (t.artist && t.artist.toLowerCase().includes(q)) ||
            (t.album && t.album.toLowerCase().includes(q))
        );
    }, [unifiedTracks, ownedStems, activeTab, searchQuery, showStems, stemLicenseFilter, showOtherDeviceTracks, originFilter, ownFileCount]);

    // Source tracks with two or more remix-ready stems in view: one Remix
    // Studio session can load them together (#2042).
    const remixReadyGroups = useMemo(
        () => (activeTab === "stems" ? groupRemixReadyStemsBySourceTrack(filteredTracks) : []),
        [activeTab, filteredTracks],
    );

    // Grouped data from filtered tracks
    const artists = useMemo(() => groupByArtist(filteredTracks), [filteredTracks]);
    const { pictures: artistPictures } = useArtistPictures(token);
    const albums = useMemo(() => groupByAlbum(filteredTracks), [filteredTracks]);

    // The heading and the tabs count the whole library, whichever tab or search is open.
    const libraryCounts = useMemo(() => {
        const shown = unifiedTracks.filter((t) => !t.stemType && (showOtherDeviceTracks || !isOnOtherDevice(t)));
        return { artists: groupByArtist(shown).length, albums: groupByAlbum(shown).length };
    }, [unifiedTracks, showOtherDeviceTracks]);

    const loadTracks = async () => {
        setLoading(true);
        const everything = await listTracks();
        // A file an artist's release stands in for is still the listener's, only not listed (#3180).
        const items = withoutReplacedFiles(everything);
        setReplacedFiles(everything.filter(isReplacedByArtistVersion));
        setTracks(items);
        setLoading(false);

        // Load artwork for all tracks in parallel (non-blocking)
        const artworkPromises = items.map(async (track) => {
            const url = await getArtworkUrl(track);
            return { id: track.id, url };
        });

        const artworkResults = await Promise.all(artworkPromises);
        const urls = new Map<string, string>();
        for (const { id, url } of artworkResults) {
            if (url) urls.set(id, url);
        }
        setArtworkUrls(urls);
    };

    const fetchCollection = useCallback(async () => {
        // The collection API is owner-only (#2139): signed out, there is
        // nothing to load.
        if (!address || !token) return;
        setIsCollectionLoading(true);
        try {
            // Minimal type for stem response to avoid 'any'
            type RemoteStem = {
                id: string;
                title: string;
                artist?: string;
                trackId?: string;
                trackTitle?: string;
                releaseTitle?: string;
                genre?: string;
                durationSeconds?: number;
                purchasedAt?: string;
                type: string;
                tokenId: string;
                activeListingId?: string;
                uri?: string;
                artworkUrl?: string;
                previewUrl?: string;
                // Best license tier bought; null when only listed (#2042)
                licenseType?: string | null;
                holding?: StemHolding | null;
                // Released, or held until the 14-day withdrawal period ends (#1776)
                delivery?: { state: "released" } | { state: "held"; availableAt: string } | null;
                // False when the licence carries no file (#3134)
                deliversFile?: boolean;
            };

            // Sign-in wallet plus the smart account (on-chain identity),
            // merged per stem (#2042), sent with the user's token (#2139).
            const remoteStems = await fetchOwnedCollectionStems<RemoteStem>({
                addresses: [address, smartAccountAddress],
                token,
            });

            // Map backend data to LocalTrack format
            const mappedStems: LocalTrack[] = remoteStems.map((stem: RemoteStem) => ({
                id: stem.id,
                title: stem.title,
                artist: stem.artist || "Unknown Artist",
                album: stem.releaseTitle || "Unknown Release",
                // Helper to group stems by the original track
                albumArtist: stem.artist || "Unknown Artist", 
                year: null,
                genre: stem.genre || "Electronic",
                duration: stem.durationSeconds || 0,
                createdAt: stem.purchasedAt || new Date().toISOString(),
                // Stem-specific fields
                stemType: stem.type,
                tokenId: stem.tokenId,
                sourceTrackId: stem.trackId,
                sourceTrackTitle: stem.trackTitle,
                licenseType: isStemLicenseTier(stem.licenseType) ? stem.licenseType : null,
                holding: stem.holding ?? undefined,
                deliveryHeldUntil: stem.delivery?.state === "held" ? stem.delivery.availableAt : undefined,
                licenseWithoutFile: stem.deliversFile === false,
                listingId: stem.activeListingId,
                purchaseDate: stem.purchasedAt,
                isOwned: true,
                remoteUrl: resolveUrl(stem.uri),
                remoteArtworkUrl: resolveUrl(stem.artworkUrl),
                previewUrl: resolveUrl(stem.previewUrl),
            }));

            setOwnedStems(mappedStems);

            // Persist stem metadata to the library so getTrack() can find
            // them when they are added to playlists
            if (mappedStems.length > 0) {
                void saveTracksMetadata(mappedStems, "remote");
            }
        } catch (error) {
            console.error("Error fetching collection:", error);
            addToast({
                type: "error",
                title: tLibraryPage("error"),
                message: tLibraryPage("loadFailed"),
            });
        } finally {
            setIsCollectionLoading(false);
        }
    }, [address, token, addToast, smartAccountAddress, tLibraryPage]);


    useEffect(() => {
        void loadTracks();
        void refreshPersonalUploads();
        void listPlaylists().then(p => setPlaylistCount(p.length));
    }, []);

    // Songs being put online appear, and become playable, while the page is open.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const unsubscribe = subscribeLibraryTracksChanged(() => {
            clearTimeout(timer);
            timer = setTimeout(() => void loadTracks(), 400);
        });
        return () => {
            clearTimeout(timer);
            unsubscribe();
        };
    }, []);

    // Refresh playlist count when switching tabs (catches creates/deletes),
    // and when a playlist is made or removed on another device.
    useEffect(() => {
        void listPlaylists().then(p => setPlaylistCount(p.length));
        return subscribeAccountChangedElsewhere("playlists", () => {
            void listPlaylists().then(p => setPlaylistCount(p.length));
        });
    }, [activeTab]);

    useEffect(() => {
        if (address) {
            fetchCollection();
        }
    }, [fetchCollection, address]);

    // Fetch AI creations when authenticated
    useEffect(() => {
        if (token) {
            setAiCreationsLoading(true);
            getMyGenerations(token)
                .then(setAiCreations)
                .catch(() => { /* ignore */ })
                .finally(() => setAiCreationsLoading(false));
            getGenerationAnalytics(token)
                .then(setAiAnalytics)
                .catch(() => { /* ignore */ });
        }
    }, [token]);

    // Owned Punchline moments for the Moments tab (#487); caller-scoped.
    useEffect(() => {
        if (!token) {
            setOwnedMoments([]);
            setMomentUnlocks([]);
            return;
        }
        let cancelled = false;
        setMomentsLoading(true);
        (async () => {
            try {
                const [mine, unlocks] = await Promise.all([
                    listMyPunchlineCollectibles(token),
                    listMyPunchlineUnlocks(token),
                ]);
                if (!cancelled) {
                    setOwnedMoments(mine.items);
                    setMomentUnlocks(unlocks.items);
                }
            } catch (error) {
                console.error("Error fetching punchline moments:", error);
            } finally {
                if (!cancelled) {
                    setMomentsLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [token]);

    // Handle deep-linking from query params
    useEffect(() => {
        const tab = searchParams.get("tab");
        const artist = searchParams.get("artist");
        const album = searchParams.get("album");
        const albumArtist = searchParams.get("albumArtist");
        const releaseId = searchParams.get("release");

        if (artist) {
            router.replace(libraryArtistHref(artist));
        } else if (album && albumArtist) {
            setSelectedAlbum({ name: album, artist: albumArtist, releaseId });
            setActiveTab("albums");
        } else if (tab === "playlists") {
            setActiveTab("playlists");
            setSelectedAlbum(null);
            const playlistId = searchParams.get("playlist");
            // A stale or unreachable deep link falls back to the playlist list rather than a blank tab.
            if (playlistId) void getPlaylist(playlistId).then(setSelectedPlaylist).catch(() => setSelectedPlaylist(null));
            setSelectedSavedPlaylistId(searchParams.get("saved"));
        } else if (tab && ["tracks", "artists", "albums", "stems", "ai_creations", "moments"].includes(tab)) {
            setActiveTab(tab as ViewTab);
            setSelectedAlbum(null);
        }
    }, [router, searchParams]);

    // Real-time: append newly scanned tracks
    useEffect(() => {
        if (autoScan.newTracks.length > 0) {
            const latestTrack = autoScan.newTracks[autoScan.newTracks.length - 1];
            if (latestTrack && !tracks.find(t => t.id === latestTrack.id)) {
                setTracks(prev => [latestTrack, ...prev]);
                // Load artwork for new track
                void getArtworkUrl(latestTrack).then(url => {
                    if (url) {
                        setArtworkUrls(prev => new Map(prev).set(latestTrack.id, url));
                    }
                });
            }
        }
    }, [autoScan.newTracks, tracks]);

    // Show toast when scan completes
    useEffect(() => {
        if (autoScan.result && autoScan.result.added > 0) {
            addToast({
                type: "success",
                title: tLibraryPage("scanComplete"),
                message: tLibraryPage("tracksAdded", { added: autoScan.result.added }),
            });
        }
    }, [autoScan.result, addToast, tLibraryPage]);

    const handlePlay = useCallback((track: LocalTrack, trackList: LocalTrack[]) => {
        // An unavailable track keeps its row in the library, but it is not
        // selectable for playback and never enters the queue (#1793).
        if (!isPlayableEntry(track)) return;
        const queue = queueableTracks(trackList);
        const index = queue.findIndex(t => t.id === track.id);
        void playQueue(queue, index >= 0 ? index : 0);
    }, [playQueue]);

    // Global key listener for playback
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Only handle if not in an input/textarea
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

            if (e.code === "Space" && selectedTrackId) {
                e.preventDefault();
                const track = tracks.find(t => t.id === selectedTrackId);
                if (track) {
                    handlePlay(track, tracks);
                }
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [selectedTrackId, tracks, handlePlay]);

    const requestRemoval = (candidates: LocalTrack[], label: string) => {
        const removable = candidates.filter(track => !track.isOwned);
        if (removable.length === 0) {
            addToast({ type: "info", title: tLibraryPage("remove.ownedStay"), message: tLibraryPage("remove.ownedStayBody") });
            return;
        }
        const count = removable.length;
        const online = removable.filter((track) => track.onlineCopy).length;
        setRemovalRequest({
            tracks: removable,
            title: count === 1 ? tLibraryPage("remove.title") : tLibraryPage("remove.titleMany", { count }),
            message: `${tLibraryPage("remove.body", { label, count })}${online > 0 ? ` ${tOwn("removeWarning", { count: online })}` : ""}`,
        });
    };

    const confirmRemoval = async () => {
        if (!removalRequest) return;
        const ids = [...new Set(removalRequest.tracks.map(track => track.id))];
        try {
            if (ids.length === 1) await deleteTrack(ids[0], removalRequest.tracks[0]);
            else await deleteTracks(ids, removalRequest.tracks);
            const removed = new Set(ids);
            if (removalRequest.tracks.some(track => track.onlineCopy)) void refreshPersonalUploads();
            setTracks(previous => previous.filter(track => !removed.has(track.id)));
            setSelectedTrackIds(previous => new Set([...previous].filter(id => !removed.has(id))));
            setArtworkUrls(previous => new Map([...previous].filter(([id]) => !removed.has(id))));
            if (selectedAlbum && !filteredTracks.some(track =>
                !removed.has(track.id) && (selectedAlbum.releaseId
                    ? track.releaseId === selectedAlbum.releaseId
                    : (track.album || "Unknown Album") === selectedAlbum.name &&
                      (track.albumArtist || track.artist || "Unknown Artist") === selectedAlbum.artist)
            )) setSelectedAlbum(null);
            for (let index = queue.length - 1; index >= 0; index--) {
                if (removed.has(queue[index].id)) removeFromQueue(index);
            }
            setRemovalRequest(null);
            addToast({ type: "success", title: tLibraryPage("remove.done"), message: tLibraryPage("remove.doneBody", { count: ids.length }) });
            void recordProductAnalytics(token, "library.removed", {
                source: "library",
                subjectType: "library",
                payload: { removedCount: ids.length, surface: "library" },
            });
        } catch {
            setRemovalRequest(null);
            addToast({ type: "error", title: tLibraryPage("remove.failed"), message: tLibraryPage("remove.failedBody") });
        }
    };

    // A held stem the buyer asks to have delivered now (#1776).
    const [releaseTarget, setReleaseTarget] = useState<LocalTrack | null>(null);

    const handleStemDownload = async (stem: LocalTrack) => {
        if (!address || !token) {
            addToast({ type: "error", title: tLibraryPage("error"), message: tLibraryPage("authRequired") });
            return;
        }

        addToast({ type: "info", title: tLibraryPage("download.busy"), message: tLibraryPage("download.preparing", { title: stem.title }) });

        try {
            // Use the secured download endpoint with ownership verification
            const response = await fetch("/api/encryption/download", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`,
                },
                body: JSON.stringify({
                    stemId: stem.id,
                    walletAddress: smartAccountAddress || address,
                }),
            });

            if (!response.ok) {
                const errorText = await response.text();
                // A held delivery answers with the date it is released (#1776).
                let message = errorText;
                try {
                    const parsed = JSON.parse(errorText) as { message?: string };
                    if (parsed?.message) message = parsed.message;
                } catch {
                    // Plain-text error.
                }
                throw new Error(message || "Download failed");
            }

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${stem.title || stem.stemType}.${stemFileExtension(blob.type)}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            addToast({ type: "success", title: tLibraryPage("download.done"), message: tLibraryPage("download.doneBody", { title: stem.title }) });
        } catch (error) {
            console.error("Download error:", error);
            addToast({
                type: "error",
                title: tLibraryPage("download.failed"),
                message: error instanceof Error ? error.message : tLibraryPage("download.failedBody"),
            });
        }
    };

    const handleContextMenu = (e: React.MouseEvent, track: LocalTrack) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY, items: getTrackContextMenuItems(track) });
    };

    /* Shared by the right-click menus and the cards' overflow menus so both
     * queue exactly the same set. */
    const tracksForArtist = (artistName: string) =>
        filteredTracks.filter(t => (t.artist || "Unknown Artist") === artistName);

    const handleArtistContextMenu = (e: React.MouseEvent, artistName: string) => {
        e.preventDefault();
        const artistTracks = tracksForArtist(artistName);
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                { label: tLibraryPage("menu.playArtist"), icon: <PlayIcon />, onClick: () => playQueue(artistTracks, 0) },
                ...queueActions.contextMenuItems(artistTracks),
                { separator: true, label: "", onClick: () => { } },
                { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist(artistTracks) },
                { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive", onClick: () => requestRemoval(artistTracks, artistName) },
            ]
        });
    };

    const handleAlbumContextMenu = (e: React.MouseEvent, albumName: string, artistName: string, albumTracks: LocalTrack[]) => {
        e.preventDefault();
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                { label: tLibraryPage("menu.playAlbum"), icon: <PlayIcon />, onClick: () => playQueue(albumTracks, 0) },
                ...queueActions.contextMenuItems(albumTracks),
                { separator: true, label: "", onClick: () => { } },
                { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist(albumTracks) },
                ...putOnlineActions(albumTracks, tOwn("action.putOnlineAlbum")),
                { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive", onClick: () => requestRemoval(albumTracks, tLibraryPage("albumBy", { album: albumName, artist: artistName })) },
            ]
        });
    };

    const getTrackContextMenuItems = (track: LocalTrack): ContextMenuItem[] => {
        const items: ContextMenuItem[] = [
            // Queue actions disappear on an unavailable row rather than
            // sitting there doing nothing (#1793).
            ...(isPlayableEntry(track) ? queueActions.contextMenuItems(track) : []),
            { separator: true, label: "", onClick: () => { } },
            { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist([track]) },
            ...localFileActions(track),
        ];

        // A licence without its file has nothing to download (#3134).
        if (track.isOwned && !track.licenseWithoutFile) {
            items.push(
                { separator: true, label: "", onClick: () => { } },
                { 
                    label: tLibraryPage("menu.downloadStem"),
                    icon: <DownloadIcon />, 
                    onClick: () => handleStemDownload(track) 
                }
            );
        }

        items.push(track.isOwned
            ? { label: tLibraryPage("menu.whyNot"), icon: <InfoIcon />, onClick: () => requestRemoval([track], track.title) }
            : { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive", onClick: () => requestRemoval([track], track.title) });

        return items;
    };

    const renderTrackList = (trackList: LocalTrack[]) => {
        const removableTracks = trackList.filter(track => !track.isOwned);
        const selectedRemovable = removableTracks.filter(track => selectedTrackIds.has(track.id));
        const selectedLocal = selectedRemovable.filter(isLocalFileTrack);
        const selectedToPutOnline = canAddMusic ? selectedLocal.filter(canPutOnline) : [];
        return (
        <div className="library-list" ref={trackListRef}>
            <FeatureTip
                tipId="select-several-tracks"
                anchorRef={trackListRef}
                eligible={removableTracks.length >= 3 && selectedTrackIds.size === 0}
            />
            {selectedRemovable.length > 0 && (
                <div className="library-selection-bar">
                    <span>{tLibraryPage("selection.count", { count: selectedRemovable.length })}</span>
                    <span className="library-selection-bar__queue" role="group" aria-label={tLibraryPage("selection.queueLabel")}>
                        <button type="button" onClick={() => playSelectionNow(queueableTracks(selectedRemovable))} title={tLibraryPage("selection.nowHint")}>
                            {tQueue("lane.now")}
                        </button>
                        <button type="button" onClick={() => queueActions.queue(queueableTracks(selectedRemovable), "next")} title={tLibraryPage("selection.nextHint")}>
                            {tQueue("playNext")}
                        </button>
                        <button type="button" onClick={() => queueActions.queue(queueableTracks(selectedRemovable), "queue")} title={tLibraryPage("selection.lastHint")}>
                            {tQueue("add")}
                        </button>
                    </span>
                    <button type="button" onClick={() => setTracksToAddToPlaylist(selectedRemovable)}>
                        {tLibraryPage("selection.addToPlaylist", { count: selectedRemovable.length })}
                    </button>
                    {selectedLocal.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setEditRequest({ tracks: selectedLocal, mode: selectedLocal.length === 1 ? "track" : "tracks" })}
                            title={selectedLocal.length < selectedRemovable.length ? tLibraryPage("selection.editOnlyOwn") : undefined}
                        >
                            {tLibraryPage("selection.edit", { count: selectedLocal.length })}
                        </button>
                    )}
                    {selectedToPutOnline.length > 0 && (
                        <button type="button" onClick={() => setAddMusic({ tracks: selectedToPutOnline })}>
                            {tOwn("action.putOnlineMany", { count: selectedToPutOnline.length })}
                        </button>
                    )}
                    <button type="button" onClick={() => requestRemoval(selectedRemovable, tLibraryPage("selection.label", { count: selectedRemovable.length }))}>
                        {tLibraryPage("selection.remove", { count: selectedRemovable.length })}
                    </button>
                    <button type="button" onClick={() => setSelectedTrackIds(new Set())}>{tQueue("clearSelection")}</button>
                </div>
            )}
            <div className="library-item library-item-header">
                <div style={{ width: 28, flexShrink: 0 }}>
                    <input
                        type="checkbox"
                        checked={removableTracks.length > 0 && removableTracks.every(track => selectedTrackIds.has(track.id))}
                        disabled={removableTracks.length === 0}
                        onChange={(e) => {
                            if (e.target.checked) {
                                setSelectedTrackIds(new Set(removableTracks.map(track => track.id)));
                            } else {
                                setSelectedTrackIds(new Set());
                            }
                        }}
                        onClick={(e) => e.stopPropagation()}
                        title={tLibraryPage("selection.all")}
                        style={{ accentColor: 'var(--color-accent)', cursor: 'pointer', width: 15, height: 15 }}
                    />
                </div>
                <div></div>
                <div>{tReleasePage("column.title")}</div>
                <div>{tReleasePage("column.artist")}</div>
                <div>{tLibraryPage("column.album")}</div>
                <div>{tLibraryPage("column.duration")}</div>
                <div style={{ textAlign: 'right' }}>{tReleasePage("column.actions")}</div>
            </div>
            {trackList.map((track, idx) => {
                // If remote artwork url exists, use it, otherwise check local blob map
                const artUrl = track.remoteArtworkUrl || artworkUrls.get(track.id);
                const isMultiSelected = selectedTrackIds.has(track.id);
                // Owned items resolve as playable whatever the catalog says —
                // a purchase is not affected by a withdrawal (#1793).
                const availability = resolveAvailability(track);
                return (
                    <div
                        key={track.id}
                        className={`library-item ${isMultiSelected ? "selected" : ""} ${selectedTrackId === track.id ? "focused" : ""} ${currentTrack?.id === track.id ? "playing" : ""} ${availability.playable ? "" : "is-unplayable"}`}
                        aria-disabled={availability.playable ? undefined : true}
                        style={availability.playable ? undefined : { opacity: 0.55 }}
                        draggable
                        onClick={(e) => {
                            if (e.shiftKey && lastClickedTrackIdRef.current) {
                                // Shift+click: range select
                                const lastIdx = trackList.findIndex(t => t.id === lastClickedTrackIdRef.current);
                                const curIdx = idx;
                                const start = Math.min(lastIdx, curIdx);
                                const end = Math.max(lastIdx, curIdx);
                                setSelectedTrackIds(prev => {
                                    const next = new Set(prev);
                                    for (let i = start; i <= end; i++) {
                                        if (!trackList[i].isOwned) next.add(trackList[i].id);
                                    }
                                    return next;
                                });
                            } else if (e.ctrlKey || e.metaKey) {
                                // Ctrl/Cmd+click: toggle single
                                setSelectedTrackIds(prev => {
                                    const next = new Set(prev);
                                    if (next.has(track.id)) next.delete(track.id);
                                    else if (!track.isOwned) next.add(track.id);
                                    return next;
                                });
                            } else {
                                // Normal click: play track
                                setSelectedTrackId(track.id);
                                handlePlay(track, trackList);
                            }
                            lastClickedTrackIdRef.current = track.id;
                        }}
                        onContextMenu={(e) => handleContextMenu(e, track)}
                        onDragStart={(e) => {
                            // If dragging a selected track, drag all selected
                            if (isMultiSelected && selectedTrackIds.size > 1) {
                                const selectedTracks = trackList.filter(t => selectedTrackIds.has(t.id));
                                const payload = JSON.stringify({
                                    type: "album",
                                    name: `${selectedTracks.length} tracks`,
                                    tracks: selectedTracks,
                                });
                                e.dataTransfer.setData("application/json", payload);
                                e.dataTransfer.setData("text/plain", payload);
                                // The dock's drop lanes take the whole selection.
                                offerQueueDrag(e.dataTransfer, {
                                    title: tLabels("count.tracks", { count: selectedTracks.length }),
                                    resolve: async () => queueableTracks(selectedTracks),
                                });
                            } else {
                                const payload = JSON.stringify({
                                    type: "track",
                                    id: track.id,
                                    catalogTrackId: track.catalogTrackId ?? null,
                                    title: track.title,
                                    artist: track.artist
                                });
                                e.dataTransfer.setData("application/json", payload);
                                e.dataTransfer.setData("text/plain", payload);
                            }
                            e.dataTransfer.effectAllowed = "copy";
                        }}
                    >
                        <div className="library-item-select">
                            <input
                                type="checkbox"
                                checked={isMultiSelected}
                                disabled={track.isOwned}
                                title={track.isOwned ? tLibraryPage("ownedHint") : tLibraryPage("selection.one")}
                                onChange={() => {
                                    setSelectedTrackIds(prev => {
                                        const next = new Set(prev);
                                        if (next.has(track.id)) next.delete(track.id);
                                        else if (!track.isOwned) next.add(track.id);
                                        return next;
                                    });
                                }}
                                onClick={(e) => e.stopPropagation()}
                                style={{ accentColor: 'var(--color-accent)', cursor: 'pointer', width: 15, height: 15, opacity: isMultiSelected ? 1 : undefined }}
                                className="library-select-checkbox"
                            />
                        </div>
                        <div
                            className="library-item-artwork"
                            onMouseEnter={() => artUrl && setHoveredArtwork({ url: artUrl, title: track.title })}
                            onMouseLeave={() => setHoveredArtwork(null)}
                        >
                            {artUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img src={artUrl} alt={track.title} />
                            ) : (
                                <div className="library-item-artwork-placeholder">🎵</div>
                            )}
                        </div>
                        <div className="library-item-title">
                            {track.stemType && track.tokenId ? (
                                <span
                                    className="library-item-title__name clickable hover:underline"
                                    title={tLibraryPage("openStem")}
                                    role="link"
                                    tabIndex={0}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        router.push(`/stem/${track.tokenId}`);
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            router.push(`/stem/${track.tokenId}`);
                                        }
                                    }}
                                >
                                    {track.title}
                                </span>
                            ) : (
                                <span className="library-item-title__name">{track.title}</span>
                            )}
                            {track.stemType && (
                                <span style={{ 
                                    fontSize: "0.7em", 
                                    background: "rgba(255,255,255,0.1)", 
                                    padding: "2px 6px", 
                                    borderRadius: "4px", 
                                    marginLeft: "8px",
                                    color: "#aaa"
                                }}>
                                    {track.stemType}
                                </span>
                            )}
                            {track.stemType && track.licenseType && (
                                <span
                                    className={`library-license-badge library-license-badge--${track.licenseType}`}
                                    title={tLibraryPage("licenseHint", { license: say(STEM_LICENSE_LABELS[track.licenseType]) })}
                                >
                                    {say(STEM_LICENSE_LABELS[track.licenseType])}
                                </span>
                            )}
                            {track.stemType && track.licenseWithoutFile && (
                                <span
                                    className="library-delivery-badge"
                                    title={tLibraryPage("noFileHint")}
                                >
                                    {tLibraryPage("noFile")}
                                </span>
                            )}
                            {track.stemType && track.deliveryHeldUntil && !track.licenseWithoutFile && (
                                <>
                                    <span
                                        className="library-delivery-badge"
                                        title={tLibraryPage("heldHint")}
                                    >
                                        {tLibraryPage("heldUntil", { holdDate: formatHoldDate(track.deliveryHeldUntil) })}
                                    </span>
                                    <button
                                        type="button"
                                        className="library-delivery-release"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setReleaseTarget(track);
                                        }}
                                    >
                                        {tDeliveryConsent("deliverNow")}
                                    </button>
                                </>
                            )}
                            {isOwnFileTrack(track) && <OwnFileBadge track={track} />}
                            <TrackUnavailableNote availability={availability} detail="hint" />
                        </div>
                        <div
                            className="library-item-artist clickable hover:underline"
                            onClick={(e) => {
                                e.stopPropagation();
                                const target = track.artist;
                                if (target) router.push(libraryArtistHref(target));
                            }}
                        >
                            {shownName(track.artist || "Unknown Artist")}
                        </div>
                        <div
                            className="library-item-album"
                            onClick={(e) => {
                                if (!track.album) return;
                                e.stopPropagation();
                                const albumArtist = track.albumArtist || track.artist || "Unknown Artist";
                                router.push(libraryAlbumHref(track.album, albumArtist, track.releaseId));
                            }}
                        >
                            {track.album || "—"}
                        </div>
                        <div className="library-item-duration">
                            {formatDuration(track.duration)}
                            {track.listingId && (
                                <span title={tLibraryPage("listed")} style={{ marginLeft: "8px" }}>🏷️</span>
                            )}
                        </div>
                        <div className="library-item-actions">
                            {track.stemType && track.sourceTrackId && (
                                <span onClick={(e) => e.stopPropagation()}>
                                    {track.licenseType === "personal" ? (
                                        // Personal holders see the upgrade path; it opens
                                        // the stem page, which sells the Remix tier.
                                        <RemixCta
                                            trackId={track.sourceTrackId}
                                            stemIds={[track.id]}
                                            trackTitle={track.title}
                                            variant="chip"
                                            licenseRequiredLabel={tLibraryPage("upgradeRemix")}
                                            onGetLicense={track.tokenId ? () => router.push(`/stem/${track.tokenId}`) : undefined}
                                        />
                                    ) : (
                                        // Remix and Commercial holders get Remix; eligibility
                                        // still decides. Listed-only stems keep the quiet
                                        // behaviour (no license prompt).
                                        <RemixCta
                                            trackId={track.sourceTrackId}
                                            stemIds={[track.id]}
                                            trackTitle={track.title}
                                            variant="chip"
                                            hideWhenLicenseRequired={!isRemixReadyTier(track.licenseType)}
                                        />
                                    )}
                                </span>
                            )}
                            <TrackActionMenu
                                actions={[
                                    ...(availability.playable ? queueActions.actionMenuItems(track) : []),
                                    { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist([track]) },
                                    ...localFileActions(track),
                                    ...(track.stemType && track.tokenId
                                        ? [{
                                            label: tLibraryPage("menu.viewStem"),
                                            icon: <StemsIcon />,
                                            onClick: () => router.push(`/stem/${track.tokenId}`),
                                        }]
                                        : []),
                                    track.isOwned
                                        ? { label: tLibraryPage("menu.whyNot"), icon: <InfoIcon />, onClick: () => requestRemoval([track], track.title) }
                                        : { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive" as const, onClick: () => requestRemoval([track], track.title) },
                                ]}
                            />
                        </div>
                    </div>
                );
            })}
        </div>
    );
    };

    // One action per source track where the holder can remix two or more
    // stems: a single Remix Studio session loads them together (#2042).
    // Eligibility is checked by the CTA before anything opens.
    const renderRemixGroups = () => {
        if (remixReadyGroups.length === 0) return null;
        return (
            <section className="library-remix-groups" aria-label={tLibraryPage("remixGroup")}>
                {remixReadyGroups.map((group) => (
                    <div key={group.sourceTrackId} className="library-remix-group">
                        <div className="library-remix-group__text">
                            <span className="library-remix-group__title">{group.sourceTrackTitle || tLibraryPage("untitled")}</span>
                            <span className="library-remix-group__meta">
                                {tLibraryPage("remixReady", { count: group.stemIds.length })}
                            </span>
                        </div>
                        <RemixCta
                            trackId={group.sourceTrackId}
                            stemIds={group.stemIds}
                            trackTitle={group.sourceTrackTitle ?? undefined}
                            variant="chip"
                            remixLabel={tLibraryPage("remixTogether", { count: group.stemIds.length })}
                            hideWhenLicenseRequired
                        />
                    </div>
                ))}
            </section>
        );
    };

    const renderArtists = () => (
        <div className="library-grid-view">
            {artists.map((artist) => {
                // Find first track with artwork for this artist
                const trackWithArt = filteredTracks.find(t => (t.artist || "Unknown Artist") === artist.name && (t.remoteArtworkUrl || artworkUrls.has(t.id)));
                const artUrl = artistPictures.get(artistPictureKey(artist.name))
                    ?? (trackWithArt ? (trackWithArt.remoteArtworkUrl || artworkUrls.get(trackWithArt.id)) : null);
                return (
                    <div
                        key={artist.name}
                        className="library-card"
                        onClick={() => router.push(libraryArtistHref(artist.name))}
                        onContextMenu={(e) => handleArtistContextMenu(e, artist.name)}
                        draggable
                        onDragStart={(e) => {
                            const payload = JSON.stringify({
                                type: "artist",
                                name: artist.name
                            });
                            e.dataTransfer.setData("application/json", payload);
                            e.dataTransfer.setData("text/plain", payload);
                            e.dataTransfer.effectAllowed = "copy";
                        }}
                    >
                        {artUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={artUrl} alt={artist.name} className="library-card-artwork" />
                        ) : (
                            <div className="library-card-icon"><span className="ms-icon" aria-hidden="true">mic</span></div>
                        )}
                        <div className="library-card-title">{shownName(artist.name)}</div>
                        <div className="library-card-meta">
                            {tLibraryPage("artistMeta", { tracks: artist.trackCount, albums: artist.albums.length })}
                        </div>
                        {/* Queueing a whole artist was right-click only, so most
                          * people never found it. */}
                        <div className="library-card-actions" onClick={(e) => e.stopPropagation()}>
                            <TrackActionMenu actions={[
                                ...queueActions.actionMenuItems(tracksForArtist(artist.name)),
                                { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive", onClick: () => requestRemoval(tracksForArtist(artist.name), artist.name) },
                            ]} />
                        </div>
                    </div>
                );
            })}
        </div>
    );

    const renderAlbums = () => (
        <div className="library-grid-view">
            {albums.map((album) => {
                // Find first track with artwork for this album
                const trackWithArt = filteredTracks.find(
                    t => (t.album || "Unknown Album") === album.name &&
                        (t.artist || "Unknown Artist") === album.artist &&
                        (t.remoteArtworkUrl || artworkUrls.has(t.id))
                );
                const artUrl = trackWithArt ? (trackWithArt.remoteArtworkUrl || artworkUrls.get(trackWithArt.id)) : null;
                return (
                    <div
                        key={`${album.artist}::${album.name}`}
                        className="library-card"
                        onClick={() => router.push(libraryAlbumHref(
                            album.name,
                            album.artist,
                            sharedLibraryReleaseId(album.tracks),
                        ))}
                        onContextMenu={(e) => handleAlbumContextMenu(e, album.name, album.artist, album.tracks)}
                        draggable
                        onDragStart={(e) => {
                            const albumTracks = filteredTracks.filter(t =>
                                (t.album || "Unknown Album") === album.name &&
                                (t.artist || "Unknown Artist") === album.artist
                            );
                            const payload = JSON.stringify({
                                type: "album",
                                name: album.name,
                                artist: album.artist,
                                tracks: albumTracks
                            });
                            e.dataTransfer.setData("application/json", payload);
                            e.dataTransfer.setData("text/plain", payload);
                            e.dataTransfer.effectAllowed = "copy";
                        }}
                    >
                        {artUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={artUrl} alt={album.name} className="library-card-artwork" />
                        ) : (
                            <div className="library-card-icon"><span className="ms-icon" aria-hidden="true">album</span></div>
                        )}
                        <div className="library-card-title">{shownName(album.name)}</div>
                        <div className="library-card-meta">
                            {album.artist}
                            {album.year && ` • ${album.year}`}
                        </div>
                        <div className="library-card-count">
                            {tLabels("count.tracks", { count: album.trackCount })}
                        </div>
                        <div className="library-card-actions" onClick={(e) => e.stopPropagation()}>
                            <TrackActionMenu actions={[
                                ...queueActions.actionMenuItems(album.tracks),
                                ...putOnlineActions(album.tracks, tOwn("action.putOnlineAlbum")),
                                { label: tLibraryPage("menu.remove"), icon: <DeleteIcon />, variant: "destructive", onClick: () => requestRemoval(album.tracks, tLibraryPage("albumBy", { album: album.name, artist: album.artist })) },
                            ]} />
                        </div>
                    </div>
                );
            })}
        </div>
    );

    const renderAlbumDetail = () => {
        if (!selectedAlbum) return null;
        // Own files play in their disc and track order.
        const albumTracks = sortByAlbumPosition(filteredTracks.filter(
            t => selectedAlbum.releaseId
                ? t.releaseId === selectedAlbum.releaseId
                : (t.album || "Unknown Album") === selectedAlbum.name &&
                    (t.albumArtist || t.artist || "Unknown Artist") === selectedAlbum.artist
        ));
        const catalogReleaseId = selectedAlbum.releaseId || sharedLibraryReleaseId(albumTracks);

        // Find cover art
        const trackWithArt = albumTracks.find(t => (t.remoteArtworkUrl || artworkUrls.has(t.id)));
        const artUrl = trackWithArt ? (trackWithArt.remoteArtworkUrl || artworkUrls.get(trackWithArt.id)) : null;

        const year = albumTracks.find(t => t.year)?.year;

        return (
            <div className="library-detail">
                <div className="library-detail-back">
                    <Button variant="ghost" onClick={() => router.push(libraryAlbumsHref())}>{tLibraryPage("album.back")}</Button>
                </div>

                <div className="detail-hero">
                    {artUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={artUrl} alt={selectedAlbum.name} className="detail-hero-artwork" />
                    ) : (
                        <div className="detail-hero-artwork" style={{ background: "rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "80px" }}>
                            💿
                        </div>
                    )}
                    <div className="detail-hero-content">
                        <div className="detail-hero-label">{tLibraryPage("album.kicker")}</div>
                        <h1 className="detail-hero-title">{shownName(selectedAlbum.name)}</h1>
                        <div className="detail-hero-meta">
                            <span
                                className="text-accent cursor-pointer hover:underline"
                                onClick={() => router.push(libraryArtistHref(selectedAlbum.artist))}
                            >
                                {shownName(selectedAlbum.artist)}
                            </span>
                            {tLibraryPage("album.meta", { hasYear: year ? "yes" : "no", year: String(year ?? ""), count: albumTracks.length })}
                        </div>
                        <div className="detail-hero-actions" style={{ marginTop: "var(--space-4)" }}>
                            <CollectionPlayButton
                                trackIds={albumTracks.map((track) => track.id)}
                                collectionName={selectedAlbum.name}
                                onPlay={() => void playQueue(albumTracks, 0)}
                                label={tLibraryPage("album.play")}
                                disabled={albumTracks.length === 0}
                            />
                            <QueueActionsButton
                                tracks={albumTracks}
                                label={tLibraryPage("album.queue")}
                                nextLabel={tLibraryPage("album.playNext")}
                                disabled={albumTracks.length === 0}
                            />
                            <Button
                                variant="ghost"
                                onClick={() => setTracksToAddToPlaylist(albumTracks)}
                            >
                                {tLibraryPage("album.addToPlaylist")}
                            </Button>
                            {albumTracks.some(isLocalFileTrack) && (
                                <Button
                                    variant="ghost"
                                    onClick={() => setEditRequest({ tracks: albumTracks.filter(isLocalFileTrack), mode: "album" })}
                                >
                                    {tLibraryPage("album.edit")}
                                </Button>
                            )}
                            {canAddMusic && albumTracks.some(canPutOnline) && (
                                <Button variant="ghost" onClick={() => setAddMusic({ tracks: albumTracks.filter(canPutOnline) })}>
                                    {tOwn("action.putOnlineAlbum")}
                                </Button>
                            )}
                            {catalogReleaseId ? (
                                <Link href={publicReleaseHref(catalogReleaseId)}>
                                    <Button variant="ghost">{tLibraryPage("album.viewRelease")}</Button>
                                </Link>
                            ) : null}
                        </div>
                    </div>
                </div>

                <div className="detail-tracks">
                    <h2 className="detail-section-title">{tLibraryPage("album.tracklist")}</h2>
                    {renderTrackList(albumTracks)}
                </div>
            </div>
        );
    };

    return (
        <AuthGate title={tLibraryPage("signIn")}>
            <main className="library-page-main library-v3">
                <Card className="library-page-card">
                    <div className="library-header">
                        <div className="library-heading">
                            <span className="library-kicker">{tLibraryPage("kicker")}</span>
                            <h1 className="library-title">{tLibraryPage("title")}</h1>
                            <p className="library-summary">
                                {unifiedTracks.length} {unifiedTracks.length === 1 ? tLibraryPage("unit.track") : tLibraryPage("unit.tracks")}
                                {" · "}
                                {libraryCounts.artists} {libraryCounts.artists === 1 ? tLibraryPage("unit.artist") : tLibraryPage("unit.artists")}
                                {" · "}
                                {libraryCounts.albums} {libraryCounts.albums === 1 ? tLibraryPage("unit.album") : tLibraryPage("unit.albums")}
                            </p>
                        </div>
                        <div className="library-header-actions">
                            <div className="library-search">
                                <span className="library-search-icon ms-icon" aria-hidden="true">search</span>
                                <input
                                    type="text"
                                    placeholder={isPhone ? tLibraryPage("searchShort") : tLibraryPage("search")}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="library-search-input"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        className="library-search-clear"
                                        aria-label={tLibraryPage("clearSearch")}
                                        onClick={() => setSearchQuery("")}
                                    >
                                        <span className="ms-icon" aria-hidden="true">close</span>
                                    </button>
                                )}
                            </div>
                            {canAddMusic && (
                                <button type="button" className="library-settings-link" onClick={() => setAddMusic({})}>
                                    <span className="ms-icon" aria-hidden="true">add</span>
                                    {tOwn("addMusic")}
                                </button>
                            )}
                            <Link href="/listening" className="library-settings-link">
                                <span className="ms-icon" aria-hidden="true">insights</span>
                                {tLibraryPage("yourListening")}
                            </Link>
                            <Link href="/settings" className="library-settings-link">
                                <span className="ms-icon" aria-hidden="true">tune</span>
                                {tLibraryPage("settings")}
                            </Link>
                        </div>
                    </div>

                    {/* Tabs & Filters */}
                    <div className="library-tabs-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                        <div className="library-tabs" ref={tabsRef}>
                            <button
                                className={`library-tab ${activeTab === "tracks" ? "active" : ""}`}
                                aria-current={activeTab === "tracks" ? "page" : undefined}
                                onClick={() => router.push("/library?tab=tracks")}
                            >
                                {tLibraryPage("tab.tracks")}{" "}
                                <span className="library-tab__count">{unifiedTracks.length}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "artists" ? "active" : ""}`}
                                aria-current={activeTab === "artists" ? "page" : undefined}
                                onClick={() => router.push(libraryArtistsHref())}
                            >
                                {tLibraryPage("tab.artists")}{" "}
                                <span className="library-tab__count">{libraryCounts.artists}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "albums" ? "active" : ""}`}
                                aria-current={activeTab === "albums" ? "page" : undefined}
                                onClick={() => router.push(libraryAlbumsHref())}
                            >
                                {tLibraryPage("tab.albums")}{" "}
                                <span className="library-tab__count">{libraryCounts.albums}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "playlists" ? "active" : ""}`}
                                aria-current={activeTab === "playlists" ? "page" : undefined}
                                onClick={() => router.push("/library?tab=playlists")}
                            >
                                {tLibraryPage("tab.playlists")}{" "}
                                <span className="library-tab__count">{playlistCount}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "stems" ? "active" : ""}`}
                                aria-current={activeTab === "stems" ? "page" : undefined}
                                onClick={() => router.push("/library?tab=stems")}
                            >
                                {tLibraryPage("tab.stems")}{" "}
                                <span className="library-tab__count">{ownedStems.length}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "ai_creations" ? "active" : ""}`}
                                aria-current={activeTab === "ai_creations" ? "page" : undefined}
                                onClick={() => router.push("/library?tab=ai_creations")}
                            >
                                <span className="ms-icon" aria-hidden="true">auto_awesome</span>
                                {tLibraryPage("tab.ai")}{" "}
                                <span className="library-tab__count">{aiCreations.length}</span>
                            </button>
                            <button
                                className={`library-tab ${activeTab === "moments" ? "active" : ""}`}
                                aria-current={activeTab === "moments" ? "page" : undefined}
                                onClick={() => router.push("/library?tab=moments")}
                            >
                                <span className="ms-icon" aria-hidden="true">mic</span>
                                {tLibraryPage("tab.moments")}{" "}
                                <span className="library-tab__count">{ownedMoments.length}</span>
                            </button>
                        </div>
                        
                        {activeTab === "stems" && ownedStems.length > 0 && (
                            <div className="library-stem-filter" role="group" aria-label={tLibraryPage("filterLicense")}>
                                {STEM_LICENSE_FILTERS.map((option) => {
                                    const count = ownedStems.filter(t => matchesStemLicenseFilter(t, option.value)).length;
                                    const selected = stemLicenseFilter === option.value;
                                    return (
                                        <button
                                            key={option.value}
                                            type="button"
                                            className={`library-tab ${selected ? "active" : ""}`}
                                            aria-pressed={selected}
                                            onClick={() => setStemLicenseFilter(option.value)}
                                        >
                                            {say(option.label)}{" "}
                                            <span className="library-tab__count">{count}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {activeTab === "tracks" && ownFileCount > 0 && (
                            <div className="library-stem-filter" role="group" aria-label={tLibraryPage("filterOrigin")}>
                                {LIBRARY_ORIGIN_FILTERS.map((option) => {
                                    const count = unifiedTracks.filter(
                                        (t) => !t.stemType && matchesLibraryOriginFilter(t, option.value),
                                    ).length;
                                    const selected = originFilter === option.value;
                                    return (
                                        <button
                                            key={option.value}
                                            type="button"
                                            className={`library-tab ${selected ? "active" : ""}`}
                                            aria-pressed={selected}
                                            onClick={() => setOriginFilter(option.value)}
                                        >
                                            {say(option.label)}{" "}
                                            <span className="library-tab__count">{count}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {activeTab === "tracks" && (
                            <div className="library-filter-toggle">
                                <label className="library-switch">
                                    <input 
                                        type="checkbox" 
                                        checked={showStems} 
                                        onChange={(e) => setShowStems(e.target.checked)}
                                        className="library-switch__input"
                                    />
                                    {tLibraryPage("showStems")}
                                </label>
                            </div>
                        )}
                    </div>

                    <PersonalUploadsPanel />

                    {(activeTab === "tracks" || activeTab === "artists" || activeTab === "albums") && (
                        <OtherDeviceFilesNotice
                            canPutOnline={canAddMusic}
                            folders={otherDeviceFolders}
                            showing={showOtherDeviceTracks}
                            onToggleShowing={handleToggleOtherDeviceTracks}
                            onLinked={loadTracks}
                        />
                    )}

                    {activeTab === "tracks" && <AlsoOnResonate ownSongs={ownFileCount} replacedFiles={replacedFiles} />}

                    {/* Sidebar + Content Layout */}
                    <div className="library-layout">
                        <div className="library-content w-full">
                            {activeTab === "stems" && ownedStems.length === 0 ? (
                                isCollectionLoading ? (
                                    <div className="home-subtitle">{tLibraryPage("loadingStems")}</div>
                                ) : (
                                    <div className="library-empty">
                                        <div className="library-empty__icon" aria-hidden="true">
                                            <span className="ms-icon">graphic_eq</span>
                                        </div>
                                        <h2 className="library-empty__title">{tLibraryPage("stemsEmpty")}</h2>
                                        <p className="library-empty__text">
                                            {surfaces.stemPurchases
                                                ? tLibraryPage("stemsEmptyBody")
                                                : tLibraryPage("stemsNotOnSale")}
                                        </p>
                                        <div className="library-empty__actions">
                                            <Link href={surfaces.stemPurchases ? "/crates?tab=stems" : "/catalog"} className="ui-btn ui-btn-primary">
                                                {surfaces.stemPurchases ? tLibraryPage("browseStems") : tLibraryPage("browseCatalog")}
                                            </Link>
                                        </div>
                                    </div>
                                )
                            ) : loading && tracks.length === 0 && activeTab !== "playlists" && activeTab !== "ai_creations" ? (
                                <div className="home-subtitle">{tLibraryPage("loading")}</div>
                            ) : activeTab !== "playlists" && activeTab !== "ai_creations" && unifiedTracks.length === 0 && !isCollectionLoading ? (
                                <div className="library-empty">
                                    <div className="library-empty__icon" aria-hidden="true">
                                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M9 18V5l12-2v13" />
                                            <circle cx="6" cy="18" r="3" />
                                            <circle cx="18" cy="16" r="3" />
                                        </svg>
                                    </div>
                                    <h2 className="library-empty__title">{tLibraryPage("quiet")}</h2>
                                    <p className="library-empty__text">
                                        {canAddMusic ? tOwn("emptyText") : tLibraryPage("quietBody")}
                                    </p>
                                    <div className="library-empty__actions">
                                        {canAddMusic && (
                                            <Button variant="primary" onClick={() => setAddMusic({})}>{tOwn("addMusic")}</Button>
                                        )}
                                        <Link href="/catalog" className={`ui-btn ${canAddMusic ? "ui-btn-ghost" : "ui-btn-primary"}`}>{tLibraryPage("browseCatalog")}</Link>
                                        <Link href="/settings" className="ui-btn ui-btn-ghost">{tLibraryPage("addFolder")}</Link>
                                    </div>
                                </div>
                            ) : activeTab !== "playlists" && activeTab !== "ai_creations" && filteredTracks.length === 0 ? (
                                <div className="home-subtitle">
                                    {searchQuery.trim()
                                        ? <>{tLibraryPage("noResults", { searchQuery })}</>
                                        : activeTab === "tracks" && !showStems && ownedStems.length > 0
                                            ? <>{tLibraryPage.rich("onlyStems", { count: ownedStems.length, strong: (chunks) => <strong>{chunks}</strong> })}</>
                                            : activeTab === "stems" && stemLicenseFilter !== "all"
                                                ? <>{tLibraryPage("noLicenseStems")}{" "}<button type="button" className="library-inline-link" onClick={() => setStemLicenseFilter("all")}>{tLibraryPage("showAllStems")}</button></>
                                                : <>{tLibraryPage("noTracks")}</>
                                    }
                                </div>
                            ) : (
                                <>
                                    {activeTab === "tracks" && renderTrackList(filteredTracks)}
                                    {activeTab === "artists" && renderArtists()}
                                    {activeTab === "albums" && (selectedAlbum ? renderAlbumDetail() : renderAlbums())}
                                    {activeTab === "playlists" && (
                                        selectedPlaylist ? (
                                            <PlaylistDetail
                                                playlistId={selectedPlaylist.id}
                                                onBack={() => setSelectedPlaylist(null)}
                                            />
                                        ) : selectedSavedPlaylistId ? (
                                            <PublicPlaylistView
                                                key={selectedSavedPlaylistId}
                                                playlistId={selectedSavedPlaylistId}
                                                onBack={() => setSelectedSavedPlaylistId(null)}
                                            />
                                        ) : (
                                            <PlaylistTab
                                                tracks={tracks}
                                                artworkUrls={artworkUrls}
                                                onSelectPlaylist={(p) => setSelectedPlaylist(p)}
                                                onSelectSavedPlaylist={setSelectedSavedPlaylistId}
                                            />
                                        )
                                    )}
                                    {activeTab === "stems" && (
                                        <>
                                            {renderRemixGroups()}
                                            {renderTrackList(filteredTracks)}
                                        </>
                                    )}
                                    {activeTab === "moments" && (
                                        <PunchlineInventory
                                            items={ownedMoments}
                                            unlocks={momentUnlocks}
                                            loading={momentsLoading}
                                            signedIn={!!token}
                                        />
                                    )}
                                    {activeTab === "ai_creations" && (
                                        <>
                                            <div className="create-analytics-strip ai-analytics-header">
                                                <div className="create-analytics-item">
                                                    <span className="create-analytics-label">{tLibraryPage("ai.generations")}</span>
                                                    <span className="create-analytics-value">{aiAnalytics.totalGenerations}</span>
                                                </div>
                                                <div className="create-analytics-divider" />
                                                <div className="create-analytics-item">
                                                    <span className="create-analytics-label">{tLibraryPage("ai.cost")}</span>
                                                    <span className="create-analytics-value">${aiAnalytics.totalCost.toFixed(2)}</span>
                                                </div>
                                                <div className="create-analytics-divider" />
                                                <div className="create-analytics-item">
                                                    <span className="create-analytics-label">{tLibraryPage("ai.rate")}</span>
                                                    <span className={`create-analytics-value rate-status ${aiAnalytics.rateLimit.remaining === 0 ? "exhausted" : aiAnalytics.rateLimit.remaining <= 2 ? "low" : "ok"}`}>
                                                        {aiAnalytics.rateLimit.remaining}/{aiAnalytics.rateLimit.limit}
                                                    </span>
                                                </div>
                                            </div>
                                            {aiCreationsLoading ? (
                                                <div className="home-subtitle">{tLibraryPage("ai.loading")}</div>
                                            ) : aiCreations.length === 0 ? (
                                                <div className="home-subtitle">
                                                    {tLibraryPage.rich("ai.empty", { link: (chunks) => <Link href="/create" className="text-accent">{chunks}</Link> })}
                                                </div>
                                            ) : (
                                                <div className="library-grid-view">
                                                    {aiCreations.map((gen) => {
                                                        const timeAgo = getRelativeTime(gen.generatedAt, tLabels);
                                                        return (
                                                            <div
                                                                key={gen.trackId}
                                                                className="library-card ai-creation-card"
                                                                onClick={() => setSelectedGeneration(gen)}
                                                            >
                                                                <div className="library-card-icon ai-creation-icon"><span className="ms-icon" aria-hidden="true">auto_awesome</span></div>
                                                                <div className="library-card-title ai-creation-prompt">
                                                                    {gen.prompt.length > 60 ? gen.prompt.slice(0, 57) + "..." : gen.prompt}
                                                                </div>
                                                                <div className="library-card-meta">
                                                                    {timeAgo} • {gen.durationSeconds}s
                                                                </div>
                                                                <div className="ai-creation-actions">
                                                                    <button
                                                                        className="ai-creation-play-btn"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const asTrack: LocalTrack = {
                                                                                id: gen.trackId,
                                                                                catalogTrackId: gen.trackId,
                                                                                artistId: gen.artistId,
                                                                                title: gen.prompt.slice(0, 60),
                                                                                artist: "AI (Lyria)",
                                                                                album: tLibraryPage("tab.ai"),
                                                                                albumArtist: "AI (Lyria)",
                                                                                year: null,
                                                                                genre: "AI Generated",
                                                                                duration: gen.durationSeconds,
                                                                                createdAt: gen.generatedAt,
                                                                                aiDisclosure: FULLY_AI_GENERATED,
                                                                                source: "remote",
                                                                                remoteUrl: gen.audioUri ? (gen.audioUri.startsWith('http') ? gen.audioUri : `${API_BASE}/${gen.audioUri.replace(/^\//, '')}`) : undefined,
                                                                            };
                                                                            void playQueue([asTrack], 0);
                                                                        }}
                                                                        type="button"
                                                                        title={tLibraryPage("play")}
                                                                    >
                                                                        ▶
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Generation Detail Modal */}
                                            {selectedGeneration && (
                                                <div className="ai-detail-overlay" onClick={() => setSelectedGeneration(null)}>
                                                    <div className="ai-detail-modal" onClick={(e) => e.stopPropagation()}>
                                                        <button className="ai-detail-close" onClick={() => setSelectedGeneration(null)} type="button">✕</button>
                                                        <h3 className="ai-detail-title">{tLibraryPage("ai.details")}</h3>
                                                        <div className="ai-detail-field">
                                                            <span className="ai-detail-label">{tLibraryPage("ai.prompt")}</span>
                                                            <p className="ai-detail-value">{selectedGeneration.prompt}</p>
                                                        </div>
                                                        {selectedGeneration.negativePrompt && (
                                                            <div className="ai-detail-field">
                                                                <span className="ai-detail-label">{tLibraryPage("ai.negativePrompt")}</span>
                                                                <p className="ai-detail-value">{selectedGeneration.negativePrompt}</p>
                                                            </div>
                                                        )}
                                                        <div className="ai-detail-grid">
                                                            <div className="ai-detail-field">
                                                                <span className="ai-detail-label">{tLibraryPage("ai.provider")}</span>
                                                                <span className="ai-detail-value">{selectedGeneration.provider}</span>
                                                            </div>
                                                            <div className="ai-detail-field">
                                                                <span className="ai-detail-label">{tLibraryPage("ai.seed")}</span>
                                                                <span className="ai-detail-value">{selectedGeneration.seed ?? tLibraryPage("ai.random")}</span>
                                                            </div>
                                                            <div className="ai-detail-field">
                                                                <span className="ai-detail-label">{tLibraryPage("column.duration")}</span>
                                                                <span className="ai-detail-value">{selectedGeneration.durationSeconds}s</span>
                                                            </div>
                                                            <div className="ai-detail-field">
                                                                <span className="ai-detail-label">{tLibraryPage("ai.costOne")}</span>
                                                                <span className="ai-detail-value">${selectedGeneration.cost.toFixed(2)}</span>
                                                            </div>
                                                        </div>
                                                        <div className="ai-detail-field">
                                                            <span className="ai-detail-label">{tLibraryPage("ai.generated")}</span>
                                                            <span className="ai-detail-value">{new Date(selectedGeneration.generatedAt).toLocaleString(activeLocale())}</span>
                                                        </div>
                                                        <div className="ai-detail-actions">
                                                            <button
                                                                className="result-action-btn"
                                                                onClick={() => {
                                                                    const asTrack: LocalTrack = {
                                                                        id: selectedGeneration.trackId,
                                                                        catalogTrackId: selectedGeneration.trackId,
                                                                        artistId: selectedGeneration.artistId,
                                                                        title: selectedGeneration.prompt.slice(0, 60),
                                                                        artist: "AI (Lyria)",
                                                                        album: tLibraryPage("tab.ai"),
                                                                        albumArtist: "AI (Lyria)",
                                                                        year: null,
                                                                        genre: "AI Generated",
                                                                        duration: selectedGeneration.durationSeconds,
                                                                        createdAt: selectedGeneration.generatedAt,
                                                                        aiDisclosure: FULLY_AI_GENERATED,
                                                                        source: "remote",
                                                                        remoteUrl: selectedGeneration.audioUri ? (selectedGeneration.audioUri.startsWith('http') ? selectedGeneration.audioUri : `${API_BASE}/${selectedGeneration.audioUri.replace(/^\//, '')}`) : undefined,
                                                                    };
                                                                    void playQueue([asTrack], 0);
                                                                }}
                                                                type="button"
                                                            >
                                                                {tLibraryPage("ai.play")}
                                                            </button>
                                                            <Link href="/create">
                                                                <button className="result-action-btn primary" type="button">
                                                                    {tLibraryPage("ai.createNew")}
                                                                </button>
                                                            </Link>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </Card>



                {contextMenu && (
                    <ContextMenu
                        x={contextMenu.x}
                        y={contextMenu.y}
                        items={contextMenu.items}
                        onClose={() => setContextMenu(null)}
                    />
                )}

                {locationTrack && (
                    <FileLocationDialog track={locationTrack} onClose={() => setLocationTrack(null)} />
                )}
                {editRequest && (
                    <EditLocalDetailsDialog
                        tracks={editRequest.tracks}
                        mode={editRequest.mode}
                        onClose={() => setEditRequest(null)}
                        onSaved={(updated) => void handleLocalEditsSaved(updated)}
                    />
                )}

                {addMusic && <AddMusicDialog tracks={addMusic.tracks} onClose={() => setAddMusic(null)} />}

                <ConfirmDialog
                    isOpen={takeOffline !== null}
                    title={tOwn("takeOfflineTitle")}
                    message={tOwn("takeOfflineMessage", { name: takeOffline?.title ?? "" })}
                    confirmLabel={tOwn("takeOfflineConfirm")}
                    variant="warning"
                    onConfirm={confirmTakeOffline}
                    onCancel={() => setTakeOffline(null)}
                />

                <ConfirmDialog
                    isOpen={removalRequest !== null}
                    title={removalRequest?.title ?? tLibraryPage("remove.title")}
                    message={removalRequest?.message ?? ""}
                    confirmLabel={tLibraryPage("menu.remove")}
                    variant="danger"
                    onConfirm={confirmRemoval}
                    onCancel={() => setRemovalRequest(null)}
                />

                {releaseTarget && token && releaseTarget.deliveryHeldUntil && (
                    <ReleaseHeldDeliveryDialog
                        token={token}
                        surface="stem_purchase"
                        subjectId={releaseTarget.id}
                        subjectLabel={releaseTarget.title}
                        heldUntil={releaseTarget.deliveryHeldUntil}
                        onClose={() => setReleaseTarget(null)}
                        onReleased={() => {
                            setReleaseTarget(null);
                            addToast({
                                type: "success",
                                title: tLibraryPage("delivery.requested"),
                                message: tLibraryPage("delivery.requestedBody"),
                            });
                            void fetchCollection();
                        }}
                    />
                )}

                {/* Artwork Preview Modal */}
                {hoveredArtwork && (
                    <div className="artwork-preview-overlay">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={hoveredArtwork.url}
                            alt={hoveredArtwork.title}
                            className="artwork-preview-image"
                        />
                        <MarqueeText text={hoveredArtwork.title} className="artwork-preview-title" />
                    </div>
                )}
            </main>
        </AuthGate>
    );
}

// useSearchParams() bails this page out of static prerendering up to the nearest
// Suspense boundary, so the boundary lives here rather than around the whole app
// shell (#2290). The fallback is empty on purpose: the shell chrome stays inline.
export default function LibraryPage() {
  return (
    <Suspense fallback={null}>
      <LibraryPageContent />
    </Suspense>
  );
}
