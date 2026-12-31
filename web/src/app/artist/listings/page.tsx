"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, type Address } from "viem";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useZeroDev } from "../../../components/auth/ZeroDevProviderClient";
import {
  RelistPreflightError,
  useCancelListing,
  useEditListing,
  useProtocolFee,
  useRelistMany,
} from "../../../hooks/useContracts";
import { useWebSockets, type MarketplaceUpdate } from "../../../hooks/useWebSockets";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import {
  describeCancelFailure,
  isListingCancellable,
  markListingsCancelled,
  reconcileCancelledListings,
} from "../../../lib/listingCancellation";
import { describeEditFailure, isListingEditable, listingEditChanges } from "../../../lib/listingEdit";
import { usePaymentAssets } from "../../../hooks/usePaymentAssets";
import {
  findPaymentAssetForToken,
  paymentAssetSupportsSurface,
  ZERO_PAYMENT_TOKEN,
  type PaymentAsset,
} from "../../../lib/payments";
import {
  formatListingPrice,
  listingAssetDecimals,
  listingAssetSymbol,
  listingPaymentToken,
  parseListingPriceUnits,
  type MarketplaceListingAsset,
} from "../../../lib/listingPricing";
import { postNotifyListing } from "../../../lib/listingTiers";
import {
  buildRelistNotifyPayloads,
  describeRelistFailure,
  normalizeRelistLicense,
  RELIST_CHUNK_SIZE,
  type RelistChunk,
  type RelistItem,
  type RelistTerms,
} from "../../../lib/batchRelist";
import { API_BASE, getReleaseArtworkUrl } from "../../../lib/api";
import EmailPromptCard from "../../../components/email/EmailPromptCard";
import { sellerNetProceedsLine } from "../../../lib/marketplaceProceeds";
import { recordProductAnalytics } from "../../../lib/productAnalytics";
import { PURCHASED_STEMS_HREF } from "../../../lib/ownedStems";
import "../../../styles/marketplace.css";
import type { Translator } from "../../../i18n/translator";
import { useKnownText } from "../../../i18n/CatalogProvider";

type ListingLifecycleStatus =
  | "all"
  | "active"
  | "expiring_soon"
  | "expired"
  | "sold"
  | "cancelled"
  | "stale";

type OwnerListing = {
  id: string;
  listingId: string;
  tokenId: string;
  chainId: number;
  seller: string;
  price: string;
  paymentToken: string;
  licenseType: string;
  royaltyBps?: number | null;
  amount: string;
  status: string;
  lifecycleStatus: Exclude<ListingLifecycleStatus, "all">;
  expiresAt: string;
  listedAt?: string;
  durationDays?: number;
  relistable?: boolean;
  /** False for a buyer's older resale listing: it can be cancelled only. */
  sellerIsCreator?: boolean;
  /**
   * Hidden on Resonate but still open on the chain: a by-request tier (#3133),
   * or the Personal tier of a part separated from the mix (#3134).
   */
  openOnChain?: boolean;
  stem: {
    id: string;
    title: string;
    type: string;
    track?: string;
    artist?: string;
    artistId?: string;
    artworkUrl?: string;
    releaseId?: string;
  } | null;
};

const FILTERS: Array<{ value: ListingLifecycleStatus; labelKey: Parameters<Translator<"ListingManager">>[0] }> = [
  { value: "all", labelKey: "filter.all" },
  { value: "active", labelKey: "filter.active" },
  { value: "expiring_soon", labelKey: "filter.expiring" },
  { value: "expired", labelKey: "filter.expired" },
  { value: "sold", labelKey: "filter.sold" },
  { value: "cancelled", labelKey: "filter.cancelled" },
];

const STATUS_KEYS = {
  active: "state.active",
  expiring_soon: "state.expiringSoon",
  expired: "state.expired",
  sold: "state.sold",
  cancelled: "state.cancelled",
  stale: "state.stale",
} as const satisfies Record<OwnerListing["lifecycleStatus"], string>;

function statusLabel(status: OwnerListing["lifecycleStatus"], t: Translator<"ListingManager">) {
  return t(STATUS_KEYS[status]);
}

function resolveArtworkUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (path.startsWith("http")) return path;
  if (path.startsWith("/default-stem-cover")) return path;
  return `${API_BASE}${path}`;
}

function formatShortDate(value: string | null | undefined, t: Translator<"ListingManager">, locale: string) {
  if (!value) return t("noDate");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t("noDate");
  return date.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
}

