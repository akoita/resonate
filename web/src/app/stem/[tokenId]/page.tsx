"use client";

import { useRecordRecentView } from "../../../components/home/RecordRecentView";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
    useStemData,
    useTokenURI,
    useParentStems,
    useStemBalance,
    useTotalStems,
    useContractAddresses,
} from "../../../hooks/useContracts";
import { formatRoyaltyBps, isZeroAddress } from "../../../lib/contracts";
import { useAuth } from "../../../components/auth/AuthProvider";
import { ListStemModal } from "../../../components/marketplace/ListStemModal";
import { BuyModal, type BuyModalPurchase } from "../../../components/marketplace/BuyModal";
import type { LicenseType } from "../../../components/marketplace/LicenseTypeSelector";
import { RemixCta } from "../../../components/remix/RemixCta";
import ContentProtectionBadge from "../../../components/content-protection/ContentProtectionBadge";
import { API_BASE, getReleaseArtworkUrl, getRemixEligibility, viewerAuthHeaders } from "../../../lib/api";
import { recordProductAnalytics } from "../../../lib/productAnalytics";
import {
    applyPurchaseToListings,
    POST_PURCHASE_ELIGIBILITY_DELAYS_MS,
    postPurchaseNotice,
    type PostPurchaseSettling,
} from "../../../lib/postPurchase";
import { usePaymentAssets } from "../../../hooks/usePaymentAssets";
import { findPaymentAssetForToken, ZERO_PAYMENT_TOKEN } from "../../../lib/payments";
import { formatListingPrice, preferStablecoinListings } from "../../../lib/listingPricing";
import { orderArtworkSources, shortAddress, stemTypeTheme } from "../../../lib/stemPageTheme";
import { isStemSource } from "../../../lib/stemSource";
import { getChainExplorerAddressUrl } from "../../../lib/explorer";
import {
    buildTierRows,
    LicenseTiersPanel,
    StemHero,
} from "../../../components/stem/StemDetailSections";
import { type Address } from "viem";
import { useSurfaceEnabled } from "../../../hooks/useProductSurfaces";
import {
    FULLY_AI_NOT_FOR_SALE_LABEL,
    FULLY_AI_NOT_FOR_SALE_REASON,
    isFullyAiGenerated,
} from "../../../lib/fullyAiNotForSale";

type CatalogMeta = {
    name?: string;
    image?: string;
    attributes?: Array<{ trait_type: string; value: unknown }>;
    properties?: {
        stem_id?: string;
        track_id?: string;
        release_id?: string;
        remixable?: boolean;
        generation?: unknown;
        /** `official` or `separated`; absent on full-mix rows (#1976). */
        stem_source?: string;
        separation_model?: string | null;
        lossless?: boolean;
        /** Public AI disclosure level of the track (`all` = fully AI-generated). */
        ai_disclosure_level?: string;
    };
};

type StemListingRow = {
    listingId: string;
    tokenId: string;
    chainId: number;
    seller: string;
    price: string;
    paymentToken: string;
    licenseType?: LicenseType;
    amount: string;
    expiresAt: string;
    tierListings?: Partial<Record<LicenseType, string>> | null;
    stem?: {
        id: string;
        title?: string;
        type?: string;
        track?: string;
        artist?: string;
        trackId?: string;
        releaseId?: string;
        artistId?: string;
        isAiGenerated?: boolean;
    } | null;
};

type TierPricing = {
    basePlayPriceUsd?: number | null;
    remixLicenseUsd?: number | null;
    commercialLicenseUsd?: number | null;
};

