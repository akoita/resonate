"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useAuth } from "../components/auth/AuthProvider";
import {
  createAgentConfig,
  fetchHomeFeed,
  fetchTopArtists,
  fetchTrendingTracks,
  getAgentConfig,
  getRelease,
  listMyReleases,
  listPublicPlaylists,
  listPublishedReleases,
  Release,
  startAgentSession,
  type HomeFeedItem,
  type PublicPlaylistSummary,
  type TopArtistItem,
  type TrendingTrackItem,
} from "../lib/api";
import { artistProfileHref } from "../lib/artistRoutes";
import {
  flattenCatalogStems,
  getArtistName,
  getCatalogSortTime,
  groupCatalogStemsByTrack,
  summarizeCreditedArtists,
  summarizeManagedArtists,
  releaseInGenre,
  topCatalogGenres,
  type CatalogArtistSummary,
  type CatalogStemSummary,
} from "../lib/catalogDisplay";
import { resolveCardQueueTracks } from "../lib/cardQueue";
import { catalogArtistPlaybackTracks } from "../lib/catalogArtistPlayback";
import { mapReleaseToLocalTracks } from "../lib/catalogReleaseTracks";
import { CatalogArtistCard } from "../components/catalog/CatalogArtistCard";
import { CatalogPlaylistCard } from "../components/catalog/CatalogPlaylistCard";
import { CatalogReleaseCard } from "../components/catalog/CatalogReleaseCard";
import { CatalogStemTrackRow } from "../components/catalog/CatalogStemTrackRow";
import { CatalogAccessNotice } from "../components/catalog/CatalogAccessNotice";
import { AiDisclosureBadge } from "../components/content/AiDisclosureBadge";
import { HomeFeedRails } from "../components/home/HomeFeedRails";
import type { ArtistCoverFallback } from "../components/home/PopularityRails";
import { FEED_ERROR, FEED_LOADING, homeRevealState, type FeedState } from "../components/home/homeReveal";
import { RAIL_ERROR, RAIL_LOADING, type RailState } from "../components/home/railState";
import { usePopularityRefreshTick } from "../components/home/usePopularityRefreshTick";
import { HomeCampaignVisual } from "../components/home/HomeCampaignVisual";
import { HomeReleaseArtwork } from "../components/home/HomeReleaseArtwork";
import { HomeTuner } from "../components/home/HomeTuner";
import HomeAiDjCard from "../components/home/HomeAiDjCard";
import { AI_DJ_HREF } from "../lib/aiDjRoute";
import { JumpBackIn } from "../components/home/JumpBackIn";
import { ResonanceHomeBanner } from "../components/resonance/ResonanceHomeBanner";
import { LiveEventRail } from "../components/home/LiveEventRail";
import { StemLab, selectStemLabEntries } from "../components/home/StemLab";
import { HomeHeroMotif, HomeHeroSkeleton } from "../components/home/HomeHeroSkeleton";
import { CollectionPlayButton } from "../components/player/CollectionPlayButton";
import { HomePlayHero } from "../components/home/HomePlayHero";
import { dayNumber, firstListenSet } from "../lib/firstListen";
import EmailPromptCard from "../components/email/EmailPromptCard";
import { DeferredMount } from "../components/system/DeferredMount";
import { type LocalTrack, saveTracksMetadata } from "../lib/localLibrary";
import { usePlayer } from "../lib/playerContext";
import { rememberHomeAttribution } from "../lib/homeAttribution";
import {
  buildRecommendationClickedPayload,
  buildRecommendationServedPayload,
} from "../lib/homeRecommendationEvents";
import { useWebSockets, ReleaseStatusUpdate } from "../hooks/useWebSockets";
import { useToast } from "../components/ui/Toast";
import { useCatalogReleaseActions } from "../components/catalog/useCatalogReleaseActions";
import {
  campaignDisplayTitle,
  filterActionableCampaigns,
  listCampaigns,
  daysUntil,
  progressRatio,
  type Campaign,
} from "../lib/shows";
import { recordProductAnalytics } from "../lib/productAnalytics";
import { registerVisibleInterval } from "../lib/visibleInterval";
import type { MessageKey, Translator } from "../i18n/translator";
import { useLabels } from "../i18n/useLabels";

/*
 * Home page — "Home v3" (Resonance v3 visual system, 2026-09).
 *
 * Layout (top to bottom) — the listening experience leads and every section
 * below the hero uses the same shelf chrome (HomeShelf + HomeTile):
 *   1. Hero — featured campaign with the campaign rail (user-approved; frozen);
 *      a neutral skeleton while campaigns load and an honest "start a
 *      campaign" empty state when none is open (#1869) — never sample data
 *   2. Tuner — genre/mood filter, energy meter, one-tap vibe session / AI DJ
 *   3. Personalized feed — multi-rail shelves (#1454 WS-7)
 *   4. Trending Now — engagement-ranked tracks (#1451)
 *   5. Top Artists — engagement-ranked round portraits (#1451)
 *   6. Stem Lab — real mixer stems, each channel solos in the release mixer
 *   7. Upcoming Live Events — ticket-style campaign cards with funding progress
 *   8. Drops — collectible moments shelf (#1479)
 *   9. Recently Added — global catalog snapshot browser
 *  10. AI DJ (`#ai-dj`) — a short card that leads to the AI DJ page (#2746),
 *      where sessions are started and followed. `/#ai-dj` links redirect there.
 *  11. Your studio — Managed Catalog + Your Releases panels
 *
 * Icons use Material Symbols (loaded in app/layout.tsx).
 */

type FilterId = "all" | "electronic" | "hip-hop" | "afrobeat" | "indie" | "jazz" | "focus" | "hype" | "chill" | "late-night";
type FilterOption = {
  id: FilterId;
  /** Genres show as the catalog stores them; the rest is translated. */
  label?: string;
  labelKey?: MessageKey<"Home">;
  kind: "all" | "genre" | "mood";
  value?: string;
  energy?: "low" | "medium" | "high";
};
type CatalogView = "releases" | "artists" | "stems" | "playlists";

const HOME_RELEASE_SNAPSHOT_LIMIT = 10;
const HOME_GENRE_CHIP_LIMIT = 6;
const HOME_ARTIST_SNAPSHOT_LIMIT = 12;
const HOME_STEM_TRACK_SNAPSHOT_LIMIT = 6;
const HOME_PLAYLIST_SNAPSHOT_LIMIT = 12;
/** Snapshot window unit per view; the stems view lists one row per track. */
const CATALOG_SNAPSHOT_COUNTS = {
  releases: "count.releases",
  artists: "count.artists",
  stems: "count.tracks",
  playlists: "count.playlists",
} as const satisfies Record<CatalogView, MessageKey<"Labels">>;

type HomeRecommendation = {
  key: string;
  trackId?: string;
  title: string;
  artist: string;
  releaseId?: string;
  genre?: string | null;
  moods?: string[];
  score?: number;
  reasons: string[];
  release?: Release;
};

