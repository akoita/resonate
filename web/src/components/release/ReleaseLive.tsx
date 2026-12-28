"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { getReleaseArtworkUrl, getTrackLoudness, type Release } from "../../lib/api";
import { isNewlyLive, offerFeedbackMoment } from "../../lib/feedback";
import { listeningShareMessage, listeningShareUrl, type ShareableTrack } from "../../lib/listeningShare";
import type { TrackLoudness } from "../../lib/loudness";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { hasSeenReleaseLive, markReleaseLiveSeen } from "../../lib/releaseLive";
import { isReleaseShareable, releaseImagePath, releaseShareNames } from "../../lib/releaseShare";
import SocialShare from "../social/SocialShare";
import { ReleaseImageLinks } from "./ReleaseImageLinks";
import { Waveform } from "./Waveform";
import styles from "./release.module.css";

/** The song is measured within a minute or two of going live: look again, then stop. */
const LOUDNESS_RETRY_MS = 10_000;
const LOUDNESS_TRIES = 12;

/**
 * The best minute an artist has here (#3033): their music is out, with its
 * cover, its shape, its link and pictures to post. Opens by itself once per
 * release; after that the page is just the page. Render it only for the artist.
 */
export function ReleaseLive({ release, share }: { release: Release; share: ShareableTrack }) {
  const [open, setOpen] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    // The release is read again while the screen is up: that is not a second visit.
    if (shown.current || !isNewlyLive(release, Date.now())) return;
    if (!isReleaseShareable(release) || hasSeenReleaseLive(release.id)) {
      offerFeedbackMoment("release_live");
      return;
    }
    shown.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is readable only in the browser
    setOpen(true);
  }, [release]);
  if (!open) return null;
  return (
    <LiveDialog
      release={release}
      share={share}
      onClose={() => {
        setOpen(false);
        // How it went is asked once the moment itself is over (#3034).
        offerFeedbackMoment("release_live");
      }}
    />
  );
}

function LiveDialog({ release, share, onClose }: { release: Release; share: ShareableTrack; onClose: () => void }) {
  const t = useTranslations("ReleaseLive");
  // #3163: never promise everyone a release only approved accounts see.
  const heldBack = release.artist?.catalogVisibility === "restricted" && !release.openToEveryone;
  const dialog = useRef<HTMLDialogElement>(null);
  const { title, artist } = releaseShareNames(release);
  const cover = release.artworkMimeType ? getReleaseArtworkUrl(release.id, { artworkRevision: release.artworkRevision }) : null;
  const link = listeningShareUrl(window.location.origin, share, "copy") ?? "";
  const loudness = useOpeningLoudness(release.tracks?.[0]?.id);
  const picture = useShareFile(releaseImagePath(release, "square"));
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    markReleaseLiveSeen(release.id);
  }, [release.id]);

  const record = (channel: "copy" | "native") =>
    recordProductAnalyticsFromBrowser("player.track_shared", { source: "release_live", payload: { channel, releaseId: release.id } });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
      record("copy");
    } catch {
      setCopied("failed");
    }
  };

  const shareNatively = async () => {
    const message = listeningShareMessage(share, "native", { origin: window.location.origin });
    const url = listeningShareUrl(window.location.origin, share, "native") ?? link;
    const files = picture && navigator.canShare?.({ files: [picture] }) ? [picture] : undefined;
    try {
      await navigator.share({ title: message.title, text: message.text, url, files });
      record("native");
    } catch {
      // Closing the share sheet is not an error.
    }
  };

  return (
    <dialog ref={dialog} className={styles.live} aria-labelledby="release-live-title" onClose={onClose} data-testid="release-live">
      <div className={styles.liveInner}>
        <div className={styles.liveBody}>
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element -- the release's own cover
            <img className={styles.liveCover} src={cover} alt="" />
          ) : (
            <div className={styles.liveCover} />
          )}
          <div className={styles.liveMain}>
            <h2 id="release-live-title" className={styles.liveTitle} tabIndex={-1} autoFocus>
              {t("title")}
            </h2>
            <p className={styles.liveName}>
              <strong>{title}</strong> <span>{artist}</span>
            </p>
            <Waveform loudness={loudness} />
            <p className={styles.liveLede}>{t(heldBack ? "ledeRestricted" : "lede")}</p>
            <div className={styles.liveLink}>
              <input readOnly value={link.replace(/^https?:\/\//, "").replace(/\?.*$/, "")} aria-label={t("link")} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="ui-btn ui-btn-primary" onClick={() => void copy()}>
                {copied === "yes" ? t("copied") : t("copy")}
              </button>
            </div>
            <p className="sr-only" role="status">
              {copied ? t(copied === "yes" ? "copiedStatus" : "copyFailed") : null}
            </p>
            {typeof navigator.share === "function" ? (
              <button type="button" className={`ui-btn ui-btn-ghost ${styles.liveShare}`} onClick={() => void shareNatively()}>
                {t("share")}
              </button>
            ) : (
              <div className={styles.liveSocial}>
                <SocialShare track={share} source="release_live" />
              </div>
            )}
            <ReleaseImageLinks release={release} />
          </div>
        </div>
        <form method="dialog" className={styles.liveClose}>
          <button className="ui-btn ui-btn-ghost">{t("close")}</button>
        </form>
      </div>
    </dialog>
  );
}

function useOpeningLoudness(trackId: string | undefined): TrackLoudness | null {
  const [loudness, setLoudness] = useState<TrackLoudness | null>(null);
  useEffect(() => {
    if (!trackId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const look = async (triesLeft: number) => {
      const found = await getTrackLoudness(trackId).catch(() => null);
      if (stopped) return;
      if (found) setLoudness(found);
      else if (triesLeft > 1) timer = setTimeout(() => void look(triesLeft - 1), LOUDNESS_RETRY_MS);
    };
    void look(LOUDNESS_TRIES);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [trackId]);
  return loudness;
}

/** Fetched ahead: a share sheet only opens straight from a tap, so there is no time to load it then. */
function useShareFile(path: string): File | null {
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    if (typeof navigator.canShare !== "function") return;
    const stop = new AbortController();
    fetch(path, { signal: stop.signal })
      .then(async (response) => response.ok && setFile(new File([await response.blob()], "resonate.png", { type: "image/png" })))
      .catch(() => undefined);
    return () => stop.abort();
  }, [path]);
  return file;
}