export default function StemDetailPage() {
    const t = useTranslations("StemPage");
    // Product surface switch (#2658): no Buy entry point while buying is off.
    const stemPurchasesEnabled = useSurfaceEnabled("stemPurchases");
    const params = useParams();
    const tokenIdStr = params.tokenId as string;
    // Token ids are on-chain integers. A mistyped or stale link (a catalog stem
    // id, say) must show "not found", not crash the page on BigInt().
    const tokenIdValid = typeof tokenIdStr === "string" && /^\d+$/.test(tokenIdStr);
    const tokenId = tokenIdValid ? BigInt(tokenIdStr) : undefined;

    const { address, smartAccountAddress, token } = useAuth();
    const { chainId } = useContractAddresses();
    const { data: stemData, loading: stemLoading, error: stemError } = useStemData(tokenId);
    const { uri, loading: uriLoading } = useTokenURI(tokenId);
    const { parentIds, isRemix, loading: lineageLoading } = useParentStems(tokenId);
    // Editions can be held by either identity depending on the wallet path
    // (EOA-style kernel vs separate smart account); owner actions consider
    // both so neither setup loses "List for Sale".
    const { balance: addressBalance } = useStemBalance(
        tokenId,
        address as Address | undefined,
    );
    const { balance: smartAccountBalance } = useStemBalance(
        tokenId,
        smartAccountAddress as Address | undefined,
    );
    const balance =
        addressBalance > smartAccountBalance ? addressBalance : smartAccountBalance;
    const { total: totalStems } = useTotalStems();

    const [showListModal, setShowListModal] = useState(false);
    const [meta, setMeta] = useState<CatalogMeta | null>(null);
    const [metaState, setMetaState] = useState<"loading" | "ok" | "failed">("loading");
    const [listingRows, setListings] = useState<StemListingRow[]>([]);
    const [pricing, setPricing] = useState<TierPricing | null>(null);
    const [buyListing, setBuyListing] = useState<StemListingRow | null>(null);
    const [previewPlaying, setPreviewPlaying] = useState(false);
    // Bumped after a purchase: refetches listings and remounts the Remix CTA
    // so the page reflects the new license without a reload.
    const [refreshNonce, setRefreshNonce] = useState(0);
    // Post-purchase eligibility settling (#1173): set after an in-session
    // remix purchase; cleared once eligibility recognizes the license.
    const [settling, setSettling] = useState<PostPurchaseSettling | null>(null);
    // In-session purchases the indexer may not reflect yet: re-applied to
    // every listings refetch so the rail never resells consumed inventory.
    const consumedPurchasesRef = useRef<Map<string, bigint>>(new Map());
    const [linkCopied, setLinkCopied] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    // Catalog metadata: identity (name, artwork, attributes) + catalog ids.
    useEffect(() => {
        if (!tokenId || !chainId) return;
        let cancelled = false;
        // Relative path: the Next rewrite maps /api/metadata/* to the
        // backend's prefix-free /metadata/* in every environment. Calling
        // `${API_BASE}/api/metadata/...` 404s against the real backend.
        fetch(`/api/metadata/${chainId}/${tokenId.toString()}`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
            .then((data) => {
                if (cancelled) return;
                setMeta(data);
                setMetaState("ok");
            })
            .catch(() => {
                if (!cancelled) setMetaState("failed");
            });
        return () => {
            cancelled = true;
        };
    }, [tokenId, chainId]);

    const catalogStemId = meta?.properties?.stem_id ?? null;
    const catalogTrackId = meta?.properties?.track_id ?? null;
    const releaseIdFromMeta = meta?.properties?.release_id ?? null;

    // Active listings + tier pricing for the commerce rail. refreshNonce
    // re-runs this after a purchase on this page.
    useEffect(() => {
        if (!catalogStemId) return;
        void refreshNonce;
        let cancelled = false;
        fetch(`/api/metadata/listings?stemId=${encodeURIComponent(catalogStemId)}&limit=20`)
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (cancelled || !data?.listings) return;
                let rows = (data.listings as StemListingRow[]).filter(
                    (l) => l.tokenId === tokenId?.toString(),
                );
                // Re-apply in-session purchases the indexer hasn't reflected
                // yet (#1173); entries self-heal once the API stops returning
                // the consumed listing.
                const returnedIds = new Set(rows.map((l) => l.listingId));
                for (const [listingId, amount] of consumedPurchasesRef.current) {
                    if (!returnedIds.has(listingId)) {
                        consumedPurchasesRef.current.delete(listingId);
                        continue;
                    }
                    rows = applyPurchaseToListings(rows, {
                        listingId: BigInt(listingId),
                        amount,
                    });
                }
                setListings(rows);
            })
            .catch(() => { /* commerce rail degrades to no listings */ });
        fetch(`${API_BASE}/api/stem-pricing/${encodeURIComponent(catalogStemId)}`, { headers: viewerAuthHeaders() })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!cancelled && data) {
                    setPricing({
                        basePlayPriceUsd: data.basePlayPriceUsd ?? null,
                        remixLicenseUsd: data.remixLicenseUsd ?? null,
                        commercialLicenseUsd: data.commercialLicenseUsd ?? null,
                    });
                }
            })
            .catch(() => { /* tier prices stay unknown */ });
        return () => {
            cancelled = true;
        };
    }, [catalogStemId, tokenId, refreshNonce]);

    // Eligibility settling loop (#1173): after an in-session remix purchase,
    // poll eligibility on a backoff schedule. Registration normally lands in
    // seconds but can take minutes when the indexer is backfilling.
    useEffect(() => {
        if (!settling || settling.phase !== "polling") return;
        if (!token || !catalogTrackId || !catalogStemId) return;
        let cancelled = false;
        const timers: ReturnType<typeof setTimeout>[] = [];

        const checkAt = (delayIndex: number) => {
            if (delayIndex >= POST_PURCHASE_ELIGIBILITY_DELAYS_MS.length) {
                if (!cancelled) setSettling({ phase: "exhausted" });
                return;
            }
            timers.push(
                setTimeout(async () => {
                    if (cancelled) return;
                    try {
                        const eligibility = await getRemixEligibility(
                            token,
                            catalogTrackId,
                            [catalogStemId],
                        );
                        if (cancelled) return;
                        if (eligibility.allowed) {
                            setSettling(null);
                            // Remounts the CTA so it renders the Remix state.
                            setRefreshNonce((n) => n + 1);
                            return;
                        }
                    } catch {
                        // Transient failure: keep the schedule going.
                    }
                    checkAt(delayIndex + 1);
                }, POST_PURCHASE_ELIGIBILITY_DELAYS_MS[delayIndex]),
            );
        };
        checkAt(0);
        return () => {
            cancelled = true;
            for (const timer of timers) clearTimeout(timer);
        };
    }, [settling, token, catalogTrackId, catalogStemId]);

    const attr = useCallback(
        (name: string): string | null => {
            const found = meta?.attributes?.find((a) => a.trait_type === name);
            return found != null ? String(found.value) : null;
        },
        [meta],
    );

    const { assets: paymentAssets } = usePaymentAssets(chainId);
    // Every "first listing" choice below prefers one a buyer can pay for.
    const listings = useMemo(
        () => preferStablecoinListings(listingRows, paymentAssets),
        [listingRows, paymentAssets],
    );
    const primaryListing = listings[0] ?? null;
    const listedTiers = useMemo(() => {
        const tiers: Partial<Record<LicenseType, boolean>> = {};
        for (const listing of listings) {
            if (listing.licenseType) tiers[listing.licenseType] = true;
            for (const tier of Object.keys(listing.tierListings ?? {}) as LicenseType[]) {
                if (listing.tierListings?.[tier]) tiers[tier] = true;
            }
        }
        return tiers;
    }, [listings]);
    const tierListingIds = useMemo(() => {
        const ids: Partial<Record<LicenseType, string>> = {};
        for (const listing of listings) {
            if (listing.licenseType && !ids[listing.licenseType]) {
                ids[listing.licenseType] = listing.listingId;
            }
            for (const [tier, id] of Object.entries(listing.tierListings ?? {})) {
                if (id && !ids[tier as LicenseType]) ids[tier as LicenseType] = id;
            }
        }
        return ids;
    }, [listings]);

    const signer = (smartAccountAddress || address)?.toLowerCase();
    const isOwnListing = !!primaryListing && !!signer && primaryListing.seller.toLowerCase() === signer;

    const listingPriceLabel = useCallback((listing: StemListingRow): string | null => {
        const token = listing.paymentToken?.toLowerCase();
        const asset = !token || token === ZERO_PAYMENT_TOKEN
            ? null
            : findPaymentAssetForToken(paymentAssets, listing.chainId, listing.paymentToken);
        try {
            return formatListingPrice({ priceUnits: BigInt(listing.price), asset });
        } catch {
            return null; // malformed indexer price: callers degrade to no label
        }
    }, [paymentAssets]);
    const primaryListingPriceLabel = useMemo(
        () => (primaryListing ? listingPriceLabel(primaryListing) : null),
        [listingPriceLabel, primaryListing],
    );
    // Live per-tier prices for the tiers panel: a listed tier must show what
    // a buyer actually pays, not the catalog's seller-default USD price.
    const tierPriceLabels = useMemo(() => {
        const labels: Partial<Record<LicenseType, string>> = {};
        for (const listing of listings) {
            const tier = listing.licenseType ?? "personal";
            if (labels[tier]) continue;
            const label = listingPriceLabel(listing);
            if (label) labels[tier] = label;
        }
        return labels;
    }, [listingPriceLabel, listings]);

    // Remix-license path for the CTA: open the buy modal in place when a
    // remix-tier listing exists; otherwise the CTA explains instead of
    // dead-ending into the marketplace.
    const remixListingRow = useMemo(
        () => listings.find((l) => (l.licenseType ?? "personal") === "remix") ?? null,
        [listings],
    );
    const remixTierBuyable = !!remixListingRow || !!tierListingIds.remix;
    const openRemixLicensePurchase = useCallback(() => {
        const target = remixListingRow ?? primaryListing;
        if (target) setBuyListing(target);
    }, [primaryListing, remixListingRow]);

    // Per-tier purchase from the License tiers panel: buy a specific tier's
    // listing directly (the Remix tier is what unlocks Remix Studio).
    const openTierPurchase = useCallback(
        (tier: "personal" | "remix" | "commercial") => {
            const target = listings.find((l) => (l.licenseType ?? "personal") === tier) ?? null;
            if (target) setBuyListing(target);
        },
        [listings],
    );

    const stemType = attr("Type") ?? primaryListing?.stem?.type ?? null;
    const theme = stemTypeTheme(stemType);
    const displayTitle = meta?.name ?? primaryListing?.stem?.title ?? null;

    const togglePreview = useCallback(() => {
        if (!catalogStemId) return;
        const audio = audioRef.current;
        if (!audio) return;
        if (previewPlaying) {
            audio.pause();
            setPreviewPlaying(false);
            return;
        }
        audio.src = `${API_BASE}/catalog/stems/${catalogStemId}/preview`;
        audio
            .play()
            .then(() => {
                setPreviewPlaying(true);
                // #2689: a started preview counts on the preview measures page.
                void recordProductAnalytics(token, "marketplace.stem_previewed", {
                    subjectType: "stem",
                    subjectId: catalogStemId,
                    source: "stem_page",
                    payload: { stemId: catalogStemId, source: "stem_page" },
                });
            })
            .catch(() => setPreviewPlaying(false));
    }, [catalogStemId, previewPlaying, token]);

    const copyLink = useCallback(() => {
        if (typeof navigator !== "undefined" && navigator.clipboard) {
            navigator.clipboard
                .writeText(window.location.href)
                .then(() => {
                    setLinkCopied(true);
                    setTimeout(() => setLinkCopied(false), 2000);
                })
                .catch(() => { /* clipboard unavailable */ });
        }
    }, []);

    // #2735: remembered on this device for Home's "Jump back in".
    const stemArtist = attr("Artist") ?? primaryListing?.stem?.artist ?? null;
    useRecordRecentView(
        tokenIdValid && displayTitle && metaState === "ok"
            ? {
                kind: "stem",
                id: tokenIdStr,
                title: displayTitle,
                subtitle: [stemType, stemArtist].filter(Boolean).join(" · ") || undefined,
                // The song's cover when the stem has no picture of its own.
                imageUrl:
                    orderArtworkSources({
                        tokenImageUrl: meta?.image,
                        releaseArtworkUrl: releaseIdFromMeta ? getReleaseArtworkUrl(releaseIdFromMeta) : null,
                    })[0] ?? null,
                href: `/stem/${tokenIdStr}`,
            }
            : null,
    );

    if (!tokenIdValid) {
        return (
            <div className="min-h-screen bg-ds-surface flex items-center justify-center">
                <div className="text-center">
                    <h1 className="text-2xl font-bold text-white mb-2">{t("notFound.title")}</h1>
                    <p className="text-zinc-400 mb-4">{t("notFound.badLink")}</p>
                    <Link
                        href="/crates?tab=stems"
                        className="text-emerald-500 hover:text-emerald-400"
                    >
                        {t("notFound.browse")}
                    </Link>
                </div>
            </div>
        );
    }

    // Loading state
    if (tokenId === undefined || stemLoading || uriLoading || lineageLoading) {
        return (
            <div className="min-h-screen bg-ds-surface flex items-center justify-center">
                <div className="animate-pulse space-y-4 text-center" aria-busy="true">
                    <div className="w-16 h-16 rounded-full bg-zinc-800 mx-auto" />
                    <div className="h-4 bg-zinc-800 rounded w-32 mx-auto" />
                </div>
            </div>
        );
    }

    // Error state
    if (stemError || !stemData?.exists) {
        return (
            <div className="min-h-screen bg-ds-surface flex items-center justify-center">
                <div className="text-center">
                    <h1 className="text-2xl font-bold text-white mb-2">{t("notFound.title")}</h1>
                    <p className="text-zinc-400 mb-4">
                        {t("notFound.noToken", { tokenId: tokenId.toString() })}
                    </p>
                    <Link
                        href="/crates?tab=stems"
                        className="text-emerald-500 hover:text-emerald-400"
                    >
                        {t("notFound.browse")}
                    </Link>
                </div>
            </div>
        );
    }

    // Fully AI-generated music is never sold (ADR-BM-5 amendment): no buy,
    // list or price controls, only the reason.
    const notForSale = isFullyAiGenerated(meta?.properties?.ai_disclosure_level);
    // A licence is a receipt tied to its buyer, so only the stem's creator
    // lists it. A buyer keeps what they bought and is not offered a resale.
    const isCreator = !!signer && stemData.creator.toLowerCase() === signer;
    const canList = balance > 0n && !notForSale && isCreator;
    const creatorExplorerUrl = getChainExplorerAddressUrl(chainId, stemData.creator);

    return (
        <div className="min-h-screen bg-ds-surface">
            <StemHero
                identity={{
                    tokenId: tokenId.toString(),
                    name: displayTitle,
                    stemType,
                    artworkUrl: meta?.image ?? null,
                    trackTitle: attr("Track") ?? primaryListing?.stem?.track ?? null,
                    artistName: attr("Artist") ?? primaryListing?.stem?.artist ?? null,
                    releaseId: releaseIdFromMeta ?? primaryListing?.stem?.releaseId ?? null,
                    creatorAddress: stemData.creator,
                    isAiGenerated:
                        !!meta?.properties?.generation || !!primaryListing?.stem?.isAiGenerated,
                    source: isStemSource(meta?.properties?.stem_source) ? meta?.properties?.stem_source : null,
                    separationModel: meta?.properties?.separation_model ?? null,
                    remixable: stemData.remixable ?? null,
                    listingExpiresAt: primaryListing?.expiresAt ?? null,
                }}
                fallbackArtworkUrl={
                    releaseIdFromMeta ? getReleaseArtworkUrl(releaseIdFromMeta) : null
                }
                isPlaying={previewPlaying}
                onTogglePreview={catalogStemId ? togglePreview : undefined}
            />

            <div className="max-w-6xl mx-auto px-4 pb-16">
                {metaState === "failed" && (
                    <div className="mb-6 px-4 py-3 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 text-sm stem-meta-fallback">
                        {t("catalogDown")}
                    </div>
                )}

                {/* Action rail: the page's purpose, lifted onto the hero edge. */}
                <div className="relative z-10 -mt-7 mb-10 rounded-xl border border-zinc-800 bg-zinc-900/80 backdrop-blur px-4 py-3 flex items-center gap-3 flex-wrap justify-between stem-action-rail">
                    <div className="flex items-center gap-3 flex-wrap">
                        {primaryListing && !isOwnListing && stemPurchasesEnabled && !notForSale && (
                            <button
                                type="button"
                                onClick={() => setBuyListing(primaryListing)}
                                className="px-7 py-3 rounded-lg font-semibold text-white text-base transition-transform hover:scale-[1.02] shadow-lg"
                                style={{
                                    background: `rgb(${theme.accentRgb})`,
                                }}
                            >
                                {t("buy", { license: primaryListing.licenseType ?? "personal", isPrimaryListingPriceLabel: (primaryListingPriceLabel) ? "yes" : "no", primaryListingPriceLabel: primaryListingPriceLabel ?? "" })}
                            </button>
                        )}
                        {primaryListing && isOwnListing && (
                            <Link
                                href="/artist/listings"
                                className="px-7 py-3 rounded-lg font-semibold bg-zinc-800 text-zinc-200 border border-zinc-700 hover:bg-zinc-700 transition-colors"
                            >
                                {t("yourListing")}
                            </Link>
                        )}
                        {catalogTrackId && (
                            <Link
                                href={`/crates?referenceTrackId=${encodeURIComponent(catalogTrackId)}`}
                                className="px-7 py-3 rounded-lg font-semibold bg-zinc-800 text-zinc-200 border border-zinc-700 hover:bg-zinc-700 transition-colors"
                            >
                                {t("startCrate")}
                            </Link>
                        )}
                        {catalogTrackId && catalogStemId && (
                            <RemixCta
                                key={`remix-${refreshNonce}`}
                                variant="button"
                                trackId={catalogTrackId}
                                stemIds={[catalogStemId]}
                                trackTitle={displayTitle ?? undefined}
                                onGetLicense={remixTierBuyable && !notForSale ? openRemixLicensePurchase : undefined}
                                licenseUnavailableReason={
                                    notForSale
                                        ? FULLY_AI_NOT_FOR_SALE_REASON
                                        : remixTierBuyable
                                        ? undefined
                                        : t("noRemixLicense")
                                }
                                // The primary buy button already sells the remix
                                // tier here; a second "Get remix license" entry
                                // would duplicate it.
                                // Never suppress the CTA for someone who just
                                // bought in-session (#1173): while settling, the
                                // license-required state stays visible with its
                                // reason instead of an empty rail.
                                hideWhenLicenseRequired={
                                    !settling &&
                                    !!primaryListing &&
                                    !isOwnListing &&
                                    (primaryListing.licenseType ?? "personal") === "remix"
                                }
                            />
                        )}
                        {canList && (
                            <button
                                type="button"
                                onClick={() => setShowListModal(true)}
                                className="px-7 py-3 rounded-lg font-medium bg-emerald-600/90 hover:bg-emerald-600 text-white transition-colors"
                            >
                                {t("listForSale")}
                            </button>
                        )}
                        {settling && (
                            <span
                                className="px-4 py-2.5 rounded-lg border border-emerald-700/40 bg-emerald-500/10 text-sm text-emerald-300 stem-settling-notice"
                                role="status"
                            >
                                {postPurchaseNotice(settling.phase)}
                            </span>
                        )}
                        {notForSale && (
                            <span className="px-4 py-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 text-sm text-zinc-400 stem-not-for-sale">
                                {FULLY_AI_NOT_FOR_SALE_LABEL} · {FULLY_AI_NOT_FOR_SALE_REASON}
                            </span>
                        )}
                        {!settling && !primaryListing && !notForSale && metaState !== "loading" && (
                            <span className="px-4 py-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 text-sm text-zinc-500">
                                {t("notListed")}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        {balance > 0n && !notForSale && (
                            <span className="text-xs text-zinc-500">
                                {t("youOwn", { count: Number(balance) })}
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={copyLink}
                            title={t("copyTitle")}
                            className="px-4 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors text-sm"
                        >
                            {linkCopied ? t("copied") : t("copy")}
                        </button>
                    </div>
                </div>

                {/* Details: commerce-first main column + provenance side rail.
                    items-start keeps the rail cards at natural height instead
                    of stretching to the tallest row. */}
                <div className="rs-kicker mb-4">{t("rights")}</div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                    <div className="lg:col-span-2 space-y-6">
                        {/* License tiers */}
                        <LicenseTiersPanel
                            rows={buildTierRows({
                                listedTiers,
                                pricing,
                                listedPriceLabels: tierPriceLabels,
                                stemSource: meta?.properties?.stem_source,
                            })}
                            separated={meta?.properties?.stem_source === "separated"}
                            stemType={stemType}
                            onBuyTier={isOwnListing || !stemPurchasesEnabled || notForSale ? undefined : openTierPurchase}
                            notForSaleReason={notForSale ? FULLY_AI_NOT_FOR_SALE_REASON : null}
                            trackId={catalogTrackId}
                            ownListing={isOwnListing}
                        />

                        {/* On-Chain Metadata */}
                        <section className="bg-zinc-900 border border-zinc-800 rounded-lg p-6">
                        <h2 className="text-lg font-semibold text-white mb-4">{t("onchain")}</h2>
                        <div className="space-y-4">
                            <div className="flex justify-between">
                                <span className="text-zinc-400">{t("tokenId")}</span>
                                <span className="text-white font-mono">{tokenId.toString()}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-zinc-400">{t("creator")}</span>
                                {creatorExplorerUrl ? (
                                    <a
                                        href={creatorExplorerUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-emerald-500 hover:text-emerald-400 font-mono text-sm"
                                    >
                                        {shortAddress(stemData.creator)}
                                    </a>
                                ) : (
                                    <span className="text-zinc-300 font-mono text-sm">
                                        {shortAddress(stemData.creator)}
                                    </span>
                                )}
                            </div>
                            <div className="flex justify-between">
                                <span className="text-zinc-400">{t("royalty")}</span>
                                <span className="text-white">{formatRoyaltyBps(stemData.royaltyBps)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-zinc-400">{t("royaltyReceiver")}</span>
                                <span className="text-white font-mono text-sm">
                                    {isZeroAddress(stemData.royaltyReceiver)
                                        ? t("creator")
                                        : shortAddress(stemData.royaltyReceiver)}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-zinc-400">{t("remixable")}</span>
                                <span className={stemData.remixable ? "text-emerald-400" : "text-zinc-500"}>
                                    {stemData.remixable ? t("yes") : t("no")}
                                </span>
                            </div>
                            {uri && (
                                <div className="flex justify-between">
                                    <span className="text-zinc-400">{t("metadataUri")}</span>
                                    <a
                                        href={uri.startsWith("ipfs://")
                                            ? `https://ipfs.io/ipfs/${uri.replace("ipfs://", "")}`
                                            : uri}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-emerald-500 hover:text-emerald-400 text-sm truncate max-w-[150px]"
                                    >
                                        {t("view")}
                                    </a>
                                </div>
                            )}
                        </div>
                    </section>
                    </div>

                    {/* Side rail: provenance + network context */}
                    <div className="space-y-6">
                        {/* Content Protection */}
                        {tokenId && (
                            <ContentProtectionBadge tokenId={tokenId} expanded />
                        )}

                        {/* Remix Lineage */}
                        <section className="bg-zinc-900 border border-zinc-800 rounded-lg p-5">
                            <h2 className="text-sm font-semibold text-white mb-3">{t("lineage")}</h2>
                            {isRemix && parentIds.length > 0 ? (
                                <div className="space-y-2">
                                    <p className="text-xs text-zinc-500 mb-3">
                                        {t("remixOf", { count: parentIds.length })}
                                    </p>
                                    {parentIds.map((parentId, idx) => (
                                        <Link
                                            key={idx}
                                            href={`/stem/${parentId.toString()}`}
                                            className="flex items-center justify-between px-3 py-2 bg-zinc-800 rounded-lg hover:bg-zinc-700 transition-colors text-sm"
                                        >
                                            <span className="text-white font-mono">{t("stemNumber", { parentId: parentId.toString() })}</span>
                                            <span className="text-zinc-400">→</span>
                                        </Link>
                                    ))}
                                </div>
                            ) : (
                                <div className="flex items-center gap-3">
                                    <div
                                        className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                                        style={{ background: `rgba(${theme.accentRgb}, 0.12)`, color: `rgb(${theme.accentRgb})` }}
                                    >
                                        <span aria-hidden>✦</span>
                                    </div>
                                    <div>
                                        <p className="text-sm text-zinc-200">{t("original")}</p>
                                        <p className="text-xs text-zinc-500">
                                            {t("firstGen")}
                                        </p>
                                    </div>
                                </div>
                            )}
                        </section>

                        {/* Network stat */}
                        <section className="bg-zinc-900 border border-zinc-800 rounded-lg px-5 py-4 flex items-baseline justify-between">
                            <span className="text-xs text-zinc-500">{t("minted")}</span>
                            <span className="text-white font-semibold">{totalStems.toString()}</span>
                        </section>
                    </div>
                </div>
            </div>

            {/* List Modal */}
            {showListModal && tokenId && (
                <ListStemModal
                    tokenId={tokenId}
                    stemId={catalogStemId}
                    stemSource={isStemSource(meta?.properties?.stem_source) ? meta?.properties?.stem_source : null}
                    isOpen={showListModal}
                    onClose={() => setShowListModal(false)}
                    onSuccess={() => setShowListModal(false)}
                />
            )}

            {/* Buy Modal */}
            {buyListing && (
                <BuyModal
                    listingId={BigInt(buyListing.listingId)}
                    stemId={catalogStemId ?? undefined}
                    trackTitle={attr("Track") ?? primaryListing?.stem?.track ?? undefined}
                    stemType={stemType}
                    artistName={attr("Artist") ?? primaryListing?.stem?.artist ?? null}
                    listingChainId={buyListing.chainId}
                    licenseType={buyListing.licenseType}
                    stemSource={isStemSource(meta?.properties?.stem_source) ? meta?.properties?.stem_source : null}
                    separationModel={meta?.properties?.separation_model ?? null}
                    tierListings={tierListingIds}
                    tierPricesUsd={pricing ? {
                        personal: pricing.basePlayPriceUsd ?? undefined,
                        remix: pricing.remixLicenseUsd ?? undefined,
                        commercial: pricing.commercialLicenseUsd ?? undefined,
                    } : undefined}
                    isOpen={true}
                    onClose={() => {
                        setBuyListing(null);
                        // x402 checkout completes inside the modal without
                        // onSuccess; its settlement proof is synchronous, so a
                        // single refresh on close keeps the CTA honest (#1173).
                        setRefreshNonce((n) => n + 1);
                    }}
                    onSuccess={(_txHash, purchase?: BuyModalPurchase) => {
                        // The modal stays open on its success view with the
                        // handoff links (#2042); onClose above closes it and
                        // refreshes once more.
                        if (purchase) {
                            // Optimistic inventory: never keep selling what the
                            // buyer just consumed while the indexer catches up.
                            const key = purchase.listingId.toString();
                            const prior = consumedPurchasesRef.current.get(key) ?? 0n;
                            consumedPurchasesRef.current.set(key, prior + purchase.amount);
                            setListings((prev) => applyPurchaseToListings(prev, purchase));
                            if (purchase.licenseType === "remix") {
                                setSettling({ phase: "polling" });
                            }
                        }
                        // Refresh listings and re-evaluate remix eligibility so
                        // a remix-tier purchase flips the CTA without a reload.
                        setRefreshNonce((n) => n + 1);
                    }}
                />
            )}

            {/* Report content (#2664): the plain notice form, no account or stake needed. */}
            {releaseIdFromMeta && (
                <div className="max-w-6xl mx-auto px-4 pb-12">
                    <Link
                        href={`/report?release=${encodeURIComponent(releaseIdFromMeta)}${catalogTrackId ? `&track=${encodeURIComponent(catalogTrackId)}` : ""}`}
                        prefetch={false}
                        className="text-sm text-zinc-400 underline underline-offset-4 hover:text-zinc-200"
                    >
                        {t("report")}
                    </Link>
                </div>
            )}

            <audio
                ref={audioRef}
                onEnded={() => setPreviewPlaying(false)}
                onError={() => setPreviewPlaying(false)}
            />
        </div>
    );
}
