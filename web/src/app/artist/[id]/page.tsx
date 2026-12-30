"use client";

import { withoutReplacedFiles } from "../../../lib/catalogSwaps";
import { useProductSurfaces } from "../../../hooks/useProductSurfaces";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { getArtistPublic, getArtistManagementAccess, listArtistReleases, listPublishedReleases, Release, ArtistProfile, type ResourceManagementAccess } from "../../../lib/api";
import { Card } from "../../../components/ui/Card";
import { Button } from "../../../components/ui/Button";
import StartDjFromSeedButton from "../../../components/agent/StartDjFromSeedButton";
import { Tabs } from "../../../components/ui/Tabs";
import { ArtistCommunityTab } from "../../../components/community/ArtistCommunityTab";
import { ArtistSocialLinksRow } from "../../../components/artist/ArtistSocialLinksRow";
import { ArtistProfileEditor } from "../../../components/artist/ArtistProfileEditor";
import { useRecordRecentView } from "../../../components/home/RecordRecentView";
import { FollowArtistButton } from "../../../components/artist/FollowArtistButton";
import { useAuth } from "../../../components/auth/AuthProvider";
import { artistProfileHref, isCreditedArtistProfile, legacyArtistAliasDestination, legacyArtistAliasSearchName, libraryArtistHref, publicReleaseHref } from "../../../lib/artistRoutes";
import { summarizeCreditedArtists } from "../../../lib/catalogDisplay";
import { listTracks } from "../../../lib/localLibrary";
import { libraryArtistNameForProfile } from "../../../lib/libraryNavigation";
import { catalogArtistPlaybackTracks } from "../../../lib/catalogArtistPlayback";
import { usePlayer } from "../../../lib/playerContext";
import { QueueActionsButton } from "../../../components/player/QueueActionsButton";
import { ArtistTopTracks } from "../../../components/artist/ArtistTopTracks";
import { ArtistCampaignLink } from "../../../components/shows/ArtistCampaignLink";
import { CollectionPlayButton } from "../../../components/player/CollectionPlayButton";

type ArtistTab = "discography" | "community";