const FILTERS: FilterOption[] = [
  { id: "all", labelKey: "filters.all", kind: "all" },
  { id: "electronic", label: "Electronic", kind: "genre", value: "Electronic", energy: "medium" },
  { id: "hip-hop", label: "Hip-Hop", kind: "genre", value: "Hip Hop", energy: "high" },
  { id: "afrobeat", label: "Afrobeat", kind: "genre", value: "Afrobeat", energy: "high" },
  { id: "indie", label: "Indie", kind: "genre", value: "Indie", energy: "medium" },
  { id: "jazz", label: "Jazz", kind: "genre", value: "Jazz", energy: "low" },
  { id: "focus", labelKey: "filters.focus", kind: "mood", value: "Focus", energy: "low" },
  { id: "hype", labelKey: "filters.hype", kind: "mood", value: "Hype", energy: "high" },
  { id: "chill", labelKey: "filters.chill", kind: "mood", value: "Chill", energy: "low" },
  { id: "late-night", labelKey: "filters.late-night", kind: "mood", value: "Late Night", energy: "medium" },
];

/* ---------------------------------------------------------------------------
 * Below-the-fold sections are code-split (#1491).
 *
 * Above the fold — the `ng-hero` block and <HomeFeedRails> — stays statically
 * imported so first paint never waits on an extra chunk. Everything below the
 * fold (Trending Now, Drops, Top Artists) loads lazily, and each
 * one ships a `loading` skeleton built from the *same* layout primitives as the
 * real section so deferring the chunk does not collapse the box (no CLS).
 * ------------------------------------------------------------------------- */

/**
 * Shelf skeleton — same DOM/typography as the real `HomeShelf` (header + one
 * scroll-snapped row of tiles at the shelf's item width), so the reserved box
 * matches the loaded section at every breakpoint (no CLS, #1491).
 */
