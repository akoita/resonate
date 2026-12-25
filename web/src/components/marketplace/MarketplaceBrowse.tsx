"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useWebSockets, type MarketplaceUpdate } from "../../hooks/useWebSockets";
import { useBuyStem } from "../../hooks/useContracts";
import { usePaymentAssets } from "../../hooks/usePaymentAssets";
import { useToast } from "../ui/Toast";
import { useAuth } from "../auth/AuthProvider";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { API_BASE, getReleaseArtworkUrl, viewerAuthHeaders, type AiDisclosure } from "../../lib/api";
import { AiDisclosureBadge } from "../content/AiDisclosureBadge";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import {
    findPaymentAssetForToken,
    formatPaymentAmount,
    paymentAssetSymbol,
} from "../../lib/payments";
import { ExpiryBadge } from "./ExpiryBadge";
import { AddToCrateControl } from "./AddToCrateControl";
import { BuyModal } from "./BuyModal";
import type { LicenseType } from "./LicenseTypeSelector";
import { StemSourceBadge } from "../stem/StemSourceBadge";
import { STEM_SOURCE_FILTERS, resolveStemSource, type StemSource, type StemSourceFilter } from "../../lib/stemSource";
import { buildMarketplaceListingsParams } from "../../lib/marketplaceListingsQuery";
import { artistProfileHref, catalogArtistHref } from "../../lib/artistRoutes";
import { PURCHASED_STEMS_HREF } from "../../lib/ownedStems";
import { groupListingsByStem, groupTierOrder } from "../../lib/marketplaceStemGroups";
import "../../styles/marketplace.css";
import { useSurfaceEnabled } from "../../hooks/useProductSurfaces";
import "../../styles/license-badges.css";
import type { Translator } from "../../i18n/translator";

/** Resolve a potentially-relative backend path to a full URL */
function resolveUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (path.startsWith("http")) return path;
  if (path.startsWith("/default-stem-cover")) return path;
  return `${API_BASE}${path}`;
}

interface ListingData {
    listingId: string;
    tokenId: string;
    chainId: number;
    seller: string;
    price: string;
    paymentToken?: string;
    licenseType?: LicenseType;
    tierListings?: Partial<Record<LicenseType, string>> | null;
    amount: string;
    status: string;
    expiresAt: string;
    stem: {
        id: string;
        title: string;
        type: string;
        track?: string;
        trackId?: string;
        artist?: string;
        genre?: string;
        artworkUrl?: string;
        uri?: string;
        artistId?: string;
        releaseId?: string;
        isAiGenerated?: boolean;
        aiDisclosure?: AiDisclosure | null;
        generationProvider?: string;
        synthIdVerified?: boolean;
        synthIdConfidence?: number;
        /** `official` (lossless, from the artist) or `separated` (AI) (#1976). */
        source?: StemSource | null;
        sourceLabel?: string | null;
        separationModel?: string | null;
    } | null;
}

type StemPricing = {
    basePlayPriceUsd: number;
    remixLicenseUsd: number;
    commercialLicenseUsd: number;
};

const LICENSE_LABELS: Record<LicenseType, Parameters<Translator<"Marketplace">>[0]> = {
    personal: "license.personal",
    remix: "license.remix",
    commercial: "license.commercial",
};

const STEM_TYPES = ["all", "vocals", "drums", "bass", "melody", "guitar", "piano", "other"] as const;
const SORT_OPTIONS = [
    { value: "newest", labelKey: "sort.newest" },
    { value: "price_asc", labelKey: "sort.priceUp" },
    { value: "price_desc", labelKey: "sort.priceDown" },
    { value: "ending_soon", labelKey: "sort.endingSoon" },
] as const;
const PAGE_SIZE = 24;

function stemTypeBadgeClass(type: string): string {
    const t = type.toLowerCase();
    if (t === "vocals") return "stem-type-badge--vocals";
    if (t === "drums") return "stem-type-badge--drums";
    if (t === "bass") return "stem-type-badge--bass";
    if (t === "melody") return "stem-type-badge--melody";
    return "stem-type-badge--other";
}

function formatPrice(weiStr: string, t: Translator<"Marketplace">): string {
    try {
        const wei = Number(weiStr);
        if (wei === 0) return t("free");
        const eth = wei / 1e18;
        if (eth < 0.0001) return "<0.0001";
        if (eth >= 1) return eth.toFixed(2);
        return eth.toFixed(4);
    } catch { return "—"; }
}