export default function ArtistPage() {
    const tLibraryArtist = useTranslations("LibraryArtist");
    const tLabels = useTranslations("Labels");
    const tCatalogArtist = useTranslations("CatalogArtist");
    const params = useParams();
    const router = useRouter();
    const { token } = useAuth();
    const t = useTranslations("Release");
    const tPage = useTranslations("ArtistPage");
    const { playQueue } = usePlayer();
    const { surfaces } = useProductSurfaces();
    const artistId = typeof params.id === 'string' ? decodeURIComponent(params.id) : null;

    const [artist, setArtist] = useState<ArtistProfile | null>(null);
    const [managementAccess, setManagementAccess] = useState<ResourceManagementAccess | null>(null);
    const [placeholderName, setPlaceholderName] = useState<string>("");

    const [releases, setReleases] = useState<Release[]>([]);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [libraryArtistName, setLibraryArtistName] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<ArtistTab>("discography");
    const canEditProfile = managementAccess?.resourceId === artist?.id
        && managementAccess?.currentUserAccess.scopes.includes("PROFILE_EDIT") === true;
    const isOwnProfile = managementAccess?.resourceId === artist?.id
        && (managementAccess?.currentUserAccess.isOwner === true || canEditProfile);
    // A `manager` profile is the account that uploads and manages releases,
    // not an artist (#2858): no Artist label, Follow, DJ or Jump back in.
    const isAccountManager = Boolean(artist) && !isCreditedArtistProfile(artist);
    const playbackTracks = useMemo(() => catalogArtistPlaybackTracks(releases), [releases]);

    useEffect(() => {
        const tab = new URLSearchParams(window.location.search).get("tab");
        if (tab === "community" || tab === "discography") {
            setActiveTab(tab);
        }
    }, []);

    useEffect(() => {
        if (!artistId) return;

        setLoading(true);
        setPlaceholderName(artistId);

        const fetchData = async () => {
            try {
                const [profile, profileReleases] = await Promise.all([
                    getArtistPublic(artistId).catch(() => null),
                    listArtistReleases(artistId).catch(() => []),
                ]);

                // A sample-Shows stand-in profile (`profileType: "fixture"`) has
                // no releases of its own. When the catalog has the artist, the
                // real page is canonical: never render an empty duplicate.
                if (profile?.profileType === "fixture" && profileReleases.length === 0) {
                    const catalogReleases = await listPublishedReleases(100, profile.displayName).catch(() => []);
                    const canonical = legacyArtistAliasDestination(
                        profile.displayName,
                        summarizeCreditedArtists(catalogReleases),
                    );
                    if (canonical) {
                        router.replace(canonical);
                        return;
                    }
                }

                if (profile) {
                    setArtist(profile);
                    setReleases(profileReleases);
                    setNotFound(false);
                    return;
                }

                // Legacy /artist/{slug} aliases must not render an empty
                // second profile. Resolve only from public catalog evidence;
                // otherwise show an explicit not-found state (#1820).
                const catalogReleases = await listPublishedReleases(
                    100,
                    legacyArtistAliasSearchName(artistId),
                ).catch(() => []);
                const legacyDestination = legacyArtistAliasDestination(
                    artistId,
                    summarizeCreditedArtists(catalogReleases),
                );
                if (legacyDestination) {
                    router.replace(legacyDestination);
                    return;
                }

                setArtist(null);
                setReleases([]);
                setNotFound(true);

            } catch (err) {
                console.error("Failed to load artist", err);
                setArtist(null);
                setReleases([]);
            } finally {
                setLoading(false);
            }
        };

        void fetchData();
    }, [artistId, router]);

    useEffect(() => {
        if (!artist?.id || !token) {
            setLibraryArtistName(null);
            return;
        }
        let cancelled = false;
        listTracks()
            .then((tracks) => {
                if (!cancelled) {
                    setLibraryArtistName(libraryArtistNameForProfile(artist.id, withoutReplacedFiles(tracks)));
                }
            })
            .catch(() => {
                if (!cancelled) setLibraryArtistName(null);
            });
        return () => {
            cancelled = true;
        };
    }, [artist?.id, token]);

    // Server-resolved access replaces local Artist.userId inference, which would
    // incorrectly keep showing edit controls after a management transfer.
    useEffect(() => {
        if (!token || !artistId) {
            setManagementAccess(null);
            return;
        }
        let cancelled = false;
        getArtistManagementAccess(token, artistId)
            .then((access) => {
                if (!cancelled) setManagementAccess(access);
            })
            .catch(() => {
                if (!cancelled) setManagementAccess(null);
            });
        return () => {
            cancelled = true;
        };
    }, [token, artistId]);

    const handleBack = () => {
        router.push("/catalog?view=artists");
    };

    const coverArt = artist?.imageUrl || releases.find((r) => r.artworkUrl)?.artworkUrl || null;
    const trackCount = releases.reduce((sum, r) => sum + (r.tracks?.length ?? 0), 0);
    const genres = Array.from(
        new Set(releases.map((r) => r.genre).filter((g): g is string => Boolean(g))),
    ).slice(0, 4);

    // #2735: remembered on this device for Home's "Jump back in", credited
    // artists only (#2858).
    useRecordRecentView(
        !loading && artist && isCreditedArtistProfile(artist)
            ? {
                kind: "artist",
                id: artist.id,
                title: artist.displayName,
                subtitle: genres[0],
                imageUrl: coverArt,
                href: artistProfileHref(artist.id),
                artistId: artist.id,
                profileType: artist.profileType ?? undefined,
            }
            : null,
    );

    if (!loading && notFound) {
        return (
            <div className="page-container artist-page">
                <div className="page-not-found" role="status">
                    <h1>{tPage("notFound")}</h1>
                    <p>{tPage("notFoundBody")}</p>
                    <Link href="/catalog" className="ui-btn ui-btn-primary">{tPage("browseCatalog")}</Link>
                    <Button variant="ghost" onClick={handleBack}>{tPage("back")}</Button>
                </div>
            </div>
        );
    }

    // Play and Follow sit side by side, first in the row (#3029).
    const followButton = artist && !isAccountManager ? (
        <FollowArtistButton artistId={artist.id} source="artist_page" hidden={isOwnProfile} />
    ) : null;

    return (
        <div className="page-container artist-page">
            <div className="artist-hero glass-panel">
                {coverArt ? (
                    <div
                        className="artist-hero__backdrop"
                        style={{ backgroundImage: `url(${coverArt})` }}
                        aria-hidden="true"
                    />
                ) : null}
                <Button variant="ghost" className="back-btn" onClick={handleBack}>
                    {tLibraryArtist("back")}
                </Button>
                <div className="artist-hero-content">
                    <div className="artist-avatar-lg placeholder-avatar">
                        {artist?.imageUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={artist.imageUrl} alt={artist.displayName} className="artist-avatar-img" />
                        ) : (
                            artist?.displayName?.[0] || placeholderName?.[0] || "A"
                        )}
                    </div>
                    <div className="artist-info">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="artist-label mb-0">{isAccountManager ? tPage("manager") : tPage("artist")}</span>
                            {artist && !isAccountManager ? <span className="artist-verified-badge">{tPage("badge")}</span> : null}
                        </div>
                        <h1 className="artist-name-lg text-gradient">
                            {artist?.displayName || placeholderName || tLabels("unknownArtist")}
                        </h1>
                        {isAccountManager ? (
                            <p className="artist-stats">
                                {tPage("managerBody")}
                            </p>
                        ) : (
                        <p className="artist-stats">
                            {loading ? (
                                tPage("loadingCatalog")
                            ) : (
                                <>
                                    <span>{tLabels("count.releases", { count: releases.length })}</span>
                                    {trackCount > 0 ? (
                                        <>
                                            <span className="artist-stats__dot">·</span>
                                            <span>{tLabels("count.tracks", { count: trackCount })}</span>
                                        </>
                                    ) : null}
                                </>
                            )}
                        </p>
                        )}
                        {genres.length > 0 ? (
                            <div className="artist-genres">
                                {genres.map((g) => (
                                    <span key={g} className="artist-genre-chip">{g}</span>
                                ))}
                            </div>
                        ) : null}
                        {artist?.summary ? (
                            <p className="artist-bio">{artist.summary}</p>
                        ) : null}
                        <ArtistSocialLinksRow website={artist?.website} socialLinks={artist?.socialLinks} />
                        {playbackTracks.length > 0 || libraryArtistName || (artist && !isAccountManager && !isOwnProfile) ? (
                            <div className="library-artist-actions">
                                {playbackTracks.length > 0 ? (
                                    <>
                                        <CollectionPlayButton
                                            trackIds={playbackTracks.map((track) => track.id)}
                                            collectionName={artist?.displayName}
                                            onPlay={() => void playQueue(playbackTracks, 0)}
                                            label={t("play")}
                                        />
                                        {followButton}
                                        <QueueActionsButton
                                            tracks={playbackTracks}
                                            label={tCatalogArtist("queueArtist")}
                                            nextLabel={tCatalogArtist("playNext")}
                                        />
                                    </>
                                ) : followButton}
                                {libraryArtistName ? (
                                <Button
                                    variant="ghost"
                                    onClick={() => router.push(libraryArtistHref(libraryArtistName))}
                                >
                                    {tPage("openLibrary")}
                                </Button>
                                ) : null}
                            </div>
                        ) : null}
                        {artist && !isAccountManager && trackCount > 0 ? (
                            <div className="library-artist-actions">
                                <StartDjFromSeedButton seed={{ kind: "artist", id: artist.id, label: artist.displayName }} />
                            </div>
                        ) : null}
                        {artist && !isAccountManager ? (
                            <ArtistCampaignLink artistId={artist.id} artistName={artist.displayName} />
                        ) : null}
                        {artist ? (
                            <ArtistProfileEditor
                                artist={artist}
                                isOwner={canEditProfile}
                                onSaved={(updated) => setArtist(updated)}
                            />
                        ) : null}
                        {artist && managementAccess?.resourceId === artist.id && managementAccess.currentUserAccess.isOwner ? (
                            <Link href="/artist/management" className="artist-profile-management-link">{tPage("manageAccess")}</Link>
                        ) : null}
                    </div>
                </div>
            </div>

            {isAccountManager ? null : (
            <>
            <Tabs
                items={[
                    { id: "discography", label: tPage("discography"), panelId: "discography-panel" },
                    // #2663: the community tab follows the community switch.
                    ...(surfaces.community ? [{ id: "community", label: tPage("community"), panelId: "community-panel" }] : []),
                ]}
                activeId={activeTab}
                onChange={(id) => setActiveTab(id as ArtistTab)}
            />

            <div
                id="discography-panel"
                role="tabpanel"
                aria-labelledby="discography-tab"
                hidden={activeTab !== "discography"}
            >
              {activeTab === "discography" && (
                <>
                  {(releases.length > 0 || loading) && (
                    <>
                    {isAccountManager ? null : <ArtistTopTracks tracks={playbackTracks} />}
                    <h2 className="text-xl font-bold mb-4">{tPage("releases")}</h2>

                    {loading ? (
                        <div className="loading-spinner">{tPage("loading")}</div>
                    ) : (
                        <div className="releases-grid">
                            {releases.map((release) => (
                                <Card
                                    key={release.id}
                                    title={release.title}
                                    image={release.artworkUrl || undefined}
                                    variant="standard"
                                    onClick={() => router.push(publicReleaseHref(release.id))}
                                >
                                    <div className="card-meta">
                                        <span className="card-type">{release.type}</span>
                                        <span className="card-year">
                                            · {release.releaseDate ? new Date(release.releaseDate).getFullYear() : ""}
                                        </span>
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}
                    </>
                  )}

                  {!loading && releases.length === 0 && (
                    <div className="empty-state">
                        <p>{tPage("noReleases")}</p>
                    </div>
                  )}
                </>
              )}
            </div>

            <div
                id="community-panel"
                role="tabpanel"
                aria-labelledby="community-tab"
                hidden={activeTab !== "community"}
            >
              {activeTab === "community" && surfaces.community && artistId && (
                  <ArtistCommunityTab artistId={artistId} artist={artist} />
              )}
            </div>
            </>
            )}
        </div>
    );
}