function ShelfSkeleton({
  kickerTone,
  kicker,
  title,
  meta,
  itemWidth,
  count,
  variant,
  description = false,
}: {
  kickerTone: "primary" | "tertiary" | "violet";
  kicker: string;
  title: string;
  meta?: string;
  itemWidth: number;
  count: number;
  variant: "tile" | "round" | "drop";
  /** Reserve the one-line description the personalized feed rails carry. */
  description?: boolean;
}) {
  const style = {
    "--shelf-item": `${itemWidth}px`,
    "--shelf-item-phone": `${Math.max(148, Math.round(itemWidth * 0.78))}px`,
  } as CSSProperties;
  return (
    <section className="ng-section ng-shelf ng-shelf--skeleton" aria-hidden style={style}>
      <header className="ng-shelf__header">
        <div className="ng-shelf__heading">
          <span className={`ng-kicker ng-kicker--${kickerTone}`}>{kicker}</span>
          <h3 className="ng-section-title">{title}</h3>
          {description ? <p className="ng-shelf__description">&nbsp;</p> : null}
        </div>
        {meta ? (
          <div className="ng-shelf__aside">
            <span className="ng-shelf__meta">{meta}</span>
          </div>
        ) : null}
      </header>
      <div className="ng-shelf__track">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="ng-shelf__item">
            {variant === "drop" ? (
              <div className="ng-shelf-skeleton__drop" />
            ) : (
              <article className={`ng-tile ng-tile--${variant === "round" ? "round" : "square"}`}>
                <div className="ng-tile__art" />
                <div className="ng-tile__body">
                  <span className="ng-tile__title">&nbsp;</span>
                  {variant === "tile" ? <p className="ng-tile__subtitle">&nbsp;</p> : null}
                  <p className="ng-tile__meta">&nbsp;</p>
                </div>
              </article>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Personalized feed placeholder (#2254): one shelf (header + description line +
 * one row of tiles) reserved while a signed-in listener's feed is loading, so
 * the feed lands in place instead of on top of the rails below it.
 */
function HomeFeedRailSkeleton() {
  const tHomeShelves = useTranslations("HomeShelves");
  return (
    <ShelfSkeleton
      kickerTone="violet"
      kicker={tHomeShelves("feed.picks")}
      title={tHomeShelves("feed.pickedForYou")}
      itemWidth={196}
      count={6}
      variant="tile"
      description
    />
  );
}

/**
 * Trending Now placeholder: header (with the "Last 7 days" pill) + one row of
 * square tiles at the real 196px item width. The rail is only mounted once its
 * data has resolved (see the call site), so one row is the right reserve.
 */
function TrendingNowRailSkeleton() {
  const tHomeShelves = useTranslations("HomeShelves");
  return (
    <ShelfSkeleton
      kickerTone="tertiary"
      kicker={tHomeShelves("feed.listenersPlay")}
      title={tHomeShelves("charts.trending")}
      meta={tHomeShelves("charts.last7Days")}
      itemWidth={196}
      count={6}
      variant="tile"
    />
  );
}

/** Top Artists placeholder: header + one row of round portrait tiles (148px). */
function TopArtistsRailSkeleton() {
  const tHomeShelves = useTranslations("HomeShelves");
  return (
    <ShelfSkeleton
      kickerTone="violet"
      kicker={tHomeShelves("charts.mostListened")}
      title={tHomeShelves("charts.topArtists")}
      itemWidth={148}
      count={8}
      variant="round"
    />
  );
}

/**
 * Drops placeholder: header + one row of 280px collectible-card blanks (square
 * collectible art plus the body/footer strip the real card carries).
 */
function DropsShelfSkeleton() {
  const tHomeShelves = useTranslations("HomeShelves");
  return (
    <ShelfSkeleton
      kickerTone="violet"
      kicker={tHomeShelves("drops.kicker")}
      title={tHomeShelves("drops.title")}
      itemWidth={280}
      count={4}
      variant="drop"
    />
  );
}

// Both rails are named exports of the same module; each dynamic import selects
// its own export. `ssr: false` costs no crawlable content: the rails render
// `null` until the client-side /catalog/trending + /catalog/top-artists fetches
// resolve, so their server output is empty today either way.
const TrendingNowRail = dynamic(
  () => import("../components/home/PopularityRails").then((m) => m.TrendingNowRail),
  { ssr: false, loading: () => <TrendingNowRailSkeleton /> },
);

const TopArtistsRail = dynamic(
  () => import("../components/home/PopularityRails").then((m) => m.TopArtistsRail),
  { ssr: false, loading: () => <TopArtistsRailSkeleton /> },
);

// Client-only by construction: it fetches featured drops on mount and emits
// `punchline.drop_viewed` analytics with the viewer's token, so it never
// contributes server-rendered content.
const DropsShelf = dynamic(
  () => import("../components/home/DropsShelf").then((m) => m.DropsShelf),
  { ssr: false, loading: () => <DropsShelfSkeleton /> },
);

/** Home's AI DJ card; old `/#ai-dj` links are sent on to the AI DJ page (#2746). */
const AI_DJ_SECTION_ID = "ai-dj";

export default function Home() {
  const t = useTranslations("Home");
  const { shortAge } = useLabels();
  const tLabels = useTranslations("Labels");
  const router = useRouter();
  const tPlayHero = useTranslations("HomePlayHero");
  const [releases, setReleases] = useState<Release[]>([]);
  // Until the first answer, "no releases" is not yet "an empty catalog".
  const [releasesLoaded, setReleasesLoaded] = useState(false);
  const [today] = useState(() => dayNumber(Date.now()));
  const [publicPlaylists, setPublicPlaylists] = useState<PublicPlaylistSummary[]>([]);
  const [myReleases, setMyReleases] = useState<Release[]>([]);
  const [activeFilter, setActiveFilter] = useState<FilterId>("all");
  const [catalogView, setCatalogView] = useState<CatalogView>("releases");
  const [catalogGenre, setCatalogGenre] = useState<string | null>(null);
  // #1454 WS-7: multi-rail personalized feed. null = loading, [] rails = honest empty.
  // #2254: explicit loading / ready / error so a failed feed is not mistaken
  // for a loading one (which would hold the rails below it forever).
  const [feedState, setFeedState] = useState<FeedState>(FEED_LOADING);
  const homeFeed = feedState.status === "ready" ? feedState.feed : null;
  const [startingSeed, setStartingSeed] = useState<string | null>(null);
  const [startingVibe, setStartingVibe] = useState<FilterId | null>(null);
  // #1869: null = not loaded yet (hero skeleton); [] = resolved, none open
  // (honest empty hero). Never seeded with sample campaigns.
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [activeHeroCampaignId, setActiveHeroCampaignId] = useState("");
  const [heroPaused, setHeroPaused] = useState(false);
  const { status, sessionChecked, token, userId } = useAuth();
  const { addToast } = useToast();
  const { playQueue } = usePlayer();
  const { releaseActions, artistActions } = useCatalogReleaseActions();
  const activeFilterConfig = useMemo(
    () => FILTERS.find((filter) => filter.id === activeFilter) ?? FILTERS[0],
    [activeFilter],
  );
  const filterLabel = (filter: FilterOption) => (filter.labelKey ? t(filter.labelKey) : filter.label ?? "");
  const formatWhen = (time: number) => (time ? shortAge(time) : t("studio.recentlyActive"));
  const actionableCampaigns = useMemo(() => filterActionableCampaigns(campaigns ?? []), [campaigns]);

  useWebSockets((data: ReleaseStatusUpdate) => {
    // Keep the "Your Releases" panel live without a manual reload. The backend
    // broadcasts release.status to every client, so only react to releases that
    // belong to this user's panel: patch the status badge immediately for
    // instant feedback, then refetch the authoritative release so resource
    // counts (stems created during processing) reconcile too.
    if (myReleases.some((release) => release.id === data.releaseId)) {
      setMyReleases((prev) =>
        prev.map((release) =>
          release.id === data.releaseId ? { ...release, status: data.status } : release,
        ),
      );

      if (token) {
        getRelease(data.releaseId, token)
          .then((fresh) => {
            if (!fresh) return;
            setMyReleases((prev) =>
              prev.map((release) => (release.id === fresh.id ? fresh : release)),
            );
          })
          .catch(() => undefined);
      }
    }

    if (data.status === "ready") {
      addToast({
        type: "success",
        title: t("readyTitle"),
        message: t("ready", { title: data.title }),
        onClick: () => router.push(`/release/${data.releaseId}`),
      });
    }
  });

  // Both catalog reads below refresh when the sign-in state changes. They wait
  // for the stored session to be read first: restoring it flips `status` a
  // moment after mount, and without the wait each list was fetched, parsed and
  // rendered twice on every signed-in load.
  useEffect(() => {
    if (!sessionChecked) return;
    let cancelled = false;
    listPublishedReleases(48)
      .then((items) => {
        if (!cancelled) setReleases(items);
      })
      .catch(() => {
        if (!cancelled) setReleases([]);
      })
      .finally(() => {
        if (!cancelled) setReleasesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [status, sessionChecked]);

  useEffect(() => {
    if (!sessionChecked) return;
    let cancelled = false;
    listPublicPlaylists(HOME_PLAYLIST_SNAPSHOT_LIMIT)
      .then((items) => {
        if (!cancelled) setPublicPlaylists(items);
      })
      .catch(() => {
        if (!cancelled) setPublicPlaylists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [status, sessionChecked]);

  useEffect(() => {
    let cancelled = false;
    listCampaigns()
      .then((items) => {
        if (!cancelled) setCampaigns(items);
      })
      .catch(() => {
        if (!cancelled) setCampaigns([]);
      });
    return () => {
      cancelled = true;
    };
    // Re-read on sign-in/out: shows of restricted artists (#2836) are listed
    // only for the accounts allowed to see them.
  }, [token]);

  useEffect(() => {
    if (status !== "authenticated" || !token) {
      setMyReleases([]);
      return;
    }

    let cancelled = false;
    listMyReleases(token)
      .then((items) => {
        if (!cancelled) setMyReleases(items);
      })
      .catch(() => {
        if (!cancelled) setMyReleases([]);
      });

    return () => {
      cancelled = true;
    };
  }, [status, token]);

  useEffect(() => {
    if (status !== "authenticated" || !token || !userId) {
      setFeedState(FEED_LOADING);
      return;
    }

    let cancelled = false;
    fetchHomeFeed(userId, token)
      .then((feed) => {
        if (cancelled) return;
        setFeedState({ status: "ready", feed });
        // #1449 WS-2: Home ranking impressions — one served event per rail.
        for (const rail of feed.rails) {
          if (!rail.items.length) continue;
          void recordProductAnalytics(token, "recommendation.served", {
            payload: buildRecommendationServedPayload(feed, rail),
          });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.warn("Failed to load the personalized home feed:", error);
        setFeedState(FEED_ERROR);
      });

    return () => {
      cancelled = true;
    };
  }, [status, token, userId]);

  // #1451 WS-4: true engagement-ranked rails from the popularity serving
  // tables. Genre chips re-rank server-side; when the data is below the
  // minimum-audience threshold the rails say so honestly instead of quietly
  // falling back to recency.
  const popularityGenre =
    activeFilterConfig.kind === "genre" ? activeFilterConfig.value : undefined;
  const [trendingRail, setTrendingRail] = useState<RailState<TrendingTrackItem>>(RAIL_LOADING);
  const [rankedTopArtists, setRankedTopArtists] =
    useState<RailState<TopArtistItem>>(RAIL_LOADING);
  // Refetch the charts while Home stays open, so an old tab does not keep the
  // ranking from before the hourly snapshot: right after the next snapshot is
  // due, and every 15 minutes as a fallback. A failed background refetch keeps
  // the rails it already shows.
  const [popularitySnapshotAt, setPopularitySnapshotAt] = useState<string | null>(null);
  const popularityRefreshTick = usePopularityRefreshTick(popularitySnapshotAt);
  useEffect(() => {
    let cancelled = false;
    const keepOnError = popularityRefreshTick > 0;
    // #2228: the two requests settle independently — a failure of one rail
    // must not blank the other, and a failed request must never look like the
    // honest "not enough listening yet" state (an empty `items` array).
    fetchTrendingTracks({ window: "7d", genre: popularityGenre, limit: 8 })
      .then((trending) => {
        if (cancelled) return;
        setTrendingRail({ status: "ready", items: trending.items ?? [] });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.warn("Failed to load trending tracks:", error);
        if (!keepOnError) setTrendingRail(RAIL_ERROR);
      });
    fetchTopArtists({ window: "7d", genre: popularityGenre, limit: 8 })
      .then((artists) => {
        if (cancelled) return;
        setRankedTopArtists({ status: "ready", items: artists.items ?? [] });
        setPopularitySnapshotAt(artists.computedAt ?? null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.warn("Failed to load top artists:", error);
        if (!keepOnError) setRankedTopArtists(RAIL_ERROR);
      });
    return () => {
      cancelled = true;
    };
  }, [popularityGenre, popularityRefreshTick]);

  const displayReleases = releases;
  const firstSet = useMemo(() => firstListenSet(releases, today), [releases, today]);

  // Client-side filter (genre match on `release.genre`, case-insensitive).
  const filteredReleases = useMemo<Release[]>(() => {
    if (activeFilterConfig.kind === "all") return displayReleases;
    return displayReleases.filter((release) => releaseMatchesFilter(release, activeFilterConfig));
  }, [activeFilterConfig, displayReleases]);

  // Stem Lab: real mixer stems only, from the tuned catalog slice.
  const stemLabEntries = useMemo(
    () => selectStemLabEntries(filteredReleases, 3, renderStemLabArt),
    [filteredReleases],
  );
  const heroCampaigns = useMemo(() => selectHomeHeroCampaigns(actionableCampaigns), [actionableCampaigns]);
  const activeHeroCampaign = useMemo(
    () => heroCampaigns.find((campaign) => campaign.id === activeHeroCampaignId) ?? heroCampaigns[0] ?? null,
    [activeHeroCampaignId, heroCampaigns],
  );
  // Auto-rotate the featured campaign hero through the ranked campaigns so each
  // gets time in the main panel. The rail still selects manually; hover/focus
  // pauses, prefers-reduced-motion disables it, and a hidden tab stops it so a
  // background tab does not keep re-rendering and fetching hero images (#2436).
  useEffect(() => {
    if (heroCampaigns.length <= 1 || heroPaused) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    return registerVisibleInterval(() => {
      setActiveHeroCampaignId((currentId) => {
        const index = heroCampaigns.findIndex((campaign) => campaign.id === currentId);
        const next = heroCampaigns[((index < 0 ? 0 : index) + 1) % heroCampaigns.length];
        return next?.id ?? currentId;
      });
    }, 9000, { runOnVisible: false });
  }, [heroCampaigns, heroPaused]);
  // Links from before #2746 point at Home's AI DJ section: send them to the AI DJ page.
  useEffect(() => {
    if (window.location.hash === `#${AI_DJ_SECTION_ID}`) router.replace(AI_DJ_HREF);
  }, [router]);
  const activeHeroCampaignImage = activeHeroCampaign
    ? activeHeroCampaign.heroImage || activeHeroCampaign.cardImage || activeHeroCampaign.visuals[0]?.url
    : undefined;
  const catalogStems = useMemo<CatalogStemSummary[]>(
    () => flattenCatalogStems(displayReleases),
    [displayReleases],
  );
  const catalogArtists = useMemo<CatalogArtistSummary[]>(
    () => summarizeCreditedArtists(displayReleases),
    [displayReleases],
  );
  const catalogStemTracks = useMemo(
    () => groupCatalogStemsByTrack(catalogStems),
    [catalogStems],
  );
  // Genre chips (the most common genres in the snapshot) narrow the releases.
  const catalogGenres = useMemo(
    () => topCatalogGenres(displayReleases, HOME_GENRE_CHIP_LIMIT),
    [displayReleases],
  );
  const catalogGenreReleases = useMemo(
    () => catalogGenre
      ? displayReleases.filter((release) => releaseInGenre(release, catalogGenre))
      : displayReleases,
    [displayReleases, catalogGenre],
  );
  const browseReleases = useMemo(
    () => catalogGenreReleases.slice(0, HOME_RELEASE_SNAPSHOT_LIMIT),
    [catalogGenreReleases],
  );
  const browseArtists = useMemo(
    () => catalogArtists.slice(0, HOME_ARTIST_SNAPSHOT_LIMIT),
    [catalogArtists],
  );
  const browseStemTracks = useMemo(
    () => catalogStemTracks.slice(0, HOME_STEM_TRACK_SNAPSHOT_LIMIT),
    [catalogStemTracks],
  );
  const browsePlaylists = useMemo(
    () => publicPlaylists.slice(0, HOME_PLAYLIST_SNAPSHOT_LIMIT),
    [publicPlaylists],
  );
  const catalogVisibleCount =
    catalogView === "releases"
      ? browseReleases.length
      : catalogView === "artists"
        ? browseArtists.length
        : catalogView === "stems"
          ? browseStemTracks.length
          : browsePlaylists.length;
  const catalogTotalCount =
    catalogView === "releases"
      ? catalogGenreReleases.length
      : catalogView === "artists"
        ? catalogArtists.length
        : catalogView === "stems"
          ? catalogStemTracks.length
          : publicPlaylists.length;
  // #1454 WS-7: feed items adapted to the legacy HomeRecommendation shape so
  // the AI DJ session seeding and vibe-queue building keep working unchanged.
  const feedRecommendations = useMemo<HomeRecommendation[]>(() => {
    if (!homeFeed) return [];
    const releaseById = new Map(displayReleases.map((release) => [release.id, release]));
    return homeFeed.rails.flatMap((rail) =>
      rail.items.map((item) => ({
        key: item.id,
        trackId: item.id,
        title: item.title,
        artist: item.artist ?? "Unknown Artist",
        releaseId: item.releaseId,
        genre: item.genre,
        moods: item.moods,
        reasons: item.reasons,
        release: releaseById.get(item.releaseId),
      })),
    );
  }, [homeFeed, displayReleases]);
  // #1449 WS-2: a served recommendation was acted on (open or play).
  const emitRecommendationClick = useCallback((trackId: string | undefined, railId: string, position: number) => {
    if (!trackId) return;
    // #1455 WS-8: remember the rail so the later play / save of this track is
    // attributed to it (see lib/homeAttribution.ts).
    rememberHomeAttribution(trackId, {
      railId,
      rankerVariant: homeFeed?.rankerVariant,
      experimentKey: homeFeed?.experimentKey ?? undefined,
    });
    void recordProductAnalytics(token, "recommendation.clicked", {
      payload: buildRecommendationClickedPayload(homeFeed, { railId, trackId, position }),
    });
  }, [token, homeFeed]);
  const managedArtists = summarizeManagedArtists(status === "authenticated" ? myReleases : []).slice(0, 5);
  const recentUploads = (status === "authenticated" ? myReleases : [])
    .slice()
    .sort((a, b) => getCatalogSortTime(b) - getCatalogSortTime(a))
    .slice(0, 4);

  // #1451 WS-4: Top Artists come from the engagement serving table only —
  // no recency fallback. `loading` hides the rail, `ready` with `[]` = the
  // catalog is below the minimum-audience threshold (honest empty state),
  // `error` = the request failed (unavailable notice, #2228).
  const topArtists = rankedTopArtists;
  const reveal = homeRevealState({
    sessionChecked,
    signedIn: status === "authenticated" && Boolean(token) && Boolean(userId),
    feed: feedState,
    trending: trendingRail,
    topArtists,
  });
  // Most artists have no portrait yet; their newest credited release cover
  // stands in so the Top Artists shelf shows real art instead of initials.
  // Keyed by credited-artist id — the id the popularity tables rank by.
  const artistCoverFallbacks = useMemo(() => {
    const covers: Record<string, ArtistCoverFallback> = {};
    for (const artist of catalogArtists) {
      const release = artist.latestRelease;
      if (!artist.artistId || !release?.artworkMimeType) continue;
      covers[artist.artistId] = {
        releaseId: release.id,
        mimeType: release.artworkMimeType,
        artworkRevision: release.artworkRevision,
      };
    }
    return covers;
  }, [catalogArtists]);

  const handleStartRecommendedSession = async (recommendation: HomeRecommendation) => {
    const seedGenre = recommendation.moods?.[0] || recommendation.genre || recommendation.reasons[0]?.replace(/^(genre|mood|cohort):/, "") || "Discovery";
    const seedKey = recommendation.trackId || recommendation.releaseId || recommendation.key;
    if (status !== "authenticated" || !token) {
      addToast({
        type: "info",
        title: t("session.signInTitle"),
        message: t("session.signIn"),
      });
      router.push(AI_DJ_HREF);
      return;
    }

    setStartingSeed(seedKey);
    try {
      const existing = await getAgentConfig(token);
      const vibes = [seedGenre].filter(Boolean);
      // First-time setup seeds the saved vibes; an existing DJ keeps the vibes
      // the listener saved in Settings and only steers this session (#2036).
      if (!existing) {
        await createAgentConfig(token, {
          name: "Home DJ",
          vibes,
          monthlyCapUsd: 10,
        });
      }
      const result = await startAgentSession(token, {
        preferences: { genres: vibes, source: "home_recommendation" },
      });
      if (result.status === "started") {
        addToast({
          type: "success",
          title: t("session.startedTitle"),
          message: t("session.started", { title: recommendation.title }),
        });
      } else {
        addToast({
          type: "info",
          title: t("session.readyTitle"),
          message: t("session.ready"),
        });
      }
      router.push(AI_DJ_HREF);
    } catch (error) {
      addToast({
        type: "error",
        title: t("session.failedTitle"),
        message: error instanceof Error ? error.message : t("session.failed"),
      });
    } finally {
      setStartingSeed(null);
    }
  };

  const handleStartVibeSession = async (filter: FilterOption) => {
    if (filter.kind === "all") return;
    const vibe = filter.value ?? "";
    if (status !== "authenticated" || !token) {
      addToast({
        type: "info",
        title: t("session.signInTitle"),
        message: t("session.signInVibe", { label: filterLabel(filter) }),
      });
      router.push(AI_DJ_HREF);
      return;
    }

    setStartingVibe(filter.id);
    try {
      const queue = buildVibeQueue(feedRecommendations, filteredReleases);
      if (queue.length > 0) {
        await saveTracksMetadata(queue, "remote");
        await playQueue(queue, 0);
      }

      const existing = await getAgentConfig(token);
      // First-time setup seeds the saved vibes; an existing DJ keeps the vibes
      // the listener saved in Settings and only steers this session (#2036).
      if (!existing) {
        await createAgentConfig(token, {
          name: `${vibe} DJ`,
          vibes: [vibe],
          monthlyCapUsd: 10,
        });
      }

      // No taste signal here: the queue was picked for the listener, who has
      // not acted on it yet (#2036). Plays, skips and saves are the signals.
      await startAgentSession(token, {
        preferences: { genres: [vibe], source: "home_vibe_session" },
      });

      addToast({
        type: "success",
        title: t("session.vibeStarted", { label: filterLabel(filter) }),
        message: queue.length > 0
          ? t("session.queued", { count: queue.length })
          : t("session.vibeReady"),
      });
      router.push(AI_DJ_HREF);
    } catch (error) {
      addToast({
        type: "error",
        title: t("session.vibeFailedTitle"),
        message: error instanceof Error ? error.message : t("session.vibeFailed"),
      });
    } finally {
      setStartingVibe(null);
    }
  };

  const handlePlayCatalogRelease = (release: Release) => {
    const tracks = catalogArtistPlaybackTracks([release]);
    if (tracks.length > 0) void playQueue(tracks, 0);
  };

  const handlePlayFirstSet = () => {
    void playQueue(catalogArtistPlaybackTracks(firstSet), 0);
  };

  const handlePlayArtist = (artist: CatalogArtistSummary) => {
    // Same tracks, in the same order, as the card's queue menu (each track once).
    void resolveCardQueueTracks({ kind: "artist", title: artist.name, releases: artist.releases }).then((tracks) => {
      if (tracks.length > 0) void playQueue(tracks, 0);
    });
  };

  return (
    <div className="home-ng">
      <main className="ng-main ng-main--v3">
        {/* 1. HERO ————————————————————————————————————————————————— */}
        <section className="ng-section ng-section--tight">
          {campaigns === null || (!activeHeroCampaign && !releasesLoaded) ? (
            <HomeHeroSkeleton />
          ) : !activeHeroCampaign ? (
            <HomePlayHero set={firstSet} onPlay={handlePlayFirstSet} guest={sessionChecked && status !== "authenticated"} />
          ) : (
            <div
              className={`ng-hero ${activeHeroCampaignImage ? "ng-hero--campaign-image" : ""}`}
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
              onFocusCapture={() => setHeroPaused(true)}
              onBlurCapture={() => setHeroPaused(false)}
            >
              {activeHeroCampaignImage ? (
                <HomeCampaignVisual
                  src={activeHeroCampaignImage}
                  sizes="(max-width: 767px) calc(100vw - 32px), (max-width: 1023px) calc(100vw - 48px), calc(100vw - 320px)"
                  className="ng-hero__campaign-image"
                  preload={activeHeroCampaignId === ""}
                />
              ) : null}
              <HomeHeroMotif />
              <div className="ng-hero__card">
                <span className="ng-kicker ng-kicker--primary">{t("hero.kicker")}</span>
                <h2 className="ng-hero__title">
                  {campaignDisplayTitle(activeHeroCampaign)}
                </h2>
                <p className="ng-hero__body">
                  {t("hero.body", { tagline: activeHeroCampaign.tagline })}
                </p>
                <div className="ng-hero__actions">
                  {/* #3026: an open show leads, and music is still one tap away. */}
                  {firstSet.length > 0 ? (
                    <CollectionPlayButton
                      trackIds={firstSet.flatMap((release) => (release.tracks ?? []).map((track) => track.id))}
                      label={tPlayHero("play")}
                      collectionName={tPlayHero("setName")}
                      className="ng-play-hero__play"
                      onPlay={handlePlayFirstSet}
                    />
                  ) : null}
                  <Link
                    href={`/shows/${activeHeroCampaign.id}`}
                    className="ng-btn ng-btn--primary"
                  >
                    <span className="ms-icon" data-fill="1" aria-hidden>rocket_launch</span>
                    {t("hero.back")}
                  </Link>
                  <Link href="/shows" className="ng-btn ng-btn--glass">
                    {t("hero.all")}
                  </Link>
                </div>
              </div>
              {heroCampaigns.length > 1 ? (
                <div className="ng-hero__campaign-rail" aria-label={t("hero.rail")}>
                  {heroCampaigns.map((campaign, index) => {
                    const image = campaign.cardImage || campaign.heroImage || campaign.visuals[0]?.url;
                    const selected = campaign.id === activeHeroCampaign.id;
                    return (
                      <button
                        key={campaign.id}
                        type="button"
                        className={`ng-hero__campaign-tab ${selected ? "ng-hero__campaign-tab--active" : ""}`}
                        onClick={() => setActiveHeroCampaignId(campaign.id)}
                        aria-pressed={selected}
                      >
                        {image ? (
                          <HomeCampaignVisual
                            src={image}
                            sizes="(max-width: 767px) calc(100vw - 72px), (max-width: 1023px) calc(50vw - 48px), 380px"
                            className="ng-hero__campaign-tab-image"
                          />
                        ) : null}
                        <span className="ng-hero__campaign-index">{String(index + 1).padStart(2, "0")}</span>
                        <span className="ng-hero__campaign-copy">
                          <strong>{campaignDisplayTitle(campaign)}</strong>
                          <span>{t("hero.tab", { city: campaign.city, progressRatio: Math.round(progressRatio(campaign) * 100) })}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* #2182: the optional, skippable email step. Renders nothing unless the
            signed-in person has no address and has not skipped it; never blocks
            anything below. The slot collapses while it is empty. */}
        <div className="ng-section ng-section--tight ng-section--prompt">
          <EmailPromptCard context="onboarding" />
        </div>

        {/* 1b. JUMP BACK IN (#2735) — what the signed-in listener played or
            opened lately, before the catalog. Absent for newcomers and
            signed-out visitors, so they still meet the catalog first. */}
        <JumpBackIn />

        {/* 2. THE CATALOG — the main way into music, right after the hero
            (owner, 2026-11-27): newest releases, artists, stems and public
            playlists, genre chips, and a clear way to the full catalog. */}
        <section className="ng-section ng-catalog-home" id="catalog" aria-labelledby="home-catalog-title">
          <CatalogAccessNotice />
          <div className="ng-catalog-shell ng-glass">
            <header className="ng-catalog-header">
              <div>
                <span className="ng-kicker ng-kicker--violet">{t("catalog.kicker")}</span>
                <h2 className="ng-section-title" id="home-catalog-title">{t("catalog.title")}</h2>
                {displayReleases.length > 0 ? (
                  <p className="ng-catalog-lede">
                    {t("catalog.lede", { releases: tLabels("count.releases", { count: displayReleases.length }), artists: tLabels("count.artists", { count: catalogArtists.length }), playlists: tLabels("count.playlists", { count: publicPlaylists.length }) })}
                  </p>
                ) : null}
              </div>
              <div className="ng-catalog-actions">
                <Link href="/catalog" className="ng-btn ng-btn--glass ng-catalog-open">
                  {t("catalog.open")}
                  <span className="ms-icon" aria-hidden>arrow_forward</span>
                </Link>
              </div>
            </header>

            <div className="ng-segmented" role="tablist" aria-label={t("catalog.viewLabel")}>
              {(["releases", "artists", "stems", "playlists"] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  role="tab"
                  aria-selected={catalogView === view}
                  className={catalogView === view ? "ng-segmented__item active" : "ng-segmented__item"}
                  onClick={() => setCatalogView(view)}
                >
                  {t(`catalog.views.${view}`)}
                </button>
              ))}
            </div>

            {catalogView === "releases" && catalogGenres.length > 0 ? (
              <div className="ng-cat-genres" role="group" aria-label={t("catalog.genreLabel")}>
                <button
                  type="button"
                  className={catalogGenre === null ? "ng-cat-genre active" : "ng-cat-genre"}
                  aria-pressed={catalogGenre === null}
                  onClick={() => setCatalogGenre(null)}
                >
                  {t("catalog.all")}
                </button>
                {catalogGenres.map((genre) => (
                  <button
                    key={genre}
                    type="button"
                    className={catalogGenre === genre ? "ng-cat-genre active" : "ng-cat-genre"}
                    aria-pressed={catalogGenre === genre}
                    onClick={() => setCatalogGenre(catalogGenre === genre ? null : genre)}
                  >
                    {genre}
                  </button>
                ))}
              </div>
            ) : null}

            {catalogVisibleCount < catalogTotalCount && (
              <p className="ng-cat-summary" aria-live="polite">
                {t("catalog.showing", { shown: catalogVisibleCount, total: tLabels(CATALOG_SNAPSHOT_COUNTS[catalogView], { count: catalogTotalCount }) })}
              </p>
            )}

            {catalogView === "releases" && (
              browseReleases.length > 0 ? (
                <div className="ng-cat-grid">
                  {browseReleases.map((release) => (
                    <CatalogReleaseCard
                      key={release.id}
                      release={release}
                      onPlay={handlePlayCatalogRelease}
                      actions={releaseActions(release)}
                      queueable
                    />
                  ))}
                </div>
              ) : (
                <div className="ng-empty-state">
                  <span className="ms-icon" aria-hidden>album</span>
                  <p>{t("catalog.noReleases")}</p>
                </div>
              )
            )}

            {catalogView === "artists" && (
              browseArtists.length > 0 ? (
                <div className="ng-cat-grid">
                  {browseArtists.map((artist) => (
                    <CatalogArtistCard
                      key={artist.key}
                      artist={artist}
                      onPlay={handlePlayArtist}
                      actions={artistActions(artist)}
                      queueable
                    />
                  ))}
                </div>
              ) : (
                <div className="ng-empty-state">
                  <span className="ms-icon" aria-hidden>person_search</span>
                  <p>{t("catalog.noArtists")}</p>
                </div>
              )
            )}

            {catalogView === "stems" && (
              browseStemTracks.length > 0 ? (
                <div className="ng-cat-stem-list">
                  {browseStemTracks.map((group) => (
                    <CatalogStemTrackRow
                      key={group.key}
                      group={group}
                    />
                  ))}
                </div>
              ) : (
                <div className="ng-empty-state">
                  <span className="ms-icon" aria-hidden>graphic_eq</span>
                  <p>{t("catalog.noStems")}</p>
                </div>
              )
            )}

            {catalogView === "playlists" && (
              browsePlaylists.length > 0 ? (
                <div className="ng-cat-grid">
                  {browsePlaylists.map((playlist) => (
                    <CatalogPlaylistCard
                      key={playlist.id}
                      playlist={playlist}
                      queueable
                    />
                  ))}
                </div>
              ) : (
                <div className="ng-empty-state">
                  <span className="ms-icon" aria-hidden>queue_music</span>
                  <p>{t("catalog.noPlaylists")}</p>
                </div>
              )
            )}

            <div className="ng-catalog-footer">
              <Link href="/catalog" className="ng-btn ng-btn--secondary">
                {t("catalog.seeAll")}
                <span className="ms-icon" aria-hidden>arrow_forward</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 2b. RESONANCE — the year in review, in season only (December and
            January), for signed-in listeners. After the catalog, which stays
            the first way into music. */}
        <ResonanceHomeBanner />

        {/* 3. TUNER — genre/mood filter + vibe session ——————————— */}
        <HomeTuner
          filters={FILTERS.map((filter) => ({ ...filter, label: filterLabel(filter) }))}
          activeId={activeFilter}
          onSelect={(id) => {
            const next = FILTERS.find((filter) => filter.id === id);
            if (next) setActiveFilter(next.id);
          }}
          matchCount={filteredReleases.length}
          starting={startingVibe === activeFilter}
          onStartSession={() => void handleStartVibeSession(activeFilterConfig)}
        />

        {/* 4. PERSONALIZED FEED — multi-rail (#1454 WS-7) ————————— */}
        {/* #2254: sections reveal in layout order. A signed-in listener's feed
            slot is reserved with a skeleton while the feed loads, and the
            popularity rails below stay on their skeletons until the feed has
            settled, so real content never paints above-then-below a loading
            slot. Before the session is checked nothing is reserved here. */}
        {reveal.feedSlot === "skeleton" && <HomeFeedRailSkeleton />}
        <HomeFeedRails
          feed={reveal.feedSlot === "content" ? homeFeed : null}
          startingSeed={startingSeed}
          queueable
          onOpen={(item, railId, position) => emitRecommendationClick(item.id, railId, position)}
          onStartSession={(item, railId, position) => {
            emitRecommendationClick(item.id, railId, position);
            void handleStartRecommendedSession(feedItemToRecommendation(item, displayReleases));
          }}
        />

        {/* 5. TRENDING NOW — engagement-ranked tracks (#1451) ————— */}
        {/* The rail renders null while its own data is loading, so the lazy
            mount waits for `reveal` (data arrived AND the feed above has
            settled, #2254) and the skeleton holds the slot until then (#1491). */}
        {reveal.trending === "content" ? (
          <TrendingNowRail state={trendingRail} genreLabel={popularityGenre} queueable />
        ) : (
          <TrendingNowRailSkeleton />
        )}

        {/* 6. TOP ARTISTS — engagement-ranked (#1451) ——————————— */}
        {reveal.topArtists === "content" ? (
          <TopArtistsRail
            state={topArtists}
            genreLabel={popularityGenre}
            coverFallbacks={artistCoverFallbacks}
            queueable
          />
        ) : (
          <TopArtistsRailSkeleton />
        )}

        {/* 7. STEM LAB — real stems, one-tap solo in the mixer ———— */}
        <StemLab entries={stemLabEntries} />

        {/* 8. UPCOMING LIVE EVENTS — ticket-style campaign cards ——— */}
        <LiveEventRail campaigns={actionableCampaigns} />

        {/* 9. DROPS — collectible moments shelf (#1479) ——————————— */}
        {/* Starts after the page has settled, or when scrolled near: its
            fetch, its cards and their artwork are not part of opening Home. */}
        <DeferredMount fallback={<DropsShelfSkeleton />}>
          <DropsShelf token={token} />
        </DeferredMount>

        {/* 10. AI DJ — a short card that leads to the AI DJ page (#2746) ———— */}
        {/* scroll-margin keeps the heading below the sticky topbar when anchored. */}
        <section
          id={AI_DJ_SECTION_ID}
          className="ng-section ng-section--presets"
          aria-labelledby="ai-dj-title"
          style={{ scrollMarginTop: 96 }}
        >
          <header className="ng-shelf__header">
            <div className="ng-shelf__heading">
              <span className="ng-kicker ng-kicker--violet">{t("dj.kicker")}</span>
              <h3 className="ng-section-title" id="ai-dj-title">{t("dj.title")}</h3>
            </div>
          </header>
          <HomeAiDjCard />
        </section>

        {/* 11. YOUR STUDIO — upload operations ——————————————————— */}
        <section className="ng-section ng-studio">
          <header className="ng-shelf__header">
            <div className="ng-shelf__heading">
              <span className="ng-kicker ng-kicker--primary">{t("studio.kicker")}</span>
              <h3 className="ng-section-title">{t("studio.title")}</h3>
            </div>
          </header>
          <div className="ng-ops-grid">
            <article className="ng-ops-panel ng-glass">
              <header className="ng-ops-panel__header">
                <div>
                  <span className="ng-kicker ng-kicker--tertiary">{t("studio.managedKicker")}</span>
                  <h3 className="ng-section-title">{t("studio.managedTitle")}</h3>
                </div>
                <Link href="/artist/catalog" className="ng-icon-link" aria-label={t("studio.openManaged")}>
                  <span className="ms-icon" aria-hidden>table_rows</span>
                </Link>
              </header>
              <div className="ng-uploader-list">
                {managedArtists.length > 0 ? managedArtists.map((artist) => (
                  artist.artistId ? (
                    <Link
                      key={artist.key}
                      href={artistProfileHref(artist.artistId)}
                      className="ng-uploader-row"
                    >
                      <span className="ng-uploader-row__avatar" aria-hidden>
                        {artist.name[0]?.toUpperCase() ?? "?"}
                      </span>
                      <span className="ng-uploader-row__main">
                        <strong>{artist.name}</strong>
                        <small>{formatWhen(artist.latestAt)}</small>
                      </span>
                      <span className="ng-uploader-row__count">
                        {artist.releaseCount}
                        <small>{t("studio.releasesUnit", { count: artist.releaseCount })}</small>
                      </span>
                    </Link>
                  ) : (
                    <div key={artist.key} className="ng-uploader-row">
                    <span className="ng-uploader-row__avatar" aria-hidden>
                      {artist.name[0]?.toUpperCase() ?? "?"}
                    </span>
                    <span className="ng-uploader-row__main">
                      <strong>{artist.name}</strong>
                      <small>{formatWhen(artist.latestAt)}</small>
                    </span>
                    <span className="ng-uploader-row__count">
                      {artist.releaseCount}
                      <small>{t("studio.releasesUnit", { count: artist.releaseCount })}</small>
                    </span>
                    </div>
                  )
                )) : (
                  <div className="ng-empty-state">
                    <span className="ms-icon" aria-hidden>person_add</span>
                    <p>{t("studio.noManaged")}</p>
                  </div>
                )}
              </div>
            </article>

            <article className="ng-ops-panel ng-glass">
              <header className="ng-ops-panel__header">
                <div>
                  <span className="ng-kicker ng-kicker--primary">{t("studio.queueKicker")}</span>
                  <h3 className="ng-section-title">{t("studio.queueTitle")}</h3>
                </div>
                <Link href="/artist/catalog" className="ng-icon-link" aria-label={t("studio.openInventory")}>
                  <span className="ms-icon" aria-hidden>table_rows</span>
                </Link>
              </header>

              {status === "authenticated" ? (
                recentUploads.length > 0 ? (
                  <div className="ng-upload-list">
                    {recentUploads.map((release) => (
                      <Link
                        key={release.id}
                        href={`/release/${release.id}`}
                        className="ng-upload-row"
                      >
                        <ReleaseThumb release={release} small />
                        <span className="ng-upload-row__main">
                          <strong>{release.title}</strong>
                          <AiDisclosureBadge disclosure={release.aiDisclosure} />
                          <small>{t("studio.resources", { count: getReleaseResourceCount(release), when: formatWhen(getCatalogSortTime(release)) })}</small>
                        </span>
                        <span className={`ng-status-pill ${getStatusClass(release.status)}`}>
                          {formatStatus(release.status, tLabels)}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="ng-empty-state">
                    <span className="ms-icon" aria-hidden>upload_file</span>
                    <p>{t("studio.noReleases")}</p>
                    <Link href="/artist/upload" className="ng-btn ng-btn--primary">
                      {t("studio.upload")}
                    </Link>
                  </div>
                )
              ) : (
                <div className="ng-empty-state">
                  <span className="ms-icon" aria-hidden>lock</span>
                  <p>{t("studio.signIn")}</p>
                </div>
              )}
            </article>
          </div>
        </section>
      </main>
    </div>
  );
}

function ReleaseThumb({ release, small = false }: { release: Release; small?: boolean }) {
  return (
    <span className={small ? "ng-release-thumb ng-release-thumb--small" : "ng-release-thumb"}>
      {release.artworkUrl ? (
        <HomeReleaseArtwork
          releaseId={release.id}
          mimeType={release.artworkMimeType ?? ""}
          artworkRevision={release.artworkRevision}
          alt=""
          sizes={small ? "(max-width: 767px) 46px, 48px" : "(max-width: 767px) 56px, 72px"}
        />
      ) : (
        <span aria-hidden>{(release.title?.[0] ?? "?").toUpperCase()}</span>
      )}
    </span>
  );
}

function selectHomeHeroCampaigns(campaigns: Campaign[]): Campaign[] {
  return campaigns
    .slice()
    .sort((a, b) => scoreHomeHeroCampaign(b) - scoreHomeHeroCampaign(a))
    .slice(0, 4);
}

function scoreHomeHeroCampaign(campaign: Campaign): number {
  const days = daysUntil(campaign.deadline);
  const hasVisual = Boolean(campaign.heroImage || campaign.cardImage);
  const urgencyScore = days > 0 ? Math.max(0, 28 - Math.min(days, 28)) : 0;

  return (
    (campaign.featured ? 100 : 0)
    + (hasVisual ? 36 : 0)
    + (campaign.status === "active" ? 24 : 0)
    + (campaign.status === "funded" || campaign.status === "booked" ? 16 : 0)
    + Math.round(progressRatio(campaign) * 28)
    + Math.min(campaign.backerCount, 24)
    + urgencyScore
  );
}

function getReleaseResourceCount(release: Release) {
  const stemCount = release.tracks?.reduce(
    (sum, track) => sum + (track.stems?.length ?? 0),
    0,
  ) ?? 0;
  return Math.max(1, 1 + stemCount);
}

function releaseMatchesFilter(release: Release, filter: FilterOption) {
  const value = filter.value?.toLowerCase();
  if (!value) return true;
  if (filter.kind === "genre") {
    return (release.genre ?? "").toLowerCase().replace(/[\s/]/g, "-").includes(filter.id);
  }
  if (filter.kind === "mood") {
    return (release.moods ?? []).some((mood) => mood.toLowerCase() === value)
      || release.title.toLowerCase().includes(value)
      || (release.genre ?? "").toLowerCase().includes(value);
  }
  return true;
}

function mapRecommendationToLocalTrack(item: HomeRecommendation): LocalTrack | null {
  const release = item.release;
  if (!release) return null;
  const tracks = mapReleaseToLocalTracks(release);
  return tracks.find((track) => track.catalogTrackId === item.trackId || track.id === item.trackId) ?? tracks[0] ?? null;
}

function buildVibeQueue(recommendations: HomeRecommendation[], releases: Release[]) {
  const byId = new Map<string, LocalTrack>();
  for (const recommendation of recommendations) {
    const track = mapRecommendationToLocalTrack(recommendation);
    if (track) byId.set(track.id, track);
  }
  for (const release of releases) {
    for (const track of mapReleaseToLocalTracks(release)) {
      if (byId.size >= 12) break;
      byId.set(track.id, track);
    }
  }
  return Array.from(byId.values()).slice(0, 12);
}

/**
 * #1454 WS-7: adapt a Home feed item to the legacy HomeRecommendation shape
 * consumed by AI DJ session seeding. No catalog fallback — the multi-rail
 * feed's honest empty state replaced the old "first 4 releases" filler.
 */
function feedItemToRecommendation(item: HomeFeedItem, releases: Release[]): HomeRecommendation {
  const release = releases.find((candidate) => candidate.id === item.releaseId);
  return {
    key: item.id,
    trackId: item.id,
    title: item.title,
    artist: item.artist ?? (release ? getArtistName(release) : "Unknown Artist"),
    releaseId: item.releaseId,
    genre: item.genre ?? release?.genre,
    moods: item.moods,
    reasons: item.reasons,
    release,
  };
}

const RELEASE_STATUS_KEYS: Record<string, MessageKey<"Labels">> = {
  draft: "releaseStatus.draft",
  pending: "releaseStatus.pending",
  uploading: "releaseStatus.uploading",
  processing: "releaseStatus.processing",
  ready: "releaseStatus.ready",
  published: "releaseStatus.published",
  failed: "releaseStatus.failed",
};

function formatStatus(status: string | null | undefined, tLabels: Translator<"Labels">) {
  const value = (status || "draft").toLowerCase();
  const key = RELEASE_STATUS_KEYS[value];
  if (key) return tLabels(key);
  return value
    .split(/[_\s-]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getStatusClass(status?: string | null) {
  return (status || "draft").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
}

/** Stem Lab artwork: optimized release art, or the title monogram. */
function renderStemLabArt(release: Release) {
  return release.artworkUrl ? (
    <HomeReleaseArtwork
      releaseId={release.id}
      mimeType={release.artworkMimeType ?? ""}
      artworkRevision={release.artworkRevision}
      alt=""
      sizes="88px"
    />
  ) : (
    <span className="ng-monogram" aria-hidden>
      {(release.title?.[0] ?? "?").toUpperCase()}
    </span>
  );
}
