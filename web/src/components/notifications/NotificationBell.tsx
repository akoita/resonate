"use client";

import { useState, useRef, useEffect, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { useDisputeNotifications, DisputeNotification } from "../../hooks/useDisputeNotifications";
import { toManagementInvitationItems, useManagementInvitations } from "../../hooks/useManagementInvitations";
import { usePlatformNotices } from "../../hooks/usePlatformNotices";
import { useSurfaceEnabled } from "../../hooks/useProductSurfaces";
import type { PlatformNotice } from "../../lib/api";
import PlatformNoticeItems from "./PlatformNoticeItems";
import EmailPromptCard from "../email/EmailPromptCard";
import { selectStaleUnreadNotices } from "../../lib/emailPrompt";
import { CATALOG_ACCESS_DECISION_TYPES } from "../../lib/notificationEvents";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";
import { useLabels } from "../../i18n/useLabels";

const typeIcon = (type: string) => {
  switch (type) {
    case "dispute_filed": return "\ud83d\udce3";
    case "dispute_resolved": return "\u2696\ufe0f";
    case "dispute_appealed": return "\ud83d\udd04";
    case "evidence_submitted": return "\ud83d\udcce";
    case "release_rights_submitted": return "\ud83d\udd13";
    case "release_rights_under_review": return "\ud83d\udd0e";
    case "release_rights_more_evidence_requested": return "\ud83d\udcc4";
    case "release_rights_approved_standard_escrow": return "\u2705";
    case "release_rights_approved_trusted_fast_path": return "\u26a1";
    case "release_rights_denied": return "\u26d4";
    case "listing_expiring_soon": return "\u23f1";
    case "listing_expired": return "\u23f3";
    case "credits_requested": return "\ud83e\ude99";
    case "credits_granted": return "\u2728";
    case "waitlist_joined": return "\u270b";
    case "catalog_access_requested": return "\ud83d\udd13";
    case "catalog_access_approved": return "\ud83d\udd13";
    case "catalog_access_declined": return "\ud83d\udd12";
    case "catalog_access_revoked": return "\ud83d\udd12";
    case "remix_source_hold": return "\u23f8";
    case "remix_source_hold_lifted": return "\u25b6";
    case "remix_draft_removed": return "\ud83c\udf9b";
    case "crate_watch_match": return "\ud83d\udce6";
    default: return "\ud83d\udd14";
  }
};

const subscribe = () => () => {};

function isCatalogAccessDecision(type: string) {
  return (CATALOG_ACCESS_DECISION_TYPES as readonly string[]).includes(type);
}

/**
 * Where a wallet notification leads (#1885 adds the credit-request types).
 * Pure so the mapping is unit-testable without rendering the bell.
 */
export function getNotificationHref(notification: DisputeNotification, role: string | null | undefined) {
  if (notification.type === "crate_watch_match") {
    // The crate page lists the match; without an id, the crate list.
    return notification.crateId ? `/crates/${encodeURIComponent(notification.crateId)}` : "/crates";
  }

  if (notification.type === "credits_requested") {
    return "/admin/credit-requests";
  }

  if (notification.type === "waitlist_joined") {
    return "/admin/invitations";
  }

  if (notification.type === "catalog_access_requested") {
    return "/admin/catalog-access";
  }

  if (isCatalogAccessDecision(notification.type)) {
    return "/catalog";
  }

  if (notification.type === "credits_granted") {
    return "/create";
  }

  if (notification.type === "remix_source_hold" || notification.type === "remix_source_hold_lifted") {
    return notification.releaseId ? `/release/${notification.releaseId}` : "/artist/catalog";
  }

  if (notification.type === "remix_draft_removed") {
    // The draft and its source are gone; the library is where remixing starts.
    return "/library";
  }

  if (notification.type === "listing_expiring_soon" || notification.type === "listing_expired") {
    const query = new URLSearchParams();
    if (notification.stemListingId) query.set("listing", notification.stemListingId);
    if (notification.type === "listing_expired") query.set("status", "expired");
    const queryString = query.toString();
    return queryString ? `/artist/listings?${queryString}` : "/artist/listings";
  }

  if (notification.type.startsWith("release_rights_")) {
    if (notification.type === "release_rights_submitted" && role === "admin") {
      return "/disputes/admin";
    }

    if (notification.releaseId) {
      return `/release/${notification.releaseId}`;
    }
  }

  const query = new URLSearchParams();

  if (notification.type === "dispute_filed") {
    query.set("tab", "creator");
  }

  if (notification.disputeId) {
    query.set("dispute", notification.disputeId);
  }

  const queryString = query.toString();
  return queryString ? `/disputes?${queryString}` : "/disputes";
}

export function getNotificationActionHint(notification: DisputeNotification, role: string | null | undefined, t: Translator<"Notifications">) {
  if (notification.type === "crate_watch_match") {
    return t("hint.crate");
  }

  if (notification.type === "credits_requested") {
    return t("hint.creditRequests");
  }

  if (notification.type === "waitlist_joined") {
    return t("hint.waitlist");
  }

  if (notification.type === "catalog_access_requested") {
    return t("hint.catalogAccess");
  }

  if (isCatalogAccessDecision(notification.type)) {
    return t("hint.catalog");
  }

  if (notification.type === "credits_granted") {
    return t("hint.create");
  }

  if (notification.type === "remix_source_hold" || notification.type === "remix_source_hold_lifted") {
    return t("hint.remix");
  }

  if (notification.type === "remix_draft_removed") {
    return t("hint.library");
  }

  if (notification.type === "listing_expiring_soon" || notification.type === "listing_expired") {
    return t("hint.listings");
  }

  if (notification.type.startsWith("release_rights_")) {
    return notification.type === "release_rights_submitted" && role === "admin"
      ? t("hint.adminReview")
      : t("hint.release");
  }

  return t("hint.dispute");
}

export default function NotificationBell() {
  const t = useTranslations("Notifications");
  const tAccess = useTranslations("ArtistAccess");
  const locale = useLocale();
  const { shortAge } = useLabels();
  // Notifications are stored in English; the known ones have a translation.
  const say = useKnownText();
  const { address, role, status, token, userId } = useAuth();
  const hasMounted = useSyncExternalStore(subscribe, () => true, () => false);
  const disputesOn = useSurfaceEnabled("disputes");
  const isAuthenticated = status === "authenticated" && Boolean(token);
  const { notifications, unreadCount, markAsRead, markAllAsRead, refetch: refetchWalletNotifications } =
    useDisputeNotifications(address ?? undefined, isAuthenticated ? token : null);
  const { invitations, refetch: refetchManagementInvitations } = useManagementInvitations(
    isAuthenticated ? token : null,
    userId,
  );
  const managementInvitationItems = useMemo(
    () => toManagementInvitationItems(invitations, tAccess),
    [invitations, tAccess],
  );
  const walletNotifications = address ? notifications : [];
  const walletUnreadCount = address ? unreadCount : 0;
  const {
    notices: platformNotices,
    unreadCount: noticeUnreadCount,
    refetch: refetchPlatformNotices,
    markRead: markNoticeRead,
  } = usePlatformNotices();
  const [open, setOpen] = useState(false);
  // The clock is read when the dropdown opens, not during render.
  const [openedAtMs, setOpenedAtMs] = useState(0);
  const hasStaleNotices = useMemo(
    () => open && selectStaleUnreadNotices(platformNotices, openedAtMs).length > 0,
    [open, openedAtMs, platformNotices],
  );
  const badgeCount = walletUnreadCount + managementInvitationItems.length + noticeUnreadCount;
  const [isMobile, setIsMobile] = useState(false);
  const [menuTop, setMenuTop] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Track narrow viewports so the dropdown can pin to the screen instead of the bell.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 480px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Anchor the fixed mobile dropdown just below the bell.
  const measureMenuTop = () => {
    if (dropdownRef.current) {
      setMenuTop(dropdownRef.current.getBoundingClientRect().bottom + 8);
    }
  };

  const toggleOpen = () => {
    if (!open) {
      setOpenedAtMs(Date.now());
      measureMenuTop();
      void refetchManagementInvitations();
      void refetchWalletNotifications();
      void refetchPlatformNotices();
    }
    setOpen((prev) => !prev);
  };

  // Keep the mobile anchor correct if the viewport resizes while open.
  useEffect(() => {
    if (!open || !isMobile) return;
    const onResize = () => measureMenuTop();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, isMobile]);

  const handleNotificationClick = async (notification: DisputeNotification) => {
    if (!notification.read) {
      await markAsRead(notification.id);
    }
    setOpen(false);
    router.push(getNotificationHref(notification, role));
  };

  const handleNoticeSelect = (notice: PlatformNotice) => {
    if (!notice.readAt) {
      void markNoticeRead(notice.id).catch(() => undefined);
    }
    if (notice.link) {
      setOpen(false);
      router.push(notice.link);
    }
  };

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (!hasMounted || !isAuthenticated) return null;


  return (
    <div ref={dropdownRef} style={{ position: "relative", display: "inline-block" }}>
      {/* Bell button */}
      <button
        onClick={toggleOpen}
        style={bellBtnStyle}
        aria-label={t("title")}
      >
        🔔
        {badgeCount > 0 && (
          <span style={badgeStyle}>{badgeCount > 9 ? "9+" : badgeCount}</span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div style={{ ...dropdownStyle, ...(isMobile ? dropdownMobileStyle(menuTop) : {}) }}>
          <div style={dropdownHeaderStyle}>
            <span style={{ fontWeight: 600, fontSize: "14px" }}>{t("title")}</span>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              {disputesOn ? (
                <Link href="/disputes" onClick={() => setOpen(false)} style={openCenterLinkStyle}>
                  {t("openDisputes")}
                </Link>
              ) : null}
              {walletUnreadCount > 0 && (
                <button onClick={markAllAsRead} style={markAllBtnStyle}>
                  {t("markAllRead")}
                </button>
              )}
            </div>
          </div>

          {/* #2182: account or refund notices left unread for a few days. */}
          <EmailPromptCard context="stale_notices" enabled={hasStaleNotices} onNavigate={() => setOpen(false)} />

          {walletNotifications.length === 0 && managementInvitationItems.length === 0 && platformNotices.length === 0 ? (
            <div style={emptyStyle}>{t("empty")}</div>
          ) : (
            <div style={{ maxHeight: "360px", overflowY: "auto" }}>
              <PlatformNoticeItems notices={platformNotices.slice(0, 20)} onSelect={handleNoticeSelect} />
              {managementInvitationItems.map((invitation) => {
                const expiryDate = invitation.expiresAt ? new Date(invitation.expiresAt) : null;
                const expiryLabel = expiryDate && !Number.isNaN(expiryDate.getTime())
                  ? t("expires", { date: expiryDate.toLocaleDateString(locale) })
                  : t("pendingInvitation");
                return (
                  <Link
                    key={invitation.id}
                    href="/artist/management"
                    onClick={() => setOpen(false)}
                    style={{
                      ...itemStyle,
                      display: "block",
                      color: "inherit",
                      textDecoration: "none",
                      background: "rgba(255, 255, 255, 0.03)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ display: "flex", gap: "8px", flex: 1, minWidth: 0 }}>
                        <span style={{ fontSize: "14px" }}>{invitation.kind === "grant" ? "👥" : "🔁"}</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: "12px" }}>{say(invitation.title)}</div>
                          <div style={messageStyle}>{say(invitation.message)}</div>
                          <div style={notificationActionHintStyle}>{t("reviewManagement")}</div>
                        </div>
                      </div>
                      <span style={{ fontSize: "10px", opacity: 0.4, whiteSpace: "nowrap", marginLeft: "8px" }}>
                        {expiryLabel}
                      </span>
                    </div>
                    <div style={unreadDotStyle} />
                  </Link>
                );
              })}
              {walletNotifications.slice(0, 20).map((n: DisputeNotification) => (
                <div
                  key={n.id}
                  onClick={() => { void handleNotificationClick(n); }}
                  style={{
                    ...itemStyle,
                    background: n.read ? "transparent" : "rgba(255, 255, 255, 0.03)",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div style={{ display: "flex", gap: "8px", flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: "14px" }}>{typeIcon(n.type)}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "12px" }}>{say(n.title)}</div>
                        <div style={{ ...messageStyle }}>
                          {say(n.message)}
                        </div>
                        <div style={notificationActionHintStyle}>
                          {getNotificationActionHint(n, role, t)}
                        </div>
                      </div>
                    </div>
                    <span style={{ fontSize: "10px", opacity: 0.4, whiteSpace: "nowrap", marginLeft: "8px" }}>
                      {shortAge(new Date(n.createdAt).getTime())}
                    </span>
                  </div>
                  {!n.read && <div style={unreadDotStyle} />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const bellBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  fontSize: "18px",
  cursor: "pointer",
  position: "relative",
  padding: "6px 8px",
};

const badgeStyle: React.CSSProperties = {
  position: "absolute",
  top: "2px",
  right: "2px",
  background: "#ef4444",
  color: "#fff",
  borderRadius: "50%",
  fontSize: "9px",
  fontWeight: 700,
  width: "16px",
  height: "16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  lineHeight: 1,
};

const dropdownStyle: React.CSSProperties = {
  position: "absolute",
  top: "100%",
  right: 0,
  width: "340px",
  background: "rgba(21, 21, 21, 0.98)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: "12px",
  boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
  zIndex: 1000,
  backdropFilter: "blur(20px)",
};

// On narrow screens, pin the dropdown to the viewport so it can't overflow off
// the left edge (the bell sits mid-header, so a right-anchored 340px box clips).
const dropdownMobileStyle = (top: number): React.CSSProperties => ({
  position: "fixed",
  top,
  left: 12,
  right: 12,
  width: "auto",
  maxHeight: `calc(100dvh - ${top + 12}px)`,
  overflowY: "auto",
});

const dropdownHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "12px 14px",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
};

const markAllBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#60a5fa",
  fontSize: "11px",
  cursor: "pointer",
};

const openCenterLinkStyle: React.CSSProperties = {
  color: "var(--r-primary-soft)",
  fontSize: "11px",
  fontWeight: 600,
  textDecoration: "none",
};

const emptyStyle: React.CSSProperties = {
  textAlign: "center",
  padding: "30px 14px",
  opacity: 0.3,
  fontSize: "13px",
};

const itemStyle: React.CSSProperties = {
  padding: "10px 14px",
  borderBottom: "1px solid rgba(255,255,255,0.04)",
  position: "relative",
  transition: "background 0.15s",
};

const messageStyle: React.CSSProperties = {
  fontSize: "11px",
  opacity: 0.6,
  marginTop: "2px",
  lineHeight: "1.4",
  overflowWrap: "anywhere",
  wordBreak: "break-word",
};

const notificationActionHintStyle: React.CSSProperties = {
  fontSize: "10px",
  color: "var(--r-primary-soft)",
  marginTop: "6px",
  fontWeight: 600,
};

const unreadDotStyle: React.CSSProperties = {
  position: "absolute",
  top: "50%",
  right: "10px",
  transform: "translateY(-50%)",
  width: "6px",
  height: "6px",
  borderRadius: "50%",
  background: "var(--r-primary)",
};
