"use client";

import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations, type Messages } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import ConnectButton from "../auth/ConnectButton";
import { InstallAppButton } from "../download/InstallAppButton";
import { FeedbackButton } from "../feedback/FeedbackButton";
import NotificationBell from "../notifications/NotificationBell";
import { HistoryButtons } from "./HistoryButtons";
import TopbarSearch from "./TopbarSearch";
import { isStaffPage, isStaffRole } from "../../lib/staffPages";
import { useUIStore } from "../../lib/uiStore";
import "../../styles/topbar-search.css";

export type TopbarProps = {
  title?: string;
  actions?: React.ReactNode;
};

type RouteTitleKey = keyof Messages["Topbar"]["routes"];

/** First match wins, so a more specific route sits before its parent. */
const ROUTE_TITLES: Array<[string, RouteTitleKey]> = [
  ["/sonic-radar", "sonicRadar"],
  ["/catalog", "catalog"],
  ["/listening", "listening"],
  ["/resonance", "resonance"],
  ["/player", "player"],
  ["/library", "library"],
  ["/create", "create"],
  ["/shows", "shows"],
  ["/drops", "drops"],
  ["/crates", "crates"],
  ["/playlists", "playlists"],
  ["/artist/analytics", "artistAnalytics"],
  ["/analytics/agent-quality", "agentQuality"],
  ["/admin/community/moderation", "communityModeration"],
  ["/admin/community/cohorts", "communityCohorts"],
  ["/admin/users", "adminUsers"],
  ["/admin/agent-sessions", "agentSessions"],
  ["/admin/assistants", "assistants"],
  ["/admin/audit", "auditLog"],
  ["/admin/invitations", "invitations"],
  ["/admin/catalog-access", "catalogAccess"],
  ["/admin/artist-claims", "artistClaims"],
  ["/admin/credit-requests", "creditRequests"],
  ["/admin/notices", "notices"],
  ["/admin/management-recovery", "managementRecovery"],
  ["/admin/takedowns", "takedowns"],
  ["/admin/support", "support"],
  ["/admin/preview-measures", "previewMeasures"],
  ["/admin/listener-uploads", "listenerUploads"],
  ["/admin/usage-report", "usageReport"],
  ["/artist/catalog", "myCatalog"],
  ["/artist/listings", "listings"],
  ["/artist/remix-approvals", "remixApprovals"],
  ["/license-requests", "licenseRequests"],
  ["/artist/upload", "upload"],
  ["/wallet", "wallet"],
  ["/disputes", "disputes"],
  ["/settings", "settings"],
  ["/help", "help"],
  ["/download", "download"],
  ["/about", "about"],
  ["/terms", "terms"],
  ["/privacy", "privacy"],
  ["/refunds", "refunds"],
  ["/imprint", "imprint"],
  ["/support", "contactSupport"],
  ["/report/respond", "reportRespond"],
  ["/report", "report"],
];

/**
 * The message key for the page title shown in the top bar. A staff page is only
 * named to staff: for anyone else that address is "Page not found".
 */
export function routeTitleKey(pathname: string | null, role: string | null = null): RouteTitleKey {
  if (!pathname || pathname === "/") return "discover";
  if (isStaffPage(pathname) && !isStaffRole(role)) return "discover";
  return ROUTE_TITLES.find(([route]) => pathname === route || pathname.startsWith(`${route}/`))?.[1] ?? "discover";
}

export default function Topbar({ title, actions }: TopbarProps) {
  const pathname = usePathname();
  const t = useTranslations("Topbar");
  const { role } = useAuth();
  const { togglePlaylistPanel, isPlaylistPanelOpen, isDockAvailable, toggleSidebar, isSidebarOpen } = useUIStore();

  return (
    <div className="app-topbar">
      <div className="topbar-leading">
        <button
          type="button"
          className="hamburger-btn"
          onClick={toggleSidebar}
          aria-label={isSidebarOpen ? t("closeNavigation") : t("openNavigation")}
          aria-expanded={isSidebarOpen}
          aria-controls="primary-navigation"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <HistoryButtons />
        <div className="topbar-title">{title ?? t(`routes.${routeTitleKey(pathname, role)}`)}</div>
      </div>
      <TopbarSearch />
      <div className="topbar-actions">
        <InstallAppButton />
        <button
          type="button"
          className={`topbar-playlist-btn ${isPlaylistPanelOpen ? 'active' : ''}`}
          onClick={togglePlaylistPanel}
          aria-label={isPlaylistPanelOpen ? t("closePlaylistPanel") : t("openPlaylistPanel")}
          aria-expanded={isPlaylistPanelOpen}
          aria-controls={isDockAvailable ? "session-dock" : "global-playlist-panel"}
          title={t("togglePlaylistPanel")}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="15" y1="3" x2="15" y2="21"></line>
          </svg>
        </button>
        <Link
          href="/help"
          className={`topbar-help-btn ${pathname === "/help" || pathname?.startsWith("/help/") ? "active" : ""}`}
          aria-label={t("openUserGuide")}
          title={t("userGuideTitle")}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </Link>
        <FeedbackButton />
        <NotificationBell />
        {actions ?? <ConnectButton />}
      </div>
    </div>
  );
}
