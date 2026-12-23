"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { listPublishedReleases, type Release } from "../../lib/api";
import { catalogArtistPlaybackTracks } from "../../lib/catalogArtistPlayback";
import { dayNumber, firstListenSet } from "../../lib/firstListen";
import { usePlayer } from "../../lib/playerContext";
import { useAuth } from "../auth/AuthProvider";
import { HomeReleaseArtwork } from "../home/HomeReleaseArtwork";
import { CollectionPlayButton } from "../player/CollectionPlayButton";

const COVERS = 5;

/** Signed out on the AI DJ page (#3028): the same short set Home plays, no account needed. */
export default function DjMeanwhile() {
    const { status } = useAuth();
    const signedOut = status !== "authenticated" && status !== "loading";
    const [releases, setReleases] = useState<Release[]>([]);
    const [today] = useState(() => dayNumber(Date.now()));

    useEffect(() => {
        if (!signedOut) return;
        let cancelled = false;
        listPublishedReleases(48)
            .then((items) => {
                if (!cancelled) setReleases(items);
            })
            .catch(() => {
                // Optional: sign-in still works without it.
            });
        return () => {
            cancelled = true;
        };
    }, [signedOut]);

    const set = useMemo(() => firstListenSet(releases, today), [releases, today]);
    if (!signedOut || set.length === 0) return null;
    return <DjMeanwhileSet set={set} />;
}

export function DjMeanwhileSet({ set }: { set: Release[] }) {
    const t = useTranslations("DjFirstVisit");
    const { playQueue } = usePlayer();
    const tracks = catalogArtistPlaybackTracks(set);
    return (
        <section className="dj-meanwhile" aria-labelledby="dj-meanwhile-title" data-testid="dj-meanwhile">
            <div className="dj-meanwhile__covers" aria-hidden>
                {set.slice(0, COVERS).map((release) => (
                    <span key={release.id} className="dj-meanwhile__cover">
                        {release.artworkMimeType ? (
                            <HomeReleaseArtwork
                                releaseId={release.id}
                                mimeType={release.artworkMimeType}
                                artworkRevision={release.artworkRevision}
                                alt=""
                                sizes="72px"
                            />
                        ) : null}
                    </span>
                ))}
            </div>
            <div className="dj-meanwhile__copy">
                <h2 id="dj-meanwhile-title">{t("meanwhileTitle")}</h2>
                <p>{t("meanwhileBody", { count: tracks.length })}</p>
            </div>
            <CollectionPlayButton
                trackIds={tracks.map((track) => track.id)}
                label={t("meanwhilePlay")}
                collectionName={t("meanwhileSet")}
                className="dj-meanwhile__play"
                onPlay={() => void playQueue(tracks, 0)}
            />
        </section>
    );
}
