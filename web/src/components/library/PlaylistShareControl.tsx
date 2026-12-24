"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Switch } from "../ui/Switch";
import { useToast } from "../ui/Toast";
import { setPlaylistVisibility, type PlaylistVisibility } from "../../lib/playlistStore";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";

interface PlaylistShareControlProps {
  playlistId: string;
  visibility: PlaylistVisibility;
  /** True when the playlist only lives on this device and cannot be shared yet. */
  localOnly?: boolean;
  onVisibilityChange?: (visibility: PlaylistVisibility) => void;
}

/**
 * Owner control for sharing a playlist: a Share button that opens a popover with
 * a public/private toggle and a copyable link. Private by default; flipping to
 * public reveals the shareable URL.
 */
export function PlaylistShareControl({
  playlistId,
  visibility,
  localOnly = false,
  onVisibilityChange,
}: PlaylistShareControlProps) {
  const t = useTranslations("PlaylistShare");
  const tPlaylistDetail = useTranslations("PlaylistDetail");
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isPublic = visibility === "public";
  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/playlist/${playlistId}` : "";

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handleToggle = useCallback(
    async (next: boolean) => {
      if (busy || localOnly) return;
      const nextVisibility: PlaylistVisibility = next ? "public" : "private";
      setBusy(true);
      try {
        const updated = await setPlaylistVisibility(playlistId, nextVisibility);
        const applied = updated?.visibility ?? nextVisibility;
        onVisibilityChange?.(applied);
        addToast({
          type: "success",
          title: applied === "public" ? t("nowPublic") : t("nowPrivate"),
          message:
            applied === "public"
              ? t("nowPublicBody")
              : t("nowPrivateBody"),
        });
      } catch {
        addToast({ type: "error", title: t("updateFailed"), message: t("tryAgain") });
      } finally {
        setBusy(false);
      }
    },
    [addToast, busy, localOnly, onVisibilityChange, playlistId, t]
  );

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      addToast({ type: "success", title: t("copied"), message: t("copiedBody") });
      recordProductAnalyticsFromBrowser("playlist.shared", {
        source: "playlist_share_control",
        subjectType: "playlist",
        subjectId: playlistId,
        payload: { playlistId, channel: "copy_link" },
      });
    } catch {
      addToast({ type: "error", title: t("copyFailed"), message: t("copyFailedBody") });
    }
  }, [addToast, playlistId, shareUrl, t]);

  return (
    <div className="pl-share" ref={containerRef}>
      <button
        type="button"
        className={`ui-btn ui-btn-ghost pl-share-trigger${isPublic ? " is-public" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <ShareIcon />
        <span>{isPublic ? tPlaylistDetail("public") : t("share")}</span>
      </button>

      {open && (
        <div className="pl-share-popover glass-panel" role="dialog" aria-label={t("shareLabel")}>
          <div className="pl-share-row">
            <div className="pl-share-row-text">
              <div className="pl-share-row-title">{t("title")}</div>
              <div className="pl-share-row-sub">
                {localOnly
                  ? t("saveFirst")
                  : t("lead")}
              </div>
            </div>
            <Switch
              checked={isPublic}
              onChange={handleToggle}
              disabled={busy || localOnly}
              label={t("makePublic")}
            />
          </div>

          {isPublic && !localOnly && (
            <>
              <div className="pl-share-link">
                <input className="pl-share-link-input" readOnly value={shareUrl} aria-label={t("link")} />
                <button type="button" className="ui-btn ui-btn-primary pl-share-copy" onClick={handleCopy}>
                  {t("copy")}
                </button>
              </div>
              <div className="pl-share-hint">
                <InfoIcon />
                <span>{t("localNote")}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ShareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}