function ListingArtwork({
    src,
    alt,
}: {
    src?: string;
    alt: string;
}) {
    const [failed, setFailed] = useState(false);

    if (!src || failed) {
        return (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: "100%", background: "rgba(255,255,255,0.02)" }}>
                <span style={{ fontSize: 40, opacity: 0.15 }}>🎵</span>
            </div>
        );
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={alt}
            onError={() => setFailed(true)}
        />
    );
}

type MarketplaceBrowseProps = {
    /**
     * Heading element for the "Own the stems." hero title. The page that hosts
     * the browser owns the h1, so embedded use passes 2.
     */
    headingLevel?: 1 | 2;
};

/**
 * Public stem-license browser: search, filters, listing cards, live updates and
 * the buy flow. Rendered as the "Browse stems" tab of /crates (#2032).
 */
export function MarketplaceBrowse({ headingLevel = 1 }: MarketplaceBrowseProps = {}) {
    const t = useTranslations("Marketplace");
    const say = useKnownText();
    // Product surface switch (#2658): listings stay browsable, buying is hidden.
    const stemPurchasesEnabled = useSurfaceEnabled("stemPurchases");
    const HeroHeading = headingLevel === 2 ? "h2" : "h1";

    // ---- State ----
    const [listings, setListings] = useState<ListingData[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [stemType, setStemType] = useState("all");
    const [selectedGenre, setSelectedGenre] = useState("all");
    const [selectedArtist, setSelectedArtist] = useState("all");
    const [sortBy, setSortBy] = useState("newest");
    // Source filter (#1976): the artist's lossless stems or the AI-separated ones.
    const [sourceFilter, setSourceFilter] = useState<StemSourceFilter>("all");
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [playingId, setPlayingId] = useState<string | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [offset, setOffset] = useState(0);
    const [pricingMap, setPricingMap] = useState<Record<string, StemPricing>>({});
    const [hideOwnListings, setHideOwnListings] = useState(true);
    const [buyModalListing, setBuyModalListing] = useState<{
        listingId: string;
        stemId: string;
        artistId?: string;
        chainId: number;
        licenseType: LicenseType;
        listing: ListingData;
    } | null>(null);
    const [hasStaleData, setHasStaleData] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const lastSearchAnalyticsKeyRef = useRef<string | null>(null);

    // Auto-hide the sticky filter bar on scroll-down (phone only).
    // On narrow viewports the bar occupies ~40-50% of the visible
    // content area while scrolling the listing grid, so we slide it
    // up when the user is clearly browsing and bring it back on any
    // upward scroll gesture. Desktop is unchanged.
    const [stickyHidden, setStickyHidden] = useState(false);
    const lastScrollRef = useRef(0);
    useEffect(() => {
        const scrollEl = document.querySelector(".app-content") as HTMLElement | null;
        if (!scrollEl) return;
        const onScroll = () => {
            const y = scrollEl.scrollTop;
            const delta = y - lastScrollRef.current;
            if (Math.abs(delta) < 8) return;
            if (y < 120) {
                setStickyHidden(false);
            } else if (delta > 0) {
                setStickyHidden(true);
            } else {
                setStickyHidden(false);
            }
            lastScrollRef.current = y;
        };
        scrollEl.addEventListener("scroll", onScroll, { passive: true });
        return () => scrollEl.removeEventListener("scroll", onScroll);
    }, []);
    const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const { pending: buyPending } = useBuyStem();
    const { addToast } = useToast();
    const { address: walletAddress, smartAccountAddress, token } = useAuth();
    const { chainId } = useZeroDev();
    const { assets: paymentAssets } = usePaymentAssets(chainId);

    // Use the smart account address (on-chain identity) as the signer address.
    // In the unified AA path, the Kernel account IS the on-chain identity.
    const [signerAddress, setSignerAddress] = useState<string | null>(null);
    useEffect(() => {
        const addr = smartAccountAddress || walletAddress;
        setSignerAddress(addr ? addr.toLowerCase() : null);
    }, [walletAddress, smartAccountAddress]);

    // ---- Search debounce ----
    useEffect(() => {
        if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
        searchTimerRef.current = setTimeout(() => {
            setDebouncedSearch(search);
        }, 400);
        return () => { if (searchTimerRef.current) clearTimeout(searchTimerRef.current); };
    }, [search]);

    // ---- Fetch listings ----
    const fetchListings = useCallback(async (append = false) => {
        try {
            const currentOffset = append ? offset : 0;
            if (!append) {
                if (listings.length === 0) setLoading(true);
                setOffset(0);
            }
            setError(null);

            const params = buildMarketplaceListingsParams({
                limit: PAGE_SIZE,
                offset: currentOffset,
                sortBy,
                search: debouncedSearch,
                source: sourceFilter,
                excludeSeller: hideOwnListings ? signerAddress : null,
            });

            const res = await fetch(`/api/contracts/listings?${params.toString()}`);
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || t("error.fetch", { status: res.status }));
            }
            const data = await res.json();
            const newListings: ListingData[] = data.listings || [];

            // Deduplicate by listingId — the API or Load-More overlap
            // can produce entries with the same listingId.
            const dedupe = (arr: ListingData[]) => {
                const seen = new Map<string, ListingData>();
                for (const l of arr) seen.set(l.listingId, l);
                return Array.from(seen.values());
            };

            if (append) {
                setListings(prev => dedupe([...prev, ...newListings]));
            } else {
                setListings(dedupe(newListings));
            }
            setHasMore(newListings.length === PAGE_SIZE);
        } catch (err) {
            console.error("Marketplace fetch error:", err);
            setError(err instanceof Error ? err.message : t("error.load"));
            if (!append) setListings([]);
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, sortBy, sourceFilter, offset, listings.length, hideOwnListings, signerAddress, t]);

    // ---- Refetch when sort, search, or signer changes ----
    // Guard: if the user is logged in and wants to hide own listings,
    // wait until signerAddress has resolved before fetching — otherwise
    // the first fetch returns unfiltered results that flash on screen.
    useEffect(() => {
        if (hideOwnListings && walletAddress && !signerAddress) return;
        fetchListings(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearch, sortBy, sourceFilter, hideOwnListings, signerAddress]);

    useEffect(() => {
        const normalized = debouncedSearch.trim();
        if (!normalized) return;
        const analyticsKey = JSON.stringify({
            q: normalized,
            stemType,
            selectedGenre,
            selectedArtist,
            sortBy,
        });
        if (lastSearchAnalyticsKeyRef.current === analyticsKey) return;
        lastSearchAnalyticsKeyRef.current = analyticsKey;
        void recordProductAnalytics(token, "search.submitted", {
            source: "marketplace",
            subjectType: "marketplace_listing",
            payload: {
                surface: "marketplace",
                queryLength: normalized.length,
                hasStemTypeFilter: stemType !== "all",
                hasGenreFilter: selectedGenre !== "all",
                hasArtistFilter: selectedArtist !== "all",
                sortBy,
            },
        });
    }, [debouncedSearch, selectedArtist, selectedGenre, sortBy, stemType, token]);

    // ---- Fetch batch pricing for license badges ----
    const batchStemIdsKey = useMemo(() => {
        const stemIds = listings
            .map(l => l.stem?.id)
            .filter((id): id is string => !!id);
        return [...new Set(stemIds)].sort().join(",");
    }, [listings]);

    useEffect(() => {
        if (!batchStemIdsKey) return;
        fetch(`${API_BASE}/api/stem-pricing/batch-get?stemIds=${batchStemIdsKey}`, { headers: viewerAuthHeaders() })
            .then(res => res.json())
            .then(data => setPricingMap(data))
            .catch(err => console.error("Batch pricing fetch error:", err));
    }, [batchStemIdsKey]);

    // One card per stem (#2041): a stem listed under several license tiers
    // has one listing per tier; group them so each card offers its tiers.
    const tierListingsByStem = useMemo(() => {
        const byStem: Record<string, Partial<Record<LicenseType, string>>> = {};
        for (const group of groupListingsByStem(listings)) {
            const stemId = group.primary.stem?.id;
            if (stemId) byStem[stemId] = group.tierListingIds;
        }
        return byStem;
    }, [listings]);

    // ---- Real-time marketplace updates via WebSocket ----
    const listingsCountRef = useRef(0);
    useEffect(() => { listingsCountRef.current = listings.length; }, [listings.length]);

    // Deduplicate listing_created events — both notify-listing and indexer emit them
    const recentCreatedRef = useRef<Set<string>>(new Set());

    const handleMarketplaceUpdate = useCallback((update: MarketplaceUpdate) => {
        switch (update.type) {
            case 'created': {
                // Deduplicate: skip if we've seen this tokenId in the last 30s
                const dedupeKey = update.tokenId || update.listingId || '';
                if (recentCreatedRef.current.has(dedupeKey)) return;
                recentCreatedRef.current.add(dedupeKey);
                setTimeout(() => recentCreatedRef.current.delete(dedupeKey), 30000);

                addToast({ type: "success", title: t("toast.newTitle"), message: t("toast.newBody") });
                // Poll: fetch listings and check if count increased. Only show
                // stale-data banner if ALL attempts fail to find the new item.
                setHasStaleData(false);
                const countBefore = listingsCountRef.current;
                const MAX_ATTEMPTS = 3;
                const doPoll = async (attempt: number) => {
                    await fetchListings(false);
                    // Give React a tick to update the ref via the useEffect
                    await new Promise(r => setTimeout(r, 200));
                    if (listingsCountRef.current > countBefore) {
                        setHasStaleData(false);
                        return; // found it
                    }
                    if (attempt >= MAX_ATTEMPTS) {
                        setHasStaleData(true); // give up, show banner
                        return;
                    }
                    // Wait 5s before next attempt
                    setTimeout(() => doPoll(attempt + 1), 5000);
                };
                doPoll(1);
                break;
            }
            case 'sold':
                setListings(prev => prev.map(l => {
                    if (l.listingId === update.listingId) {
                        const remaining = Number(l.amount) - Number(update.amount);
                        if (remaining <= 0) return null;
                        return { ...l, amount: String(remaining) };
                    }
                    return l;
                }).filter((l): l is ListingData => l !== null));
                break;
            case 'cancelled':
                setListings(prev => prev.filter(l => l.listingId !== update.listingId));
                break;
        }
    }, [addToast, fetchListings, t]);

    useWebSockets(undefined, undefined, undefined, handleMarketplaceUpdate);

    // ---- Derived data ----
    const genres = useMemo(() => {
        const s = new Set<string>();
        listings.forEach(l => { if (l.stem?.genre) s.add(l.stem.genre); });
        return Array.from(s).sort();
    }, [listings]);

    const artists = useMemo(() => {
        const s = new Set<string>();
        listings.forEach(l => { if (l.stem?.artist) s.add(l.stem.artist); });
        return Array.from(s).sort();
    }, [listings]);

    const filteredListings = useMemo(() => listings.filter(l => {
        if (stemType !== "all" && l.stem?.type?.toLowerCase() !== stemType) return false;
        if (selectedGenre !== "all" && l.stem?.genre !== selectedGenre) return false;
        if (selectedArtist !== "all" && l.stem?.artist !== selectedArtist) return false;
        return true;
    }), [listings, stemType, selectedGenre, selectedArtist]);

    const stemGroups = useMemo(() => groupListingsByStem(filteredListings), [filteredListings]);

    const hasActiveFilters = stemType !== "all" || selectedGenre !== "all" || selectedArtist !== "all" || search !== "";
    const formatListingPayment = useCallback((listing: ListingData) => {
        const asset = findPaymentAssetForToken(paymentAssets, chainId, listing.paymentToken);
        const symbol = paymentAssetSymbol(asset, listing.paymentToken);
        const decimals = asset?.decimals ?? 18;
        try {
            return {
                amount: formatPaymentAmount(listing.price, decimals),
                symbol,
            };
        } catch {
            return {
                amount: formatPrice(listing.price, t),
                symbol,
            };
        }
    }, [chainId, paymentAssets, t]);

    // ---- Handlers ----

    const togglePlay = (id: string, uri: string) => {
        if (playingId === id) {
            audioRef.current?.pause();
            setPlayingId(null);
        } else {
            if (audioRef.current) {
                audioRef.current.src = uri;
                audioRef.current.play().catch(err => {
                    console.error("Playback failed:", err);
                    addToast({ type: "error", title: t("toast.playbackTitle"), message: t("toast.playbackBody") });
                    setPlayingId(null);
                });
                setPlayingId(id);
            }
        }
    };

    const handleLoadMore = () => {
        const newOffset = offset + PAGE_SIZE;
        setOffset(newOffset);
        fetchListings(true);
    };

    const clearFilters = () => {
        setStemType("all");
        setSelectedGenre("all");
        setSelectedArtist("all");
        setSearch("");
        setHideOwnListings(true);
    };

    const openBuyModal = (
        listing: ListingData,
        tierChoice?: { licenseType: LicenseType; listingId: string },
    ) => {
        void recordProductAnalytics(token, "marketplace.listing_viewed", {
            source: "marketplace_grid",
            subjectType: "marketplace_listing",
            subjectId: listing.listingId,
            payload: {
                listingId: listing.listingId,
                stemId: listing.stem?.id,
                artistId: listing.stem?.artistId,
                releaseId: listing.stem?.releaseId,
                licenseType: listing.licenseType ?? "personal",
                surface: "marketplace",
                fromSearch: Boolean(debouncedSearch.trim()),
            },
        });
        void recordProductAnalytics(token, "marketplace.checkout_started", {
            source: "marketplace_grid",
            subjectType: "marketplace_listing",
            subjectId: listing.listingId,
            payload: {
                listingId: listing.listingId,
                stemId: listing.stem?.id,
                artistId: listing.stem?.artistId,
                licenseType: listing.licenseType ?? "personal",
                surface: "marketplace",
            },
        });
        if (debouncedSearch.trim()) {
            void recordProductAnalytics(token, "search.result_clicked", {
                source: "marketplace",
                subjectType: listing.stem?.id ? "stem" : "marketplace_listing",
                subjectId: listing.stem?.id || listing.listingId,
                payload: {
                    surface: "marketplace",
                    resultType: "marketplace_listing",
                    listingId: listing.listingId,
                    stemId: listing.stem?.id,
                    artistId: listing.stem?.artistId,
                    resultRank: filteredListings.findIndex((item) => item.listingId === listing.listingId) + 1,
                },
            });
        }
        setBuyModalListing({
            listingId: tierChoice?.listingId ?? listing.listingId,
            stemId: listing.stem?.id || "",
            artistId: listing.stem?.artistId,
            chainId: listing.chainId,
            licenseType: tierChoice?.licenseType ?? listing.licenseType ?? "personal",
            listing,
        });
    };

    // ---- Render ----
    return (
        <div className="marketplace-page">
            {/* Hero Header */}
            <div className="marketplace-hero">
                <div className="marketplace-hero__main">
                    <div>
                        <div className="marketplace-kicker">{t("eyebrow")}</div>
                        <HeroHeading className="marketplace-title" data-testid="marketplace-title">
                            {t("title")}
                        </HeroHeading>
                        <p className="marketplace-subtitle">
                            {t("lead")}{" "}
                            <span className="marketplace-subtitle__stat">{t("live", { count: filteredListings.length })}</span>.
                        </p>
                    </div>
                    <div className="marketplace-hero__actions">
                        {/* The library needs sign-in: no link for signed-out visitors. */}
                        {signerAddress && (
                            <Link href={PURCHASED_STEMS_HREF} className="marketplace-secondary-link">
                                {t("myStems")}
                            </Link>
                        )}
                        <Link href="/artist/listings" className="marketplace-secondary-link">
                            {t("manage")}
                        </Link>
                        <Link href="/artist/upload" className="marketplace-action-btn marketplace-action-btn--link">
                            {t("uploadMint")}
                        </Link>
                    </div>
                </div>
            </div>

            {/* Sticky Search + Filter Controls */}
            <div className={`marketplace-sticky-controls${stickyHidden ? " is-hidden" : ""}`}>
                {/* Search */}
                <div className="marketplace-search">
                    <span className="marketplace-search__icon">🔍</span>
                    <input
                        type="text"
                        className="marketplace-search__input"
                        aria-label={t("searchAria")}
                        placeholder={t("searchPlaceholder")}
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        data-testid="marketplace-search"
                    />
                </div>

                {/* Filter Toolbar */}
                <div className="marketplace-toolbar" data-testid="filter">
                    {/* Stem Type segmented control (toggle buttons, not tabs:
                        they filter the grid rather than switching panels) */}
                    <div className="marketplace-segment" role="group" aria-label={t("stemTypeAria")}>
                        {STEM_TYPES.map(type => (
                            <button
                                key={type}
                                type="button"
                                aria-pressed={stemType === type}
                                className={`marketplace-segment__btn ${stemType === type ? "marketplace-segment__btn--active" : ""}`}
                                onClick={() => setStemType(type)}
                            >
                                {type === "all" ? t("all") : t("stemTypeName", { type })}
                            </button>
                        ))}
                    </div>

                    <div className="toolbar-sep" />

                    {/* Source: the artist's lossless stems or the AI-separated ones (#1976) */}
                    <select
                        className="marketplace-select"
                        aria-label={t("sourceAria")}
                        value={sourceFilter}
                        onChange={e => setSourceFilter(e.target.value as StemSourceFilter)}
                        data-testid="marketplace-source-filter"
                    >
                        {STEM_SOURCE_FILTERS.map(option => (
                            <option key={option.value} value={option.value}>{say(option.label)}</option>
                        ))}
                    </select>

                    {/* Sort */}
                    <select
                        className="marketplace-select"
                        aria-label={t("sortAria")}
                        value={sortBy}
                        onChange={e => setSortBy(e.target.value)}
                        data-testid="marketplace-sort"
                    >
                        {SORT_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{t(opt.labelKey)}</option>
                        ))}
                    </select>

                    {/* Artist dropdown */}
                    {artists.length > 0 && (
                        <select
                            className="marketplace-select"
                            aria-label={t("artistAria")}
                            value={selectedArtist}
                            onChange={e => setSelectedArtist(e.target.value)}
                        >
                            <option value="all">{t("allArtists")}</option>
                            {artists.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                    )}

                    {/* Genre dropdown */}
                    {genres.length > 0 && (
                        <select
                            className="marketplace-select"
                            aria-label={t("genreAria")}
                            value={selectedGenre}
                            onChange={e => setSelectedGenre(e.target.value)}
                        >
                            <option value="all">{t("allGenres")}</option>
                            {genres.map(g => <option key={g} value={g}>{g}</option>)}
                        </select>
                    )}

                    {/* Clear */}
                    {hasActiveFilters && (
                        <button className="marketplace-clear-btn" onClick={clearFilters}>
                            {t("clear")}
                        </button>
                    )}

                    {/* Hide own listings toggle */}
                    {signerAddress && (
                        <>
                            <div className="toolbar-sep" />
                            <label className="marketplace-toggle">
                                <input
                                    type="checkbox"
                                    checked={hideOwnListings}
                                    onChange={e => setHideOwnListings(e.target.checked)}
                                />
                                <span className="marketplace-toggle__slider" />
                                <span className="marketplace-toggle__label">{t("hideMine")}</span>
                            </label>
                            <Link href={PURCHASED_STEMS_HREF} className="marketplace-manage-link">
                                {t("myStems")}
                            </Link>
                            <Link href="/artist/listings" className="marketplace-manage-link">
                                {t("manageMine")}
                            </Link>
                        </>
                    )}
                </div>
            </div>

            {/* Content */}
            {loading ? (
                <div className="marketplace-grid">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="stem-card-skeleton">
                            <div className="stem-card-skeleton__art" />
                            <div className="stem-card-skeleton__body">
                                <div className="stem-card-skeleton__line" />
                                <div className="stem-card-skeleton__line stem-card-skeleton__line--short" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : error ? (
                <div className="marketplace-error">
                    <p>{t("loadError", { error })}</p>
                    <button className="marketplace-error__retry" onClick={() => fetchListings(false)}>
                        {t("retry")}
                    </button>
                </div>
            ) : filteredListings.length === 0 ? (
                <div className="marketplace-empty">
                    <div className="marketplace-empty__icon">🎵</div>
                    <h3 className="marketplace-empty__title">
                        {hasActiveFilters ? t("empty.noMatch") : t("empty.none")}
                    </h3>
                    <p className="marketplace-empty__text">
                        {hasActiveFilters
                            ? t("empty.adjust")
                            : t("empty.first")}
                    </p>
                    {!hasActiveFilters && (
                        <Link href="/artist/upload" className="stem-card__buy" style={{ marginTop: 8, textDecoration: "none", display: "inline-block" }}>
                            {t("uploadMintCta")}
                        </Link>
                    )}
                </div>
            ) : (
                <>
                    {hasStaleData && (
                        <div className="marketplace-stale-banner" style={{
                            display: "flex", alignItems: "center", justifyContent: "space-between",
                            padding: "10px 16px", marginBottom: 16, borderRadius: 8,
                            background: "rgba(255, 170, 0, 0.1)", border: "1px solid rgba(255, 170, 0, 0.3)",
                            color: "#ffaa00", fontSize: 14,
                        }}>
                            <span>{t("stale")}</span>
                            <button
                                onClick={() => { setHasStaleData(false); fetchListings(false); }}
                                style={{
                                    background: "rgba(255, 170, 0, 0.2)", border: "1px solid rgba(255, 170, 0, 0.4)",
                                    color: "#ffaa00", borderRadius: 6, padding: "4px 12px", cursor: "pointer",
                                    fontSize: 13, marginLeft: 12,
                                }}
                            >
                                {t("refresh")}
                            </button>
                        </div>
                    )}
                    <div className="marketplace-grid">
                        {stemGroups.map(({ key: groupKey, primary: listing, tiers: groupTiers, tierListingIds }) => (
                            <div
                                key={groupKey}
                                className="stem-card"
                                data-testid="stem-card"
                                draggable={!!listing.stem}
                                onDragStart={(e) => {
                                    if (!listing.stem) return;
                                    const payload = JSON.stringify({
                                        type: "track",
                                        id: listing.stem.id,
                                        title: listing.stem.title || t("stem"),
                                        artist: listing.stem.artist || t("unknownArtist"),
                                    });
                                    e.dataTransfer.setData("application/json", payload);
                                    e.dataTransfer.setData("text/plain", payload);
                                    e.dataTransfer.effectAllowed = "copy";
                                }}
                            >
                                {/* Artwork */}
                                <div className="stem-card__artwork">
                                    <ListingArtwork
                                        src={resolveUrl(listing.stem?.artworkUrl) ?? (listing.stem?.releaseId ? getReleaseArtworkUrl(listing.stem.releaseId) : undefined)}
                                        alt={listing.stem?.title || t("stem")}
                                    />

                                    {/* Badges */}
                                    <div className="stem-card__badges">
                                        {listing.stem?.aiDisclosure ? (
                                            <AiDisclosureBadge disclosure={listing.stem.aiDisclosure} />
                                        ) : listing.stem?.isAiGenerated && (
                                            <span className="stem-type-badge stem-type-badge--ai" title={listing.stem.generationProvider || t("aiGenerated")}>
                                                {t("aiBadge")}
                                            </span>
                                        )}
                                        {listing.stem?.synthIdVerified && (
                                            <span
                                                className="stem-type-badge stem-type-badge--synthid"
                                                title={t("synthTitle", { synthIdConfidence: Math.round((listing.stem.synthIdConfidence ?? 0) * 100) })}
                                            >
                                                {t("synthBadge")}
                                            </span>
                                        )}
                                        {listing.stem?.type && (
                                            <span className={`stem-type-badge ${stemTypeBadgeClass(listing.stem.type)}`}>
                                                {listing.stem.type}
                                            </span>
                                        )}
                                        <StemSourceBadge
                                            source={resolveStemSource(listing.stem)}
                                            separationModel={listing.stem?.separationModel}
                                        />
                                        <ExpiryBadge expiresAt={listing.expiresAt} />
                                    </div>

                                    {/* Play overlay */}
                                    {listing.stem?.uri && (
                                        <div className="stem-card__play-overlay" onClick={() => {
                                            // #2689: a started preview counts on the preview measures page.
                                            if (playingId !== listing.listingId) {
                                                void recordProductAnalytics(token, "marketplace.stem_previewed", {
                                                    subjectType: "stem",
                                                    subjectId: listing.stem!.id,
                                                    source: "marketplace",
                                                    payload: { stemId: listing.stem!.id, source: "marketplace" },
                                                });
                                            }
                                            togglePlay(listing.listingId, `${API_BASE}/catalog/stems/${listing.stem!.id}/preview`);
                                        }}>
                                            <div className="stem-card__play-btn">
                                                {playingId === listing.listingId ? "⏸" : "▶"}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Body */}
                                <div className="stem-card__body">
                                    <div className="stem-card__title">
                                        {/* Stretched link (.stem-card__title-link::after
                                            covers the card): clicking anywhere outside the
                                            play / buy / inner links opens the stem page. */}
                                        <Link
                                            href={`/stem/${listing.tokenId}`}
                                            title={t("detailsTitle")}
                                            className="stem-card__title-link"
                                        >
                                            {listing.stem?.title}
                                        </Link>
                                    </div>
                                    <div className="stem-card__sub">
                                        {listing.stem?.releaseId ? (
                                            <Link href={`/release/${listing.stem.releaseId}`} style={{ color: "inherit", textDecoration: "none" }}>
                                                {listing.stem?.track}
                                            </Link>
                                        ) : listing.stem?.track}
                                        {listing.stem?.artist && (
                                            <>
                                                {" · "}
                                                {listing.stem?.artist ? (
                                                    // The name is the release's credit; `stem.artistId` is the uploading account, so link the credit page (#1419).
                                                    <Link href={catalogArtistHref(listing.stem.artist)} style={{ color: "inherit", textDecoration: "none" }}>
                                                        <span>{listing.stem.artist}</span>
                                                    </Link>
                                                ) : <span>{listing.stem.artist}</span>}
                                            </>
                                        )}
                                    </div>

                                    {/* One quiet meta row: available tiers, editions */}
                                    <div className="stem-card__metarow">
                                        {(() => {
                                            const pageTiers = groupTierOrder({ tiers: groupTiers });
                                            const siblingTiers = (["remix", "commercial"] as const).filter(
                                                (tier) => !groupTiers[tier] && tierListingIds[tier],
                                            );
                                            if (pageTiers.length + siblingTiers.length <= 1) {
                                                return (
                                                    <span className={`stem-card__tier stem-card__tier--${listing.licenseType ?? "personal"}`}>
                                                        {t(LICENSE_LABELS[listing.licenseType ?? "personal"])}
                                                    </span>
                                                );
                                            }
                                            const isOwn = (seller: string) =>
                                                Boolean(signerAddress && seller.toLowerCase() === signerAddress);
                                            return (
                                                <>
                                                    {pageTiers.map((tier) => {
                                                        const tierListing = groupTiers[tier]!;
                                                        const price = formatListingPayment(tierListing);
                                                        const own = isOwn(tierListing.seller);
                                                        return (
                                                            <button
                                                                key={tier}
                                                                type="button"
                                                                className={`stem-card__tier stem-card__tier--${tier} stem-card__tier-chip`}
                                                                title={own
                                                                    ? t("yourListingTitle", { license: tier, amount: tierListing.amount })
                                                                    : t("buyTitleLeft", { license: tier, amount: tierListing.amount })}
                                                                disabled={own || buyPending || !stemPurchasesEnabled}
                                                                onClick={() => openBuyModal(listing, { licenseType: tier, listingId: tierListing.listingId })}
                                                            >
                                                                {t(LICENSE_LABELS[tier])} {price.amount} {price.symbol}
                                                            </button>
                                                        );
                                                    })}
                                                    {siblingTiers.map((tier) => (
                                                        <button
                                                            key={tier}
                                                            type="button"
                                                            className={`stem-card__tier stem-card__tier--${tier} stem-card__tier-chip`}
                                                            title={t("buyTitle", { license: tier })}
                                                            disabled={buyPending || isOwn(listing.seller) || !stemPurchasesEnabled}
                                                            onClick={() => openBuyModal(listing, { licenseType: tier, listingId: tierListingIds[tier]! })}
                                                        >
                                                            {t(LICENSE_LABELS[tier])}
                                                            {listing.stem?.id && pricingMap[listing.stem.id]?.[tier === "remix" ? "remixLicenseUsd" : "commercialLicenseUsd"] != null
                                                                ? ` $${pricingMap[listing.stem.id][tier === "remix" ? "remixLicenseUsd" : "commercialLicenseUsd"]}`
                                                                : ""}
                                                        </button>
                                                    ))}
                                                </>
                                            );
                                        })()}
                                        <span className="stem-card__editions">
                                            {t("left", { amount: listing.amount })}
                                        </span>
                                    </div>

                                    {/* Footer: price + action as one decisive row */}
                                    <div className="stem-card__footer">
                                        <span className="stem-card__price-value">
                                            {(() => {
                                                const price = formatListingPayment(listing);
                                                return <>{price.amount}<small>{price.symbol}</small></>;
                                            })()}
                                        </span>
                                        <div className="stem-card__actions">
                                            {listing.stem?.trackId && (
                                                <AddToCrateControl
                                                    trackId={listing.stem.trackId}
                                                    trackTitle={listing.stem.track}
                                                />
                                            )}
                                            {signerAddress && listing.seller.toLowerCase() === signerAddress ? (
                                                <span className="stem-card__own-label">{t("yourListing")}</span>
                                            ) : !stemPurchasesEnabled ? null : (
                                                <button
                                                    className="stem-card__buy"
                                                    onClick={() => openBuyModal(listing)}
                                                    disabled={buyPending}
                                                >
                                                    {t("buyNow")}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                        <Link href="/upload" className="stem-card--ghost" title={t("mintTitle")}>
                            <span className="stem-card--ghost__plus" aria-hidden>+</span>
                            <span>{t("mintOwn")}</span>
                        </Link>
                    </div>

                    {/* Load More */}
                    {hasMore && (
                        <div className="marketplace-load-more">
                            <button className="marketplace-load-more__btn" onClick={handleLoadMore}>
                                {t("loadMore")}
                            </button>
                        </div>
                    )}
                </>
            )}

            {buyModalListing && (
                <BuyModal
                    listingId={BigInt(buyModalListing.listingId)}
                    stemId={buyModalListing.stemId}
                    artistId={buyModalListing.artistId}
                    trackId={buyModalListing.listing.stem?.trackId}
                    trackTitle={buyModalListing.listing.stem?.track}
                    stemType={buyModalListing.listing.stem?.type}
                    artistName={buyModalListing.listing.stem?.artist}
                    listingChainId={buyModalListing.chainId}
                    licenseType={buyModalListing.licenseType}
                    initialListing={buyModalListing.listing}
                    stemSource={resolveStemSource(buyModalListing.listing.stem)}
                    separationModel={buyModalListing.listing.stem?.separationModel}
                    tierListings={buyModalListing.stemId ? tierListingsByStem[buyModalListing.stemId] : undefined}
                    tierPricesUsd={buyModalListing.stemId && pricingMap[buyModalListing.stemId] ? {
                        personal: pricingMap[buyModalListing.stemId].basePlayPriceUsd,
                        remix: pricingMap[buyModalListing.stemId].remixLicenseUsd,
                        commercial: pricingMap[buyModalListing.stemId].commercialLicenseUsd,
                    } : undefined}
                    isOpen={true}
                    onClose={() => setBuyModalListing(null)}
                    onSuccess={() => {
                        // The modal stays open on its success view, which
                        // shows the handoff (View in your library / Open in
                        // Remix Studio, #2042); Done or × closes it.
                        fetchListings(false);
                    }}
                />
            )}

            <audio ref={audioRef} onEnded={() => setPlayingId(null)} onError={() => setPlayingId(null)} />
        </div>
    );
}