function listingLabel(listing: OwnerListing, t: Translator<"ListingManager">) {
  return listing.stem?.title ?? t("token", { tokenId: listing.tokenId });
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function resolveListingAsset(
  assets: PaymentAsset[],
  chainId: number | undefined,
  token?: string | null,
): MarketplaceListingAsset {
  if (!token || token.toLowerCase() === ZERO_PAYMENT_TOKEN) return null;
  return findPaymentAssetForToken(assets, chainId, token);
}

function priceInputFromListing(listing: OwnerListing, asset: MarketplaceListingAsset) {
  return formatUnits(BigInt(listing.price), listingAssetDecimals(asset));
}

function ListingManagerArtwork({
  src,
  title,
  type,
}: {
  src?: string;
  title: string;
  type?: string | null;
}) {
  const t = useTranslations("ListingManager");
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={title} onError={() => setFailed(true)} />
    );
  }

  return (
    <div className="marketplace-manager-row__art-fallback" aria-hidden="true">
      <span>{type?.slice(0, 1).toUpperCase() ?? "S"}</span>
      <small>{type || t("stem")}</small>
    </div>
  );
}

function MarketplaceListingManagerPageContent() {
  const t = useTranslations("ListingManager");
  const locale = useLocale();
  const say = useKnownText();
  const tErrorDetails = useTranslations("ErrorDetails");
  const tCommon = useTranslations("Common");
  const searchParams = useSearchParams();
  const initialStatus = (searchParams.get("status") as ListingLifecycleStatus | null) ?? "all";
  const highlightedListingId = searchParams.get("listing");
  const { address, smartAccountAddress, token } = useAuth();
  const { chainId } = useZeroDev();
  const { planRelist, sendRelistChunk, pending } = useRelistMany();
  const { cancel: cancelListingOnChain } = useCancelListing();
  const { editListing: editListingOnChain, pending: editPending } = useEditListing();
  const { feeBps: protocolFeeBps, loading: protocolFeeLoading } = useProtocolFee();
  const {
    assets: paymentAssets,
    loading: paymentAssetsLoading,
  } = usePaymentAssets(chainId);

  const sellerAddress = (smartAccountAddress || address || "").toLowerCase();
  const [status, setStatus] = useState<ListingLifecycleStatus>(
    FILTERS.some((filter) => filter.value === initialStatus) ? initialStatus : "all",
  );
  const [listings, setListings] = useState<OwnerListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [relistingListings, setRelistingListings] = useState<OwnerListing[]>([]);
  const [selectedListingIds, setSelectedListingIds] = useState<Set<string>>(() => new Set());
  const [price, setPrice] = useState("");
  const [amount, setAmount] = useState("1");
  const [duration, setDuration] = useState("7");
  const [paymentToken, setPaymentToken] = useState<string>(ZERO_PAYMENT_TOKEN);
  const [success, setSuccess] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; count: number } | null>(null);
  const [relistFailure, setRelistFailure] = useState<string | null>(null);
  const lastInventoryAnalyticsKeyRef = useRef<string | null>(null);
  // #284: manual cancellation. `cancellingIds` are rows whose cancel is being
  // signed/confirmed; `confirmedCancelledRef` holds rows cancelled on-chain that
  // the indexer has not reported yet, so a reload never shows them active again.
  const [cancelTarget, setCancelTarget] = useState<OwnerListing | null>(null);
  const [cancellingIds, setCancellingIds] = useState<Set<string>>(() => new Set());
  const [cancelFailure, setCancelFailure] = useState<string | null>(null);
  const confirmedCancelledRef = useRef<Set<string>>(new Set());
  // #2480: "Edit listing" reuses the relist dialog for one live listing; saving
  // sends cancel(old) + list(new) as one confirmation. `editingIds` are rows
  // whose edit is being signed/confirmed. A confirmed edit shares the cancel
  // overlay above for the replaced row; the new listing arrives with the indexer.
  const [dialogMode, setDialogMode] = useState<"relist" | "edit">("relist");
  const [editingIds, setEditingIds] = useState<Set<string>>(() => new Set());

  const marketplaceAssets = useMemo(
    () => paymentAssets.filter((asset) => {
      if (chainId && asset.chainId !== chainId) return false;
      return paymentAssetSupportsSurface(asset, "marketplace");
    }),
    [chainId, paymentAssets],
  );

  // Prices are in stablecoins only: a listing is created or edited in one of
  // the marketplace stablecoins, never in the native token.
  // When the chosen token is not one of them (an older native listing, or the
  // assets arrived after the dialog opened), the first stablecoin stands in.
  const selectedAsset = useMemo<MarketplaceListingAsset>(
    () => marketplaceAssets.find(
      (asset) => asset.tokenAddress.toLowerCase() === paymentToken.toLowerCase(),
    ) ?? marketplaceAssets[0] ?? null,
    [marketplaceAssets, paymentToken],
  );

  const visibleListings = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return listings;

    return listings.filter((listing) => {
      const haystack = [
        listing.listingId,
        listing.tokenId,
        listing.licenseType,
        listing.lifecycleStatus,
        listing.stem?.title,
        listing.stem?.track,
        listing.stem?.artist,
        listing.stem?.type,
      ].filter(Boolean).join(" ").toLowerCase();

      return haystack.includes(normalized);
    });
  }, [listings, query]);

  const managerStats = useMemo(() => {
    const relistable = listings.filter((listing) => listing.relistable).length;
    const expiring = listings.filter((listing) => listing.lifecycleStatus === "expiring_soon").length;
    const active = listings.filter((listing) => listing.lifecycleStatus === "active").length;

    return { active, expiring, relistable, total: listings.length };
  }, [listings]);

  const visibleRelistableListings = useMemo(
    () => visibleListings.filter((listing) => listing.relistable),
    [visibleListings],
  );

  const selectedRelistableListings = useMemo(
    () => listings.filter((listing) => listing.relistable && selectedListingIds.has(listing.id)),
    [listings, selectedListingIds],
  );

  const allVisibleRelistableSelected = visibleRelistableListings.length > 0
    && visibleRelistableListings.every((listing) => selectedListingIds.has(listing.id));

  const fetchListings = useCallback(async () => {
    if (!sellerAddress) return;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        lifecycle: status,
        sortBy: status === "all" ? "status" : "expiry_asc",
        limit: "100",
      });
      if (chainId) params.set("chainId", String(chainId));
      const res = await fetch(`/api/metadata/listings/owner/${sellerAddress}?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(t("loadFailedStatus", { status: res.status }));
      const data = await res.json();
      const reconciled = reconcileCancelledListings(
        (data.listings || []) as OwnerListing[],
        confirmedCancelledRef.current,
      );
      confirmedCancelledRef.current = reconciled.stillPending;
      const nextListings = reconciled.listings;
      setListings(nextListings);
      setSelectedListingIds((current) => {
        const validIds = new Set(nextListings.filter((listing) => listing.relistable).map((listing) => listing.id));
        return new Set([...current].filter((id) => validIds.has(id)));
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("loadFailed"));
      setListings([]);
      setSelectedListingIds(new Set());
    } finally {
      setLoading(false);
    }
  }, [chainId, sellerAddress, status, token, t]);

  useEffect(() => {
    void fetchListings();
  }, [fetchListings]);

  // Reconcile with the indexer: when a Cancelled event for one of the rows on
  // screen is indexed (by this page or anywhere else), reload the inventory.
  const listingsRef = useRef<OwnerListing[]>([]);
  useEffect(() => {
    listingsRef.current = listings;
  }, [listings]);
  const handleMarketplaceUpdate = useCallback(
    (update: MarketplaceUpdate) => {
      if (update.type !== "cancelled") return;
      if (!listingsRef.current.some((listing) => listing.listingId === update.listingId)) return;
      void fetchListings();
    },
    [fetchListings],
  );
  useWebSockets(undefined, undefined, undefined, handleMarketplaceUpdate);

  useEffect(() => {
    if (loading || !token || listings.length === 0) return;

    const byArtist = new Map<string, {
      activeCount: number;
      expiredCount: number;
      expiringSoonCount: number;
      relistableCount: number;
      totalListings: number;
    }>();

    for (const listing of listings) {
      const artistId = listing.stem?.artistId;
      if (!artistId) continue;
      const summary = byArtist.get(artistId) ?? {
        activeCount: 0,
        expiredCount: 0,
        expiringSoonCount: 0,
        relistableCount: 0,
        totalListings: 0,
      };
      summary.totalListings += 1;
      if (listing.lifecycleStatus === "active") summary.activeCount += 1;
      if (listing.lifecycleStatus === "expired") summary.expiredCount += 1;
      if (listing.lifecycleStatus === "expiring_soon") summary.expiringSoonCount += 1;
      if (listing.relistable) summary.relistableCount += 1;
      byArtist.set(artistId, summary);
    }

    const analyticsKey = JSON.stringify({
      status,
      sellerAddress,
      artists: [...byArtist.entries()].sort(([left], [right]) => left.localeCompare(right)),
    });
    if (lastInventoryAnalyticsKeyRef.current === analyticsKey) return;
    lastInventoryAnalyticsKeyRef.current = analyticsKey;

    for (const [artistId, summary] of byArtist) {
      void recordProductAnalytics(token, "marketplace.owner_inventory_viewed", {
        source: "marketplace_manager",
        subjectType: "artist",
        subjectId: artistId,
        payload: {
          artistId,
          statusFilter: status,
          activeCount: summary.activeCount,
          expiredCount: summary.expiredCount,
          expiringSoonCount: summary.expiringSoonCount,
          relistableCount: summary.relistableCount,
          totalListings: summary.totalListings,
        },
      });
    }
  }, [listings, loading, sellerAddress, status, token]);

  const openRelist = (nextListings: OwnerListing[]) => {
    const [firstListing] = nextListings;
    if (!firstListing) return;
    const asset = resolveListingAsset(paymentAssets, chainId, firstListing.paymentToken);
    // An older listing priced in the native token is relisted in a stablecoin.
    // Its old number is not a price in that currency, so the seller types one.
    const keepsItsCurrency = asset !== null && marketplaceAssets.some((candidate) => candidate.assetId === asset.assetId);
    setDialogMode("relist");
    setRelistingListings(nextListings);
    setPrice(keepsItsCurrency ? priceInputFromListing(firstListing, asset) : "");
    setAmount(firstListing.amount || "1");
    setDuration(String(firstListing.durationDays || 7));
    setPaymentToken(keepsItsCurrency ? asset.tokenAddress : marketplaceAssets[0]?.tokenAddress ?? ZERO_PAYMENT_TOKEN);
    setSuccess(null);
    setBatchProgress(null);
    setRelistFailure(null);
  };

  const openEdit = (listing: OwnerListing) => {
    openRelist([listing]);
    setDialogMode("edit");
  };

  const closeRelist = () => {
    setRelistingListings([]);
    setRelistFailure(null);
    setDialogMode("relist");
  };

  const buildRelistTerms = (): RelistTerms => ({
    amount: BigInt(amount),
    pricePerUnit: parseListingPriceUnits({ price, asset: selectedAsset }),
    paymentToken: listingPaymentToken(selectedAsset) as Address,
    durationSeconds: BigInt(parseInt(duration) * 24 * 60 * 60),
  });

  const toRelistItem = (listing: OwnerListing): RelistItem => ({
    key: listing.id,
    tokenId: BigInt(listing.tokenId),
    licenseType: normalizeRelistLicense(listing.licenseType),
    label: listingLabel(listing, t),
    stemId: listing.stem?.id ?? null,
  });

  const isEditDialog = dialogMode === "edit" && relistingListings.length === 1;
  const dialogBusy = Boolean(batchProgress) || editingIds.size > 0;

  // What the edit dialog will change, for its summary line (#2480).
  const editChanges = useMemo(() => {
    const [target] = relistingListings;
    if (dialogMode !== "edit" || !target || !price || !amount) return null;
    try {
      return listingEditChanges(
        {
          pricePerUnit: BigInt(target.price),
          amount: BigInt(target.amount),
          paymentToken: target.paymentToken || ZERO_PAYMENT_TOKEN,
        },
        {
          pricePerUnit: parseListingPriceUnits({ price, asset: selectedAsset }),
          amount: BigInt(amount),
          paymentToken: listingPaymentToken(selectedAsset),
        },
      );
    } catch {
      return null;
    }
  }, [amount, dialogMode, price, relistingListings, selectedAsset]);

  // #2480: cancel(old) + list(new terms) in one batched confirmation. A batch
  // reverts as a whole, so any failure leaves the old listing active.
  const submitEdit = async (listing: OwnerListing) => {
    if (!selectedAsset) return;
    setRelistFailure(null);
    setCancelFailure(null);
    setSuccess(null);
    let terms: RelistTerms;
    try {
      terms = buildRelistTerms();
    } catch (err) {
      setRelistFailure(describeEditFailure(err, t));
      return;
    }
    const item = toRelistItem(listing);
    setEditingIds((current) => new Set(current).add(listing.id));
    try {
      const sent = await editListingOnChain(BigInt(listing.listingId), item, terms);
      // The old listing is cancelled on-chain: same overlay as a manual cancel.
      confirmedCancelledRef.current.add(listing.id);
      setListings((current) => markListingsCancelled(current, new Set([listing.id])));
      setRelistingListings([]);
      setDialogMode("relist");

      // Best-effort and non-blocking, as for a relist (#2041).
      const notified = await Promise.all(
        buildRelistNotifyPayloads(sent.plan.relist, {
          terms,
          chainId,
          seller: sellerAddress,
          transactionHash: sent.hash,
          listingIdsByToken: sent.listingIdsByToken,
        }).map((payload) => postNotifyListing(payload, token)),
      );
      setSuccess(
        t("updated", { listingLabel: listingLabel(listing, t) }) +
          (notified.some((result) => !result.ok) ? t("tierSoon") : ""),
      );
      await fetchListings();
    } catch (err) {
      setRelistFailure(describeEditFailure(err, t));
    } finally {
      setEditingIds((current) => {
        const next = new Set(current);
        next.delete(listing.id);
        return next;
      });
    }
  };

  // One confirmation per chunk of up to RELIST_CHUNK_SIZE stems; each
  // relisted listing keeps its own license tier (#2030).
  const submitRelist = async () => {
    if (relistingListings.length === 0 || !selectedAsset) return;
    setRelistFailure(null);
    const terms = buildRelistTerms();
    const items: RelistItem[] = relistingListings.map(toRelistItem);
    const relistCount = relistingListings.length;
    const succeededKeys = new Set<string>();
    let chunks: RelistChunk[] = [];
    let intentDelayed = false;

    setBatchProgress({ current: 0, total: 0, count: relistCount });
    try {
      chunks = await planRelist(items, terms);
      for (const chunk of chunks) {
        setBatchProgress({ current: chunk.index + 1, total: chunks.length, count: chunk.listings.length });
        let sent: Awaited<ReturnType<typeof sendRelistChunk>>;
        try {
          sent = await sendRelistChunk(chunk);
        } catch (err) {
          // A batch reverts as a whole: nothing in this chunk was listed.
          setRelistFailure(
            describeRelistFailure({
              chunkIndex: chunk.index,
              chunkCount: chunks.length,
              failedLabels: chunk.listings.map((listing) => listing.label),
              succeededLabels: items.filter((item) => succeededKeys.has(item.key)).map((item) => item.label),
              notSentLabels: chunks.slice(chunk.index + 1).flatMap((later) => later.listings.map((listing) => listing.label)),
              reason: err instanceof Error ? err.message : String(err),
              failingLabel: err instanceof RelistPreflightError ? err.listing.label : null,
            }, t),
          );
          if (succeededKeys.size > 0) {
            // Keep only the stems still to relist so a retry never lists one twice.
            setRelistingListings((current) => current.filter((listing) => !succeededKeys.has(listing.id)));
            setSelectedListingIds((current) => new Set([...current].filter((id) => !succeededKeys.has(id))));
            void fetchListings();
          }
          return;
        }
        chunk.listings.forEach((listing) => succeededKeys.add(listing.key));

        // Best-effort and non-blocking: the relist is already on-chain and
        // the indexer records it even if an intent is refused (#2041).
        const notified = await Promise.all(
          buildRelistNotifyPayloads(chunk, {
            terms,
            chainId,
            seller: sellerAddress,
            transactionHash: sent.hash,
            listingIdsByToken: sent.listingIdsByToken,
          }).map((payload) => postNotifyListing(payload, token)),
        );
        if (notified.some((result) => !result.ok)) intentDelayed = true;
      }

      setSuccess(
        (relistCount === 1
          ? t("submitted")
          : t("relisted", { relistCount, count: chunks.length })) +
          (intentDelayed ? t("tiersSoon") : ""),
      );
      setRelistingListings([]);
      setSelectedListingIds(new Set());
      await fetchListings();
    } catch (err) {
      setRelistFailure(
        t("prepareFailed", { message: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      setBatchProgress(null);
    }
  };

  const submitCancel = async (listing: OwnerListing) => {
    setCancelFailure(null);
    setSuccess(null);
    setCancellingIds((current) => new Set(current).add(listing.id));
    try {
      await cancelListingOnChain(BigInt(listing.listingId));
      confirmedCancelledRef.current.add(listing.id);
      setListings((current) => markListingsCancelled(current, new Set([listing.id])));
      setSuccess(
        t("cancelled", { listingLabel: listingLabel(listing, t) }),
      );
    } catch (err) {
      setCancelFailure(`${listingLabel(listing, t)}: ${describeCancelFailure(err)}`);
    } finally {
      setCancellingIds((current) => {
        const next = new Set(current);
        next.delete(listing.id);
        return next;
      });
    }
  };

  const confirmCancel = () => {
    const target = cancelTarget;
    setCancelTarget(null);
    if (target) void submitCancel(target);
  };

  const toggleListingSelection = (listing: OwnerListing) => {
    if (!listing.relistable) return;
    setSelectedListingIds((current) => {
      const next = new Set(current);
      if (next.has(listing.id)) next.delete(listing.id);
      else next.add(listing.id);
      return next;
    });
  };

  const toggleAllVisibleRelistable = () => {
    setSelectedListingIds((current) => {
      const next = new Set(current);
      if (allVisibleRelistableSelected) {
        visibleRelistableListings.forEach((listing) => next.delete(listing.id));
      } else {
        visibleRelistableListings.forEach((listing) => next.add(listing.id));
      }
      return next;
    });
  };

  if (!sellerAddress) {
    return (
      <main className="marketplace-page marketplace-manager">
        <section className="marketplace-hero marketplace-manager-hero">
          <div className="marketplace-manager-hero__copy">
            <span className="rs-kicker">{t("kicker")}</span>
            <h1 className="marketplace-title">{t("title")}</h1>
            <p className="marketplace-subtitle">{t("connect")}</p>
          </div>
          <div className="marketplace-manager-hero__actions">
            <Link href="/crates?tab=stems" className="marketplace-secondary-link">
              {t("browse")}
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="marketplace-page marketplace-manager">
      <section className="marketplace-hero marketplace-manager-hero">
        <div className="marketplace-manager-hero__copy">
          <span className="rs-kicker">{t("kicker")}</span>
          <h1 className="marketplace-title">{t("title")}</h1>
          <p className="marketplace-subtitle">
            {t("lead")}
          </p>
          <div className="marketplace-manager-owner">
            <span>{t("managing")}</span>
            <strong>{shortAddress(sellerAddress)}</strong>
            {chainId && <span>{t("chain", { chainId })}</span>}
          </div>
        </div>
        <div className="marketplace-manager-hero__actions">
          <Link href="/crates?tab=stems" className="marketplace-secondary-link">
            {t("browse")}
          </Link>
          <Link href="/artist/upload" className="marketplace-action-btn marketplace-action-btn--link">
            {t("uploadMint")}
          </Link>
        </div>
      </section>

      <section className="marketplace-manager-summary" aria-label={t("summary")}>
        <div>
          <span>{t("total")}</span>
          <strong>{managerStats.total}</strong>
        </div>
        <div>
          <span>{t("filter.active")}</span>
          <strong>{managerStats.active}</strong>
        </div>
        <div>
          <span>{t("filter.expiring")}</span>
          <strong>{managerStats.expiring}</strong>
        </div>
        <div>
          <span>{t("readyRelist")}</span>
          <strong>{managerStats.relistable}</strong>
        </div>
      </section>

      <section className="marketplace-manager-controls" aria-label={t("filters")}>
        <div className="marketplace-manager-search">
          <span aria-hidden="true">{t("search")}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
          />
        </div>
        <div className="marketplace-manager-toolbar">
          {/* Toggle-button group, not tabs: these filter the list in place. */}
          <div className="marketplace-segment" role="group" aria-label={t("status")}>
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                onClick={() => setStatus(filter.value)}
                className={`marketplace-segment__btn ${status === filter.value ? "marketplace-segment__btn--active" : ""}`}
              >
                {t(filter.labelKey)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void fetchListings()} className="marketplace-clear-btn">
            {t("refresh")}
          </button>
        </div>
        {visibleRelistableListings.length > 0 && (
          <div className="marketplace-manager-bulkbar" aria-label={t("batch")}>
            <label className="marketplace-manager-select-all">
              <input
                type="checkbox"
                checked={allVisibleRelistableSelected}
                onChange={toggleAllVisibleRelistable}
              />
              <span>{t("selectAll")}</span>
            </label>
            <div className="marketplace-manager-bulkbar__actions">
              <span>{t("selected", { count: selectedRelistableListings.length })}</span>
              {selectedRelistableListings.length > 0 && (
                <button
                  type="button"
                  className="marketplace-clear-btn"
                  onClick={() => setSelectedListingIds(new Set())}
                >
                  {t("clear")}
                </button>
              )}
              <button
                type="button"
                className="marketplace-action-btn"
                onClick={() => openRelist(selectedRelistableListings)}
                disabled={selectedRelistableListings.length === 0}
              >
                {t("relistSelected")}
              </button>
            </div>
          </div>
        )}
      </section>

      {success && <div className="marketplace-manager-alert marketplace-manager-alert--success">{success}</div>}
      {loadError && <div className="marketplace-manager-alert marketplace-manager-alert--error">{say(loadError)}</div>}
      {cancelFailure && (
        <div className="marketplace-manager-alert marketplace-manager-alert--error" role="alert">
          {cancelFailure}
        </div>
      )}

      {/* #2182: once there is a first listing (any state, sold included), offer the
          optional email for account notices. Dismissible; never blocks the page. */}
      <EmailPromptCard context="artist_listing" enabled={!loading && listings.length > 0} />

      {loading ? (
        <div className="marketplace-empty">{t("loading")}</div>
      ) : listings.length === 0 ? (
        <div className="marketplace-empty marketplace-manager-empty">
          <div className="marketplace-empty__icon">♪</div>
          <h3 className="marketplace-empty__title">{t("noneState")}</h3>
          <p className="marketplace-empty__text">{t("noneStateBody")}</p>
          <p className="marketplace-empty__text">
            {t("bought")}
          </p>
          <div className="marketplace-manager-empty__actions">
            <Link href={PURCHASED_STEMS_HREF} className="marketplace-secondary-link">
              {t("myPurchases")}
            </Link>
            <Link href="/crates?tab=stems" className="marketplace-secondary-link">
              {t("browse")}
            </Link>
            <Link href="/artist/upload" className="marketplace-action-btn marketplace-action-btn--link">
              {t("uploadMint")}
            </Link>
          </div>
        </div>
      ) : visibleListings.length === 0 ? (
        <div className="marketplace-empty marketplace-manager-empty">
          <div className="marketplace-empty__icon">⌕</div>
          <h3 className="marketplace-empty__title">{t("noMatch")}</h3>
          <p className="marketplace-empty__text">{t("noMatchBody")}</p>
        </div>
      ) : (
        <div className="marketplace-manager-list">
          {visibleListings.map((listing) => {
            const asset = resolveListingAsset(paymentAssets, chainId, listing.paymentToken);
            const symbol = listingAssetSymbol(asset);
            const isHighlighted = highlightedListingId === listing.id;
            const isCancelling = cancellingIds.has(listing.id);
            const isEditing = editingIds.has(listing.id);
            const proceedsLine = protocolFeeLoading
              ? null
              : sellerNetProceedsLine({
                priceUnits: BigInt(listing.price),
                asset,
                protocolFeeBps,
                royaltyBps: listing.royaltyBps,
              });
            const artworkUrl = resolveArtworkUrl(listing.stem?.artworkUrl)
              ?? (listing.stem?.releaseId ? getReleaseArtworkUrl(listing.stem.releaseId) : undefined);
            return (
              <article
                key={listing.id}
                className={`marketplace-manager-row marketplace-manager-row--status-${listing.lifecycleStatus} ${isHighlighted ? "marketplace-manager-row--highlighted" : ""} ${
                  selectedListingIds.has(listing.id) ? "marketplace-manager-row--selected" : ""
                }`}
              >
                <label className="marketplace-manager-row__select" title={listing.relistable ? t("selectBatch") : t("notRelistable")}>
                  <input
                    type="checkbox"
                    checked={selectedListingIds.has(listing.id)}
                    disabled={!listing.relistable}
                    onChange={() => toggleListingSelection(listing)}
                    aria-label={t("selectNamed", { title: listing.stem?.title ?? `Token #${listing.tokenId}` })}
                  />
                </label>
                <div className="marketplace-manager-row__art">
                  <ListingManagerArtwork
                    src={artworkUrl}
                    title={listing.stem?.title ?? t("token", { tokenId: listing.tokenId })}
                    type={listing.stem?.type}
                  />
                </div>
                <div className="marketplace-manager-row__main">
                  <div className="marketplace-manager-row__eyebrow">
                    <span>{listing.stem?.type ?? t("stem")}</span>
                    <span>{listing.licenseType}</span>
                    <span>{t("token", { tokenId: listing.tokenId })}</span>
                  </div>
                  <div className="marketplace-manager-row__title">
                    {listing.stem?.title ?? t("token", { tokenId: listing.tokenId })}
                  </div>
                  <div className="marketplace-manager-row__meta">
                    {listing.stem?.track ?? t("unknownTrack")}
                    {listing.stem?.artist ? t("byArtist", { artist: listing.stem.artist }) : ""}
                  </div>
                  <div className="marketplace-manager-row__facts">
                    <span>{formatListingPrice({ priceUnits: BigInt(listing.price), asset })}</span>
                    <span>{t("available", { amount: listing.amount })}</span>
                    <span>{t("expiresOn", { shortDate: formatShortDate(listing.expiresAt, t, locale) })}</span>
                    <span>{symbol}</span>
                  </div>
                  {proceedsLine && (
                    <div className="marketplace-manager-row__meta">{proceedsLine}</div>
                  )}
                  {listing.openOnChain && (
                    <div className="marketplace-manager-row__meta" role="note">
                      {listing.licenseType === "commercial" ? t("byRequestOpen") : t("separatedPersonalOpen")}
                    </div>
                  )}
                </div>
                <div className="marketplace-manager-row__actions">
                  <span className={`listing-status-pill listing-status-pill--${listing.lifecycleStatus}`}>
                    {isCancelling ? t("busy.cancelling") : isEditing ? t("busy.updating") : statusLabel(listing.lifecycleStatus, t)}
                  </span>
                  {isListingEditable(listing) && (
                    <button
                      type="button"
                      className="marketplace-action-btn"
                      onClick={() => openEdit(listing)}
                      disabled={isCancelling || isEditing}
                      aria-label={t("editNamed", { listingLabel: listingLabel(listing, t) })}
                    >
                      {isEditing ? t("updating") : t("edit")}
                    </button>
                  )}
                  {isListingCancellable(listing) && (
                    <button
                      type="button"
                      className="marketplace-clear-btn"
                      onClick={() => setCancelTarget(listing)}
                      disabled={isCancelling || isEditing}
                      aria-label={t("cancelNamed", { listingLabel: listingLabel(listing, t) })}
                    >
                      {isCancelling ? t("cancelling") : t("cancel")}
                    </button>
                  )}
                  {listing.relistable && (
                    <button type="button" className="marketplace-action-btn" onClick={() => openRelist([listing])}>
                      {t("relist")}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {relistingListings.length > 0 && (
        <div className="marketplace-manager-modal" role="dialog" aria-modal="true">
          <div className="marketplace-manager-modal__panel">
            <button
              type="button"
              className="marketplace-manager-modal__close"
              onClick={closeRelist}
              aria-label={tErrorDetails("close")}
              disabled={dialogBusy}
            >
              ×
            </button>
            <h2>
              {isEditDialog
                ? t("editNamed", { listingLabel: listingLabel(relistingListings[0], t) })
                : relistingListings.length === 1
                  ? t("relistNamed", { title: relistingListings[0].stem?.title ?? `Token #${relistingListings[0].tokenId}` })
                  : t("relistMany", { count: relistingListings.length })}
            </h2>
            {isEditDialog && (
              <div className="marketplace-manager-modal__selection">
                <p>
                  {t("editBody", { licenseType: relistingListings[0].licenseType })}
                </p>
              </div>
            )}
            {relistingListings.length > 1 && (
              <div className="marketplace-manager-modal__selection">
                <p>
                  {t("batchBody", { RELIST_CHUNK_SIZE })}
                </p>
                <div>
                  {relistingListings.slice(0, 6).map((listing) => (
                    <span key={listing.id}>{listing.stem?.title ?? t("token", { tokenId: listing.tokenId })}</span>
                  ))}
                  {relistingListings.length > 6 && <span>{t("more", { count: relistingListings.length - 6 })}</span>}
                </div>
              </div>
            )}
            <label>
              {t("price")}
              <input
                value={price}
                type="number"
                min="0"
                step="0.000001"
                onChange={(event) => setPrice(event.target.value)}
                disabled={dialogBusy}
              />
            </label>
            <label>
              {t("asset")}
              <select
                value={selectedAsset?.tokenAddress ?? ""}
                onChange={(event) => setPaymentToken(event.target.value)}
                disabled={dialogBusy}
              >
                {marketplaceAssets.map((asset) => (
                  <option key={asset.assetId} value={asset.tokenAddress}>
                    {asset.name} ({asset.symbol})
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("quantity")}
              <input
                value={amount}
                type="number"
                min="1"
                onChange={(event) => setAmount(event.target.value)}
                disabled={dialogBusy}
              />
            </label>
            <label>
              {t("duration")}
              <select
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
                disabled={dialogBusy}
              >
                <option value="1">{t("days1")}</option>
                <option value="3">{t("days3")}</option>
                <option value="7">{t("days7")}</option>
                <option value="14">{t("days14")}</option>
                <option value="30">{t("days30")}</option>
                <option value="90">{t("days90")}</option>
              </select>
            </label>
            <div className="marketplace-manager-modal__summary">
              {price && amount
                ? (
                  <>
                    <div>
                      {t("totalPrice", { listingPrice: formatListingPrice({
                        priceUnits: parseListingPriceUnits({ price, asset: selectedAsset }) * BigInt(amount || "1"),
                        asset: selectedAsset,
                      }) })}
                    </div>
                    {!protocolFeeLoading && relistingListings.length === 1 && (
                      <div>
                        {sellerNetProceedsLine({
                          priceUnits: parseListingPriceUnits({ price, asset: selectedAsset }),
                          quantity: BigInt(amount || "1"),
                          asset: selectedAsset,
                          protocolFeeBps,
                          royaltyBps: relistingListings[0].royaltyBps,
                        })}
                      </div>
                    )}
                  </>
                )
                : t("enterPrice")}
            </div>
            {relistFailure && (
              <div className="marketplace-manager-alert marketplace-manager-alert--error" role="alert">
                {relistFailure}
              </div>
            )}
            {isEditDialog && editChanges && (
              <div className="marketplace-manager-modal__summary">
                {editChanges.length > 0
                  ? t("changing", { editChanges: editChanges.map((change) => t(`change.${change}`)).join(", ") })
                  : t("sameTerms")}
              </div>
            )}
            {dialogBusy && !batchProgress && (
              <div className="marketplace-manager-modal__progress" role="status">
                {t("confirmUpdate")}
              </div>
            )}
            {batchProgress && (
              <div className="marketplace-manager-modal__progress" role="status">
                {batchProgress.total === 0
                  ? t("preparing")
                  : batchProgress.total === 1
                    ? t("relisting", { count: batchProgress.count })
                    : t("relistingGroup", { current: batchProgress.current, total: batchProgress.total, count: batchProgress.count })}
              </div>
            )}
            <div className="marketplace-manager-modal__actions">
              <button
                type="button"
                className="marketplace-clear-btn"
                onClick={closeRelist}
                disabled={pending || dialogBusy}
              >
                {tCommon("cancel")}
              </button>
              <button
                type="button"
                className="marketplace-action-btn"
                onClick={() => void (isEditDialog ? submitEdit(relistingListings[0]) : submitRelist())}
                disabled={pending || editPending || dialogBusy || paymentAssetsLoading || !selectedAsset || !price || !amount}
              >
                {pending || editPending || dialogBusy
                  ? t("submitting")
                  : isEditDialog
                    ? t("save")
                    : relistingListings.length === 1
                    ? t("create")
                    : t("relistCount", { count: relistingListings.length })}
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={cancelTarget !== null}
        title={t("cancelTitle")}
        message={cancelTarget
          ? t("cancelBody", { listingLabel: listingLabel(cancelTarget, t) })
          : ""}
        confirmLabel={t("cancel")}
        cancelLabel={t("keep")}
        variant="warning"
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </main>
  );
}

// useSearchParams() bails this page out of static prerendering up to the nearest
// Suspense boundary, so the boundary lives here rather than around the whole app
// shell (#2290). The fallback is empty on purpose: the shell chrome stays inline.
export default function MarketplaceListingManagerPage() {
  return (
    <Suspense fallback={null}>
      <MarketplaceListingManagerPageContent />
    </Suspense>
  );
}
