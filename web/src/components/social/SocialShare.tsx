"use client";

import { useMemo, useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  listeningShareMessage,
  listeningShareUrl,
  type ShareChannel,
  type ShareableTrack,
} from "../../lib/listeningShare";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";

type SocialShareProps = {
  track: ShareableTrack;
  /** The share link is still being resolved: render the row, inert. */
  pending?: boolean;
  /** Where the row sits, for the share analytics. */
  source?: string;
};

/** The icon row's height, so the "not shareable" note never resizes the panel. */
const SHARE_ROW_MIN_HEIGHT = 36;

export default function SocialShare({ track, pending = false, source = "player" }: SocialShareProps) {
  const t = useTranslations("Share");
  const [status, setStatus] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration guard
    setIsMounted(true);
  }, []);

  const origin = isMounted ? window.location.origin : "";
  const isShareable = !!listeningShareUrl("", track, "copy");

  const links = useMemo(() => {
    if (!isMounted || !isShareable) return null;
    const url = (channel: ShareChannel) => listeningShareUrl(origin, track, channel) ?? "";
    const x = listeningShareMessage(track, "x", { origin });
    const reddit = listeningShareMessage(track, "reddit", { origin });
    return {
      x: `https://x.com/intent/tweet?text=${encodeURIComponent(x.text)}&url=${encodeURIComponent(url("x"))}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url("facebook"))}`,
      reddit: `https://www.reddit.com/submit?title=${encodeURIComponent(reddit.title)}&url=${encodeURIComponent(url("reddit"))}`,
      copy: url("copy"),
      native: url("native"),
    };
  }, [isMounted, isShareable, origin, track]);

  const recordShare = (channel: ShareChannel) => {
    const trackId = track.catalogTrackId ?? track.trackId ?? undefined;
    recordProductAnalyticsFromBrowser("player.track_shared", {
      source,
      subjectType: trackId ? "track" : undefined,
      subjectId: trackId,
      payload: { channel, releaseId: track.releaseId ?? undefined, trackId },
    });
  };

  if (!isShareable && !pending) {
    return (
      <div
        className="share-actions-container"
        style={{ minHeight: SHARE_ROW_MIN_HEIGHT, display: "flex", alignItems: "center" }}
      >
        <p style={{ margin: 0, fontSize: "12px", color: "var(--color-muted)" }}>
          {t("publicOnly")}
        </p>
      </div>
    );
  }

  const copyLink = async () => {
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links.copy);
      setStatus(t("copied"));
      recordShare("copy");
    } catch {
      setStatus(t("copyFailed"));
    }
  };

  const nativeShare = async () => {
    if (!links) return;
    if (!navigator.share) {
      setStatus(t("unsupported"));
      return;
    }
    const message = listeningShareMessage(track, "native", { origin });
    try {
      await navigator.share({ title: message.title, text: message.text, url: links.native });
      setStatus(t("shared"));
      recordShare("native");
    } catch {
      setStatus(t("cancelled"));
    }
  };

  return (
    <div className="share-actions-container" aria-busy={pending || undefined}>
      <div
        className="share-action-row"
        style={pending ? { opacity: 0.45, pointerEvents: "none", minHeight: SHARE_ROW_MIN_HEIGHT } : { minHeight: SHARE_ROW_MIN_HEIGHT }}
        inert={pending || undefined}
      >
        {/* Native Share / General Share Icon */}
        <button type="button" className="share-icon-btn" onClick={nativeShare} title={t("share")} aria-label={t("share")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
            <polyline points="16 6 12 2 8 6" />
            <line x1="12" y1="2" x2="12" y2="15" />
          </svg>
        </button>

        {/* X / Twitter Icon */}
        <a className="share-icon-btn" href={links?.x} target="_blank" rel="noreferrer" title={t("onX")} aria-label={t("onX")} onClick={() => recordShare("x")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        </a>

        {/* Facebook Icon */}
        <a className="share-icon-btn" href={links?.facebook} target="_blank" rel="noreferrer" title={t("onFacebook")} aria-label={t("onFacebook")} onClick={() => recordShare("facebook")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
          </svg>
        </a>

        {/* Reddit Icon */}
        <a className="share-icon-btn" href={links?.reddit} target="_blank" rel="noreferrer" title={t("onReddit")} aria-label={t("onReddit")} onClick={() => recordShare("reddit")}>
          {/* Reddit "Snoo": antenna, ears, head, eyes, and smile. */}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <ellipse cx="12" cy="14.5" rx="8" ry="5.5" />
            <circle cx="19.5" cy="10.5" r="1.8" />
            <circle cx="4.5" cy="10.5" r="1.8" />
            <path d="M12 9l1.2-5 4.3 1" />
            <circle cx="18.5" cy="5" r="1.4" />
            <circle cx="9" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
            <circle cx="15" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
            <path d="M9.2 16.8c1.7 1.1 3.9 1.1 5.6 0" />
          </svg>
        </a>

        {/* Copy Link Icon */}
        <button type="button" className="share-icon-btn" onClick={copyLink} title={t("copyLink")} aria-label={t("copyLink")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        </button>
      </div>
      {status ? (
        <div style={{ fontSize: "10px", color: "var(--r-on-surface-variant)", marginTop: "8px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>
          {status}
        </div>
      ) : null}
    </div>
  );
}
